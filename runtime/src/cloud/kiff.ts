/**
 * Who is calling, as KIFF says. tafs cloud keeps no accounts of its own: the
 * phone sends its KIFF session, and KIFF answers who that is and what they
 * may do on which account.
 */
import { cardRulesOf, type CardRule, heldTools, type HeldTool, keptByKIFF, type RuleMark } from "./agreed-rules.js";
import { WRITES_FOR_MAX_BYTES, neverAName, readsAsAddress } from "../jobs.js";

export interface KIFFIdentity {
  tenantID: string;
  subject: string;
  /** True for an API key, false for a person's session. */
  apiKey: boolean;
  /** The agent an agent key is bound to; empty for sessions. */
  agentID: string;
  capabilities: string[];
  /** The person's sign-in email, when KIFF gives it (sessions only). */
  email?: string;
  /** The account's time zone (IANA), when KIFF gives it: the zone every time tafs cloud writes out is in. */
  timeZone?: string;
  /**
   * A company account's name, as somebody gave it (account_name, account_kind "company"): who a taf's
   * messages come from when the owner names no one else (kiff/tafs#476, gaps 16 and 18). Never a personal
   * account's, whose name can be an email.
   */
  companyName?: string;
  /** The currencies in which KIFF lets a purchase on this account go by itself, inside its Card; absent: in none, each asks. */
  cardPays?: string[];
  /**
   * The name the account's tafs write on behalf of, as its owner or an admin set it in KIFF (`shown_name`): on Solo,
   * often the person's own or a trading name. Absent when none is set, or when what KIFF sent isn't a plain one-line
   * name (shownNameOf).
   */
  shownName?: string;
  /** The account's kind, as KIFF gives it: a company's, shared by its people, or one person's own. */
  accountKind?: "company" | "personal";
  /**
   * KIFF's answer has no kind: the account's owner hasn't chosen it yet (kiff/cloud `AccountKindFor`, "" until the
   * dashboard asks). A lasting state, not a read that failed; only app.kiff.dev sets it.
   */
  accountKindUnset?: boolean;
  /** A device's session (KIFF's `device_session`): a phone's or a computer's, bound to its key. */
  deviceSession?: boolean;
  /** How that device's session approves, as KIFF shows it (`approval_mode`): view, key, passkey or device_key. */
  approvalMode?: string;
  /** The device the session signed in from, from KIFF's session record (`device_id`), never from the request. */
  deviceID?: string;
  /** That device's platform as KIFF stored it at pairing (`device_platform`): "chrome" for the browser extension. */
  devicePlatform?: string;
  /** The session's own record id, as KIFF gives it to that session alone (`session_id`): never its token or a hash of it. */
  sessionID?: string;
  /** The key is a new taf's, made and signed, that its person hasn't started yet (KIFF's `waits_for_start`). */
  waitsForStart?: boolean;
  /**
   * A voice call's own session (KIFF's `session_purpose` "voice"): short-lived and view-only, minted for one taf and
   * its agent when the call starts. tafs cloud lets it reach only that call's routes (voice.ts, voiceGate).
   */
  voice?: { taf: string; agent: string };
}

