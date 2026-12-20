// The Record (docs/web.md, "The Record"; the Mac's docs/record.md and Record.swift): every call the person's tafs made,
// newest first, found by what it's about, its action or its amount. tafs cloud finds and words; the web sends what's
// typed and draws the answer as sent.

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
const filled = (v) => (isStr(v) && v.trim() ? v : undefined);

/** The longest search tafs cloud takes. */
export const LONGEST_SEARCH = 100;

/** How long the Record waits after the last key before it searches what's typed, as the iPad's `recordTypingPause`. */
export const TYPING_PAUSE = 400;

/** tafs cloud's next step for a call that wasn't done (`{kind, words}`); one without either isn't one. */
function readNext(n) {
  return isObj(n) && filled(n.kind) && filled(n.words) ? { kind: n.kind, words: n.words } : undefined;
}

/**
 * One call in the Record, as the Mac's `Record.Entry`: its id, when, kind, title, detail, time and taf are needed (a taf
 * without a name reads as ""); its amount and what it's about are tafs cloud's words when sent; KIFF's `call` says
 * whether it was a read of data. Undefined when it doesn't read.
 */
export function readRecordEntry(e) {
  if (!isObj(e) || !isStr(e.id) || !isStr(e.at) || Number.isNaN(Date.parse(e.at)) || !isStr(e.kind)) return undefined;
  if (!isStr(e.title) || !isStr(e.detail) || !isStr(e.time) || !isObj(e.taf) || !isStr(e.taf.id)) return undefined;
  const call = isObj(e.call) ? e.call : {};
  const str = (v) => (isStr(v) ? v : undefined);
  const answer = isObj(call.answer) && isStr(call.answer.decision) ? call.answer : undefined;
  const receipt = isObj(call.receipt) && isStr(call.receipt.trace_id) && call.receipt.trace_id && isStr(call.receipt.status)
    ? { traceId: call.receipt.trace_id, status: call.receipt.status } : undefined;
  const amount = isObj(call.amount) && isStr(call.amount.value) ? { value: call.amount.value, unit: str(call.amount.unit) } : undefined;
  const report = isObj(e.report) && isStr(e.report.trace_id) ? { traceId: e.report.trace_id, at: isStr(e.report.at) && !Number.isNaN(Date.parse(e.report.at)) ? e.report.at : undefined } : undefined;
  return {
    id: e.id, at: e.at, kind: e.kind, title: e.title, detail: e.detail, time: e.time,
    taf: { id: e.taf.id, name: isStr(e.taf.name) ? e.taf.name : "" },
    amountText: filled(e.amount_text), about: filled(e.about),
    // KIFF's call, as the Mac reads it: each part that doesn't read is left out, and the line still reads.
    receipt, amount,
    answer: answer?.decision, answerBy: str(answer?.by), answeredByYou: answer?.you === true,
    answerSigned: answer?.signed === true, answerDevice: str(answer?.device),
    readOnly: call.read_only === true,
    // Approved once only when KIFF carries the owner's approval as the call's answer: a held call that went through
    // because its Card changed has none.
    ownerApproved: e.kind === "approved" || (call.outcome === "allowed" && call.held === true && answer !== undefined && answer.decision !== "refused"),
    proposalId: str(call.proposal_id),
    entityId: isStr(call.entity_id) ? visible(call.entity_id) : undefined,
    onHash: str(call.on_hash), onArg: str(call.on_arg),
    reason: isStr(call.reason) ? visible(call.reason) : undefined,
    // KIFF's call names the taf that made it: what opens the call's sheet from a search or a case.
    hasActor: isStr(call.actor_id),
    action: str(call.action_name),
    report, reportedAt: filled(e.reported_at) && !Number.isNaN(Date.parse(e.reported_at)) ? e.reported_at : undefined,
    next: readNext(e.next),
  };
}

/** A line from KIFF as the Record draws it, as the Mac's `Record.visible`: no direction character, and any other control character a space. */
export const visible = (text) => text.replace(/[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/gu, "").replace(/\p{Cc}/gu, " ");

/** A passage as `visible`, but keeping its line breaks: a Coach card's text may run to paragraphs. */
export const visibleText = (text) => text.replace(/[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/gu, "").replace(/[^\P{Cc}\n]/gu, " ");

/** "Report this payment" shows where tafs cloud offers it and the payment isn't reported yet, here or before. */
export const offersReport = (e, reportedNow = false) => Boolean(e.report?.traceId) && !e.reportedAt && !reportedNow;

/** A list that must read whole: absent is empty; anything else that isn't a list, or holds one that doesn't read, is none. */
function whole(list, read) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) return undefined;
  const out = list.map(read);
  return out.some((x) => !x) ? undefined : out;
}

