import { createHash } from "node:crypto";
import { type Fetch, KIFF_API, KIFFError } from "./kiff.js";
import { dayIn } from "./knob.js";
import { dayOf, standing, timeIn } from "./work.js";
import { connectionRefusalWords, connectionStoppedWords } from "./refusal.js";
import { cardUnitExceptions, cardUnitNotice, collapsedCurrencyDecision, type CardUnitException } from "./card-unit.js";
import { type Lang, wordsIn } from "./words/index.js";
import { vendorKind } from "./health.js";
import type { Held } from "./home.js";

export const ACTIVITY_FILTERS = [
  { id: "all", title: "All" }, { id: "done", title: "Done" },
  { id: "held", title: "Held" }, { id: "refused", title: "Refused" },
] as const;
export type ActivityFilter = typeof ACTIVITY_FILTERS[number]["id"];

/** The filters with their titles in the person's language. */
export function activityFilters(lang: Lang = "en"): Array<{ id: ActivityFilter; title: string }> {
  const w = wordsIn(lang);
  const titles: Record<ActivityFilter, string> = { all: w.act_f_all, done: w.act_f_done, held: w.act_f_held, refused: w.act_f_refused };
  return ACTIVITY_FILTERS.map((f) => ({ id: f.id, title: titles[f.id] }));
}

/**
 * A refusal of Activity's or the Record's. `code` and `words` only when the person can reach it (a search too long, an
 * export's days): the words in their language, which the apps show as they are. A refusal only an app's own mistake
 * reaches (a cursor, a limit, a date's format) keeps the English `error` alone.
 */
export class ActivityError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly words?: string) { super(message); }
}

/** KIFF's public activity contract. Signed evidence is passed through, never reconstructed. */
export interface ActivityCall {
  proposal_id: string; actor_id?: string | null; action_name: string; title?: string | null;
  outcome: string; created_at: string; held?: boolean;
  tool_outcome?: { status: string; message?: string | null; refused_by?: string; stopped_by?: string; code?: string } | null;
  detail?: string;
  amount?: { value: string; unit?: string | null } | null;
  read_only?: boolean; entity_id?: string; on_hash?: string; on_arg?: string;
  answer?: unknown; receipt?: unknown; reasons?: string[]; made_at?: string; reason?: string;
  /** What the call is about, in the taf's words ("Order 1042"), as KIFF kept it from the call's kiff_about. */
  about?: string;
  /** KIFF: the call's tool moves money (by its owner-approved profile) and the call was sent. */
  payment?: boolean;
}

/**
 * "Report this payment" (docs/record.md): a payment the reader may report as one they didn't expect. `trace_id` is its
 * receipt's, for `POST /v1/record/{trace_id}/report`; `at` is when it was made, which the app writes as the sheet's date.
 */
export interface ReportOffer { trace_id: string; at: string }

export interface ActivityEntry {
  id: string; at: string; kind: "done" | "approved" | "held" | "refused" | "not_done" | "sending" | "unknown";
  title: string; detail: string; time: string; day: string; day_title: string;
  amount_text?: string; call: ActivityCall;
  /**
   * Only on a done or approved call KIFF says moved money (its `payment`: the tool moves money by its owner-approved profile, and the
   * call was sent). The apps say "{amount} moved" and count it under "Money moved" only then: an amount alone, such as an invoice
   * written or a transfer requested, moved nothing.
   */
  money_moved?: true;
  /** What the owner can do about a call that wasn't done, when its outcome says (kiff/tafs#476, gap 10). */
  next?: NextStep;
  /** Only on a payment this reader may report and that isn't reported yet: no `report`, no button. */
  report?: ReportOffer;
  /** When this payment was reported, as KIFF keeps it on its receipt. */
  reported_at?: string;
}

/**
 * The owner's next step for a call that wasn't done (kiff/tafs#476, gap 10): the app draws `words` as a button
 * for `reconnect` (the connection whose tools include `tool`) and `ask_coach` (Coach's chat with `message` written
 * in), and as a line for `try_later`; a kind it doesn't know, as a line.
 */
export interface NextStep {
  kind: "reconnect" | "ask_coach" | "try_later";
  words: string;
  /** The call's tool as KIFF names it: the connection to reconnect is the one whose tools include it. */
  tool: string;
  taf?: string;
  /** ask_coach: Coach's first message, for the owner to send. */
  message?: string;
}

/** The HTTP status a refusal's words name, as planque and the connectors write it ("it answered 403"), the form KIFF's gateway reads. */
export function answeredStatus(message: string | null | undefined): number | undefined {
  const m = /\banswered ([1-5]\d\d)\b/i.exec(message ?? "");
  return m ? Number(m[1]) : undefined;
}

