import { test } from "node:test";
import assert from "node:assert/strict";
import { readBrief, briefDestination, recommended, briefPath } from "../src/brief.js";

const SHARED = { title: "Your brief", decisions: "Decisions", done: "Done", nextMove: "Next move", recommends: "Coach recommends", meanwhile: "Meanwhile:", urgent: "Urgent" };
const decision = (over = {}) => ({ id: "d1", question: "Send 3 delay messages?", answers: [{ words: "Send the 3", answer: "approve", recommended: true }, { words: "Not now", answer: "refuse", decline: true }],
  why: "All three are late.", meanwhile: "the rest carry on", deadline_words: "by Fri 12:00", urgent: false, later: { words: "Later" }, ref: { kind: "hold", id: "h1", taf: "taf-1" }, ...over });

test("a brief as tafs cloud serves it: its words, decisions (unusable ones left out), done, next move, rest and labels", () => {
  const b = readBrief({ decisions: [decision(), { id: "x", question: "", answers: [] }], more: { count: 2, words: "2 more" }, done: [{ cases: [{ name: "Studio Kaya", words: "replied", state: "waiting" }], value: "2 running late" }, { cases: [] }],
    next_move: { words: "Draft a follow-up?", start: "Start", dismiss: "Dismiss" }, rest: { count: 14, words: "14 things wait" }, coach_waiting: { count: 0, words: "none" },
    credits: { words: "Today: 38 credits" }, labels: [{ id: "l1", name: "Parcels", count: 5, waiting: 1 }, { id: "", name: "x" }], words: { title: "Your brief", when: "Morning brief · 08:00" } }, SHARED);
  assert.equal(b.words.when, "Morning brief · 08:00");
  assert.equal(b.words.decisions, "Decisions");
  assert.deepEqual(b.decisions.map((d) => [d.id, d.deadline, d.later]), [["d1", "by Fri 12:00", "Later"]]);
  assert.equal(recommended(b.decisions[0]).words, "Send the 3");
  assert.equal(b.decisions[0].answers[1].decline, true);
  assert.deepEqual(b.more, { count: 2, words: "2 more" });
  assert.equal(b.done.length, 1);
  assert.deepEqual(b.nextMove, { words: "Draft a follow-up?", start: "Start", dismiss: "Dismiss" });
  assert.equal(b.coachWaiting, undefined);
  assert.equal(b.credits, "Today: 38 credits");
  assert.deepEqual(b.labels.map((l) => l.id), ["l1"]);
});

test("no pick without its why; a held money call's amount fails closed; no brief without decisions", () => {
  assert.equal(recommended(readBrief({ decisions: [decision({ why: undefined })] }, SHARED).decisions[0]), undefined);
  assert.deepEqual(readBrief({ decisions: [decision({ moves: { read: true, text: "€640.00" } })] }, SHARED).decisions[0].moves, { read: true, text: "€640.00" });
  assert.deepEqual(readBrief({ decisions: [decision({ moves: { minor: 64000 } })] }, SHARED).decisions[0].moves, { read: false });
  assert.equal(readBrief({}, SHARED), undefined);
  assert.equal(readBrief(null, SHARED), undefined);
});

test("an answer opens where it lives, as the iPad's destination: a check its taf, a sign-in Connect apps, the rest Needs you", () => {
  assert.deepEqual(briefDestination({ ref: { kind: "check", id: "t", taf: "taf-1" } }), { taf: "taf-1" });
  assert.deepEqual(briefDestination({ ref: { kind: "check", id: "t", taf: "" } }), { screen: "needsYou" });
  assert.deepEqual(briefDestination({ ref: { kind: "connection", id: "Outlook", taf: "" } }), { screen: "connectApps" });
  assert.deepEqual(briefDestination({ ref: { kind: "hold", id: "h1", taf: "taf-1" } }), { screen: "needsYou" });
  assert.equal(briefPath("l 1"), "/v1/brief?label=l%201");
  assert.equal(briefPath(null), "/v1/brief");
});