/** A group of calls as tafs cloud sends it: its id, its title ("" without one) and its calls, every one of which must read. */
function readGroup(g) {
  if (!isObj(g) || !isStr(g.id)) return undefined;
  const entries = whole(g.entries, readRecordEntry);
  return entries && { id: g.id, title: isStr(g.title) ? g.title : "", entries };
}

/**
 * A page of the Record or of a search (`GET /v1/record`), as the Mac's `Record.Page`: its calls (every one must read,
 * else the page doesn't), tafs cloud's groups, its hint for the search box, its next page, its end and its words for
 * nothing found. Undefined when it doesn't read: never an empty Record.
 */
export function readRecordPage(a) {
  if (!isObj(a) || !Array.isArray(a.entries)) return undefined;
  const entries = whole(a.entries, readRecordEntry);
  const groups = whole(a.groups, readGroup);
  if (!entries || !groups) return undefined;
  return {
    hint: isStr(a.hint) ? a.hint : "", entries, groups,
    nextCursor: isStr(a.next_cursor) ? a.next_cursor : undefined,
    endWords: isStr(a.end_words) ? a.end_words : undefined,
    noneWords: isStr(a.none_words) ? a.none_words : undefined,
  };
}

/** One case's path (`GET /v1/record/cases/{about}`): every call about the same thing. */
export const casePath = (about, escaped) => `/v1/record/cases/${escaped(about)}`;

/**
 * One case, as the Mac's `Record.Case`: what it's about, its steps oldest first (every one must read), and the latest
 * step that didn't go through, in tafs cloud's words (a `failed` that doesn't read is left out). Undefined when it
 * doesn't read.
 */
export function readCase(a) {
  if (!isObj(a) || !isStr(a.about)) return undefined;
  const steps = whole(a.steps, readRecordEntry);
  if (!steps) return undefined;
  const f = a.failed;
  const failed = isObj(f) && isStr(f.id) ? { id: f.id, words: isStr(f.words) ? f.words : undefined, next: readNext(f.next) } : undefined;
  return { about: a.about, steps, failed };
}

/** tafs cloud's groups, or every call as one group when it sent none. */
export const shown = (page) => (!page.groups.length && page.entries.length ? [{ id: "all", title: "", entries: page.entries }] : page.groups);

/** A page with no call in it. */
export const pageIsEmpty = (page) => !page.entries.length && page.groups.every((g) => !g.entries.length);

/** The next page of the list added under what is shown: a group already shown takes its calls at its end. */
export function merged(groups, page) {
  const out = [...groups];
  for (const group of shown(page)) {
    const at = out.findIndex((g) => g.id === group.id);
    if (at >= 0) out[at] = { id: group.id, title: group.title, entries: [...out[at].entries, ...group.entries] };
    else out.push(group);
  }
  return out;
}

/** The groups with only one taf's calls, by its id at tafs cloud; none keeps every taf's. A group left with none is left out. */
export function only(taf, groups) {
  if (!taf) return groups;
  return groups.map((g) => ({ ...g, entries: g.entries.filter((e) => e.taf.id === taf) })).filter((g) => g.entries.length);
}

/** The Record's filters, the iPad's: All, Money moved, Stopped and Waiting, each keeping calls of some kinds. */
export const FILTERS = Object.freeze([
  { id: "all", key: "record.filter.all" },
  { id: "money_moved", key: "record.filter.money_moved" },
  { id: "stopped", key: "record.filter.stopped" },
  { id: "waiting", key: "record.filter.waiting" },
]);

export function keeps(filter, e) {
  switch (filter) {
    case "money_moved": return e.amountText !== undefined && ["done", "approved"].includes(e.kind);
    case "stopped": return ["refused", "not_done", "revoked"].includes(e.kind);
    case "waiting": return ["held", "sending", "unknown"].includes(e.kind);
    default: return true;
  }
}

/** The groups with only the calls the filter keeps; a group left with none is left out. */
export function keeping(filter, groups) {
  if (filter === "all") return groups;
  return groups.map((g) => ({ ...g, entries: g.entries.filter((e) => keeps(filter, e)) })).filter((g) => g.entries.length);
}

/** A call's dot, in the iPad's kind colours: done, approved and started green; refused, revoked and not done red. */
export function tone(kind) {
  if (["done", "approved", "started"].includes(kind)) return "ok";
  if (["refused", "revoked", "not_done"].includes(kind)) return "no";
  if (kind === "in_tafs") return "dim";
  return "amber";
}

