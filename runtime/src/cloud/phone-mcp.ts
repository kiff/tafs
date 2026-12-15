/**
 * The phone relay (the phone door's design, §0b): the two tools KIFF classes as money, phone_number_claim and
 * phone_number_release, served as an MCP connection reached only through KIFF's gateway. KIFF decides each call on the
 * signed Card and holds the line's credits before it sends a claim; tafs cloud makes the Connect call with its own
 * narrow role, and only on KIFF's permit for exactly that call:
 * - **Only KIFF reaches it:** a permit KIFF signed for this audience, this tool and these exact arguments, live now.
 * - **Never without the owner:** a permit a Card's room allowed, with no approval, is refused.
 * - **One approval, one claim:** a permit is used once, and so is the approval it was minted from, taken in one step
 *   before Connect is called, so two calls with it at once claim once. The approval is Connect's client token too.
 * - **Paid before it's claimed:** a claim's permit names the hold KIFF took on the line's credits; without one, nothing
 *   is claimed. A number that can't be made the taf's door is released again, so no line is held with no door.
 * - **An account touches only its own numbers:** a claim only of a number the search offered this account, at the
 *   line's own credits; a release only of a number this taf holds as a door. Anything else is refused before
 *   Connect is called.
 * - **Words never pick a number:** the number is the signed call's, never one from a transcript or a chat.
 */
import { type CoachStore, OP_ARG } from "./coach.js";
import { PHONE_LINES } from "./doors/phone.js";
import { type Keys, PERMIT_HEADER, type Permit, PermitError, verifyPermit } from "./permit.js";

const VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18"];
const NUMBER = /^\+[1-9]\d{6,14}$/;
/** How long a used approval is remembered: longer than any permit lives, and than KIFF keeps an approval open. */
const APPROVAL_KEPT_MS = 30 * 24 * 3600_000;

export interface PhoneMCPConfig {
  /** This server's URL, as the connection in KIFF names it: the permit's audience. */
  audience: string;
  issuer: string;
  keys: Keys;
  store: CoachStore;
  now: () => Date;
  /** The live taf whose KIFF agent this is, on the account. */
  tafOf: (tenant: string, agent: string) => Promise<{ id: string } | undefined>;
  /** What the search offered this account for this number, while the offer stands. */
  offered: (tenant: string, number: string) => Promise<{ country: string; type: "local" | "toll_free" } | undefined>;
  /** The taf this account's door on this number belongs to; none when it holds no such door. */
  doorOf: (tenant: string, number: string) => Promise<{ taf: string } | undefined>;
  /** Connect, through tafs cloud's own role: claim with a client token, release. */
  connect: { claim(number: string, clientToken: string): Promise<void>; release(number: string): Promise<void> };
  /** Makes the number the taf's door (its route and record), or takes it away. */
  attach: (tenant: string, taf: string, number: string) => Promise<void>;
  detach: (tenant: string, taf: string, number: string) => Promise<void>;
}

const opArg = { [OP_ARG]: { type: "string", description: "Set by KIFF: the call's operation id." } };
export const PHONE_TOOLS = [
  {
    name: "phone_number_claim",
    description: "Claim a phone line for this taf's door: the number the owner approved on the Card, at the line's credits a month.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["country", "type", "number", "credits"],
      properties: {
        country: { type: "string", enum: ["CO", "EC"] }, type: { type: "string", enum: ["local", "toll_free"] },
        number: { type: "string", description: "The number, as the search offered it (E.164)." },
        credits: { type: "integer", minimum: 0, description: "The line's credits a month, as its price says." }, ...opArg,
      },
    },
  },
  {
    name: "phone_number_release",
    description: "Release a phone line this taf holds. It can't be undone: the number goes back to the provider.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["number"],
      properties: { number: { type: "string", description: "The number (E.164)." }, ...opArg },
    },
  },
] as const;

type RPC = { jsonrpc?: string; id?: unknown; method?: string; params?: { protocolVersion?: string; name?: unknown; arguments?: unknown } };

const text = (value: string, isError = false) => ({ content: [{ type: "text", text: value }], isError });
const refused = (why: string) => text(`Refused by tafs: ${why}. Nothing was claimed or released.`, true);
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

