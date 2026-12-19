// A questions card's own answers (docs/web.md, "Coach's cards"), as the Mac answers them (tafs-macos
// `Sources/Core/coach/Questions.swift`: `Thread.Card.Question`, `QuestionSelection`, `QuestionAnswers.Sent`): every question,
// option and note is Coach's; the app adds "Something else…" under each, for the person's own words. Nothing here is sent.

import { visible, visibleText } from "./record.js";
import { shown } from "./held.js";

/**
 * Coach's words, or undefined when they'd draw nothing: none, or only spaces, format characters and the characters the
 * shared table says draw nothing (`held.js` `shown`, tafs vectors/held-shown.json table B, such as U+2800 or a tag).
 */
function said(value) {
  if (typeof value !== "string" || !value.replace(/[\s\p{Cf}]/gu, "")) return undefined;
  return shown(value);
}

/**
 * A card's questions, each `{id, text, options: [{value, label, description?}], multi, note?}`, or null when any of them
 * doesn't read (no id, no words, or an id twice): a card the web can't draw whole is answered by writing, as before.
 */
export function readQuestions(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const out = [];
  for (const q of list) {
    const id = q && typeof q.id === "string" && q.id ? q.id : undefined;
    const text = said(q?.text);
    if (!id || !text || out.some((x) => x.id === id)) return null;
    const options = (Array.isArray(q.options) ? q.options : [])
      .filter((o) => o && typeof o.value === "string" && o.value && said(o.label))
      .map((o) => ({ value: o.value, label: visible(o.label), ...(said(o.description) ? { description: visible(o.description) } : {}) }));
    out.push({ id, text: visibleText(text), options, multi: q.multi === true, ...(said(q.note) ? { note: visibleText(q.note) } : {}) });
  }
  return out;
}

/** The most an own answer holds, as its field's `maxlength` (tafs cloud takes up to 4,000). */
export const OWN_MAX = 2000;

/** What the person has picked so far: nothing. */
export function noSelection() {
  return { picked: {}, own: {}, ownOpen: [] };
}

/** "Something else…" opened or closed: opening clears the question's picks, as the Mac's `toggleOwn`. */
export function toggleOwn(sel, q) {
  const open = sel.ownOpen.includes(q.id);
  return {
    ...sel,
    ownOpen: open ? sel.ownOpen.filter((id) => id !== q.id) : [...sel.ownOpen, q.id],
    picked: open ? sel.picked : { ...sel.picked, [q.id]: [] },
  };
}

/** A choice picked or, on a multi question, unpicked; it closes the question's own field, as the Mac's `pick`. */
export function pick(sel, q, value) {
  const now = sel.picked[q.id] ?? [];
  const next = q.multi ? (now.includes(value) ? now.filter((v) => v !== value) : [...now, value]) : [value];
  return { ...sel, picked: { ...sel.picked, [q.id]: next }, ownOpen: sel.ownOpen.filter((id) => id !== q.id) };
}

/** The person's own words for a question, as typed. */
export function writeOwn(sel, q, words) {
  return { ...sel, own: { ...sel.own, [q.id]: String(words ?? "") } };
}

/**
 * A question's answer as tafs cloud takes it (`QuestionAnswers.Sent`): `{own}` with words in its open field, `{values}` on a
 * multi question in Coach's order, `{value}` otherwise; undefined with none.
 */
export function answerOf(sel, q) {
  if (sel.ownOpen.includes(q.id)) {
    // At most what the field takes (`maxlength`), however the words got there.
    const words = (sel.own[q.id] ?? "").trim().slice(0, OWN_MAX).trim();
    return words ? { own: words } : undefined;
  }
  const chosen = q.options.map((o) => o.value).filter((v) => (sel.picked[q.id] ?? []).includes(v));
  if (!chosen.length) return undefined;
  return q.multi ? { values: chosen } : { value: chosen[0] };
}

/** How many of the questions have an answer. */
export function answeredCount(sel, questions) {
  return questions.filter((q) => answerOf(sel, q) !== undefined).length;
}

/** Every question's answer, keyed by its id: undefined until each has one (the Mac's `answers`). */
export function answersOf(sel, questions) {
  const out = {};
  for (const q of questions) {
    const a = answerOf(sel, q);
    if (!a) return undefined;
    out[q.id] = a;
  }
  return out;
}
