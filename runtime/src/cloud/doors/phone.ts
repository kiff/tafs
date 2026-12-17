import type { CoachStore } from "../coach.js";
import { type Keys, PERMIT_HEADER, type Permit, PermitError, verifyPermit } from "../permit.js";
import { changeDoors, doorsOf } from "./doors.js";
import { type Door, doorKeys, type DoorStore } from "./model.js";

/**
 * The phone door's claim relay (design/2026-12-15-phone-door.md §0b): a number claimed for a taf's door on Amazon
 * Connect, and released, only as KIFF decides. KIFF holds no Connect role: each call reaches this small MCP server
 * through KIFF's gateway in verify mode, with KIFF's permit for exactly its arguments, as a door's own send does
 * (send.ts). Two tools, both money in KIFF's class table (`classes/phone.json`), asked every call:
 *
 * - `phone_number_claim {country, type, number, credits}` claims a number the search offered this account, with KIFF's
 *   operation as Connect's client token, attaches it to the door's flow and files it as the taf's phone door. KIFF holds
 *   the line's month in credits before it mints the permit (cloud's docs/phone-holds.md), and the permit names that
 *   hold: no hold, no claim. The hold becomes the charge only when this answers a claim done; a refusal releases it.
 * - `phone_number_release {number}` releases a number filed as this account's door. Connect may deny it (tafs cloud's
 *   role can't release yet): then the number stays the taf's door and the answer says a person releases it.
 *
 * The account is the permit's, never an argument's; the taf is the permit's agent; the number is the signed argument,
 * one E.164 shape, never read from words. Each operation runs once: its answer is kept, and a permit is used once.
 */

/** The argument KIFF's gateway fills with the call's operation id, bound into its permit. */
export const PHONE_OP = "op";
/** How long a number the search offered may be claimed. */
export const PHONE_OFFER_MINUTES = 30;
/** The most numbers one search offers. */
const MAX_OFFER = 10;
/** A permit's id is single-use for this long; an operation's answer is kept this long. */
const JTI_KEPT_MS = 5 * 60_000;
const OP_KEPT_MS = 60 * 60_000;

/** The lines KIFF prices (cloud's `phone_lines.json`): no other is offered or claimed. */
export const PHONE_LINES = ["CO:local", "EC:local", "CO:toll_free"] as const;
export type PhoneType = "local" | "toll_free";

/** One phone number, as Connect gives it and the door keeps it: "+" and 7 to 15 digits, the first not 0. */
const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Why Connect didn't do it: it denied tafs cloud's role, it refused the call, or it failed. */
export class PhoneLineError extends Error {
  /** The kind again, as the typed code errorKind logs (never the message). */
  readonly code: string;
  constructor(readonly kind: "denied" | "refused" | "failed", message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.code = kind;
  }
}

/** Amazon Connect's phone numbers, on the one support desk instance tafs cloud's role reaches. */
export interface PhoneLines {
  /** Numbers free to claim for a country and type, E.164. */
  search(country: string, type: PhoneType): Promise<string[]>;
  /** Claims number with clientToken (Connect claims once per token); its id in Connect. */
  claim(number: string, clientToken: string): Promise<string>;
  /** Attaches a claimed number to the door's flow. */
  attach(lineID: string): Promise<void>;
  /** Gives a claimed number back to Connect. */
  release(lineID: string, clientToken: string): Promise<void>;
}

export interface PhoneMCPConfig {
  /** This server's URL, as the connection in KIFF names it: the permit's audience. */
  audience: string;
  issuer: string;
  keys: Keys;
  store: CoachStore;
  doors: DoorStore;
  lines: PhoneLines;
  /** The id of the taf whose KIFF agent this is, in this account; undefined when it's none of its tafs. */
  tafOf: (tenant: string, agent: string) => Promise<string | undefined>;
  now: () => Date;
  log?: (msg: string, err?: unknown) => void;
  /** Whether phone lines are offered to the permit's account (TAFS_PHONE_TENANTS); absent, every account the settings serve. */
  tenantOn?: (tenant: string) => boolean;
  /** Clears a number's own greeting in the provider (doors/greeting.ts), so a released number never says this business's. */
  unGreet?: (number: string) => Promise<void>;
}

