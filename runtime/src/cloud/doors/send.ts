import type { CoachStore } from "../coach.js";
import { type Keys, PERMIT_HEADER, type Permit, PermitError, verifyPermit } from "../permit.js";
import type { EmailProvider } from "./email.js";
import { en, type Words } from "../words/en.js";
import { HOLD_EXPIRY_DEFAULT } from "../card-grammar.js";

/**
 * A door's own send (docs/doors.md, "The door's own send"): mail from a taf's email door to someone who didn't write to
 * it first, through KIFF on the taf's Card. Two tools, on their own small MCP server that KIFF reaches in verify mode:
 *
 * - `door_answer {answer_id, lang, to, in_reply_to?}` sends a fixed answer from the door's library, by id, in a language
 *   the library has it in. The taf writes no words: the text, its subject and the AI line on top are tafs cloud's.
 * - `door_send {to, subject, text, in_reply_to?}` sends what the taf wrote. Its Card holds every call for the owner.
 *
 * KIFF checks `to` against the Card's list before the call reaches here. Here, every call carries KIFF's permit for
 * exactly its arguments; the permit's agent must be a taf with an email door, and the mail goes from that door's
 * address only. `to` must be one bare lowercase address, never rewritten, so the address KIFF matched is the one sent
 * to, and it's bound here too, whatever the Card says: a paired address of the door gets an outbound mail; anyone else
 * only a reply to the message of theirs that `in_reply_to` names, which the provider sends only to that message's
 * writer. `door_send` runs only on the owner's approval of its held call (the permit's `approval`). No header field
 * takes a line break. The provider sends once per KIFF operation, and a send that failed can be tried again under the
 * same permit.
 */

/** The argument KIFF's gateway fills with the call's operation id, bound into its permit. */
export const DOOR_OP = "op";

/** A mail's text, at most: chutchut's own limit. */
const MAX_TEXT = 100_000;
/** A subject, at most. */
const MAX_SUBJECT = 200;
/** An address, at most (RFC 5321's path limit). */
const MAX_ADDRESS = 254;
/** A permit's id is single-use for this long; an operation's answer is kept this long. */
const JTI_KEPT_MS = 5 * 60_000;
const OP_KEPT_MS = 60 * 60_000;

/** One answer of a door's library, in one language: the owner approved it word for word. */
export interface LibraryAnswer {
  subject: string;
  text: string;
}

/** The taf a permit names, as a door sender: its email door's address, its AI line, and its library. */
export interface DoorSender {
  /** The door's own address: every mail goes from it, and from nothing else. */
  address: string;
  /**
   * The taf's AI line, which every mail from it starts with: `line` by default, `lines` in each language it has one in
   * (kiff/agents writes the one in a message's language at its top).
   */
  line: string;
  lines: Record<string, string>;
  /** The library's answer by id, in that language; undefined when the library doesn't have it in that language. */
  answer: (id: string, lang: string) => LibraryAnswer | undefined;
  /** The addresses paired on the door, lowercase: these may get a mail that answers none of theirs. */
  paired: readonly string[];
}

export interface DoorMCPConfig {
  /** This server's URL, as the connection in KIFF names it: the permit's audience. */
  audience: string;
  issuer: string;
  keys: Keys;
  store: CoachStore;
  email: EmailProvider;
  /** The taf whose KIFF agent this is, as a door sender; undefined when it has no open email door. */
  senderOf: (tenant: string, agent: string) => Promise<DoorSender | undefined>;
  now: () => Date;
  log?: (msg: string, err?: unknown) => void;
}

interface ToolDef {
  name: string;
  description: string;
  properties: Record<string, { type: "string"; description: string }>;
  required: string[];
}

const TO = { type: "string" as const, description: "One address, exactly as the Card lists it: bare, lowercase, ASCII." };
const IN_REPLY_TO = { type: "string" as const, description: "The Message-ID this mail answers, in angle brackets." };

