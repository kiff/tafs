import { test } from "node:test";
import assert from "node:assert/strict";
import { readRecordPage, readRecordEntry, merged, only, keeping, days, dayTitle, dayHeading, tone, opensSheet, shown, pageIsEmpty, recordPath } from "../src/record.js";

const entry = (over = {}) => ({ id: "r1", at: "2026-12-19T09:12:00Z", kind: "done", title: "Paid", detail: "Within its Card · done", time: "09:12", taf: { id: "t1", name: "Rae" }, ...over });

test("a page reads whole or not at all: one call that doesn't read makes it unreadable", () => {
  assert.ok(readRecordPage({ entries: [entry()] }));
  for (const bad of [{ id: 7 }, { at: "not a time" }, { kind: undefined }, { detail: null }, { time: undefined }, { taf: { name: "Rae" } }, { taf: "t1" }]) {
    assert.equal(readRecordPage({ entries: [entry(), entry(bad)] }), undefined, JSON.stringify(bad));
    assert.equal(readRecordPage({ entries: [], groups: [{ id: "d", entries: [entry(bad)] }] }), undefined);
  }
  assert.equal(readRecordPage({}), undefined);
  assert.equal(readRecordPage({ entries: [], groups: "x" }), undefined);
  assert.equal(readRecordPage({ entries: [], groups: [{ title: "no id" }] }), undefined);
});

test("what may be missing reads as the Mac's: a taf's name, a group's title and calls, the hint, the words", () => {
  const p = readRecordPage({ entries: [entry({ taf: { id: "t1" } })], groups: [{ id: "d" }] });
  assert.equal(p.entries[0].taf.name, "");
  assert.deepEqual(p.groups, [{ id: "d", title: "", entries: [] }]);
  assert.equal(p.hint, "");
  assert.equal(p.nextCursor, undefined);
  const e = readRecordEntry(entry({ amount_text: "  ", about: "Order 1042", call: { read_only: true }, next: { kind: "reconnect" } }));
  assert.equal(e.amountText, undefined);
  assert.equal(e.about, "Order 1042");
  assert.equal(e.readOnly, true);
  assert.equal(e.next, undefined);
});

test("tafs cloud's groups are shown, or every call as one; the next page joins a group already shown", () => {
  const a = entry({ id: "a" }), b = entry({ id: "b" }), c = entry({ id: "c" });
  const only1 = readRecordPage({ entries: [a] });
  assert.deepEqual(shown(only1).map((g) => g.id), ["all"]);
  const p1 = readRecordPage({ entries: [a, b], groups: [{ id: "d1", title: "D1", entries: [a, b] }], next_cursor: "x" });
  const p2 = readRecordPage({ entries: [c], groups: [{ id: "d1", title: "D1", entries: [c] }, { id: "d2", entries: [] }] });
  const all = merged(shown(p1), p2);
  assert.deepEqual(all.map((g) => [g.id, g.entries.map((e) => e.id)]), [["d1", ["a", "b", "c"]], ["d2", []]]);
  assert.equal(pageIsEmpty(readRecordPage({ entries: [], groups: [{ id: "d" }] })), true);
});

test("the filters and the taf chip keep the iPad's kinds, and a group left empty goes", () => {
  const read = (over) => readRecordEntry(entry(over));
  const groups = [{ id: "d", title: "", entries: [
    read({ id: "paid", amount_text: "€1" }), read({ id: "free" }), read({ id: "approved", kind: "approved", amount_text: "€2" }),
    read({ id: "no", kind: "refused", amount_text: "€3" }), read({ id: "nd", kind: "not_done" }), read({ id: "rv", kind: "revoked" }),
    read({ id: "h", kind: "held" }), read({ id: "s", kind: "sending" }), read({ id: "u", kind: "unknown" }),
    read({ id: "other", taf: { id: "t2", name: "Bo" } }),
  ] }];
  const ids = (f) => keeping(f, groups).flatMap((g) => g.entries.map((e) => e.id));
  assert.deepEqual(ids("money_moved"), ["paid", "approved"]);
  assert.deepEqual(ids("stopped"), ["no", "nd", "rv"]);
  assert.deepEqual(ids("waiting"), ["h", "s", "u"]);
  assert.equal(ids("all").length, 10);
  assert.deepEqual(only("t2", groups).flatMap((g) => g.entries.map((e) => e.id)), ["other"]);
  assert.deepEqual(only("t3", groups), []);
  assert.deepEqual(["done", "approved", "started", "refused", "revoked", "not_done", "in_tafs", "held", "x"].map(tone), ["ok", "ok", "ok", "no", "no", "no", "dim", "amber", "amber"]);
  assert.equal(opensSheet(read({ kind: "in_tafs" })), false);
  assert.equal(opensSheet(read({ kind: "held" })), true);
});

test("the days are the zone's, newest first, whichever group a call came in; under All a day's reads go apart", () => {
  const read = (over) => readRecordEntry(entry(over));
  const groups = [{ id: "g1", entries: [read({ id: "late", at: "2026-12-19T23:30:00Z" }), read({ id: "r", at: "2026-12-19T10:00:00Z", call: { read_only: true } })] },
    { id: "g2", entries: [read({ id: "early", at: "2026-12-19T00:30:00Z" })] }];
  const paris = days(groups, { timeZone: "Europe/Paris", foldingReads: true });
  assert.deepEqual(paris.map((d) => [d.day, d.entries.map((e) => e.id), d.reads.map((e) => e.id)]), [["2026-12-20", ["late"], []], ["2026-12-19", ["early"], ["r"]]]);
  const ny = days(groups, { timeZone: "America/New_York" });
  assert.deepEqual(ny.map((d) => [d.day, d.entries.map((e) => e.id)]), [["2026-12-19", ["late", "r"]], ["2026-12-18", ["early"]]]);
});