const offerKey = (tenant: string, number: string) => `${tenant}#phone-offer#${number}`;

/**
 * The numbers Connect has free for a line KIFF prices, offered to this account for PHONE_OFFER_MINUTES: a claim takes
 * only one of these. Read-only, for Coach's proposal; it claims and charges nothing.
 */
export async function offerNumbers(cfg: Pick<PhoneMCPConfig, "lines" | "store" | "now">, tenant: string, country: string, type: string): Promise<string[]> {
  if (!(PHONE_LINES as readonly string[]).includes(`${country}:${type}`)) throw new PhoneLineError("refused", `KIFF has no phone line for a ${type} number in ${country}`);
  const numbers = (await cfg.lines.search(country, type as PhoneType)).filter((n) => E164.test(n)).slice(0, MAX_OFFER);
  const until = new Date(cfg.now().getTime() + PHONE_OFFER_MINUTES * 60_000);
  for (const n of numbers) await cfg.store.put(offerKey(tenant, n), { country, type }, until);
  return numbers;
}

interface ToolDef {
  name: string;
  description: string;
  properties: Record<string, { type: "string" | "integer"; description: string }>;
  required: string[];
}

const NUMBER = { type: "string" as const, description: "The phone number, exactly as the Card names it: + and its digits." };

export const PHONE_TOOLS: ToolDef[] = [
  {
    name: "phone_number_claim",
    description: "Claim the phone number the Card names as this taf's phone door. It starts the line's monthly charge in credits.",
    properties: {
      country: { type: "string", description: "The number's country: CO or EC." },
      type: { type: "string", description: "local or toll_free." },
      number: NUMBER,
      credits: { type: "integer", description: "The line's month in credits, as KIFF prices it." },
    },
    required: ["country", "type", "number", "credits"],
  },
  {
    name: "phone_number_release",
    description: "Give this taf's phone number back. It can't be undone: the number may go to someone else.",
    properties: { number: NUMBER },
    required: ["number"],
  },
];

interface RPC {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: { protocolVersion?: string; name?: string; arguments?: unknown };
}

const VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"];

/** One JSON-RPC message to the phone relay: stateless, answered as JSON. */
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
      return ok({ tools: PHONE_TOOLS.map(listed) });
    case "tools/call":
      return ok(await callOnce(req.params?.name, req.params?.arguments, headers[PERMIT_HEADER] ?? headers["kiff-permit"], cfg));
    default:
      return { status: 200, body: rpcError(req.id, -32601, "method not found") };
  }
}

function listed(t: ToolDef) {
  return {
    name: t.name,
    description: t.description,
    inputSchema: {
      type: "object",
      properties: { ...t.properties, [PHONE_OP]: { type: "string", description: "Set by KIFF: the call's operation id." } },
      required: [...t.required, PHONE_OP],
      additionalProperties: false,
    },
  };
}

function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function text(value: string, isError = false) {
  return { content: [{ type: "text", text: value }], isError };
}

/**
 * One call: KIFF's permit for exactly these arguments, with its approval (and a claim's hold), from a taf of the
 * permit's account; then the Connect call once per KIFF operation, its answer kept so a retry gets the same one.
 */