export const DOOR_TOOLS: ToolDef[] = [
  {
    name: "door_answer",
    description: "Send a fixed answer from the door's library, by its id, in the mail's language. You write no words.",
    properties: {
      answer_id: { type: "string", description: "The library answer's id." },
      lang: { type: "string", description: "The language to answer in: one the library has this answer in." },
      to: TO,
      in_reply_to: IN_REPLY_TO,
    },
    required: ["answer_id", "lang", "to"],
  },
  {
    name: "door_send",
    description: "Send a mail you wrote, from the door's address. The owner approves each one before it goes.",
    properties: {
      to: TO,
      subject: { type: "string", description: "One line." },
      text: { type: "string", description: "The mail's text, starting with your AI line." },
      in_reply_to: IN_REPLY_TO,
    },
    required: ["to", "subject", "text"],
  },
];

/** Why `to` can't be sent to, or undefined: one bare, lowercase ASCII address, never a name, a list or a look-alike. */
export function toRefusal(to: unknown): string | undefined {
  if (typeof to !== "string") return "to is one address, as a string: never a list";
  if (to.length === 0 || to.length > MAX_ADDRESS) return `to is 1 to ${MAX_ADDRESS} characters`;
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(to)) {
    return "to is one bare address, in lowercase ASCII: no name, no angle brackets, no space, no comma, no capital, no letter from another script";
  }
  const local = to.slice(0, to.lastIndexOf("@"));
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "to's part before the @ can't start or end with a dot, or have two in a row";
  return undefined;
}

/** Why a header field can't be sent, or undefined: one line, no control character (a line break would add a header). */
function headerRefusal(name: string, v: string, max: number): string | undefined {
  if (v.length === 0 || v.length > max) return `${name} is 1 to ${max} characters`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(v)) return `${name} is one line, with no control character`;
  return undefined;
}

/** Why in_reply_to can't be sent, or undefined: absent, or one Message-ID in angle brackets. */
export function inReplyToRefusal(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !/^<[^<>\s]{1,250}>$/.test(v)) return "in_reply_to is one Message-ID in angle brackets, or nothing";
  return undefined;
}

/** The mail a call asks for, from the sender's own door, or why it's refused. */
export function mailOf(tool: string, args: Record<string, unknown>, sender: DoorSender): { mail?: { to: string; subject: string; text: string; outbound: boolean; inReplyTo?: string }; refused?: string } {
  const refuse = (why: string) => ({ refused: why });
  const to = toRefusal(args.to);
  if (to) return refuse(to);
  const irt = inReplyToRefusal(args.in_reply_to);
  if (irt) return refuse(irt);
  const inReplyTo = args.in_reply_to as string | undefined;
  // Bound here whatever the Card says (a support Card lists no recipients): someone not paired on the door only gets a
  // reply to their own message, which the provider sends only to its writer.
  const paired = sender.paired.includes(args.to as string);
  if (!paired && !inReplyTo) return refuse("to isn't paired on this door, so it's only a reply to their own message: name it in in_reply_to");
  if (tool === "door_answer") {
    const id = args.answer_id;
    const lang = args.lang;
    if (typeof id !== "string" || typeof lang !== "string") return refuse("answer_id and lang are strings");
    const a = sender.answer(id, lang);
    if (!a) return refuse(`the door's library has no answer "${id}" in "${lang}": the owner answers this one`);
    return { mail: { to: args.to as string, subject: a.subject, text: `${sender.lines[lang] ?? sender.line}\n\n${a.text}`, outbound: paired, ...(inReplyTo ? { inReplyTo } : {}) } };
  }
  const subject = args.subject;
  const text = args.text;
  if (typeof subject !== "string" || typeof text !== "string") return refuse("subject and text are strings");
  const s = headerRefusal("subject", subject, MAX_SUBJECT);
  if (s) return refuse(s);
  if (text.length === 0 || text.length > MAX_TEXT) return refuse(`text is 1 to ${MAX_TEXT} characters`);
  if (![sender.line, ...Object.values(sender.lines)].some((l) => text.startsWith(l))) return refuse("text starts with the taf's AI line, as it's written in at the top");
  return { mail: { to: args.to as string, subject, text, outbound: paired, ...(inReplyTo ? { inReplyTo } : {}) } };
}