test("a day's title is Today, Yesterday or its weekday, with its date, in capitals", () => {
  const w = (k, v) => ({ "calendar.today_date": `Today · ${v.date}`, "calendar.yesterday_date": `Yesterday · ${v.date}` })[k];
  const now = new Date("2026-12-19T23:30:00Z");
  const at = (day, zone = "Europe/Paris") => dayHeading(dayTitle(day, { now, timeZone: zone, lang: "en", w }), undefined, "en");
  assert.equal(at("2026-12-20"), "TODAY · DEC 20");
  assert.equal(at("2026-12-19"), "YESTERDAY · DEC 19");
  assert.equal(at("2026-12-16"), "WEDNESDAY · DEC 16");
  assert.equal(at("2026-12-19", "UTC"), "TODAY · DEC 19");
  assert.equal(dayHeading("Today · Dec 20", "€640 spent", "en"), "TODAY · DEC 20 · €640 SPENT");
});

test("a search is cut at what tafs cloud takes, never inside a pair, and carries its cursor", () => {
  assert.equal(recordPath(), "/v1/record?q=");
  assert.equal(recordPath("order 1042", "c/1"), "/v1/record?q=order+1042&cursor=c%2F1");
  assert.equal(new URLSearchParams(recordPath("x".repeat(150)).split("?")[1]).get("q").length, 100);
  const q = new URLSearchParams(recordPath("x".repeat(99) + "😀").split("?")[1]).get("q");
  assert.equal(q, "x".repeat(99));
});

import { EXPORT_DAYS, seesEveryTaf, exportRange, exportPath, readExport } from "../src/record.js";

test("Export receipts is offered only to someone who oversees or manages every listed taf, as the iPad's seesEveryTaf", () => {
  const tafs = [{ id: "t1", agent: "rae" }, { id: "t2", agent: "ben" }];
  const access = (ben) => ({ rae: { use: true, oversee: true, manage: false }, ben });
  assert.equal(seesEveryTaf(tafs, access({ use: true, oversee: false, manage: true })), true);
  assert.equal(seesEveryTaf(tafs, access({ use: true, oversee: false, manage: false })), false);
  assert.equal(seesEveryTaf(tafs, access(undefined)), false);
  assert.equal(seesEveryTaf([{ id: "t3" }], access({})), false, "a taf with no agent");
  assert.equal(seesEveryTaf([], access({})), false, "no taf");
  assert.equal(seesEveryTaf(tafs, undefined), false);
  assert.deepEqual(EXPORT_DAYS, [7, 30, 90]);
});

test("a range is the last N calendar days in the account's zone, today among them", () => {
  // 23:30 on 1 March in New York is already 2 March in UTC.
  const late = new Date("2026-03-02T04:30:00Z");
  assert.deepEqual(exportRange(7, late, "America/New_York"), { from: "2026-02-23", to: "2026-03-01" });
  assert.deepEqual(exportRange(7, late, "UTC"), { from: "2026-02-24", to: "2026-03-02" });
  assert.deepEqual(exportRange(1, late, "UTC"), { from: "2026-03-02", to: "2026-03-02" });
  // Across a clock change (Paris, 29 March) and a year's end.
  assert.deepEqual(exportRange(30, new Date("2026-04-05T10:00:00Z"), "Europe/Paris"), { from: "2026-03-07", to: "2026-04-05" });
  assert.deepEqual(exportRange(90, new Date("2027-01-10T10:00:00Z"), "UTC"), { from: "2026-10-13", to: "2027-01-10" });
  assert.equal(exportPath("2026-02-23", "2026-03-01"), "/v1/record/receipts?from=2026-02-23&to=2026-03-01");
});

test("the export is two files: tafs cloud's answer exactly as sent, and its CSV, named for the range it covers", () => {
  const text = '{"from":"2026-02-23","to":"2026-03-01","receipts":[{"trace_id":"tr_1"}],  "csv":"at,taf\\n1,Rae\\n","missing":2}';
  const x = readExport(text, "a", "b");
  assert.equal(x.missing, 2);
  assert.deepEqual(x.files.map((f) => [f.name, f.type]), [["receipts-2026-02-23-to-2026-03-01.json", "application/json"], ["receipts-2026-02-23-to-2026-03-01.csv", "text/csv"]]);
  assert.equal(x.files[0].text, text, "the bytes as sent, never re-encoded");
  assert.equal(x.files[1].text, "at,taf\n1,Rae\n");
  // What it leaves out reads as the iPad's: the range asked, no CSV, none missing.
  const bare = readExport("{}", "2026-01-01", "2026-01-07");
  assert.equal(bare.files[0].name, "receipts-2026-01-01-to-2026-01-07.json");
  assert.equal(bare.files[1].text, "");
  assert.equal(bare.missing, 0);
  assert.equal(readExport('{"missing":-1}', "a", "b").missing, 0);
  assert.equal(readExport('{"from":"../x","to":"y"}', "a", "b").files[0].name, "receipts-.._x-to-y.json", "a name is only a name");
  for (const bad of ["", "nope", "[]", "null", "7"]) assert.equal(readExport(bad, "a", "b"), undefined, bad);
});