/** KIFF's message for a call the tool refused when it says why, never its fallback for none. */
function saidWhy(message: string | null | undefined): string | undefined {
  const said = (message ?? "").replace(/\s+/g, " ").trim();
  return said && said !== "The tool returned an error." ? said : undefined;
}

/** The longest app reason quoted: a short sentence. Anything longer is an app's error body, never shown. */
export const QUOTED_MAX = 160;

/**
 * The app's reason as it may be quoted: one plain short sentence. Never a body that looks like JSON or code, one longer than
 * QUOTED_MAX, or one holding an email address. An app's error body can carry the connected account's address, a file's or a
 * message's name, or a request id, and Activity is shown to everyone who can see the taf (agents#539 keeps the same out).
 */
export function quotable(said: string | undefined): string | undefined {
  if (!said || said.length > QUOTED_MAX) return;
  if (/[{}[\]<>]/.test(said)) return;
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(said)) return;
  return said;
}

/** An app's canonical error code in its answer ("status": "FAILED_PRECONDITION"), as kiff/agents' VendorAnswer reads it. */
const CANONICAL = new Set(["INVALID_ARGUMENT", "FAILED_PRECONDITION", "OUT_OF_RANGE", "UNAUTHENTICATED", "PERMISSION_DENIED", "NOT_FOUND",
  "ABORTED", "ALREADY_EXISTS", "RESOURCE_EXHAUSTED", "CANCELLED", "DATA_LOSS", "UNKNOWN", "INTERNAL", "UNIMPLEMENTED", "UNAVAILABLE",
  "DEADLINE_EXCEEDED"]);

/**
 * How the app answered a call it refused, from its words: its HTTP status and, when it gives a canonical one, its code
 * ("400 FAILED_PRECONDITION"). Without a status, nothing. Read only for the line's words: the body itself is never shown.
 */
export function vendorAnswer(message: string | null | undefined): string | undefined {
  const status = answeredStatus(message) ?? (/"code"\s*:\s*([1-5]\d\d)\b/.exec(message ?? "")?.[1] as string | undefined);
  if (!status) return;
  const code = [...(message ?? "").matchAll(/"status"\s*:\s*"([A-Z][A-Z_]{2,39})"/g)].map((m) => m[1]!).find((c) => CANONICAL.has(c));
  return code ? `${status} ${code}` : String(status);
}

/**
 * A call the app refused, as its Activity row says it: a short plain reason quoted for someone who manages the taf; else
 * what the app's status and code ask, in words; else its status; else that it gave no reason.
 */
function appRefused(message: string | null | undefined, manages: boolean, lang: Lang): string {
  const w = wordsIn(lang);
  const said = saidWhy(message);
  const quoted = manages ? quotable(said) : undefined;
  if (quoted) return w.act_app_refused(quoted);
  const vendor = vendorAnswer(message);
  const kind = vendorKind(vendor);
  if (kind === "access") return w.act_app_refused_access;
  if (kind === "account") return w.act_app_refused_account;
  if (kind === "busy") return w.act_app_refused_busy;
  if (vendor) return w.act_app_refused_status(Number(vendor.split(" ")[0]));
  return w.act_app_refused_none;
}

/**
 * KIFF's call as a row carries it to the apps: as KIFF sent it, except the app's own message, kept only when the row may
 * quote it. No app reads it from there; it never carries what the row's line doesn't show.
 */
function shownCall(c: ActivityCall, manages: boolean): ActivityCall {
  const o = c.tool_outcome;
  if (!o || o.message == null) return c;
  const keep = manages ? quotable(saidWhy(o.message)) : undefined;
  const { message: _dropped, ...rest } = o;
  return { ...c, tool_outcome: keep ? { ...rest, message: keep } : rest };
}

/**
 * The next step for a call that wasn't done, by what KIFF recorded: the vendor's status in its words, or the
 * connection's code. A call that was done, held, refused by its Card, or whose answer was lost has none.
 */
