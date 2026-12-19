// A questions card's own answers on the web (docs/web.md, "Coach's cards"), as the Mac's `QuestionSelection` and
// `QuestionAnswers.Sent` (tafs-macos Sources/Core/coach/Questions.swift).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readQuestions, noSelection, pick, toggleOwn, writeOwn, answerOf, answersOf, answeredCount } from "../src/questions.js";
import { readCard } from "../src/coachcards.js";

const RAW = [
  { id: "mode", text: "Test or live?", options: [{ value: "test", label: "Test mode", description: "Nothing real moves" }, { value: "live", label: "Live" }] },
  { id: "days", text: "Which days?", multi: true, options: [{ value: "mon", label: "Mon" }, { value: "tue", label: "Tue" }, { value: "wed", label: "Wed" }], note: "Pick any." },
];

test("a card's questions read whole, Coach's words with no direction character; one that doesn't read leaves none", () => {
  const qs = readQuestions(RAW);
  assert.deepEqual(qs.map((q) => [q.id, q.multi, q.options.length]), [["mode", false, 2], ["days", true, 3]]);
  assert.equal(qs[0].options[0].description, "Nothing real moves");
  assert.equal(qs[1].note, "Pick any.");
  assert.equal(readQuestions([{ id: "a", text: "Go\u202E?", options: [] }])[0].text, "Go?");
  assert.equal(readQuestions([{ id: "a", text: "Go?", options: [{ value: "", label: "x" }, { value: "y", label: " " }, null] }])[0].options.length, 0);
  assert.equal(readQuestions([]), null);
  assert.equal(readQuestions("x"), null);
  assert.equal(readQuestions([...RAW, { text: "No id" }]), null, "a question with no id");
  assert.equal(readQuestions([...RAW, { id: "x", text: " \u200b" }]), null, "a question with no words");
  // Characters the shared table says draw nothing are no words either: a blank braille cell, a Hangul filler, a tag.
  assert.equal(readQuestions([...RAW, { id: "x", text: "\u2800\u3164\u{E0041}" }]), null, "a question of characters that draw nothing");
  assert.equal(readQuestions([{ id: "a", text: "Go?", options: [{ value: "y", label: "\u2800" }, { value: "n", label: "No" }] }])[0].options.length, 1, "an option drawn as nothing isn't one");
  assert.equal(readQuestions([{ id: "a", text: "Go?", options: [{ value: "y", label: "Yes", description: "\u115F" }] }])[0].options[0].description, undefined);
  assert.equal(readQuestions([{ id: "a", text: "Go\u2800 on?", options: [] }])[0].text, "Go\u2800 on?", "inside real words it's drawn as sent");
  assert.equal(readQuestions([RAW[0], RAW[0]]), null, "an id twice");
});

test("a questions card holds them as `asked`; any other card holds none", () => {
  const c = readCard({ key: "s#q", component: { id: "q", type: "questions", questions: RAW } });
  assert.equal(c.asked.length, 2);
  assert.deepEqual(c.questions, ["Test or live?", "Which days?"]);
  assert.equal(readCard({ key: "s#c", component: { id: "c", type: "confirm", questions: RAW } }).asked, null);
  assert.equal(readCard({ key: "s#q", component: { id: "q", type: "questions", questions: [{ text: "No id" }] } }).asked, null);
});

test("one choice on a question, several on a multi one in Coach's order, and none until picked", () => {
  const [mode, days] = readQuestions(RAW);
  let sel = noSelection();
  assert.equal(answerOf(sel, mode), undefined);
  sel = pick(sel, mode, "test");
  sel = pick(sel, mode, "live");
  assert.deepEqual(answerOf(sel, mode), { value: "live" }, "a second pick replaces the first");
  sel = pick(pick(pick(sel, days, "wed"), days, "mon"), days, "tue");
  sel = pick(sel, days, "tue");
  assert.deepEqual(answerOf(sel, days), { values: ["mon", "wed"] }, "picked twice is unpicked; sent in Coach's order");
  sel = pick(pick(sel, days, "mon"), days, "wed");
  assert.equal(answerOf(sel, days), undefined, "every pick taken back is no answer");
});

test("Something else clears the picks; a pick closes it; its words are the answer once they say something", () => {
  const [mode] = readQuestions(RAW);
  let sel = pick(noSelection(), mode, "test");
  sel = toggleOwn(sel, mode);
  assert.equal(answerOf(sel, mode), undefined, "opened and empty");
  sel = writeOwn(sel, mode, "   ");
  assert.equal(answerOf(sel, mode), undefined, "spaces say nothing");
  sel = writeOwn(sel, mode, "  300 € on weekdays ");
  assert.deepEqual(answerOf(sel, mode), { own: "300 € on weekdays" });
  assert.deepEqual(sel.picked.mode, [], "opening it took the pick away");
  assert.equal(answerOf(writeOwn(sel, mode, "x".repeat(2500)), mode).own.length, 2000, "at most what the field takes");
  sel = pick(sel, mode, "live");
  assert.deepEqual(answerOf(sel, mode), { value: "live" }, "a pick closes the field");
  sel = toggleOwn(toggleOwn(sel, mode), mode);
  assert.equal(answerOf(sel, mode), undefined, "opened then closed: its pick was cleared");
});

test("the answers go only once every question has one", () => {
  const qs = readQuestions(RAW);
  let sel = pick(noSelection(), qs[0], "test");
  assert.equal(answeredCount(sel, qs), 1);
  assert.equal(answersOf(sel, qs), undefined);
  sel = writeOwn(toggleOwn(sel, qs[1]), qs[1], "Weekends");
  assert.equal(answeredCount(sel, qs), 2);
  assert.deepEqual(answersOf(sel, qs), { mode: { value: "test" }, days: { own: "Weekends" } });
});
