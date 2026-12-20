// A taf's Activity tab as the Mac draws it (tafs-macos docs/taf.md, "Activity and Setup" and "Runs"): what waits on the
// Card for want of a unit, its work (`GET /v1/tafs/{id}/work`), its runs and the runs it kept (`…/work/runs`), then its
// calls by day (`…/activity`). Every line is tafs cloud's, drawn as sent: the page words no call, no part and no filter.

import { readRecordEntry } from "./record.js";

const line = (v) => (typeof v === "string" && v.trim() ? v : undefined);
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
/** An optional field: absent or null is none; any other type doesn't read. */
const optStr = (v) => v === undefined || v === null || isStr(v);
const when = (v) => (isStr(v) && !Number.isNaN(Date.parse(v)) ? v : undefined);
/** Each item read on its own: one that doesn't read is left out, never the list. */
const each = (v, read) => (Array.isArray(v) ? v.map(read).filter(Boolean) : []);

/** A call's next step (`next`, kiff/tafs#476): its kind, its words and Ask Coach's message; undefined for none or one that doesn't read. */
function readNext(n) {
  if (!isObj(n) || !isStr(n.kind) || !line(n.words)) return undefined;
  return { kind: n.kind, words: n.words, message: line(n.message) };
}

/** One call of the Activity (the Mac's `TafActivity.Entry`): its id, kind and title, and what else tafs cloud sent with it. */
export function readEntry(e) {
  if (!isObj(e) || !isStr(e.id) || !isStr(e.kind) || !isStr(e.title)) return undefined;
  if (!optStr(e.detail) || !optStr(e.time) || !optStr(e.amount_text)) return undefined;
  return { id: e.id, kind: e.kind, title: e.title, detail: line(e.detail), time: line(e.time), amountText: line(e.amount_text), next: readNext(e.next),
    sheet: sheetOf(e) };
}

/**
 * The call as the Record reads it, for its sheet, as the iPad's `SourceActivityRow.evidence`: KIFF's call with tafs cloud's
 * kind, title, detail and amount, its receipt and its report. Only a call KIFF names a taf for opens a sheet (the iPad's
 * evidence needs the call's actor); its taf is the page's, set when the sheet opens. Undefined for none.
 */
function sheetOf(e) {
  const read = readRecordEntry({ ...e, taf: { id: "", name: "" } });
  return read?.hasActor ? read : undefined;
}

/** What waits on the Card for want of a unit (`card_unit_exceptions`): title, words and history. */
function readException(x) {
  if (!isObj(x) || !isStr(x.id) || !line(x.title) || !optStr(x.words) || !optStr(x.history)) return undefined;
  return { id: x.id, title: x.title, words: line(x.words), history: line(x.history) };
}

/**
 * A page of the Activity (the Mac's `TafActivity`): its calls by day (`groups`, else `entries` as one list), its filters,
 * the filter it's for, its end and its next page's cursor. Undefined with neither `groups` nor `entries`: unreadable.
 */
export function readActivity(a) {
  if (!isObj(a)) return undefined;
  let groups;
  if (Array.isArray(a.groups)) {
    groups = a.groups.map((g) => {
      if (!isObj(g) || !isStr(g.id)) return undefined;
      const entries = each(g.entries, readEntry);
      return entries.length ? { id: g.id, title: line(g.title) ?? "", entries } : undefined;
    }).filter(Boolean);
  } else if (Array.isArray(a.entries)) {
    const entries = each(a.entries, readEntry);
    groups = entries.length ? [{ id: "all", title: "", entries }] : [];
  } else return undefined;
  return {
    groups,
    filters: each(a.filters, (f) => (isObj(f) && isStr(f.id) && line(f.title) ? { id: f.id, title: f.title } : undefined)),
    filter: line(a.filter) ?? "all",
    endWords: line(a.end_words),
    nextCursor: line(a.next_cursor),
    exceptions: each(a.card_unit_exceptions, readException),
  };
}

/**
 * The next page after the pages read, as the Mac adds it: a first day with no title carries on the last day; a call
 * already listed isn't listed twice; the end and the cursor are the new page's.
 */
export function appendActivity(read, next) {
  const groups = read.groups.map((g) => ({ ...g, entries: [...g.entries] }));
  const listed = new Set(groups.flatMap((g) => g.entries.map((e) => e.id)));
  const fresh = (entries) => entries.filter((e) => !listed.has(e.id) && listed.add(e.id));
  let rest = next.groups;
  if (rest.length && !rest[0].title && groups.length) {
    groups[groups.length - 1].entries.push(...fresh(rest[0].entries));
    rest = rest.slice(1);
  }
  for (const g of rest) {
    const entries = fresh(g.entries);
    if (entries.length) groups.push({ id: g.id, title: g.title, entries });
  }
  return { ...read, groups, endWords: next.endWords, nextCursor: next.nextCursor };
}

/** A call's tone, as the iPad's `RecordEntry.Kind.color`: done and approved green; refused, not done and revoked red; any other amber. */
export function entryTone(kind) {
  if (kind === "done" || kind === "approved") return "ok";
  if (kind === "refused" || kind === "not_done" || kind === "revoked") return "no";
  return "amber";
}

/** A taf's health as tafs cloud reads it (`health`): its level, and each line on its own, one that isn't words left out. */
export function readHealth(h) {
  if (!isObj(h)) return undefined;
  return { level: line(h.level) ?? "healthy", lines: Array.isArray(h.lines) ? h.lines.filter((l) => line(l)) : [] };
}