export function nextStep(c: ActivityCall, taf?: string, lang: Lang = "en"): NextStep | undefined {
  const o = c.tool_outcome;
  if (c.outcome !== "allowed" || !o) return;
  const title = c.title || c.action_name;
  const base = { tool: c.action_name, ...(taf ? { taf } : {}) };
  const said = saidWhy(o.message);
  const w = wordsIn(lang);
  const reconnect: NextStep = { kind: "reconnect", words: w.next_reconnect, ...base };
  const later: NextStep = { kind: "try_later", words: w.next_try_later, ...base };
  const ask: NextStep = { kind: "ask_coach", words: w.next_ask_coach, ...base, message: askCoach(taf, title, said, lang) };
  if (o.status === "not_sent") return later;
  if (o.status !== "refused_by_tool") return;
  // Stopped part of the way: what the taf asked for can be asked again, as it is, and Coach can say what it needs first.
  if (connectionStoppedWords(o)) return ask;
  if (o.refused_by === "connection") {
    switch (o.code) {
      case "operation_changed": return reconnect;
      case "not_granted": case "definition_invalid": case "definition_unread": case "bad_arguments": case "permit_invalid": return ask;
      case "halt_unknown": case "record_unavailable": case "permit_expired": case "profile_not_applied": return later;
      default: return;
    }
  }
  return byStatus(answeredStatus(o.message), reconnect, ask, later);
}

/**
 * Coach's first message for a failed call, for the owner to send: the app's words quoted as the app's, so
 * nothing it answered reads as the owner's request (#574, as kiff/agents#358 does for the record).
 */
function askCoach(taf: string | undefined, what: string, said: string | undefined, lang: Lang = "en"): string {
  return wordsIn(lang).next_ask_message(taf, what, quotable(said)?.replace(/"/g, "'"));
}

/** The step a vendor's HTTP status calls for, when it calls for one. */
function byStatus(status: number | undefined, reconnect: NextStep, ask: NextStep, later: NextStep): NextStep | undefined {
  if (status === 401 || status === 403) return reconnect;
  if (status === 400 || status === 404 || status === 405 || status === 410 || status === 422) return ask;
  if (status === 429 || (status !== undefined && status >= 500)) return later;
  return;
}

/**
 * The next step for a failed call kiff/agents kept on its record line (Called: the tool and its result's
 * words), as Coach reads it: by the vendor's status in those words, as for an Activity row.
 */
export function nextForCalled(tool: string, said: string | undefined, taf?: string): NextStep | undefined {
  const base = { tool, ...(taf ? { taf } : {}) };
  return byStatus(answeredStatus(said), { kind: "reconnect", words: "Connect it again", ...base },
    { kind: "ask_coach", words: "Ask Coach to change the taf", ...base, message: askCoach(taf, tool, said) },
    { kind: "try_later", words: "Try again later: the app was busy or down", ...base });
}

export interface ActivityPage {
  entries: ActivityEntry[]; groups: Array<{ id: string; title: string; entries: ActivityEntry[] }>;
  filters: Array<{ id: ActivityFilter; title: string }>; filter: ActivityFilter; next_cursor?: string; revision: string; end_words?: string;
  card_unit_exceptions: CardUnitException[];
  card_unit_exceptions_notice?: string;
}

interface Cursor { scope: string; offset: number; revision: string; day?: string }
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const representationTag = (v: unknown) => `"${hash(v)}"`;

function cursorOf(raw: string | null, scope: string): Cursor | undefined {
  if (!raw) return;
  if (raw.length > 2048) throw new ActivityError(400, "invalid activity cursor");
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString()) as Cursor;
    if (c.scope !== scope || !Number.isSafeInteger(c.offset) || c.offset < 0 || c.offset > 2147483647 || typeof c.revision !== "string") throw new Error();
    return c;
  } catch { throw new ActivityError(400, "the cursor belongs to another activity view; refresh this view"); }
}

/**
 * The owner approved this held call once: KIFF carries their approval as its answer (kiff/tafs#2225). A held call that
 * went through some other way (its Card changed, room given) has none, and is the Card's, as KIFF's own trail says.
 */
function approvedOnce(c: ActivityCall): boolean {
  const decision = (c.answer as { decision?: unknown } | null | undefined)?.decision;
  return c.held === true && typeof decision === "string" && decision !== "refused";
}

function kindOf(c: ActivityCall): ActivityEntry["kind"] {
  if (c.outcome === "owner_required" || c.outcome === "approval_required") return "held";
  if (c.outcome !== "allowed") return "refused";
  switch (c.tool_outcome?.status) {
    case "done": return approvedOnce(c) ? "approved" : "done";
    case "refused_by_tool": case "not_sent": return "not_done";
    case "sending": return "sending";
    // KIFF's connection held the send and handed it to the person (cloud's tooloutcome.HeldForPerson): it waits for them.
    case "held_for_person": return "held";
    default: return "unknown";
  }
}

export function activityMatches(c: ActivityCall, filter: ActivityFilter): boolean {
  const kind = kindOf(c);
  return filter === "all" || (filter === "done" ? kind === "done" || kind === "approved"
    : filter === "held" ? kind === "held"
      : kind === "refused" || kind === "not_done");
}