async function callOnce(name: unknown, rawArgs: unknown, token: string | undefined, cfg: PhoneMCPConfig) {
  const tool = PHONE_TOOLS.find((t) => t.name === name);
  const nothing = tool?.name === "phone_number_release" ? "Nothing was released." : "Nothing was claimed.";
  const refused = (why: string) => text(`Refused by tafs: ${why}. ${nothing}`, true);
  if (!tool) return refused(`there is no tool ${String(name)}`);
  const args = rawArgs === undefined ? {} : rawArgs;
  if (typeof args !== "object" || args === null || Array.isArray(args)) return refused("the arguments are not a JSON object");
  const a = args as Record<string, unknown>;
  for (const k of Object.keys(a)) if (k !== PHONE_OP && !(k in tool.properties)) return refused(`${tool.name} takes no ${k}`);
  const now = cfg.now();
  let p: Permit;
  try {
    p = await verifyPermit(token, { audience: cfg.audience, tool: tool.name, args }, cfg.keys, cfg.issuer, now);
  } catch (err) {
    if (err instanceof PermitError) return refused(err.message);
    throw err;
  }
  if (a[PHONE_OP] !== p.op) return refused(`the permit's operation is not this call's ${PHONE_OP}`);
  // Both are money, asked every call: only on the person's approval of the held call, which KIFF names on the permit.
  if (!p.approval) return refused("a phone line is claimed or released only once its owner approved it, and this call wasn't held for them");
  // KIFF holds the month before it mints a claim's permit: a permit naming no hold claims nothing.
  if (tool.name === "phone_number_claim" && !p.hold) return refused("KIFF held no credits for this line's month");
  if (cfg.tenantOn && !cfg.tenantOn(p.tenant)) return refused("phone lines aren't offered for this account");
  const taf = await cfg.tafOf(p.tenant, p.subject);
  if (!taf) return refused("only a taf of this account has a phone door");
  const opKey = `${p.tenant}#phone#op#${p.op}`;
  const jtiKey = `${p.tenant}#phone#jti#${p.id}`;
  const kept = await cfg.store.get(opKey);
  if (kept !== undefined) return kept;
  if ((await cfg.store.get(jtiKey)) !== undefined) return refused("this permit was used already");
  // One run of the operation, ever: written before Connect is called, so a replay never claims twice.
  if (!(await cfg.store.once(`${opKey}#claim`, new Date(now.getTime() + OP_KEPT_MS)))) {
    return (await cfg.store.get(opKey)) ?? text("This is already under way: ask again in a moment for how it went.", true);
  }
  const end = async (answer: unknown) => {
    await cfg.store.put(opKey, answer, new Date(now.getTime() + OP_KEPT_MS));
    await cfg.store.put(jtiKey, true, new Date(now.getTime() + JTI_KEPT_MS));
    return answer;
  };
  const number = a.number;
  if (typeof number !== "string" || !E164.test(number)) return end(refused("number is one phone number: + and its digits, nothing else"));
  return end(tool.name === "phone_number_claim"
    ? await claim(cfg, p, taf, number, a, refused)
    : await release(cfg, p, taf, number, refused));
}

type Answer = ReturnType<typeof text>;

async function claim(cfg: PhoneMCPConfig, p: Permit, taf: string, number: string, a: Record<string, unknown>, refused: (why: string) => Answer): Promise<Answer> {
  // KIFF's price is the authority (cloud#695): here only that the month is there, a whole number of credits above 0.
  if (typeof a.credits !== "number" || !Number.isInteger(a.credits) || a.credits <= 0) return refused("credits is the line's month, a whole number above 0");
  const offer = (await cfg.store.get(offerKey(p.tenant, number))) as { country?: string; type?: string } | undefined;
  if (!offer || offer.country !== a.country || offer.type !== a.type) return refused("only a number the search offered this account, as that line, is claimed");
  const route = `phone:${number}`;
  if ((await cfg.doors.get(doorKeys.route(route))) !== undefined) return refused("that number is a door already");
  // One phone door a taf: a second claim would leave the first number claimed with no door to release it by.
  if ((await doorsOf(cfg.doors, p.tenant, taf)).some((d) => d.kind === "phone")) return refused("this taf has a phone door: release it first");
  // One claim under way a taf, written before Connect is called, so two claims at once never both reach it. It goes when
  // this claim ends, done or refused; past its time, a crashed claim's key no longer holds the taf.
  const claiming = claimingKey(p.tenant, taf);
  if (!(await cfg.doors.create(claiming, { op: p.op }, new Date(cfg.now().getTime() + OP_KEPT_MS)))) {
    return refused("this taf is already claiming a number: wait for that claim's answer");
  }
  try {
    return await claimOnce(cfg, p, taf, number, route, refused);
  } finally {
    await cfg.doors.remove(claiming).catch((e) => cfg.log?.("phone claim key not removed", e));
  }
}

const claimingKey = (tenant: string, taf: string) => `${tenant}#phone#claiming#${taf}`;