interface RPC {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: { protocolVersion?: string; name?: string; arguments?: unknown };
}

const VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"];

/** One JSON-RPC message to the door's send server: stateless, answered as JSON. */
export async function serveDoorMCP(raw: string, headers: Record<string, string | undefined>, cfg: DoorMCPConfig): Promise<{ status: number; body?: unknown }> {
  let req: RPC;
  try { req = JSON.parse(raw) as RPC; } catch { return { status: 400, body: rpcError(null, -32700, "parse error") }; }
  if (!req || req.jsonrpc !== "2.0" || typeof req.method !== "string") return { status: 400, body: rpcError(null, -32600, "invalid request") };
  if (req.id === undefined || req.id === null) return { status: 202 };
  const ok = (result: unknown) => ({ status: 200, body: { jsonrpc: "2.0", id: req.id, result } });
  switch (req.method) {
    case "initialize": {
      const v = req.params?.protocolVersion;
      return ok({ protocolVersion: v && VERSIONS.includes(v) ? v : VERSIONS.at(-1), capabilities: { tools: {} }, serverInfo: { name: "tafs-doors", version: "1" } });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: DOOR_TOOLS.map(listed) });
    case "tools/call":
      return ok(await callOnce(req.params?.name, req.params?.arguments, headers[PERMIT_HEADER] ?? headers["KIFF-Permit"], cfg));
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
      properties: { ...t.properties, [DOOR_OP]: { type: "string", description: "Set by KIFF: the call's operation id." } },
      required: [...t.required, DOOR_OP],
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
 * One call: KIFF's permit for exactly these arguments, once, from a taf with an email door; then the mail, once per
 * KIFF operation (the provider's idempotency key is the operation), its answer kept so a retry gets the same one.
 */
async function callOnce(name: unknown, rawArgs: unknown, token: string | undefined, cfg: DoorMCPConfig) {
  const refused = (why: string) => text(`Refused by tafs: ${why}. Nothing was sent.`, true);
  const tool = DOOR_TOOLS.find((t) => t.name === name);
  if (!tool) return refused(`there is no tool ${String(name)}`);
  const args = rawArgs === undefined ? {} : rawArgs;
  if (typeof args !== "object" || args === null || Array.isArray(args)) return refused("the arguments are not a JSON object");
  const a = args as Record<string, unknown>;
  for (const k of Object.keys(a)) if (k !== DOOR_OP && !(k in tool.properties)) return refused(`${tool.name} takes no ${k}`);
  const now = cfg.now();
  let p: Permit;
  try {
    p = await verifyPermit(token, { audience: cfg.audience, tool: tool.name, args }, cfg.keys, cfg.issuer, now);
  } catch (err) {
    if (err instanceof PermitError) return refused(err.message);
    throw err;
  }
  if (a[DOOR_OP] !== p.op) return refused(`the permit's operation is not this call's ${DOOR_OP}`);
  // A written mail goes only on the owner's approval of its held call: KIFF names it on the permit.
  if (tool.name === "door_send" && !p.approval) return refused("a written mail goes only once its owner approved it, and this call wasn't held for them");
  const sender = await cfg.senderOf(p.tenant, p.subject);
  if (!sender) return refused("only a taf with an open email door sends from it");
  const opKey = `${p.tenant}#door-send#op#${p.op}`;
  const jtiKey = `${p.tenant}#door-send#jti#${p.id}`;
  const kept = await cfg.store.get(opKey);
  if (kept !== undefined) return kept;
  if ((await cfg.store.get(jtiKey)) !== undefined) return refused("this permit was used already");
  // One send of the operation at a time. KIFF mints one permit per operation, so the permit is used up only once the
  // call has ended: a send that failed is tried again under the same permit.
  const claim = `${opKey}#claim`;
  if (!(await cfg.store.once(claim, new Date(now.getTime() + OP_KEPT_MS)))) {
    const answer = await cfg.store.get(opKey);
    return answer ?? text("This send is already under way: ask again in a moment for how it went.", true);
  }
  const end = async (answer: unknown) => {
    await cfg.store.put(opKey, answer, new Date(now.getTime() + OP_KEPT_MS));
    await cfg.store.put(jtiKey, true, new Date(now.getTime() + JTI_KEPT_MS));
    return answer;
  };
  const { mail, refused: why } = mailOf(tool.name, a, sender);
  if (!mail) return end(refused(why ?? "it can't be sent"));
  try {
    await cfg.email.send({
      from: sender.address, to: mail.to, subject: mail.subject, text: mail.text,
      ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: mail.inReplyTo } : {}),
      idempotencyKey: `door-send:${p.tenant}:${p.op}`, ...(mail.outbound ? { outbound: true } : {}),
    });
  } catch (err) {
    cfg.log?.(`door ${tool.name} failed`, err);
    // Nothing kept and the permit not used up: the same call tries again, and the provider sends it once.
    await cfg.store.remove(claim).catch((e) => cfg.log?.("door send claim not freed", e));
    return text("tafs couldn't send that just now: try again in a moment. It's sent once, however often you ask.", true);
  }
  return end(text(`Sent to ${mail.to} from ${sender.address}.`));
}