export function amountWords(amount: ActivityCall["amount"], lang: Lang = "en"): string | undefined {
  if (!amount) return;
  const value = Number(amount.value);
  if (!amount.unit || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER / 100) return `${amount.value}${amount.unit ? ` ${amount.unit}` : ""}`;
  try {
    if (!Intl.supportedValuesOf("currency").includes(amount.unit)) return `${amount.value} ${amount.unit}`;
    return new Intl.NumberFormat(lang === "en" ? "en-GB" : lang, { style: "currency", currency: amount.unit }).format(value);
  } catch { return `${amount.value} ${amount.unit}`; }
}

/**
 * KIFF's words for a call, when they are words: a bare code ("cancelled", "policy_denied") is never shown as a
 * line, and the line falls back to tafs cloud's own words.
 */
function worded(s: string | null | undefined): string | undefined {
  const flat = (s ?? "").trim();
  return flat && !/^[a-z0-9_.-]+$/.test(flat) ? flat : undefined;
}

/**
 * The call's report, from its receipt as KIFF sent it: the offer when the reader may report it (an owner or admin, `cards.manage`,
 * as KIFF's report route asks), KIFF says it's a payment, it has a receipt and it isn't reported yet; and when it was reported.
 */
function reportOf(c: ActivityCall, reports: boolean): { report?: ReportOffer; reported_at?: string } {
  const receipt = c.receipt && typeof c.receipt === "object" ? c.receipt as { trace_id?: unknown; reported_at?: unknown } : undefined;
  const reported = typeof receipt?.reported_at === "string" && receipt.reported_at ? receipt.reported_at : undefined;
  if (reported) return { reported_at: reported };
  const trace = typeof receipt?.trace_id === "string" && receipt.trace_id ? receipt.trace_id : undefined;
  return reports && c.payment === true && trace ? { report: { trace_id: trace, at: c.made_at || c.created_at } } : {};
}

/**
 * A call as an Activity or Record row. `manages`: the reader manages the taf, so a short plain reason the app gave is quoted;
 * anyone else, people it's shared with included, gets the reason in tafs cloud's words. `reports`: the reader may report a
 * payment of this taf (reportOf).
 */
export function activityEntry(c: ActivityCall, zone: string, now: Date, taf?: string, lang: Lang = "en", manages = false, reports = false): ActivityEntry {
  const kind = kindOf(c);
  const w = wordsIn(lang);
  const connection = connectionRefusalWords(c.tool_outcome, lang) ?? connectionStoppedWords(c.tool_outcome, lang);
  // The app's own words for why, as KIFF recorded them, quoted as the app's only when they're a short plain sentence and the
  // reader manages the taf: never read for whether anything was done, which the outcome says (kiff/tafs#476, gap 10).
  const details = { done: w.act_done, approved: w.act_approved, held: w.act_held,
    // A trial's call that would ask the owner first: KIFF's code, never its words, says so (kiff/cloud trial_cards.go).
    refused: c.reasons?.includes("trial_would_ask") ? w.act_trial_would_ask : w.act_refused(worded(c.reason)), not_done: connection
      ? worded(c.detail) ?? connection : c.tool_outcome?.status === "refused_by_tool" ? appRefused(c.tool_outcome?.message, manages, lang) : w.act_not_reached,
    sending: w.act_sending, unknown: w.act_unknown };
  const raw = hash(c.proposal_id).slice(0, 32);
  const id = `${raw.slice(0, 8)}-${raw.slice(8, 12)}-5${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20)}`;
  const day = dayIn(c.created_at, zone);
  // The day's title by the served date rule (work.ts dayOf): Today, Yesterday, a weekday within the week, else the date.
  const titled = dayOf(new Date(c.created_at), zone, now, lang, "long").day;
  const dayTitle = titled === undefined ? w.act_today : standing(titled, lang);
  const next = kind === "not_done" ? nextStep(c, taf, lang) : undefined;
  const amount = amountWords(c.amount, lang);
  return { id, at: c.created_at, kind, title: c.title || c.action_name, detail: details[kind], time: timeIn(c.created_at, zone, now, lang), day, day_title: dayTitle,
    ...(amount ? { amount_text: amount } : {}), ...((kind === "done" || kind === "approved") && c.payment === true ? { money_moved: true as const } : {}),
    call: shownCall(c, manages), ...(next ? { next } : {}), ...reportOf(c, reports) };
}