async function claimOnce(cfg: PhoneMCPConfig, p: Permit, taf: string, number: string, route: string, refused: (why: string) => Answer): Promise<Answer> {
  let lineID: string;
  try {
    lineID = await cfg.lines.claim(number, p.op);
  } catch (err) {
    cfg.log?.("phone claim not made", err);
    return refused(err instanceof PhoneLineError && err.kind === "refused" ? "Connect didn't give that number" : "Connect couldn't claim it just now");
  }
  let routed = false;
  try {
    // A number given back can come back to anyone with another business's greeting still on it (a release finished by
    // hand, or a clear that failed): cleared first, and a claim whose clear fails doesn't stand, so it's given back below.
    if (cfg.unGreet) await cfg.unGreet(number);
    await cfg.lines.attach(lineID);
    // A route written only where none is: two claims of one number never both file it.
    if (!(await cfg.doors.create(doorKeys.route(route), { tenant: p.tenant, taf, door: "phone" }))) throw new Error("route taken");
    routed = true;
    const door: Door = { id: "phone", kind: "phone", app: "phone", open: true, address: number, route, keys: [], created: cfg.now().toISOString(), lineID };
    // Filed only where the taf has no phone door, read in the same conditional write: a claim that got past the claim key
    // never replaces another number's door, and goes through the undo below instead.
    await changeDoors(cfg.doors, p.tenant, taf, (doors) => {
      if (doors.some((d) => d.kind === "phone")) throw new Error("the taf has a phone door");
      return [...doors, door];
    });
  } catch (err) {
    cfg.log?.("phone line not filed", err);
    // The route this claim wrote goes with it, so the number can be claimed again.
    if (routed) await cfg.doors.remove(doorKeys.route(route)).catch((e) => cfg.log?.("phone route not removed", e));
    // Not the taf's door: given back, so the claim reads refused and KIFF releases the month. A release Connect denies
    // (the role holds none yet) leaves the number claimed and unfiled: its line goes to the alarm by account and
    // operation, never by the number, for a person to release.
    await cfg.lines.release(lineID, `${p.op}-undo`).catch((e) => {
      cfg.log?.("phone line not given back", e);
      console.log(JSON.stringify({ event: "phone_left_claimed", tenant: p.tenant, op: p.op }));
    });
    return refused("the number couldn't be made this taf's door");
  }
  // The line KIFF's watch is joined to by operation (never the number): a claim done here whose hold KIFF released
  // uncharged (its answer lost) shows as this line beside KIFF's warning, for a person to settle.
  console.log(JSON.stringify({ event: "phone_claimed", tenant: p.tenant, op: p.op }));
  return text(`Claimed ${number} as this taf's phone door.`);
}

async function release(cfg: PhoneMCPConfig, p: Permit, taf: string, number: string, refused: (why: string) => Answer): Promise<Answer> {
  const route = `phone:${number}`;
  const filed = (await cfg.doors.get(doorKeys.route(route))) as { tenant?: string; taf?: string } | undefined;
  if (!filed || filed.tenant !== p.tenant || filed.taf !== taf) return refused("that number isn't this taf's phone door");
  const door = (await doorsOf(cfg.doors, p.tenant, taf)).find((d) => d.kind === "phone" && d.address === number);
  if (!door?.lineID) return refused("that number isn't this taf's phone door");
  try {
    await cfg.lines.release(door.lineID, p.op);
  } catch (err) {
    cfg.log?.("phone release not made", err);
    if (err instanceof PhoneLineError && err.kind === "denied") {
      return text(`Refused by tafs: the release of ${number} waits for a person, since tafs can't release numbers itself yet. It's still this taf's phone door, and its month isn't given back.`, true);
    }
    return refused("Connect couldn't release it just now");
  }
  await changeDoors(cfg.doors, p.tenant, taf, (doors) => doors.filter((d) => d !== undefined && !(d.kind === "phone" && d.address === number)));
  await cfg.doors.remove(doorKeys.route(route));
  // Its greeting names this business: cleared, so the number says the line's own if Connect gives it to someone else.
  // Every release clears it, whether the door's record has one or not: one set by hand, or a clear that failed, isn't there.
  if (cfg.unGreet) await cfg.unGreet(number).catch((err) => cfg.log?.("phone greeting not cleared", err));
  return text(`Released ${number}: it's no longer this taf's door.`);
}
