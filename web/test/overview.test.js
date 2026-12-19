import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { written, cardLine, windowNow, readRuns, readReport, latestRun, lastResultLine, lastRanLine, readLabels, labelIDs, labelsOf, filtered, readGroups, readMembers, readGrants, usedBy } from "../src/overview.js";
import { readHome } from "../src/home.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url), "utf8")).answer;
const w = (k, v = {}) => (Object.keys(v).length ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
w.lang = "en";
w.count = (k, n, v = {}) => w(k, { count: n, ...v });
const time = (iso) => `T${iso.slice(11, 16)}`;

test("money as the language writes it: whole amounts without zeros, a currency's code, another unit after", () => {
  assert.equal(written({ minor: 196000, unit: "EUR", scale: 2 }, "en"), "€1,960");
  assert.equal(written({ minor: 1250, unit: "EUR", scale: 2 }, "en"), "€12.50");
  assert.equal(written({ minor: 1250, unit: "credits", scale: 2 }, "en"), "12.50 credits");
  assert.equal(written({ minor: 7, scale: 0 }, "en"), "7");
  assert.equal(written({ minor: 196000, unit: "EUR", scale: 2 }, "fr").replace(/\s/g, " "), "1 960 €");
});

test("the Card's line from tafs cloud's own Home: what's left of its money today", () => {
  const home = readHome(contract("home.json"));
  assert.equal(cardLine(home.tafs[0].cards[0], w), "€800 card.hero.left_of(window=card.window.today,limit=€1,000)");
});

test("the Card's line: money or nothing, else its calls; a window the app doesn't know in tafs cloud's words", () => {
  const eur = (minor) => ({ minor, unit: "EUR", scale: 2 });
  assert.equal(cardLine({ total: { limit: eur(1000), used: null, window: "week" }, calls: { limit: 5, used: 1 } }, w), undefined, "never its calls in place of money it couldn't read");
  assert.equal(cardLine({ total: { limit: eur(1000), used: { minor: 1, unit: "USD", scale: 2 } } }, w), undefined);
  assert.equal(cardLine({ total: { limit: eur(1000), used: eur(5000), window: "week" } }, w), "€0 card.hero.left_of(window=card.window.this_week,limit=€10)");
  assert.equal(cardLine({ calls: { limit: 20, used: 3, window: "fortnight", window_words: { now: "this fortnight" } } }, w), "17 card.hero.calls_left_of(count=17,window=this fortnight,limit=20)");
  assert.equal(cardLine({ calls: { limit: 20, used: null } }, w), undefined);
  assert.equal(cardLine(undefined, w), undefined);
  assert.equal(windowNow({ window: "day" }, w), "card.window.today");
  assert.equal(windowNow({}, w), "");
});

test("Last result, by the iPad's rule: the report's first line without marks, else why it stopped, else when it ran", () => {
  const runs = readRuns(contract("taf-runs.json"));
  const latest = latestRun(runs);
  assert.equal(latest.session, "sess3");
  const report = readReport(contract("taf-run-report.json"));
  assert.equal(lastResultLine({ latest, newest: runs[0], report }, w, time), "Evidence went on the disputes; one waits for you.");
  assert.equal(lastResultLine({ latest, newest: runs[0], report: { status: "idle", text: "\n  ## **Done** 3 refunds\nmore" } }, w, time), "Done 3 refunds");
  assert.equal(lastResultLine({ latest: runs[1], newest: runs[1], report: undefined }, w, time), "The taf stopped before it finished: the app didn't answer.");
  assert.equal(lastResultLine({ latest: undefined, newest: { at: "2026-10-16T12:00:00Z" } }, w, time), "people.last_ran(time=T12:00)");
  assert.equal(lastResultLine({ newest: { at: "2026-10-16T12:00:00Z" }, lastRun: "2026-10-17T09:30:00Z" }, w, time), "people.last_ran(time=T09:30)", "the list's last_run first");
  assert.equal(lastRanLine(undefined, w, time), "overview.nothing_yet");
  assert.equal(readRuns({}), undefined);
  assert.equal(readReport({}), undefined);
});

test("labels read one by one; a chip filters in Home's order, and a label that's gone shows them all", () => {
  const labels = readLabels([{ id: "money", name: "Money", count: 2, waiting: true, headline: { words: " 1 working " } }, { id: "", name: "x" }, 7, { id: "ops", name: "Ops", waiting: 3 }]);
  assert.deepEqual(labels, [{ id: "money", name: "Money", color: "", count: 2, waiting: 1, headline: "1 working" }, { id: "ops", name: "Ops", color: "", count: 0, waiting: 3, headline: undefined }]);
  assert.deepEqual(readLabels("no"), []);
  assert.deepEqual(labelIDs(["money", 3, ""]), ["money"]);
  const tafs = [{ id: "a", labels: ["ops"] }, { id: "b", labels: ["money", "ops"] }, { id: "c", labels: [] }];
  assert.deepEqual(filtered(tafs, "money", labels).map((t) => t.id), ["b"]);
  assert.deepEqual(filtered(tafs, "ops", labels).map((t) => t.id), ["a", "b"]);
  assert.deepEqual(filtered(tafs, "gone", labels).map((t) => t.id), ["a", "b", "c"]);
  assert.deepEqual(filtered(tafs, undefined, labels).length, 3);
  assert.deepEqual(labelsOf(tafs[1], labels).map((l) => l.id), ["money", "ops"], "in the account's order");
  const home = readHome({ tafs: [{ id: "a", name: "A", labels: ["ops"] }], labels: [{ id: "ops", name: "Ops" }], labels_words: { all: " Tout " } });
  assert.deepEqual(home.tafs[0].labels, ["ops"]);
  assert.equal(home.labelsAll, "Tout");
});

test("who uses a taf: each group and person, then how many people; Not shared; nothing until read", () => {
  const groups = readGroups({ groups: [{ id: "g1", name: "Everyone", everyone: true, members: [{ subject: "s1", role: "manager" }, { subject: "s2", role: "member" }], agents: [] }, { id: "g2", name: "Support", members: [{ subject: "s2", role: "member" }, { subject: "s3", role: "member" }], agents: ["rae"] }] });
  const people = readMembers({ members: [{ subject: "s2", role: "member", status: "active", email: "ana@acme.com" }, { subject: "s3", role: "member", status: "active" }] });
  assert.equal(usedBy(readGrants({ grants: [{ group: "g2" }, { subject: "s2" }] }), groups, people, w), "Support, ana@acme.com · people.count(count=2)");
  assert.equal(usedBy([{ group: "g1" }], groups, people, w), "people.everyone_group · people.count(count=2)");
  assert.equal(usedBy([{ subject: "s9" }], groups, people, w), "s9 · people.count(count=1)");
  assert.equal(usedBy([], groups, people, w), "people.not_shared");
  assert.equal(usedBy(undefined, groups, people, w), undefined);
  const real = (k, v = {}) => (k === "people.count" ? `${v.count} people` : k);
  real.count = (k, n) => real(k, { count: n });
  assert.match(usedBy([{ subject: "s2" }], groups, people, real), /· 1\u00a0people$/, "the count held together");
  assert.equal(readGroups({ groups: [{ id: "g", name: "G", members: [{ subject: 1 }], agents: [] }] }), undefined, "one that doesn't read fails the read");
  assert.equal(readMembers({ members: [{ subject: "s" }] }), undefined);
});