export async function servePhoneMCP(raw: string, headers: Record<string, string | undefined>, cfg: PhoneMCPConfig): Promise<{ status: number; body?: unknown }> {
  let req: RPC;
  try { req = JSON.parse(raw) as RPC; } catch { return { status: 400, body: rpcError(null, -32700, "parse error") }; }
  if (!req || req.jsonrpc !== "2.0" || typeof req.method !== "string") return { status: 400, body: rpcError(null, -32600, "invalid request") };
  if (req.id === undefined || req.id === null) return { status: 202 };
  const ok = (result: unknown) => ({ status: 200, body: { jsonrpc: "2.0", id: req.id, result } });
  switch (req.method) {
    case "initialize": {
      const v = req.params?.protocolVersion;
      return ok({ protocolVersion: v && VERSIONS.includes(v) ? v : VERSIONS.at(-1), capabilities: { tools: {} }, serverInfo: { name: "tafs-phone", version: "1" } });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: PHONE_TOOLS });
    case "tools/call":
      return ok(await call(req.params?.name, req.params?.arguments, headers[PERMIT_HEADER.toLowerCase()] ?? headers[PERMIT_HEADER], cfg));
    default:
      return { status: 200, body: rpcError(req.id, -32601, "method not found") };
  }
}

async function call(name: unknown, rawArgs: unknown, token: string | undefined, cfg: PhoneMCPConfig) {
  const tool = PHONE_TOOLS.find((t) => t.name === name);
  if (!tool) return refused(`there is no tool ${String(name)}`);
  const args = rawArgs === undefined ? {} : rawArgs;
  if (typeof args !== "object" || args === null || Array.isArray(args)) return refused("the arguments are not a JSON object");
  const now = cfg.now();
  let p: Permit;
  try {
    p = await verifyPermit(token, { audience: cfg.audience, tool: tool.name, args }, cfg.keys, cfg.issuer, now);
  } catch (err) {
    if (err instanceof PermitError) return refused(err.message);
    throw err;
  }
  // Money, asked every call: only a permit minted from the owner's approval runs.
  if (!p.approval) return refused("a phone line is claimed or released only on the owner's approval");
  if (!(await cfg.store.once(`${p.tenant}#phone-jti#${p.id}`, new Date(p.expires.getTime() + 5 * 60_000)))) return refused("this permit was used already");
  if (tool.name === "phone_number_claim" && !p.hold) return refused("a phone line is claimed only once KIFF holds its credits");
  const taf = await cfg.tafOf(p.tenant, p.subject);
  if (!taf) return refused("only a taf holds a phone line");
  const { [OP_ARG]: op, ...a } = args as Record<string, unknown>;
  if (op !== undefined && op !== p.op) return refused(`the permit's operation is not this call's ${OP_ARG}`);
  const number = a.number;
  if (typeof number !== "string" || !NUMBER.test(number)) return refused("the number isn't one");
  // The approval is used in one step, just before Connect: of two calls with it, one goes on.
  const use = () => cfg.store.once(`${p.tenant}#phone-approval#${p.approval}`, new Date(now.getTime() + APPROVAL_KEPT_MS));
  if (tool.name === "phone_number_claim") {
    const offer = await cfg.offered(p.tenant, number);
    if (!offer || offer.country !== a.country || offer.type !== a.type) return refused("this number wasn't offered to this account for that line");
    const line = PHONE_LINES[`${offer.country}:${offer.type}`];
    if (!line || a.credits !== line.credits_a_month) return refused("the credits aren't this line's");
    if (!(await use())) return refused("this approval was used already");
    // The approval is used, so no retry can finish a claim: one Connect failed, taken or not, is released at once (a release of
    // a number not held is a harmless error), and the error answer makes KIFF release its hold.
    const giveBack = async () => cfg.connect.release(number).catch(() => undefined);
    try {
      await cfg.connect.claim(number, p.approval);
    } catch {
      await giveBack();
      return text(`Refused by tafs: Connect couldn't claim ${number}, so it was released in case it was taken. No line is held.`, true);
    }
    try {
      await cfg.attach(p.tenant, taf.id, number);
    } catch {
      // Not the taf's door, so not held: the number goes back, and the hold with it (KIFF releases it on this error).
      await giveBack();
      return text(`Refused by tafs: ${number} couldn't be made this taf's door, so it was released again. No line is held.`, true);
    }
    return text(JSON.stringify({ claimed: number, country: offer.country, type: offer.type, credits_a_month: line.credits_a_month, minutes_included: line.minutes_included }));
  }
  const door = await cfg.doorOf(p.tenant, number);
  if (!door || door.taf !== taf.id) return refused("this taf holds no line on that number");
  if (!(await use())) return refused("this approval was used already");
  // Connect first: a door left naming a released number costs nothing, while a door taken away first could leave a
  // number held and billed with no door.
  await cfg.connect.release(number);
  try {
    await cfg.detach(p.tenant, door.taf, number);
  } catch {
    return text(`${number} was released, so nothing is billed for it, but this taf's door on it couldn't be taken away.`, true);
  }
  return text(JSON.stringify({ released: number }));
}
