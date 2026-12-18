import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { readHome, nowLine, healthNow, order } from "../src/home.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url), "utf8")).answer;
const w = (k, v = {}) => (v.time ? `${k}(${v.time})` : k);
const time = (iso) => `T:${iso}`;

test("tafs cloud's Home, as its contract writes it, reads", () => {
  const home = readHome(contract("home.json"));
  assert.ok(!home.unreadable);
  assert.equal(home.tafs[0].name, "Rae");
  assert.equal(home.headline, "0 tafs working.");
  assert.deepEqual(home.needsYou, { count: 0, words: "Nothing needs you." });
});

test("every whole Home contract reads, none as unreadable", () => {
  // Some home-*.json hold one part of Home (its refusals, its sign-ins); the whole answers carry `tafs`.
  const whole = readdirSync(new URL("../../contracts/", import.meta.url)).filter((f) => /^home(-[a-z-]+)?\.json$/.test(f) && Array.isArray(contract(f).tafs));
  assert.ok(whole.length >= 2, whole.join());
  for (const f of whole) assert.ok(!readHome(contract(f)).unreadable, f);
});

test("a list whose tafs don't read is unreadable, never 'No tafs yet'", () => {
  assert.deepEqual(readHome({}), { unreadable: true });
  assert.deepEqual(readHome({ tafs: [{ id: "x" }] }), { unreadable: true });
  assert.equal(readHome({ tafs: [] }).tafs.length, 0);
});

test("a headline or count of another shape is left out; the list is still drawn", () => {
  const h = readHome({ tafs: [], headline: { words: 3 }, needs_you: { count: "2", words: "x" } });
  assert.equal(h.headline, undefined);
  assert.equal(h.needsYou, undefined);
});

test("Now, by state, as the macOS 12 app's Home.Taf.now", () => {
  const t = (o) => ({ state: "", ...o });
  assert.equal(nowLine(t({ state: "waiting" }), w, time), "taf.now.waiting_on_you");
  assert.equal(nowLine(t({ state: "paused" }), w, time), "taf.state.paused");
  assert.equal(nowLine(t({ state: "halted" }), w, time), "taf.now.halted");
  assert.equal(nowLine(t({ state: "working", unscheduled: true }), w, time), "taf.now.works_from_chat");
  assert.equal(nowLine(t({ state: "working", unscheduled: true, workLine: "Works from its doors" }), w, time), "Works from its doors");
  assert.equal(nowLine(t({ state: "working", nextRunWords: "Next run Fri 12:30" }), w, time), "Next run Fri 12:30");
  assert.equal(nowLine(t({ state: "working", nextRun: "2026-10-16T12:30:00Z" }), w, time), "taf.now.next_run(T:2026-10-16T12:30:00Z)");
  assert.equal(nowLine(t({ state: "working" }), w, time), "taf.now.running");
  assert.equal(nowLine(t({ state: "idle" }), w, time), "taf.now.acting_under_kiff");
  assert.equal(nowLine(t({ state: "gone" }), w, time), "taf.now.card_not_active");
  assert.equal(nowLine(t({ state: "working", finishWords: "Finish setting it up" }), w, time), "Finish setting it up");
});

test("what went wrong: when tafs cloud flags it, or an idle taf isn't healthy", () => {
  assert.equal(healthNow({ attention: true, workLine: "Too big" }), "Too big");
  assert.equal(healthNow({ state: "idle", healthLevel: "failing", healthLine: "Narrow it" }), "Narrow it");
  assert.equal(healthNow({ state: "idle", healthLevel: "healthy", workLine: "x" }), undefined);
  assert.equal(healthNow({ state: "working", workLine: "x" }), undefined);
});

test("the order: waiting first, then the most recent run, then tafs cloud's order", () => {
  const list = order([
    { id: "a", waiting: 0, state: "working", lastRun: "2026-12-01T00:00:00Z" },
    { id: "b", waiting: 0, state: "working" },
    { id: "c", waiting: 2, state: "working" },
    { id: "d", waiting: 0, state: "working", lastRun: "2026-12-02T00:00:00Z" },
    { id: "e", waiting: 0, state: "working" },
  ]);
  assert.deepEqual(list.map((t) => t.id), ["c", "d", "a", "b", "e"]);
});