/** Not healthy, with tafs cloud's lines for why (the iPad's `needsAttention`). */
export const needsAttention = (health) => Boolean(health) && health.level !== "healthy" && health.lines.length > 0;

/** Where a run's result went (the Mac's `TafRuns.Delivery`), and the place Send again names: the door's reply, or the place's own key. */
function readDelivery(d) {
  if (!isObj(d)) return undefined;
  const place = isStr(d.place) ? d.place : "door_reply";
  const key = isStr(d.key) ? d.key : undefined;
  return { place, key, state: isStr(d.state) ? d.state : "", line: isStr(d.line) ? d.line : "", sendAgain: d.send_again === true,
    sendPlace: place === "door_reply" ? "door_reply" : (key ?? "door_reply") };
}

/** One run (the Mac's `TafRuns.Request`): its id and time are needed; its state, line, what it used and where its result went aren't. */
export function readRequest(r) {
  if (!isObj(r) || !isStr(r.id) || !when(r.at)) return undefined;
  return { id: r.id, at: r.at, state: isStr(r.state) ? r.state : "", line: isStr(r.line) ? r.line : "",
    credits: isObj(r.credits) ? line(r.credits.words) : undefined, deliveries: each(r.deliveries, readDelivery) };
}

/** A firing that started no run (the Mac's `TafRuns.Skipped`): when it was due, why, and tafs cloud's words, each needed. */
export function readSkipped(s) {
  if (!isObj(s) || !when(s.due) || !isStr(s.why) || !isStr(s.words)) return undefined;
  return { due: s.due, why: s.why, words: s.words };
}

/** Runs and skipped firings, each in its place by time, newest first; at the same time, in the order sent. */
export function workRows(requests, skipped = []) {
  const rows = [...requests.map((r) => ({ request: r, at: r.at })), ...skipped.map((s) => ({ skipped: s, at: s.due }))];
  return rows.map((row, i) => ({ row, i })).sort((a, b) => Date.parse(b.row.at) - Date.parse(a.row.at) || a.i - b.i).map((x) => x.row);
}

/** Where the taf's work stands (the Mac's `TafWork`), or undefined for an answer that isn't one. */
export function readWork(a) {
  if (!isObj(a)) return undefined;
  const oldest = isObj(a.oldest_waiting) && line(a.oldest_waiting.words) ? { words: a.oldest_waiting.words, late: a.oldest_waiting.late === true } : undefined;
  const hours = isObj(a.promise) && Number.isInteger(a.promise.hours) && a.promise.hours > 0 ? a.promise.hours : undefined;
  return { line: isObj(a.summary) ? line(a.summary.line) : undefined, requests: each(a.requests, readRequest), skipped: each(a.skipped, readSkipped),
    health: readHealth(a.health), oldestWaiting: oldest, promiseHours: hours };
}

/** The work's line above its health: none when it's the health's first reason, so the page says it once (the Mac's `shownLine`). */
export function shownLine(work, health) {
  if (!work?.line) return undefined;
  if (needsAttention(health) && health.lines[0].startsWith(work.line)) return undefined;
  return work.line;
}

/** The hours a case may wait, as the owner picks them; tafs cloud checks the range (1 to 168). */
export const PROMISE_CHOICES = Object.freeze([1, 2, 4, 8, 24, 48, 168]);

/** A promise in words: whole days as days, anything else in hours; none is Not set. tafs cloud gets hours all the same. */
export function promiseWords(hours, w) {
  if (!hours) return w("work.answer_within_none");
  return hours >= 24 && hours % 24 === 0 ? w.count("work.answer_within_days", hours / 24) : w.count("work.answer_within_hours", hours);
}

/**
 * A page of the runs it kept (the Mac's `TafRuns.Page`): its runs, heading and "see all" line are needed; its cursor, end
 * and skipped firings aren't. Undefined when it doesn't read.
 */
export function readRunsPage(a) {
  if (!isObj(a) || !Array.isArray(a.requests) || !line(a.title) || !line(a.more_title)) return undefined;
  return { requests: each(a.requests, readRequest), title: a.title, moreTitle: a.more_title, nextCursor: line(a.next_cursor),
    endWords: line(a.end_words), skipped: each(a.skipped, readSkipped) };
}

/**
 * When it runs next (the Mac's `RunsPanel.next`): Paused by tafs cloud's `status`, never Home's state; else tafs cloud's
 * next-run words; else "Next run at 14:05"; else On its schedule. A taf that works from its chat has tafs cloud's line for
 * it, else the app's.
 */
export function runsLine(taf, w, time) {
  if (taf.unscheduled) return taf.workLine ?? w("taf.works_from_chat");
  if (taf.status === "paused") return w("taf.state.paused");
  if (taf.nextRunWords) return taf.nextRunWords;
  if (taf.nextRun && !Number.isNaN(Date.parse(taf.nextRun))) return w("taf.next_run_at", { time: time(taf.nextRun) });
  return w("taf.on_its_schedule");
}

/** What Run now answered: the run it started, or tafs cloud's words for why it started none. */
export function readRunNow(a) {
  if (!isObj(a)) return undefined;
  if (isStr(a.session) && a.session) return { session: a.session };
  return { words: line(a.words) };
}
