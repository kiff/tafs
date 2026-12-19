import { test } from "node:test";
import assert from "node:assert/strict";
import { haltPath, readHalt, readSheet, headlineKey, explanation, haltAllShown, managesCards, notTakenWhy, FOLLOW } from "../src/halt.js";

const w = (k, v) => (v ? `${k}${JSON.stringify(v)}` : k);

test("a halt's path is the taf's, escaped, or the account's", () => {
  assert.equal(haltPath("t 1/x"), "/v1/tafs/t%201%2Fx/halt");
  assert.equal(haltPath(undefined), "/v1/halt");
  assert.equal(haltPath(null), "/v1/halt");
});

test("a halt reads as tafs cloud serves it; a state that doesn't read is no halt, never Running", () => {
  const h = readHalt({ halt: { state: "halting", halted_at: "2026-12-19T09:00:00Z", runtime: true, kiff: true, planque: false, account: false, stopped: 2 } });
  assert.deepEqual(h, { state: "halting", haltedAt: "2026-12-19T09:00:00Z", runtime: true, kiff: true, planque: false, account: false, sheet: undefined, heldLine: undefined });
  // Resume's line, beside the halt, as the iPad reads it: trimmed, and none when blank or not words.
  assert.equal(readHalt({ halt: { state: "halted" }, held_line: " 2 messages wait. " }).heldLine, "2 messages wait.");
  for (const odd of ["  ", 7, null]) assert.equal(readHalt({ halt: { state: "halted" }, held_line: odd }).heldLine, undefined);
  for (const bad of [undefined, {}, { halt: null }, { halt: { state: "paused" } }, { halt: { state: 1 } }]) assert.equal(readHalt(bad), undefined);
  // Who holds it reads only from true; a time that doesn't read is none.
  const loose = readHalt({ halt: { state: "halted", halted_at: "soon", runtime: "yes", kiff: 1, planque: null, account: "true" } });
  assert.deepEqual([loose.haltedAt, loose.runtime, loose.kiff, loose.planque, loose.account], [undefined, false, false, false, false]);
});

test("Halt all's sheet is whole or none, as the Mac's `SwitchSheet`", () => {
  const whole = { title: "Halt all", sections: [{ heading: "What it does", text: "Stops every taf." }, { heading: "What waits", text: "Mail." }] };
  assert.deepEqual(readSheet(whole), whole);
  assert.deepEqual(readHalt({ halt: { state: "running" }, sheet: whole }).sheet, whole, "served beside the halt");
  for (const bad of [undefined, "x", { title: " ", sections: whole.sections }, { title: "T", sections: [] }, { title: "T" },
    { title: "T", sections: [{ heading: "H", text: " " }] }, { title: "T", sections: [{ heading: 3, text: "x" }] }, { title: "T", sections: "x" }])
    assert.equal(readSheet(bad), undefined, JSON.stringify(bad));
});

test("the headline and what halting does, as the iPad's `HaltScreen`", () => {
  assert.deepEqual(["running", "halting", "halted"].map(headlineKey), ["taf.now.running", "taf.halt.halting", "taf.state.halted"]);
  const time = (iso) => `at ${iso}`;
  assert.equal(explanation({ state: "running" }, false, w, time), 'halt.halting_stops_no_run_starts{"who":"record.on.it"}');
  assert.equal(explanation({ state: "running" }, true, w, time), 'halt.halting_stops_no_run_starts{"who":"halt.your_tafs_lower"}');
  assert.equal(explanation({ state: "halting" }, true, w, time), "halt.explain.halting");
  assert.equal(explanation({ state: "halted", haltedAt: "X" }, false, w, time), 'halt.explain.halted_since{"time":"at X"}');
  assert.equal(explanation({ state: "halted" }, false, w, time), "halt.explain.halted");
});

test("Halt all shows where the iPad shows it: for whoever manages the Cards, with a taf, or while the account is halted", () => {
  assert.equal(managesCards(["cards.manage"]), true);
  assert.equal(managesCards(["holds.answer"]), false);
  assert.equal(managesCards(undefined), true, "a session KIFF sent no capabilities for");
  const t = [{ id: "t1" }];
  assert.equal(haltAllShown({ capabilities: ["cards.manage"], tafs: t, state: "running" }), true);
  assert.equal(haltAllShown({ capabilities: ["cards.manage"], tafs: [], state: "running" }), false);
  assert.equal(haltAllShown({ capabilities: ["cards.manage"], tafs: [], state: undefined }), false);
  assert.equal(haltAllShown({ capabilities: ["cards.manage"], tafs: [], state: "halted" }), true);
  assert.equal(haltAllShown({ capabilities: ["cards.manage"], tafs: undefined, state: "halting" }), true);
  assert.equal(haltAllShown({ capabilities: [], tafs: t, state: "halted" }), false);
});

test("why a halt wasn't taken: tafs cloud's words, else its error, else its status; offline; an answer that doesn't read", () => {
  assert.equal(notTakenWhy({ status: 0 }, w), "error.offline");
  assert.equal(notTakenWhy({ status: 200, data: {} }, w), "error.ours");
  assert.equal(notTakenWhy({ status: 403, data: { words: "Your role can't." } }, w), "Your role can't.");
  assert.equal(notTakenWhy({ status: 409, data: { error: "no agent" } }, w), "no agent");
  assert.equal(notTakenWhy({ status: 502, data: null }, w), 'error.cloud_answered{"status":502}');
});

test("a halting halt is followed every 2 seconds, at most 60 times", () => {
  assert.deepEqual({ ...FOLLOW }, { every: 2000, times: 60 });
});