export class KIFFError extends Error {
  /** `code`: KIFF's own error code, kept on a 403 so the app can say why (docs/api.md, Errors). */
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

/**
 * KIFF's refusal of the person's session, as tafs cloud answers it, or undefined when KIFF didn't refuse it. Only a 401 (the
 * session isn't valid any more) becomes tafs cloud's 401, which every app answers by signing out. A 403 (KIFF knows the
 * session and forbids this) passes through as 403, with KIFF's code and message when it sent them: the person stays signed
 * in. Any other answer is left to the caller.
 */
export async function sessionRefusal(res: Response): Promise<KIFFError | undefined> {
  if (res.status === 401) return new KIFFError(401, "KIFF did not accept this sign-in");
  if (res.status !== 403) return undefined;
  const body = (await res.clone().json().catch(() => ({}))) as { error?: unknown; message?: unknown };
  const code = typeof body.error === "string" && body.error ? body.error : "forbidden";
  const message = typeof body.message === "string" && body.message ? body.message : "KIFF doesn't allow this for this session";
  return new KIFFError(403, message, code);
}

export type Fetch = typeof fetch;

/**
 * An address of this stack's own, from its setting, else production's. The test stack names its own KIFF in KIFF_API_URL
 * and KIFF_GATEWAY_URL (infra/aws.sh with TAFS_STACK=test, which refuses a kiff.dev host there), so nothing it does reaches
 * production's KIFF; production sets neither.
 */
export function stackURL(url: string | undefined, production: string): string {
  return (url ?? "").trim().replace(/\/+$/, "") || production;
}

/** KIFF's API: every call to KIFF from tafs cloud goes here, by default. */
export const KIFF_API = stackURL(process.env.KIFF_API_URL, "https://api.kiff.dev");
/** KIFF's gateway API, where the account's tool connections are (tafdef's KIFF_GATEWAY is its MCP endpoint). */
export const KIFF_GATEWAY_API = stackURL(process.env.KIFF_GATEWAY_URL, "https://mcp.kiff.dev");

export async function whoIs(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFIdentity> {
  if (!token) throw new KIFFError(401, "sign in with KIFF");
  const res = await doFetch(`${base}/v1/me`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  if (!res.ok) throw new KIFFError(502, `KIFF answered ${res.status}`);
  const me = (await res.json()) as {
    tenant_id?: string;
    subject?: string;
    api_key?: boolean;
    agent_id?: string;
    waits_for_start?: boolean;
    capabilities?: string[];
    email?: string;
    time_zone?: string;
    account_name?: string;
    shown_name?: string;
    account_kind?: string;
    device_session?: boolean;
    approval_mode?: string;
    device_id?: string;
    device_platform?: string;
    session_id?: string;
    session_purpose?: string;
    session_taf?: string;
    session_agent?: string;
    purchases?: { card_pays?: unknown };
  };
  if (!me.tenant_id) throw new KIFFError(502, "KIFF did not say which account this is");
  // A session for a purpose tafs cloud doesn't know reaches nothing; a voice session names its taf and agent.
  const purpose = typeof me.session_purpose === "string" ? me.session_purpose : "";
  if (purpose && (purpose !== "voice" || typeof me.session_taf !== "string" || !me.session_taf || typeof me.session_agent !== "string" || !me.session_agent)) {
    throw new KIFFError(403, "this session can't be used here", "session_scope");
  }
  return {
    tenantID: me.tenant_id,
    subject: me.subject ?? "",
    apiKey: me.api_key === true,
    agentID: me.agent_id ?? "",
    capabilities: me.capabilities ?? [],
    ...(me.waits_for_start === true ? { waitsForStart: true } : {}),
    ...(typeof me.email === "string" && me.email ? { email: me.email } : {}),
    ...(typeof me.time_zone === "string" && me.time_zone ? { timeZone: me.time_zone } : {}),
    ...(companyNameOf(me.account_kind, me.account_name) ? { companyName: companyNameOf(me.account_kind, me.account_name) } : {}),
    ...(shownNameOf(me.shown_name) ? { shownName: shownNameOf(me.shown_name) } : {}),
    ...(me.account_kind === "company" || me.account_kind === "personal" ? { accountKind: me.account_kind } : {}),
    ...(me.account_kind === undefined || me.account_kind === null || me.account_kind === "" ? { accountKindUnset: true } : {}),
    ...(me.device_session === true ? { deviceSession: true } : {}),
    ...(typeof me.approval_mode === "string" && me.approval_mode ? { approvalMode: me.approval_mode } : {}),
    ...(typeof me.device_id === "string" && me.device_id ? { deviceID: me.device_id } : {}),
    ...(typeof me.device_platform === "string" && me.device_platform ? { devicePlatform: me.device_platform } : {}),
    ...(typeof me.session_id === "string" && SESSION_ID.test(me.session_id) ? { sessionID: me.session_id } : {}),
    ...(cardPaysOf(me.purchases) ? { cardPays: cardPaysOf(me.purchases) } : {}),
    ...(purpose === "voice" ? { voice: { taf: me.session_taf!, agent: me.session_agent! } } : {}),
  };
}

/** A session record's id as KIFF names it: one token of letters, digits, _ and -, at most 128. */
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The currencies KIFF says a purchase may go by itself in, or undefined when it names none, or anything but currencies. */
function cardPaysOf(purchases: unknown): string[] | undefined {
  const said = (purchases as { card_pays?: unknown } | null | undefined)?.card_pays;
  return Array.isArray(said) && said.length > 0 && said.every((c) => typeof c === "string" && /^[A-Z]{3}$/.test(c)) ? said as string[] : undefined;
}

/**
 * A company account's name, one line of at most 100 characters, or undefined: never a personal account's, nor what reads
 * as an address. It's KIFF's `account_name`, the name somebody gave the account, absent when nobody did. What KIFF shows on
 * a screen (`tenant_display_name`) can be its reader's own address or a label, so it's never a sender.
 */
export function companyNameOf(kind: unknown, name: unknown): string | undefined {
  if (kind !== "company" || typeof name !== "string") return;
  const one = name.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return one && [...one].length <= 100 && Buffer.byteLength(one) <= 272 && !neverAName(one) ? one : undefined;
}

/**
 * The account's shown name as KIFF sent it, checked again as KIFF checks it (kiff/cloud `ParseShownName`): one line of
 * 1 to 80 characters that fit the AI line (WRITES_FOR_MAX_BYTES), nothing a reader can't see (a control, a line or paragraph separator, a format character or any
 * other default-ignorable one, by Unicode's own property, other than the two joiners and the variation selectors), and at least one letter, number, symbol or
 * punctuation that isn't the Braille blank, and never an address. Anything else is no name: it's quoted to people outside the account.
 */
export function shownNameOf(v: unknown): string | undefined {
  if (typeof v !== "string") return;
  const name = v.trim();
  const n = [...name].length;
  // KIFF caps it at 80 characters; past what the AI line takes in bytes (four-byte characters), it would name no one.
  if (n < 1 || n > 80 || Buffer.byteLength(name) > WRITES_FOR_MAX_BYTES) return;
  if (/[\p{Cc}\u2028\u2029]|(?![\u200C\u200D])\p{Cf}|(?![\u200C\u200D\u180B-\u180D\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}])\p{Default_Ignorable_Code_Point}/u.test(name)) return;
  if (!/(?!\u2800)[\p{L}\p{N}\p{S}\p{P}]/u.test(name) || readsAsAddress(name)) return;
  return name;
}

/**
 * A KIFF draft's status, read with the owner's own session (kiff/tafs#107);
 * undefined when KIFF has no such draft on the account. A draft still
 * unconfirmed past its expiry reads "expired": KIFF keeps it as `draft`,
 * and refuses to confirm it.
 */
export async function draftStatus(token: string, draftID: string, doFetch: Fetch = fetch, base = KIFF_API, now: Date = new Date()): Promise<string | undefined> {
  return (await draftInfo(token, draftID, doFetch, base, now))?.status;
}

/** A KIFF draft as tafs cloud checks it: its status (as draftStatus reads it) and its agent. */
/**
 * The account's Card drafts still waiting for confirmation (KIFF's GET /v1/me/agent-drafts), each with its agent and
 * Cards: a re-point Coach drafted and the owner hasn't confirmed yet is one. Throws when KIFF can't say (a person who
 * may not confirm them is refused the list).
 */
export async function waitingDrafts(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Array<{ agent: string; cards: unknown[] }>> {
  const res = await doFetch(`${base}/v1/me/agent-drafts`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  if (!res.ok) throw new KIFFError(502, `KIFF answered ${res.status} for the waiting drafts`);
  const d = (await res.json()) as { drafts?: unknown };
  if (!Array.isArray(d.drafts)) throw new KIFFError(502, "KIFF's waiting drafts could not be read");
  return d.drafts.flatMap((x) => {
    const v = x as { agent_id?: unknown; status?: unknown; cards?: unknown };
    if (v.status !== undefined && v.status !== "draft") return [];
    return [{ agent: typeof v.agent_id === "string" ? v.agent_id : "", cards: Array.isArray(v.cards) ? v.cards : [] }];
  });
}

/**
 * An app one approval connects, as planque states it (`job_connection` on a grant), as KIFF took it and as the draft names
 * it: the same values in all three. `digest` is over the grant's request alone, whatever language its words are in; `account`
 * is "" when the app names nobody, and `profile` when its tools come with none.
 */
export interface JobConnect { grant: string; digest: string; app: string; account: string; profile: string; tools: string[] }

/** One of the lines KIFF has the person read before they sign, as the apps draw it: its kind, and its words. */
export interface DrawnLine { category: string; words: string }

/** KIFF's lines of a draft, held to the shape KIFF writes: none when any isn't it, so nothing takes part of them for all. */
function drawnLines(raw: unknown): DrawnLine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.map((l) => (l && typeof l === "object" ? l : {}) as { category?: unknown; words?: unknown });
  return out.every((l): l is DrawnLine => typeof l.category === "string" && typeof l.words === "string" && l.words.trim() !== "") ? out : undefined;
}

/**
 * KIFF's words for each of its Cards' terms, by the Card's id, held to the shape KIFF writes: none when any isn't it, so nothing
 * takes part of them for all. A Card that isn't in it is one KIFF couldn't put into words.
 */
function termsOf(raw: unknown): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const words = (v: unknown): v is string[] => Array.isArray(v) && v.every((w) => typeof w === "string" && w.trim() !== "");
  return Object.values(raw).every(words) ? raw as Record<string, string[]> : undefined;
}

/** One way a draft's Cards let the taf do more than the Card in force, as KIFF compares them: which Card, what kind of term, and its words. */
export interface WiderLine { card: string; kind: string; words: string }

/** KIFF's comparison of a draft's Cards with those in force, held to the shape KIFF writes: none when any line isn't it. */
function widensOf(raw: unknown): WiderLine[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out = raw.map((l) => (l && typeof l === "object" ? l : {}) as Partial<WiderLine>);
  return out.every((l) => typeof l.kind === "string" && typeof l.words === "string" && l.words.trim() !== "")
    ? out.map((l) => ({ card: typeof l.card === "string" ? l.card : "", kind: l.kind!, words: l.words! })) : undefined;
}

/** A draft as tafs cloud reads it from KIFF (draftInfo). */
export interface DraftRead {
  /** KIFF has its chat's language, said once, and takes none again: KIFF's own lines on its card are in it. */
  chatLangKept?: true;
  status: string;
  agent: string;
  version?: string;
  cards?: unknown[];
  /** Each way its Cards let the taf do more than those in force, as KIFF compares them while it waits for its yes. */
  widens?: WiderLine[];
  /** The lines the apps draw of it (KIFF's `category_lines`), in the place of the Cards' own. */
  lines?: DrawnLine[];
  /** Which of those lines each Card's person must have read, by the Card's id (KIFF's `terms`): the words, as drawn. */
  terms?: Record<string, string[]>;
  confirmKey?: "window" | "critical";
  label?: string;
  /**
   * The apps the draft's one approval connects (KIFF's `connections`), on a draft that names any. `worded` says KIFF shows
   * the person a line for each one: a connection nobody could read is never signed. Connections tafs cloud can't read are
   * none, unworded, so nothing takes the draft for one without any.
   */
  job?: { connects: JobConnect[]; worded: boolean };
  /**
   * On a draft whose Cards KIFF wrote from the rules a person agreed (agreed-rules.ts): the digest of the rules it was
   * given, what it still lacks from the person's own session (`missing`), and what its Cards hold. No `holds` when KIFF
   * couldn't say it, or said it in a shape this doesn't know: then no yes is taken on it.
   */
  made?: { digest: string; rules: CardRule[]; missing: string[]; holds?: HeldTool[]; /** What a change left as its owner signed it (keptByKIFF): not there where it couldn't be read. */ stays?: RuleMark[] };
  /** The Cards in force that its yes ends, by id. */
  retires?: string[];
  /** Once KIFF confirmed it: who gave its yes, when, and the Cards that yes put in force, by id. */
  confirmedBy?: string;
  confirmedAt?: string;
  cardIDs?: string[];
}

/** A draft's rules as KIFF serves them (DraftRead.made): none on a draft of Cards. */
function madeOf(d: { rules?: unknown; rules_digest?: unknown; missing?: unknown; holds?: unknown; stays?: unknown }): Pick<DraftRead, "made"> {
  if (d.rules === undefined || d.rules === null) return {};
  const holds = heldTools(d.holds), rules = cardRulesOf({ type: "notice", rules: d.rules }) ?? [], stays = keptByKIFF(rules, d.stays);
  return { made: { digest: typeof d.rules_digest === "string" ? d.rules_digest : "", rules,
    missing: Array.isArray(d.missing) ? d.missing.map(String) : [], ...(holds ? { holds } : {}), ...(stays ? { stays } : {}) } };
}

/** At most this many connections on one draft, as KIFF takes them. */
const JOB_CONNECTS_MAX = 10;

/** A draft's connections as KIFF serves them, held to the shape KIFF writes; undefined when one isn't it. */
function jobConnects(raw: unknown): JobConnect[] | undefined {
  if (!Array.isArray(raw) || raw.length > JOB_CONNECTS_MAX) return undefined;
  const out: JobConnect[] = [];
  for (const x of raw) {
    const c = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const tools = Array.isArray(c.tools) ? c.tools : [];
    if (typeof c.grant !== "string" || !/^grt_[A-Za-z0-9_-]{1,64}$/.test(c.grant) || out.some((o) => o.grant === c.grant)) return undefined;
    if (typeof c.digest !== "string" || !/^[0-9a-f]{64}$/.test(c.digest)) return undefined;
    if (typeof c.app !== "string" || !c.app.trim() || typeof c.account !== "string" || typeof c.profile !== "string") return undefined;
    if (!tools.length || !tools.every((t): t is string => typeof t === "string" && t.trim() !== "")) return undefined;
    out.push({ grant: c.grant, digest: c.digest, app: c.app, account: c.account, profile: c.profile, tools });
  }
  return out;
}

/** A draft's job (DraftRead.job): none when KIFF names no connections, as every draft before them. */
function jobOf(connections: unknown, lines: unknown): Pick<DraftRead, "job"> {
  if (connections === undefined || connections === null || (Array.isArray(connections) && !connections.length)) return {};
  const connects = jobConnects(connections);
  if (!connects) return { job: { connects: [], worded: false } };
  // KIFF writes one line for each connection, or none at all (its category_lines): fewer than the connections is unread.
  const said = (Array.isArray(lines) ? lines : []).filter((l) => {
    // In the group it's in: an app that doesn't know a line's group draws none of the lines.
    const line = (l && typeof l === "object" ? l : {}) as { group?: unknown; category?: unknown; words?: unknown };
    return line.group === "goes_ahead" && line.category === "connection" && typeof line.words === "string" && line.words.trim() !== "";
  });
  return { job: { connects, worded: said.length === connects.length } };
}

/** A KIFF draft as tafs cloud checks it. */
export async function draftInfo(token: string, draftID: string, doFetch: Fetch = fetch, base = KIFF_API, now: Date = new Date()): Promise<DraftRead | undefined> {
  const res = await doFetch(`${base}/v1/me/agent-drafts/${encodeURIComponent(draftID)}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  if (res.status === 404) return undefined;
  if (!res.ok) throw new KIFFError(502, `KIFF answered ${res.status} for the draft`);
  return draftAs((await res.json()) as KIFFDraft, now);
}

/** What KIFF serves of a draft, as far as it's read here. */
interface KIFFDraft { chat_lang_kept?: unknown; status?: string; expires_at?: string; agent_id?: string; version?: string; cards?: unknown; confirm_key?: unknown; label?: unknown; connections?: unknown; category_lines?: unknown; terms?: unknown; rules?: unknown; rules_digest?: unknown; missing?: unknown; holds?: unknown; actions?: unknown; retires?: unknown; widens?: unknown; confirmed_by?: unknown; confirmed_at?: unknown; card_ids?: unknown }

function draftAs(d: KIFFDraft, now: Date): DraftRead {
  const expired = d.status === "draft" && d.expires_at && new Date(d.expires_at).getTime() <= now.getTime();
  return { status: expired ? "expired" : d.status ?? "", agent: d.agent_id ?? "", ...(typeof d.version === "string" && d.version ? { version: d.version } : {}),
    // Its Cards as KIFF shows them (each with its actions, limits and what happens past them), for a check before signing.
    // KIFF shows a draft with no Card as null: that's a draft with none, not a read without them.
    ...(Array.isArray(d.cards) ? { cards: d.cards } : d.cards === null ? { cards: [] } : {}),
    ...(drawnLines(d.category_lines) ? { lines: drawnLines(d.category_lines) } : {}),
    ...(termsOf(d.terms) ? { terms: termsOf(d.terms) } : {}),
    // Which key confirms it, as KIFF decides (kiff/tafs#494): "window" when the draft widens nothing a Card in
    // force allows, so a tap inside an approval window does; "critical" when it needs the fingerprint.
    ...(d.confirm_key === "window" || d.confirm_key === "critical" ? { confirmKey: d.confirm_key } : {}),
    // The name it was submitted with, such as the taf's being set up: what the phone's signing prompt names.
    ...(typeof d.label === "string" && d.label.trim() ? { label: d.label.trim() } : {}),
    // The apps its one approval connects, and whether KIFF's lines say each of them.
    ...jobOf(d.connections, d.category_lines),
    // The rules its Cards were written from, and what they hold.
    ...madeOf(d),
    ...(Array.isArray(d.retires) ? { retires: d.retires.flatMap((c) => { const id = (c as { id?: unknown } | null)?.id; return typeof id === "string" ? [id] : []; }) } : {}),
    // Its chat's language was said already, and KIFF takes it no more (kiff/cloud's completeDraft).
    ...(d.chat_lang_kept === true ? { chatLangKept: true as const } : {}),
    ...(typeof d.confirmed_by === "string" && d.confirmed_by ? { confirmedBy: d.confirmed_by } : {}),
    ...(typeof d.confirmed_at === "string" && d.confirmed_at ? { confirmedAt: d.confirmed_at } : {}),
    ...(Array.isArray(d.card_ids) ? { cardIDs: d.card_ids.filter((c): c is string => typeof c === "string") } : {}),
    ...(widensOf(d.widens) ? { widens: widensOf(d.widens) } : {}) };
}

/**
 * Says of a draft of rules what only its person's own session can (KIFF's POST …/complete): what of them wasn't their idea,
 * where what it buys is delivered, and the language of its chat, which KIFF's own lines are then in for that person. KIFF answers the draft at a new version, and only that one can be confirmed. It
 * confirms nothing. `unheld`: marks KIFF refused, since none of the draft's Cards holds what they mark (a figure past which
 * a call asks, on a tool whose every call asks). `moved`: the draft isn't at that version any more, since another device said
 * it first, say. `refused`: KIFF doesn't take what was said, whoever says it again. `notTheirs`: this session may not confirm
 * a draft, so it may finish none: that takes managing Cards and keys both. `nothing`: what the draft changes stands already.
 * Undefined when KIFF can't say it now.
 */
export async function completeDraft(token: string, draftID: string, version: string, suggested: readonly RuleMark[], deliverTo: unknown, doFetch: Fetch = fetch, base = KIFF_API, now: Date = new Date(), chatLang?: string): Promise<{ draft: DraftRead } | { unheld: RuleMark[] } | { moved: true } | { refused: string } | { notTheirs: true } | { nothing: true } | undefined> {
  const res = await doFetch(`${base}/v1/me/agent-drafts/${encodeURIComponent(draftID)}/complete`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ version, suggested, ...(deliverTo ? { deliver_to: deliverTo } : {}), ...(chatLang ? { chat_lang: chatLang } : {}) }),
  });
  if (res.status !== 403) { const refused = await sessionRefusal(res); if (refused) throw refused; }
  const out = (await res.json().catch(() => ({}))) as KIFFDraft & { error?: string; unheld?: unknown };
  if (res.ok) return { draft: draftAs(out, now) };
  if (res.status === 422 && out.error === "suggested_not_held" && Array.isArray(out.unheld)) return { unheld: out.unheld as RuleMark[] };
  if (res.status === 403) return { notTheirs: true };
  if (res.status === 409 && out.error === "nothing_to_sign") return { nothing: true };
  if (res.status === 409 || res.status === 404) return { moved: true };
  return res.status === 400 ? { refused: typeof out.error === "string" && out.error ? out.error : `KIFF answered ${res.status}` } : undefined;
}

/** Whether a draft's Cards are issued: confirmed, or claimed, which is later still with the same Cards. */
export function issued(status: string | undefined): boolean {
  return status === "confirmed" || status === "claimed";
}

/** Whether a draft will never be confirmed: discarded, failed, expired, not there, or `replaced`, as KIFF once wrote of some. */
export function dropped(status: string | undefined): boolean {
  return status === undefined || status === "discarded" || status === "failed" || status === "expired" || status === "replaced";
}

/**
 * Claims a confirmed draft's agent key: the draft's claim
 * secret, shown once to whoever submitted it, buys the key once. The key comes
 * straight here and goes into Secrets Manager, where kiff/agents reads it for the
 * taf's runs; the phone never holds it.
 */
export async function claimDraft(draftID: string, claimSecret: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<{ agentID: string; key: string }> {
  if (!/^drf_[A-Za-z0-9]+$/.test(draftID)) throw new KIFFError(400, "that is not a KIFF draft id");
  if (!claimSecret) throw new KIFFError(400, "the draft's claim secret is missing");
  const res = await doFetch(`${base}/v1/agent-drafts/${draftID}/claim`, {
    method: "POST",
    headers: { authorization: `Bearer ${claimSecret}`, accept: "application/json" },
  });
  const body = (await res.json().catch(() => ({}))) as { agent_id?: string; plaintext?: string; error?: string };
  if (!res.ok) throw new KIFFError(res.status, body.error ?? `KIFF answered ${res.status}`);
  if (!body.plaintext || !body.agent_id) throw new KIFFError(502, "KIFF claimed the draft but sent no key");
  return { agentID: body.agent_id, key: body.plaintext };
}

/** Asks KIFF with the owner's session; a refused or failed answer throws. */
export async function ask<T>(token: string, method: string, path: string, body: unknown, doFetch: Fetch, base: string): Promise<T> {
  const res = await doFetch(`${base}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new KIFFError(res.status === 404 || res.status === 409 ? res.status : 502, out.error ?? `KIFF answered ${res.status}`);
  return out;
}

/**
 * The person starts a taf that waits for it, with their own session: KIFF takes it from no key. Started already is no
 * failure: KIFF answers it as the first. One KIFF knows no Start for (404) is refused, so nothing here reads as started.
 */
export async function startAgent(token: string, agent: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<void> {
  await ask(token, "POST", `/v1/me/agents/${encodeURIComponent(agent)}/start`, {}, doFetch, base);
}

/** Tells KIFF the name its person gave this agent: KIFF heads the card of every later change by it. It grants nothing. */
export async function nameAgent(token: string, agent: string, name: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<void> {
  await ask(token, "PUT", `/v1/me/agents/${encodeURIComponent(agent)}/name`, { name }, doFetch, base);
}

/** KIFF keeps no revision of a held Card: not a passing failure, so a retry won't help (said as the Card not prepared). */
export class NoRevision extends KIFFError {
  constructor(readonly card: string) {
    super(502, `KIFF keeps no revision of Card ${card}`);
  }
}

/**
 * The revision each of these Cards is at now, from its statement (kiff/tafs#107):
 * what a version runs under, recorded when it goes live.
 */
export async function cardRevisions(token: string, ids: string[], doFetch: Fetch = fetch, base = KIFF_API): Promise<Array<{ id: string; revision: number }>> {
  return Promise.all(ids.map(async (id) => {
    const s = await ask<{ revisions?: Array<{ revision: number }> }>(token, "GET", `/v1/me/mandates/${encodeURIComponent(id)}/statement`, undefined, doFetch, base);
    const revision = Math.max(0, ...(s.revisions ?? []).map((r) => r.revision));
    if (!revision) throw new NoRevision(id);
    return { id, revision };
  }));
}

/**
 * A draft that brings back these Cards' terms at these revisions, for going back
 * to the version that ran under them. It only waits: the owner
 * confirms it with the phone's signature.
 */
export async function restoreDraft(token: string, agent: string, revisions: Array<{ id: string; revision: number }>, label: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string> {
  return (await ask<{ id: string }>(token, "POST", "/v1/me/agent-drafts/restore", { agent_id: agent, label, revisions }, doFetch, base)).id;
}

/** A revision draft submitted again, for one that expired or went stale. It only waits. */
export async function redraft(token: string, draftID: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string> {
  return (await ask<{ id: string }>(token, "POST", `/v1/me/agent-drafts/${encodeURIComponent(draftID)}/redraft`, {}, doFetch, base)).id;
}

/** What KIFF counted of a trial's calls (kiff/tafs#173): kept once the trial ends. */
export interface TrialCounts {
  calls: number;
  held: number;
  refused: number;
}

/** A trial as KIFF keeps it: still trying, or ended, with its calls' counts. */
export interface KIFFTrial extends TrialCounts {
  status: "trying" | "ended";
  endedBy?: string;
}

function trialFrom(t: { status?: string; ended_by?: string; calls?: number; held?: number; refused?: number }): KIFFTrial {
  return { status: t.status === "trying" ? "trying" : "ended", ...(t.ended_by ? { endedBy: t.ended_by } : {}),
    calls: t.calls ?? 0, held: t.held ?? 0, refused: t.refused ?? 0 };
}

/** The trial of a draft (kiff/tafs#173), read with the owner's session; undefined when it was never tried. */
export async function trialOf(token: string, draftID: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFTrial | undefined> {
  try {
    return trialFrom(await ask(token, "GET", `/v1/me/agent-drafts/${encodeURIComponent(draftID)}/trial`, undefined, doFetch, base));
  } catch (err) {
    if (err instanceof KIFFError && err.status === 404) return undefined;
    throw err;
  }
}

/**
 * Withdraws the draft a person said no to, so no card of it can be approved any more, on any device. Only one that still
 * waits is withdrawn: one approved meanwhile is left as it is (`approved`), since a no undoes nobody's yes, and one being
 * tried or confirmed is `moving`, where nothing is done. One dropped before is `gone`.
 * `grants` are the connections the withdrawn draft asked for, whose requests the same no ends.
 */
export async function withdrawDraft(token: string, draftID: string, doFetch: Fetch = fetch, base = KIFF_API, now: Date = new Date()): Promise<{ out: "withdrawn"; grants: string[] } | { out: "approved" | "moving" | "gone" }> {
  for (let again = false; ; again = true) {
    const d = await draftInfo(token, draftID, doFetch, base, now);
    if (issued(d?.status)) return { out: "approved" };
    // An expired draft can't be confirmed as it stands, but it can be submitted again (redraft): it's withdrawn too.
    if (!d || (dropped(d.status) && d.status !== "expired")) return { out: "gone" };
    if (again || (d.status !== "draft" && d.status !== "expired")) return { out: "moving" };
    try {
      await ask(token, "DELETE", `/v1/me/agent-drafts/${encodeURIComponent(draftID)}`, undefined, doFetch, base);
      return { out: "withdrawn", grants: d.job?.connects.map((c) => c.grant) ?? [] };
    } catch (err) {
      // It moved between the read and this: it's read once more, and said as it is then.
      if (!(err instanceof KIFFError && (err.status === 404 || err.status === 409))) throw err;
    }
  }
}

/**
 * Go back (kiff/tafs#173): KIFF revokes the draft's trial Cards, refusing
 * its later and held calls, and answers its final counts. A trial that had
 * ended already is read instead, so asking again answers the same.
 */
export async function endTrialIn(token: string, draftID: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<TrialCounts> {
  const path = `/v1/me/agent-drafts/${encodeURIComponent(draftID)}/trial`;
  // The phone ends it first, signed, as KIFF asks of a phone's session (kiff/tafs#247):
  // then it's read here, ended, with its counts.
  const read = await trialOf(token, draftID, doFetch, base);
  if (read?.status === "ended") return read;
  try {
    return trialFrom(await ask(token, "DELETE", path, undefined, doFetch, base));
  } catch (err) {
    if (!(err instanceof KIFFError && (err.status === 404 || err.status === 409))) throw err;
  }
  const t = await trialOf(token, draftID, doFetch, base);
  if (!t || t.status !== "ended") throw new KIFFError(409, "KIFF didn't end this trial");
  return t;
}

/**
 * A halt as KIFF reports it: `halted` only once its gateway (`kiff_ack`)
 * and planque (`planque_ack`) both hold it, `halting` until then. While halted, KIFF refuses the
 * agent's calls, held ones and permits issued before the halt too.
 */
export interface KIFFHalt {
  state: "running" | "halting" | "halted";
  halted_at?: string;
  kiff_ack: boolean;
  planque_ack: boolean;
  /** Whether KIFF holds the agent's own halt, and the account's, apart. */
  own: boolean;
  account: boolean;
  /** When each was last lifted by a signature KIFF took; none where it never was. "Running" with neither isn't "resumed". */
  own_resumed_at?: string;
  account_resumed_at?: string;
}

/** KIFF's halt route for one agent, or with none for the whole account. */
function haltPath(agent?: string): string {
  return agent ? `/v1/agents/${encodeURIComponent(agent)}/halt` : "/v1/halt";
}

/** Halts the agent in KIFF, or the whole account: the owner's session, no signature, since it only takes authority away. */
export async function haltInKIFF(token: string, agent: string | undefined, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFHalt> {
  return halt(await ask<Partial<KIFFHalt>>(token, "POST", haltPath(agent), {}, doFetch, base));
}

/**
 * The agent's halt in KIFF, or the account's. Resuming isn't here: KIFF takes it only signed by
 * the phone, with Face ID, so the app sends it to KIFF itself.
 */
export async function haltedInKIFF(token: string, agent: string | undefined, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFHalt> {
  return halt(await ask<Partial<KIFFHalt>>(token, "GET", haltPath(agent), undefined, doFetch, base));
}

/**
 * The halt that KIFF's signed step is about, read with the step itself (`GET /v1/resume-steps/{tenant}`, ./haltstep.ts). It
 * answers as the halt's own GET does; anything but that throws, and then nothing is done.
 */
export async function haltByStep(step: string, tenant: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFHalt> {
  return halt(await ask<Partial<KIFFHalt>>(step, "GET", `/v1/resume-steps/${encodeURIComponent(tenant)}`, undefined, doFetch, base));
}

/** An approved draft as KIFF says it to its own step's holder: what was approved by its version, never its words. */
export interface ApprovedDraft { status: string; agent: string; version: string; by: string; at?: string }

/**
 * The draft that KIFF's signed step is about, read with the step itself (`GET /v1/approved-steps/{tenant}`, ./approvedstep.ts).
 * Undefined where KIFF has no such draft. Anything else that isn't the draft throws, and then nothing is done.
 */
export async function approvedByStep(step: string, tenant: string, draft: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<ApprovedDraft | undefined> {
  let d: Record<string, unknown>;
  try { d = await ask<Record<string, unknown>>(step, "GET", `/v1/approved-steps/${encodeURIComponent(tenant)}`, undefined, doFetch, base); } catch (err) {
    if (err instanceof KIFFError && err.status === 404) return undefined;
    throw err;
  }
  const s = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : "");
  if (d.id !== draft || !s("status") || !s("agent_id")) throw new KIFFError(502, "KIFF's answer on the approved draft isn't readable");
  return { status: s("status"), agent: s("agent_id"), version: s("version"), by: s("confirmed_by"), ...(s("confirmed_at") ? { at: s("confirmed_at") } : {}) };
}

/**
 * Gives back a yes that made nothing (`DELETE /v1/approved-steps/{tenant}`, with the step that told of it, as the read takes it):
 * KIFF spends the draft and ends the Cards it issued, `204` however often it's sent. `409` where the draft stands (its agent
 * has a key, or it changes Cards in force): nothing moves, and that's an answer too. Anything else throws, and the yes is left
 * owed, so KIFF tells it again with a fresh step: a step is sent only until it's taken, and none is signed after that.
 */
export async function giveBackByStep(step: string, tenant: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<"given_back" | "stands"> {
  const res = await doFetch(`${base}/v1/approved-steps/${encodeURIComponent(tenant)}`, { method: "DELETE", headers: { authorization: `Bearer ${step}`, accept: "application/json" } });
  if (res.status === 204) return "given_back";
  if (res.status === 409) return "stands";
  throw new KIFFError(502, `KIFF answered ${res.status} to the give-back`);
}

/** KIFF's answer to a payment's report: when it was first reported, the taf's agent, and the halt it set. */
export interface KIFFReport { trace_id: string; agent: string; reported_at: string; halt: KIFFHalt }

/**
 * Reports a payment the person didn't expect (`POST /v1/receipts/{trace_id}/report`): KIFF marks its receipt reported, keeps
 * it, and halts the call's taf. Again, the same answer and the first `reported_at`. `409` when it isn't a payment, or KIFF
 * can't tell which taf made it.
 */
export async function reportInKIFF(token: string, trace: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFReport> {
  const r = await ask<Partial<Omit<KIFFReport, "halt">> & { halt?: Partial<KIFFHalt> }>(token, "POST", `/v1/receipts/${encodeURIComponent(trace)}/report`, undefined, doFetch, base);
  if (typeof r.reported_at !== "string" || typeof r.agent !== "string") throw new KIFFError(502, "KIFF's answer to the report isn't readable");
  return { trace_id: trace, agent: r.agent, reported_at: r.reported_at, halt: halt(r.halt ?? {}) };
}

/** A halt as read, its acknowledgements false unless KIFF said true. */
function halt(h: Partial<KIFFHalt>): KIFFHalt {
  const state = h.state === "halted" || h.state === "halting" ? h.state : "running";
  return { state, ...(h.halted_at ? { halted_at: h.halted_at } : {}), kiff_ack: h.kiff_ack === true, planque_ack: h.planque_ack === true,
    own: h.own === true, account: h.account === true,
    ...(typeof h.own_resumed_at === "string" ? { own_resumed_at: h.own_resumed_at } : {}),
    ...(typeof h.account_resumed_at === "string" ? { account_resumed_at: h.account_resumed_at } : {}) };
}

/**
 * The person's run grant for an agent (POST /v1/me/run-grants): KIFF's signed word
 * that they may use it, which their run carries so each of its calls, and any hold it
 * opens, is theirs. `no_access` when KIFF says they may not use it; undefined when
 * KIFF gave none for another reason (not yet able to, or down), and the run goes as
 * before: kiff/agents refuses it once it requires grants.
 */
export async function runGrant(token: string, agent: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string | "no_access" | undefined> {
  let res: Response;
  try {
    res = await doFetch(`${base}/v1/me/run-grants`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ agent }),
    });
  } catch {
    return undefined;
  }
  const out = (await res.json().catch(() => ({}))) as { grant?: unknown; error?: unknown };
  if (res.status === 403 && out.error === "no_access") return "no_access";
  return res.ok && typeof out.grant === "string" && out.grant ? out.grant : undefined;
}

/** The account's tool connections in KIFF's gateway, read with the person's session. */
export async function gatewayConnections(token: string, doFetch: Fetch = fetch, base = KIFF_GATEWAY_API): Promise<Array<{ name: string; url?: string; control?: boolean; input_schema?: unknown; app?: unknown; audience?: unknown; tool?: unknown; vendor_tool?: unknown; vendor_pins?: unknown; read_only?: unknown; destructive_hint?: unknown }>> {
  const out = await ask<unknown>(token, "GET", "/v1/connections", undefined, doFetch, base);
  const list = Array.isArray(out) ? out : (out as { connections?: unknown }).connections;
  if (!Array.isArray(list)) throw new KIFFError(502, "KIFF's gateway sent no connections");
  return list.flatMap((c) => (c && typeof c === "object" && typeof (c as { name?: unknown }).name === "string" ? [c as { name: string; url?: string; control?: boolean; input_schema?: unknown }] : []));
}

/**
 * Coach's own tools on KIFF's list that the account gave already, connected again by KIFF's gateway as they are now, with no
 * new signature (POST /v1/connections/coach), with the person's session: the batch's body. A refusal throws, and then
 * nothing was connected. Their Cards are asked for as any of Coach's Cards: never added to a Card with no signature.
 */
export async function connectCoachListed(token: string, body: { connections: unknown[] }, doFetch: Fetch = fetch, base = KIFF_GATEWAY_API): Promise<void> {
  await ask<unknown>(token, "POST", "/v1/connections/coach", body, doFetch, base);
}

/**
 * The tools a job's one yes gave Coach, by name, until that yes is wholly carried out: its tools connected and their Cards
 * issued (GET /v1/me/coach-given, any session of the account). None from a KIFF with no such route. What can't be read throws.
 */
export async function coachGiven(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string[]> {
  let out: { tools?: unknown };
  try {
    out = await ask<{ tools?: unknown }>(token, "GET", "/v1/me/coach-given", undefined, doFetch, base);
  } catch (err) {
    if (err instanceof KIFFError && err.status === 404) return [];
    throw err;
  }
  if (!Array.isArray(out.tools) || !out.tools.every((t) => typeof t === "string")) throw new KIFFError(502, "KIFF sent no list of what a job's yes gave Coach");
  return out.tools as string[];
}

/**
 * KIFF goes on with what a job's one yes gave Coach: it connects those tools and has their Cards issued, on the terms it
 * kept with that yes. Nothing is named here, neither a tool, an address nor a term. Sent again, it does what's left.
 */
export async function goOnWithCoach(token: string, doFetch: Fetch = fetch, base = KIFF_GATEWAY_API): Promise<void> {
  await ask<unknown>(token, "POST", "/v1/connections/coach", {}, doFetch, base);
}

/**
 * KIFF's words for a draft's Cards over tools a batch is about to connect: the gateway checks each connection as
 * the batch would (its probe included), stores nothing, and has KIFF word the draft against the account's tools
 * plus these ones. A connection the batch would refuse is refused here, in the batch's words.
 */
export async function previewBatchDraft(token: string, connections: unknown[], draft: unknown, doFetch: Fetch = fetch, base = KIFF_GATEWAY_API): Promise<{ card_title?: unknown; cards: unknown[]; contract_digest?: string; openings_digest?: string }> {
  const out = await ask<{ card_title?: unknown; cards?: unknown; contract_digest?: unknown; openings_digest?: unknown }>(token, "POST", "/v1/connections/batch/preview", { connections, draft }, doFetch, base);
  if (!Array.isArray(out.cards)) throw new KIFFError(502, "KIFF's preview sent no Cards");
  return { ...(out.card_title === undefined ? {} : { card_title: out.card_title }), cards: out.cards,
    ...(typeof out.contract_digest === "string" ? { contract_digest: out.contract_digest } : {}), ...openingsOf(out) };
}

/** A preview's digest of the openings KIFF filled on its Cards, when it sends one. */
function openingsOf(out: { openings_digest?: unknown }): { openings_digest?: string } {
  return typeof out.openings_digest === "string" && out.openings_digest ? { openings_digest: out.openings_digest } : {};
}

/**
 * A draft's body to sign, and its preview's words apart. The digest of the openings KIFF filled at preview
 * (`openings_digest`) goes into the body unchanged, at its top level, next to `cards`: at submit KIFF fills them
 * again and refuses (409 `read_again`) when they differ from what the owner read, so what's shown is what's signed.
 * The Card step's check on each app reads only `cards` and `agent_id` at the top level, so the key passes it. A KIFF
 * that sends no digest leaves the body as it was.
 */
export function signedDraft<B extends object, P extends { openings_digest?: string }>(body: B, preview: P): { body: B | (B & { openings_digest: string }); preview: Omit<P, "openings_digest"> } {
  const { openings_digest, ...words } = preview;
  return { body: openings_digest ? { ...body, openings_digest } : body, preview: words };
}

/**
 * The ids of the account's Cards in force, from one read of KIFF's list. A revoked or expired Card
 * is still listed, with `active` false, so it doesn't count.
 */
export async function activeCards(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Set<string>> {
  return new Set((await cardsInForce(token, doFetch, base)).keys());
}

/**
 * A Card in force as KIFF lists it: what happens past its limits, and its limits; the actions it grants (lower case, as KIFF
 * matches them). Any may be missing from a listing.
 */
export interface CardInForce {
  on_exceed?: string; aggregates?: Array<{ quantity?: string; limit?: number; window?: string; per?: string | null; origin?: string | null }>;
  actions?: string[];
}

/** A Card as KIFF lists it, in force or not (revoked, ended): its id, its holders and whether it's in force, with its terms. */
export interface CardListed extends CardInForce { id: string; holders: string[]; active: boolean }

/**
 * The numbers a Card in force allows its grant on `action` to name (`resources` on `number`), or undefined when that Card
 * isn't in force: a phone Card's number, read back so a claim never runs on a Card for another number.
 */
export async function cardNumbersInForce(token: string, id: string, action: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string[] | undefined> {
  const out = await ask<{ mandates?: Array<{ id?: unknown; active?: unknown; grants?: Array<{ action?: unknown; resources?: { parameter?: unknown; values?: unknown } | null }> | null }> }>(token, "GET", "/v1/me/mandates", undefined, doFetch, base);
  const m = (out.mandates ?? []).find((c) => c.id === id && c.active === true);
  if (!m) return undefined;
  const g = (m.grants ?? []).find((x) => x.action === action);
  const r = g?.resources;
  return r && r.parameter === "number" && Array.isArray(r.values) ? r.values.filter((v): v is string => typeof v === "string") : [];
}

/** The account's Cards in force by id, with their terms, from one read of KIFF's list (`active` false doesn't count). */
export async function cardsInForce(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Map<string, CardInForce>> {
  return new Map((await cardsListed(token, doFetch, base)).filter((c) => c.active).map((c) => [c.id, c]));
}

/** Every Card KIFF lists for the account, in force or not, with its terms, from one read of its list. */
export async function cardsListed(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<CardListed[]> {
  type Listed = { id?: unknown; subject?: unknown; subjects?: unknown; active?: unknown; on_exceed?: unknown; aggregates?: unknown; grants?: unknown };
  const out = await ask<{ mandates?: Listed[] }>(token, "GET", "/v1/me/mandates", undefined, doFetch, base);
  return (out.mandates ?? []).flatMap((m) => {
    if (typeof m.id !== "string") return [];
    const holders = [m.subject, ...(Array.isArray(m.subjects) ? m.subjects : [])].filter((h): h is string => typeof h === "string" && h !== "");
    const grants = Array.isArray(m.grants) ? (m.grants as Array<{ action?: unknown }>) : undefined;
    return [{
      id: m.id, holders: [...new Set(holders)], active: m.active === true,
      ...(typeof m.on_exceed === "string" ? { on_exceed: m.on_exceed } : {}),
      ...(Array.isArray(m.aggregates) ? { aggregates: m.aggregates as CardInForce["aggregates"] } : {}),
      ...(grants ? { actions: grants.flatMap((g) => (typeof g?.action === "string" ? [g.action.trim().toLowerCase()] : [])) } : {}),
    }];
  });
}

/**
 * The actions an agent's Cards in force cover, from one read of KIFF's list (ignoring case and spaces
 * around, as KIFF matches a Card's action to a tool). A draft revises only the Cards it names, so a tool
 * these cover stays covered beside the draft.
 */
export async function actionsInForce(token: string, agent: string | null, doFetch: Fetch = fetch, base = KIFF_API): Promise<Set<string>> {
  const out = await ask<{ mandates?: Array<{ subject?: unknown; active?: unknown; grants?: Array<{ action?: unknown }> | null }> }>(token, "GET", "/v1/me/mandates", undefined, doFetch, base);
  const actions = new Set<string>();
  for (const m of out.mandates ?? []) {
    // null: every agent's Card on the account.
    if ((agent !== null && m.subject !== agent) || m.active !== true) continue;
    for (const g of m.grants ?? []) if (typeof g.action === "string") actions.add(g.action.trim().toLowerCase());
  }
  return actions;
}

/** Where an agent's Cards in force have what they buy delivered, as KIFF lists it, from one read of its list. */
export async function deliversInForce(token: string, agent: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<unknown[]> {
  const out = await ask<{ mandates?: Array<{ subject?: unknown; subjects?: unknown; active?: unknown; grants?: Array<{ purchase?: { deliver_to?: unknown } | null }> | null }> }>(token, "GET", "/v1/me/mandates", undefined, doFetch, base);
  const held = (out.mandates ?? []).filter((m) => m.active === true && [m.subject, ...(Array.isArray(m.subjects) ? m.subjects : [])].includes(agent));
  return held.flatMap((m) => (m.grants ?? []).flatMap((g) => (g?.purchase?.deliver_to ? [g.purchase.deliver_to] : [])));
}

/**
 * How KIFF would word a draft, without making it (POST /v1/me/agent-drafts/preview): the draft's
 * card_title and each Card as the submitted draft would read, with its lines. It writes nothing and
 * needs no signature. Passed on unchanged, so no copy of how a Card reads is kept here.
 */
export async function previewDraft(token: string, body: unknown, doFetch: Fetch = fetch, base = KIFF_API): Promise<{ card_title?: unknown; cards: unknown[]; openings_digest?: string }> {
  const out = await ask<{ card_title?: unknown; cards?: unknown; openings_digest?: unknown }>(token, "POST", "/v1/me/agent-drafts/preview", body, doFetch, base);
  if (!Array.isArray(out.cards)) throw new KIFFError(502, "KIFF's preview sent no Cards");
  return { ...(out.card_title === undefined ? {} : { card_title: out.card_title }), cards: out.cards, ...openingsOf(out) };
}

/** How long a taf's tool titles are kept between reads of its thread, which the app reads often. */
const TITLES_KEPT_MS = 60_000;
/** Kept per fetch: one for the function's own, and apart for each test's KIFF. */
const titlesKept = new WeakMap<Fetch, Map<string, { at: number; titles: Map<string, string> }>>();

/**
 * KIFF's title for each of an agent's tools, by action, from its Cards (`grants[].title`), as
 * the person may read them: the words a step says for the call. Kept a minute per person and
 * agent, since a thread is read every few seconds while a taf works. An agent with no titles,
 * or a KIFF that can't be read, has none: its steps say nothing rather than a tool's name.
 */
export async function toolTitles(token: string, tenant: string, subject: string, agent: string, doFetch: Fetch = fetch, base = KIFF_API, now = Date.now()): Promise<Map<string, string>> {
  if (!agent) return new Map();
  const key = `${tenant}|${subject}|${agent}`;
  let keptHere = titlesKept.get(doFetch);
  if (!keptHere) titlesKept.set(doFetch, (keptHere = new Map()));
  const kept = keptHere.get(key);
  if (kept && now - kept.at < TITLES_KEPT_MS) return kept.titles;
  const titles = new Map<string, string>();
  try {
    const out = await ask<{ mandates?: Array<{ subject?: unknown; grants?: Array<{ action?: unknown; title?: unknown }> | null }> }>(token, "GET", "/v1/me/mandates", undefined, doFetch, base);
    for (const m of out.mandates ?? []) {
      if (m.subject !== agent) continue;
      for (const g of m.grants ?? []) {
        if (typeof g.action === "string" && typeof g.title === "string" && g.title.trim() && !titles.has(g.action)) titles.set(g.action, g.title.trim());
      }
    }
  } catch {
    return titles; // not kept: the next read asks again
  }
  keptHere.set(key, { at: now, titles });
  if (keptHere.size > 1000) keptHere.delete(keptHere.keys().next().value!);
  return titles;
}

/**
 * Sets the account's time zone in KIFF (PUT /v1/me/time-zone) with the person's own session: KIFF lets an owner or an
 * admin do it, unsigned. tafs cloud calls it once, for a new account, with the phone's zone (handler.ts zoneFromPhone).
 */
export async function setTimeZoneInKIFF(token: string, zone: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string> {
  return (await ask<{ time_zone: string }>(token, "PUT", "/v1/me/time-zone", { time_zone: zone }, doFetch, base)).time_zone;
}

/** One of the account's people as KIFF lists them: their KIFF subject, their membership's status, and what their role may do. */
export interface Member {
  subject: string;
  /** "active", or another status (suspended, removed): only an active member acts on the account. */
  status: string;
  /** What their role may do; left out when KIFF's row carries no list of them. */
  capabilities?: string[];
}

/**
 * The account's people (GET /v1/tenant/members), with their status and capabilities: any member's session reads it, read
 * only. A row KIFF sends without a subject is left out.
 */
export async function membersOf(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Member[]> {
  const out = await ask<{ members?: Array<{ subject?: unknown; status?: unknown; capabilities?: unknown }> }>(token, "GET", "/v1/tenant/members", undefined, doFetch, base);
  if (!Array.isArray(out.members)) throw new KIFFError(502, "KIFF listed no people");
  return out.members.flatMap((m) => typeof m.subject === "string" && m.subject ? [{
    subject: m.subject,
    status: typeof m.status === "string" ? m.status : "",
    ...(Array.isArray(m.capabilities) ? { capabilities: m.capabilities.filter((c): c is string => typeof c === "string") } : {}),
  }] : []);
}

/**
 * Whether subject is the one person on the account, counted from KIFF's list of its people: never read from the account's
 * kind, which its owner picks and which stops nobody being invited. A second row of any status, or one KIFF names no person in, is
 * another person.
 */
export async function onlyMember(subject: string, token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<boolean> {
  const out = await ask<{ members?: Array<{ subject?: unknown; status?: unknown }> }>(token, "GET", "/v1/tenant/members", undefined, doFetch, base);
  return !!subject && Array.isArray(out.members) && out.members.length === 1 && out.members[0]?.subject === subject && out.members[0]?.status === "active";
}

/** The account's people as KIFF lists them (GET /v1/tenant/members): the subjects whose membership is active. */
export async function activeMembers(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Set<string>> {
  const out = await ask<{ members?: Array<{ subject?: unknown; status?: unknown }> }>(token, "GET", "/v1/tenant/members", undefined, doFetch, base);
  if (!Array.isArray(out.members)) throw new KIFFError(502, "KIFF listed no people");
  return new Set(out.members.filter((m) => m.status === "active" && typeof m.subject === "string").map((m) => m.subject as string));
}