/** Whether a line opens its sheet, as the iPad's `RecordRow`: every line but one done in tafs, which isn't a call. */
export const opensSheet = (e) => e.kind !== "in_tafs";

/** The calendar day of a moment in a time zone, as YYYY-MM-DD. */
export function dayOf(iso, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
  const v = (t) => parts.find((p) => p.type === t)?.value;
  return `${v("year")}-${v("month")}-${v("day")}`;
}

/**
 * The calls by day, newest first, as the Mac's `Record.days`: every call shown, whichever group tafs cloud sent it in,
 * under the day it was made in the account's zone. With `foldingReads` (under All only), a day's reads go apart, in
 * `reads`.
 */
export function days(groups, { timeZone, foldingReads = false }) {
  const out = [];
  for (const e of groups.flatMap((g) => g.entries).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const day = dayOf(e.at, timeZone);
    if (out.at(-1)?.day !== day) out.push({ day, entries: [], reads: [] });
    (foldingReads && e.readOnly ? out.at(-1).reads : out.at(-1).entries).push(e);
  }
  return out;
}

/** A day's title, as the Mac's `AccountTime.dayTitle`: "Today · Nov 15", "Yesterday · Nov 14", else "Friday · Nov 13". */
export function dayTitle(day, { now = new Date(), timeZone, lang, w }) {
  const at = new Date(`${day}T12:00:00Z`);
  const date = new Intl.DateTimeFormat(lang, { month: "short", day: "numeric", timeZone: "UTC" }).format(at);
  const today = dayOf(now.toISOString(), timeZone);
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  if (day === today) return w("calendar.today_date", { date });
  if (day === yesterday) return w("calendar.yesterday_date", { date });
  return `${new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" }).format(at)} · ${date}`;
}

/** A day's heading, as the Mac's `Record.dayHeading`: its title, then what it spent, in capitals. */
export const dayHeading = (title, spent, lang) => [title, spent].filter(Boolean).join(" · ").toLocaleUpperCase(lang);

/** The Record's path: what's searched, cut at what tafs cloud takes, and the cursor of the same search. */
export function recordPath(q = "", cursor) {
  // tafs cloud counts UTF-16 units; a pair is never cut in two.
  let cut = String(q).slice(0, LONGEST_SEARCH);
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1);
  const p = new URLSearchParams({ q: cut });
  if (cursor) p.set("cursor", cursor);
  return `/v1/record?${p}`;
}

/** The day ranges Export receipts offers, as the iPad's `ExportReceiptsRow.days`. */
export const EXPORT_DAYS = Object.freeze([7, 30, 90]);

/**
 * Whether this person sees every taf's Record (oversees or manages each), as the iPad's `seesEveryTaf`: what Export
 * receipts needs. tafs cloud still decides (403). No taf, or a taf KIFF's access doesn't name, is no.
 */
export function seesEveryTaf(tafs, access) {
  return tafs.length > 0 && tafs.every((t) => Boolean(t.agent && (access?.[t.agent]?.oversee || access?.[t.agent]?.manage)));
}

/** The last `count` days, today among them, as calendar days in `timeZone` (`YYYY-MM-DD`), as the iPad's `range`. */
export function exportRange(count, today, timeZone) {
  const day = (d) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const to = day(today);
  // Step back from noon of today's calendar day, so a change of clock never lands on the wrong day.
  const [y, mo, d] = to.split("-").map(Number);
  const from = new Date(Date.UTC(y, mo - 1, d - (count - 1), 12)).toISOString().slice(0, 10);
  return { from, to };
}

/** tafs cloud's receipts export for `from` to `to` (at most 92 days). */
export const exportPath = (from, to) => `/v1/record/receipts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

/**
 * The export as two files, as the iPad's `exportReceipts`: tafs cloud's answer exactly as it came (KIFF's receipts as
 * issued), and its CSV, named for the range tafs cloud says it covers. Undefined when the answer isn't an object.
 */
export function readExport(text, from, to) {
  let a;
  try { a = JSON.parse(text); } catch { return undefined; }
  if (!isObj(a)) return undefined;
  const span = { from: filled(a.from) ?? from, to: filled(a.to) ?? to };
  const stem = `receipts-${span.from}-to-${span.to}`.replace(/[^\w.-]/g, "_");
  const missing = Number.isInteger(a.missing) && a.missing > 0 ? a.missing : 0;
  return {
    missing,
    files: [
      { name: `${stem}.json`, type: "application/json", text },
      { name: `${stem}.csv`, type: "text/csv", text: isStr(a.csv) ? a.csv : "" },
    ],
  };
}
