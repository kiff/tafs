import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readActivity, appendActivity, entryTone, readHealth, needsAttention, readWork, workRows, shownLine, promiseWords, PROMISE_CHOICES,
  readRunsPage, runsLine, readRunNow, readRequest, readSkipped } from "../src/activity.js";
import { readHome } from "../src/home.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url), "utf8")).answer;
const w = (k, v = {}) => (Object.keys(v).length ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
w.count = (k, n, v = {}) => w(k, { count: n, ...v });

test("tafs cloud's Activity reads as sent: its calls by day, its filters, its end, and nothing waiting on the Card", () => {
  const a = readActivity(contract("taf-activity.json"));
  assert.equal(a.groups.length, 1);
  assert.equal(a.groups[0].title, "Today");
  const { sheet, ...line } = a.groups[0].entries[0];
  assert.deepEqual(line, { id: "510f2ea5-2afc-5ec7-84d0-52e3104c4479", kind: "done", title: "Read a case", detail: "Done, within its Card",
    time: "12:00", amountText: undefined, next: undefined });
  // KIFF's call names its taf, so it opens its sheet: the Record's own line, its taf the page's.
  assert.equal(sheet.id, line.id);
  assert.equal(sheet.action, "read_case");
  assert.equal(sheet.at, "2026-11-01T12:00:00.000Z");
  assert.equal(sheet.hasActor, true);
  assert.deepEqual(a.filters.map((f) => f.id), ["all", "done", "held", "refused"]);
  assert.equal(a.filter, "all");
  assert.equal(a.endWords, "Nothing older in this view");
  assert.equal(a.nextCursor, undefined);
  assert.deepEqual(a.exceptions, []);
});

test("an Activity with neither groups nor entries is unreadable; a call, a day or a filter that doesn't read is left out", () => {
  assert.equal(readActivity({ filters: [] }), undefined);
  assert.equal(readActivity(null), undefined);
  const a = readActivity({
    groups: [
      { id: "d1", title: "Today", entries: [{ id: "a", kind: "done", title: "Sent" }, { id: "b", kind: "done" }, { id: "c", kind: "held", title: "Held", detail: 3 }] },
      { title: "No id", entries: [{ id: "x", kind: "done", title: "x" }] },
      { id: "d2", title: "Yesterday", entries: [] },
    ],
    filters: [{ id: "all", title: "All" }, { id: "x" }, "held"],
    card_unit_exceptions: [{ id: "e1", title: "Refunds wait for a unit", words: "KIFF can't count it", history: null }, { id: "e2" }],
    next_cursor: "c2",
  });
  assert.deepEqual(a.groups.map((g) => [g.id, g.entries.map((e) => e.id)]), [["d1", ["a"]]]);
  assert.deepEqual(a.filters, [{ id: "all", title: "All" }]);
  assert.deepEqual(a.exceptions, [{ id: "e1", title: "Refunds wait for a unit", words: "KIFF can't count it", history: undefined }]);
  assert.equal(a.nextCursor, "c2");
  // `entries` alone is one untitled list.
  assert.deepEqual(readActivity({ entries: [{ id: "a", kind: "done", title: "Sent", amount_text: "€12.00" }] }).groups,
    [{ id: "all", title: "", entries: [{ id: "a", kind: "done", title: "Sent", detail: undefined, time: undefined, amountText: "€12.00", next: undefined, sheet: undefined }] }]);
  assert.deepEqual(readActivity({ entries: [] }).groups, []);
});

test("a call opens its sheet only when KIFF's call names its taf, as the iPad's SourceActivityRow; the line reads either way", () => {
  const call = { proposal_id: "p1", actor_id: "agent-1", action_name: "refund", outcome: "allowed",
    receipt: { trace_id: "tr-1", status: "done" }, amount: { value: "20.00", unit: "EUR" } };
  const entry = (over = {}) => ({ id: "c1", at: "2026-11-01T12:00:00.000Z", kind: "done", title: "Refund", detail: "Done", time: "12:00",
    amount_text: "€20.00", call, report: { trace_id: "tr-1", at: "2026-11-01T12:00:00.000Z" }, ...over });
  const read = (e) => readActivity({ entries: [e] }).groups[0].entries[0];
  const sheet = read(entry()).sheet;
  assert.deepEqual(sheet.receipt, { traceId: "tr-1", status: "done" });
  assert.deepEqual(sheet.amount, { value: "20.00", unit: "EUR" });
  assert.equal(sheet.amountText, "€20.00");
  assert.equal(sheet.report.traceId, "tr-1");
  assert.deepEqual(sheet.taf, { id: "", name: "" }, "its taf is set by the page it opens on");
  // No actor, no call, no time, or no detail: the line stays, with no sheet.
  assert.equal(read(entry({ call: { ...call, actor_id: undefined } })).sheet, undefined);
  assert.equal(read(entry({ call: undefined })).sheet, undefined);
  assert.equal(read(entry({ at: "yesterday" })).sheet, undefined);
  const noDetail = read(entry({ detail: undefined }));
  assert.equal(noDetail.title, "Refund");
  assert.equal(noDetail.sheet, undefined);
});

test("a call's next step reads with its kind and words, else it's none and the call stays", () => {
  const read = (next) => readActivity({ entries: [{ id: "a", kind: "not_done", title: "Not done", next }] }).groups[0].entries[0].next;
  assert.deepEqual(read({ kind: "reconnect", words: "Sign in to Gmail again", tool: "gmail" }), { kind: "reconnect", words: "Sign in to Gmail again", message: undefined });
  assert.deepEqual(read({ kind: "ask_coach", words: "Ask Coach", message: "Why didn't it send?" }), { kind: "ask_coach", words: "Ask Coach", message: "Why didn't it send?" });
  assert.equal(read({ kind: "reconnect", words: " " }), undefined);
  assert.equal(read("reconnect"), undefined);
});

test("the next page carries on the last day when its first has no title, lists no call twice, and takes the new end", () => {
  const first = readActivity({ groups: [{ id: "d1", title: "Today", entries: [{ id: "a", kind: "done", title: "A" }] }], next_cursor: "c2" });
  const next = readActivity({ groups: [
    { id: "d1", title: "", entries: [{ id: "a", kind: "done", title: "A" }, { id: "b", kind: "done", title: "B" }] },
    { id: "d0", title: "Yesterday", entries: [{ id: "b", kind: "done", title: "B" }, { id: "c", kind: "held", title: "C" }] },
  ], end_words: "Nothing older in this view" });
  const both = appendActivity(first, next);
  assert.deepEqual(both.groups.map((g) => [g.title, g.entries.map((e) => e.id)]), [["Today", ["a", "b"]], ["Yesterday", ["c"]]]);
  assert.equal(both.nextCursor, undefined);
  assert.equal(both.endWords, "Nothing older in this view");
  assert.deepEqual(first.groups[0].entries.map((e) => e.id), ["a"], "the pages read aren't changed");
});

test("a call's dot: done and approved green; refused, not done and revoked red; held, sending and any other amber", () => {
  for (const k of ["done", "approved"]) assert.equal(entryTone(k), "ok");
  for (const k of ["refused", "not_done", "revoked"]) assert.equal(entryTone(k), "no");
  for (const k of ["held", "sending", "unknown", "new"]) assert.equal(entryTone(k), "amber");
});

test("Home's health reads each line on its own, and needs the person only when it isn't healthy and says why", () => {
  const taf = readHome(contract("home.json")).tafs[0];
  assert.equal(taf.health.level, "failing");
  assert.equal(taf.health.lines.length, 1);
  assert.equal(needsAttention(taf.health), true);
  assert.equal(taf.status, "active");
  assert.equal(readHome(contract("home-paused.json")).tafs[0].status, "paused");
  assert.deepEqual(readHealth({ level: "at_risk", lines: ["One", 2, " ", "Two"] }), { level: "at_risk", lines: ["One", "Two"] });
  assert.equal(needsAttention(readHealth({ level: "at_risk", lines: [] })), false);
  assert.equal(needsAttention(readHealth({ lines: ["x"] })), false, "no level reads as healthy");
  assert.equal(readHealth("failing"), undefined);
});

const WORK = {
  summary: { status: "idle", line: "Its last 2 checks found work too big for one run", needs_you: 1 },
  requests: [
    { id: "r1", at: "2026-11-01T09:00:00.000Z", state: "done", line: "Answered 2 cases",
      deliveries: [{ place: "door_reply", state: "not_sent", line: "The reply wasn't sent", send_again: true }, { place: "sheet", key: "pl_1", state: "sent", line: "Added to the sheet" }] },
    { id: "r2", at: "2026-11-01T11:00:00.000Z", state: "needs_you", line: "Waiting for you", deliveries: [], credits: { credits: 3, counted: true, words: "Used 3 credits" } },
    { id: "bad", state: "done" },
  ],
  skipped: [{ due: "2026-11-01T10:00:00.000Z", why: "busy", words: "10:00 skipped: the last run was still working" }, { due: "2026-11-01T08:00:00.000Z", why: "missed" }],
  health: { level: "failing", lines: ["Its last 2 checks found work too big for one run, so nothing ran."] },
  oldest_waiting: { words: "Oldest case waiting 5 h", late: true },
  promise: { hours: 4 },
};

test("its work reads as tafs cloud sends it: a request or a skipped firing that doesn't read is left out", () => {
  const work = readWork(WORK);
  assert.deepEqual(work.requests.map((r) => r.id), ["r1", "r2"]);
  assert.deepEqual(work.requests[0].deliveries.map((d) => [d.sendAgain, d.sendPlace]), [[true, "door_reply"], [false, "pl_1"]]);
  assert.equal(work.requests[1].credits, "Used 3 credits");
  assert.equal(work.skipped.length, 1);
  assert.deepEqual(work.oldestWaiting, { words: "Oldest case waiting 5 h", late: true });
  assert.equal(work.promiseHours, 4);
  assert.equal(readWork({ promise: { hours: 0 }, oldest_waiting: { words: " " } }).promiseHours, undefined);
  assert.equal(readWork({ oldest_waiting: { words: " " } }).oldestWaiting, undefined);
  assert.equal(readRequest({ id: "x", at: "not a time" }), undefined);
  assert.equal(readSkipped({ due: "2026-11-01T08:00:00Z", why: "busy" }), undefined);
});

test("runs and skipped firings each in their place by time, newest first; at the same time, in the order sent", () => {
  const work = readWork(WORK);
  assert.deepEqual(workRows(work.requests, work.skipped).map((r) => r.request?.id ?? r.skipped.why), ["r2", "busy", "r1"]);
  const at = "2026-11-01T09:00:00.000Z";
  assert.deepEqual(workRows([{ id: "a", at }], [{ due: at, why: "x" }]).map((r) => r.request?.id ?? r.skipped.why), ["a", "x"]);
});

test("the work's line is said once: none when it's its health's first reason", () => {
  const work = readWork(WORK);
  assert.equal(shownLine(work, work.health), undefined);
  assert.equal(shownLine(work, readHealth({ level: "healthy", lines: ["x"] })), work.line);
  assert.equal(shownLine({ line: "Next run Thu 19:00" }, work.health), "Next run Thu 19:00");
  assert.equal(shownLine({}, work.health), undefined);
});

test("Answer within: whole days as days, any other count in hours, none Not set", () => {
  assert.deepEqual(PROMISE_CHOICES, [1, 2, 4, 8, 24, 48, 168]);
  assert.equal(promiseWords(undefined, w), "work.answer_within_none");
  assert.equal(promiseWords(4, w), "work.answer_within_hours(count=4)");
  assert.equal(promiseWords(24, w), "work.answer_within_days(count=1)");
  assert.equal(promiseWords(168, w), "work.answer_within_days(count=7)");
  assert.equal(promiseWords(36, w), "work.answer_within_hours(count=36)");
});

test("the runs it kept need their heading and see-all line; skipped firings and the end are optional", () => {
  const page = readRunsPage({ requests: [WORK.requests[0]], title: "Its runs", more_title: "See all runs", skipped: WORK.skipped });
  assert.equal(page.title, "Its runs");
  assert.equal(page.requests.length, 1);
  assert.equal(page.skipped.length, 1);
  assert.equal(page.endWords, undefined);
  assert.equal(readRunsPage({ requests: [], title: "Its runs" }), undefined);
  assert.equal(readRunsPage({ title: "Its runs", more_title: "See all" }), undefined);
});

test("when it runs next: its chat, Paused by tafs cloud's status, tafs cloud's words, a time, else On its schedule", () => {
  const time = () => "14:05";
  assert.equal(runsLine({ unscheduled: true }, w, time), "taf.works_from_chat");
  assert.equal(runsLine({ unscheduled: true, workLine: "Works from its doors and its chat" }, w, time), "Works from its doors and its chat");
  assert.equal(runsLine({ status: "paused", state: "waiting", nextRunWords: "Next run Thu" }, w, time), "taf.state.paused");
  assert.equal(runsLine({ state: "paused", nextRunWords: "Next run Thu" }, w, time), "Next run Thu", "Home's state isn't its status");
  assert.equal(runsLine({ nextRun: "2026-11-01T13:05:00Z" }, w, time), "taf.next_run_at(time=14:05)");
  assert.equal(runsLine({ nextRun: "soon" }, w, time), "taf.on_its_schedule");
  assert.equal(runsLine({}, w, time), "taf.on_its_schedule");
});

test("Run now's answer: the run it started, or tafs cloud's words for why it started none", () => {
  assert.deepEqual(readRunNow({ session: "s1" }), { session: "s1" });
  assert.deepEqual(readRunNow({ words: "It found nothing new to do." }), { words: "It found nothing new to do." });
  assert.deepEqual(readRunNow({ words: " " }), { words: undefined });
  assert.equal(readRunNow(null), undefined);
});