/** The door's two tools, as tafs cloud's own server names them. */
export const DOOR_TOOL_NAMES = ["door_answer", "door_send"] as const;
export type DoorTool = (typeof DOOR_TOOL_NAMES)[number];

/**
 * The owner's connect card's words, in English when the words have none in their language yet (keys `ds_*`). They say
 * what each tool does, never who it writes to or how often: the taf's Card, drafted next, says that in KIFF's own lines.
 */
type ConnectWords = Pick<Words, "ds_title" | "ds_intro" | "ds_door_answer" | "ds_door_send" | "ds_other" | "ds_cards_rule">;

/**
 * A taf's own name in KIFF for a door tool: the tool and the taf's id, so two tafs' doors never share a connection
 * (KIFF's tool names: a letter, then up to 63 letters, digits or underscores). KIFF's permit names the server's tool
 * (`door_answer`), so this server never sees the per-taf name.
 */
export function doorToolName(tool: DoorTool, tafID: string): string {
  return `${tool}_${tafID.replace(/^taf-/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

/** A door tool's name in KIFF, any taf's (doorToolName), as KIFF matches an action: ignoring case and spaces around it. */
const DOOR_ACTION = /^door_(?:answer|send)_[a-z0-9]{1,40}$/;

/**
 * The first door tool a draft's Cards cover, if any. Only send_connect's own draft (doorCardsDraft) covers a door tool:
 * a Card Coach drafts over one could hold it looser than the step's words say, so an approval refuses it.
 */
export function coveredDoorTool(cards: readonly unknown[]): string | undefined {
  for (const c of cards) {
    const grants = c && typeof c === "object" ? (c as { grants?: unknown }).grants : undefined;
    for (const g of Array.isArray(grants) ? grants : []) {
      const action = g && typeof g === "object" ? (g as { action?: unknown }).action : undefined;
      if (typeof action === "string" && DOOR_ACTION.test(action.trim().toLowerCase())) return action.trim();
    }
  }
  return undefined;
}

/** KIFF's most values on one scope (`mandate.MaxResourceValues`): past it, door_answer's Card couldn't list them. */
export const DOOR_SCOPE_MAX = 100;
/** door_answer's sends a day, to start (the desk's P8): past it, each one waits for the owner. */
export const DOOR_ANSWER_PER_DAY = 10;
/** The slot in the door step's `rule` that the app fills with door_answer's Card count as it signs it (docs/doors.md). */
export const DOOR_RULE_COUNT = "{count}";

/** A door tool's Card id on the account, one per taf: KIFF finds an account's Cards by id. */
export function doorCardID(tool: DoorTool, tafID: string): string {
  return doorToolName(tool, tafID).replace(/_/g, "-");
}

/**
 * The door tools' Cards, as tafs cloud drafts them for the owner to approve, never Coach: both open `irreversible` and
 * hold past their room for the owner. door_answer reaches only the door's paired addresses (`resources` on `to`), up to
 * DOOR_ANSWER_PER_DAY a day; door_send holds every call (a count of 0). So the step's words hold by construction.
 */
export function doorCardsDraft(taf: { id: string; name: string; kiffAgent: string }, paired: readonly string[], tools: readonly DoorTool[]): { agent_id: string; label: string; cards: unknown[] } {
  return {
    agent_id: taf.kiffAgent,
    label: taf.name,
    cards: tools.map((t) => ({
      id: doorCardID(t, taf.id), subject: taf.kiffAgent, domain: "gateway", on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT,
      grants: [{ action: doorToolName(t, taf.id), opens: [{ class: "irreversible" }],
        ...(t === "door_answer" ? { resources: { parameter: "to", values: [...paired] } } : {}) }],
      aggregates: [{ quantity: "count", limit: t === "door_answer" ? DOOR_ANSWER_PER_DAY : 0, window: "calendar_day" }],
    })),
  };
}

/** The door tools a taf can be given: door_answer only with 1 to DOOR_SCOPE_MAX paired addresses for its Card to list. */
export function doorToolsFor(paired: readonly string[]): DoorTool[] {
  return paired.length >= 1 && paired.length <= DOOR_SCOPE_MAX ? ["door_answer", "door_send"] : ["door_send"];
}

/**
 * What a taf with an open email door still needs to send first, for the owner to give (`send_connect`, docs/doors.md),
 * as Coach's connect step gives Coach's tools: `connect`, the batch the phone signs and sends to KIFF as it is, with a
 * line for each tool in the owner's words, while a tool isn't connected here; then, once both are, `cards`: the door
 * tools' Cards it doesn't hold in force (doorCardsDraft), whose draft the phone signs and submits, worded by KIFF. Each
 * connection is in verify mode at this server, as its control server (KIFF connects a batch only there, and sends its
 * control transport only to it), with KIFF's operation id and `to` as its resource argument. With every
 * tool connected, `cards` names the tools whose Cards the caller drafts, leaving out those KIFF holds in force.
 */
export function doorSendConnect(taf: { id: string; name: string }, url: string, there: ReadonlyArray<{ name: string; url?: string }>, paired: readonly string[], w: ConnectWords = en): { connect?: { body: { connections: unknown[] }; lines: string[] }; cards?: DoorTool[]; words: { title: string; intro: string; other: string; rule?: string } } | undefined {
  const tools = doorToolsFor(paired);
  const missing = tools.filter((t) => !there.some((c) => c.name === doorToolName(t, taf.id) && c.url === url));
  // With door_answer, the rule its Card sets: answers to the paired addresses go within its count, any other send asks.
  // `{count}` stays a slot: the app fills it from door_answer's Card as it signs it, so the owner's own count is what it says.
  const words = { title: w.ds_title(taf.name), intro: w.ds_intro(taf.name), other: w.ds_other,
    ...(tools.includes("door_answer") ? { rule: w.ds_cards_rule(DOOR_RULE_COUNT) } : {}) };
  if (!missing.length) return { cards: tools, words };
  const line = (t: DoorTool) => (t === "door_answer" ? w.ds_door_answer : w.ds_door_send);
  return {
    words,
    connect: {
      body: { connections: missing.map((t) => ({
        name: doorToolName(t, taf.id), url, tool: t, mode: "verify", audience: url, control: true, idempotency_argument: DOOR_OP, resource_argument: "to",
      })) },
      lines: missing.map(line),
    },
  };
}