/** Bounded source scanning: a cursor advances even through a page with no matching outcomes. */
export async function activityPage(input: { token: string; tenant: string; subject: string; taf: string; tafName?: string; agent: string; zone: string; now: Date; query: URLSearchParams; unitExceptions?: Held[]; unitExceptionsNotice?: string; lang?: Lang; manages?: boolean; reports?: boolean }, net: Fetch = fetch, base = KIFF_API): Promise<ActivityPage> {
  const lang = input.lang ?? "en";
  const filter = input.query.get("filter") ?? "all";
  if (!ACTIVITY_FILTERS.some((f) => f.id === filter)) throw new ActivityError(400, "filter is all, done, held or refused");
  // Every list pages at 20: a larger limit is served as 20, so an app that asked for more still reads a page.
  const asked = Number(input.query.get("limit") ?? 20);
  if (!Number.isInteger(asked) || asked < 1) throw new ActivityError(400, "limit is 1 to 20");
  const take = Math.min(asked, 20);
  const tools = (input.query.get("tools") ?? "").split(",").filter(Boolean);
  if (tools.length > 100 || tools.some((t) => !/^[A-Za-z0-9_.-]{1,128}$/.test(t))) throw new ActivityError(400, "invalid app actions");
  const from = input.query.get("from");
  if (from && !Number.isFinite(Date.parse(from))) throw new ActivityError(400, "from is an ISO date");
  const scope = hash([input.tenant, input.subject, input.taf, filter, tools, from]);
  const cursor = cursorOf(input.query.get("cursor"), scope);
  let unitExceptions = (input.unitExceptions ?? []).filter((e) => e.subject === input.agent && e.kind === "card_unit" && e.status === "held");
  let exceptionRows: CardUnitException[] = [], notice = input.unitExceptionsNotice;
  try { exceptionRows = cardUnitExceptions({ id: input.taf, name: input.tafName ?? "This taf", kiffAgent: input.agent }, unitExceptions, [], input.zone, input.now, lang); }
  catch { unitExceptions = []; notice = cardUnitNotice(lang); }
  const read = async (offset: number, limit: number) => {
    const q = new URLSearchParams({ actor: input.agent, limit: String(limit), offset: String(offset) });
    const res = await net(`${base}/v1/me/activity?${q}`, { headers: { authorization: `Bearer ${input.token}`, accept: "application/json" } });
    if (!res.ok) throw new KIFFError(res.status === 401 || res.status === 403 ? res.status : 502, "Activity could not be read; try again");
    return await res.json() as { calls: ActivityCall[]; shown: number; counts?: unknown };
  };
  let source = await read(0, cursor ? 1 : 100);
  if (!Array.isArray(source.calls) || !Number.isSafeInteger(source.shown) || source.shown < 0) throw new ActivityError(502, "Activity returned an unreadable page");
  const revision = hash([source.shown, source.counts, source.calls[0] ?? null]);
  if (cursor && cursor.revision !== revision) throw new ActivityError(409, "Activity changed; refresh to see the newest entries");
  let offset = cursor?.offset ?? 0;
  const entries: ActivityEntry[] = [];
  let more = offset < source.shown;
  for (let scan = 0; scan < 10 && more && entries.length < take; scan++) {
    if (cursor || scan > 0) source = await read(offset, 100);
    if (!Array.isArray(source.calls)) throw new ActivityError(502, "Activity returned an unreadable page");
    if (!source.calls.length) { more = false; break; }
    for (const call of source.calls) {
      offset++;
      if (call.actor_id === input.agent && (!tools.length || tools.includes(call.action_name)) && (!from || Date.parse(call.created_at) >= Date.parse(from)) && activityMatches(call, filter as ActivityFilter)
        && !collapsedCurrencyDecision(call, unitExceptions)) entries.push(activityEntry(call, input.zone, input.now, input.tafName, lang, input.manages === true, input.reports === true));
      if (entries.length === take) break;
    }
    more = offset < source.shown && !(from && source.calls.some((c) => Date.parse(c.created_at) < Date.parse(from)) && entries.length < take);
  }
  const groups: ActivityPage["groups"] = [];
  for (const entry of entries) {
    let group = groups.find((g) => g.id === entry.day);
    if (!group) { group = { id: entry.day, title: entry.day === cursor?.day ? "" : entry.day_title, entries: [] }; groups.push(group); }
    group.entries.push(entry);
  }
  return { entries, groups, filters: activityFilters(lang), filter: filter as ActivityFilter, revision, card_unit_exceptions: exceptionRows,
    ...(notice ? { card_unit_exceptions_notice: notice } : {}),
    ...(more ? { next_cursor: Buffer.from(JSON.stringify({ scope, offset, revision, day: entries.at(-1)?.day ?? cursor?.day })).toString("base64url") } : { end_words: wordsIn(lang).act_end }) };
}
