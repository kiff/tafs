import { test } from "node:test";
import assert from "node:assert/strict";
import { needsParts, anyPart } from "../src/needsparts.js";

export const STEP = { handoff: "hof_1", run: "r2", session: "s2", taf: { id: "taf-aaaa0000000000000000", name: "Rae" }, what: "Approve the transfer in your bank", why: "Only you may approve a bank transfer.", link: "https://bank.example/transfers/42", link_host: "bank.example", since: "2026-12-18T09:00:00Z", expires: "2026-12-25T09:00:00Z", words: { title: "Your step", done: "Done", skip: "Skip it", open: "Open in bank.example", line: "Your step: Approve the transfer in your bank" } };

export const PARTS = {
  coach_waiting: [{ taf: "coach-1", session: "s9", run: "r9", since: "2026-12-18T10:00:00Z", words: { line: "Coach is waiting on you: the refunds' Card.", open: "Open", set_aside: "Set aside" } }],
  replies_waiting: [{ taf: { id: "taf-aaaa0000000000000000", name: "Rae" }, run: "r1", session: "s1", card: "q1", question: "Which order first?", choices: ["Oldest", "Largest"], since: "2026-12-18T09:00:00Z", until: "2026-12-19T09:00:00Z", words: { line: "Rae asked you a question.", open: "Reply" } }],
  reconnects: [{ kind: "reconnect", id: "connection:taf-aaaa0000000000000000:gmail", taf: { id: "taf-aaaa0000000000000000", name: "Rae" }, vendor: "Gmail", words: { title: "Gmail needs signing in again", line: "Rae can't read mail until then.", sign_in: "Sign in again" } }],
};

test("Home's parts of Needs you read whole, each in tafs cloud's words; one that doesn't read is left out", () => {
  const p = needsParts(PARTS);
  assert.deepEqual(p.coach, [{ session: "s9", line: "Coach is waiting on you: the refunds' Card.", open: "Open", setAside: "Set aside" }]);
  assert.equal(p.coachClear, undefined, "no Set all aside unless tafs cloud sends its words");
  assert.deepEqual(p.replies[0], { taf: { id: "taf-aaaa0000000000000000", name: "Rae" }, session: "s1", question: "Which order first?", line: "Rae asked you a question.", open: "Reply" });
  assert.equal(p.reconnects[0].signIn, "Sign in again");
  assert.equal(anyPart(p), true);
  const half = needsParts({
    coach_waiting: [{ session: "s", words: { line: "x" } }],
    replies_waiting: [{ taf: { id: "t" }, session: "s", words: { line: "x", open: "y" } }],
    reconnects: [{ kind: "other", id: "c", taf: { id: "t", name: "n" }, words: { title: "t", sign_in: "s" } }],
  });
  assert.deepEqual(half, { steps: [], coach: [], coachClear: undefined, replies: [], turns: [], signIns: [], reconnects: [] });
  assert.equal(anyPart(needsParts({})), false);
  assert.equal(anyPart(undefined), false);
});

import { readSteps, handoffMessage } from "../src/yourstep.js";

test("Your step reads whole, its link only https with its host apart; the answer signs kiff.handoff.v1", () => {
  const [s] = readSteps([STEP]);
  assert.equal(s.handoff, "hof_1");
  assert.equal(s.link, "https://bank.example/transfers/42");
  assert.equal(s.words.open, "Open in bank.example");
  assert.equal(readSteps([{ ...STEP, link: "http://bank.example" }])[0].link, undefined, "no http link");
  assert.equal(readSteps([{ ...STEP, link_host: undefined }])[0].words.open, undefined, "no link without its host apart");
  assert.deepEqual(readSteps([{ ...STEP, words: { ...STEP.words, done: "" } }]), []);
  assert.equal(handoffMessage({ tenant: "t", handoff: "hof_1", answer: "done", version: 1, signedAt: "2026-12-18T10:00:00Z" }), "kiff.handoff.v1\nt\nhof_1\ndone\n1\n2026-12-18T10:00:00Z");
});

import { readFileSync } from "node:fs";

test("sign-ins read as their contract writes them: Skip for one stopped, Later for one soon with Why? in tafs cloud's words", () => {
  const home = JSON.parse(readFileSync(new URL("../../contracts/home-sign-ins.json", import.meta.url), "utf8")).answer;
  const [stopped, soon] = needsParts(home).signIns;
  // Why a site ended a sign-in isn't seen, so one that stopped has no Why? to press.
  assert.deepEqual([stopped.kind, stopped.words.answer, stopped.words.whyTitle, stopped.words.why], ["sign_in_stopped", "Skip this run", undefined, undefined]);
  assert.deepEqual([soon.kind, soon.words.answer, soon.site], ["sign_in_soon", "Later", "portal.example"]);
  assert.equal(soon.words.whyTitle, "Why?");
  assert.match(soon.words.why, /^The site set your saved sign-in to end on /);
  assert.deepEqual(needsParts({ sign_ins: [{ kind: "sign_in_soon", grant: "g", site: "s", taf: { id: "t", name: "n" }, words: { title: "x" } }] }).signIns, []);
});
