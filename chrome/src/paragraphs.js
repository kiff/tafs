// Which way each paragraph of a line reads, by the one right-to-left rule every app follows (contracts/flows/rtl-lines.json):
// in a right-to-left language, a paragraph reads right to left when it holds a character of bidi class R or AL (Unicode's
// strong right to left, whatever its script, letter or not), and as written when it holds none, so a taf's English name alone
// keeps its "!" at the end. The direction marks themselves (U+200E, U+200F, U+061C) never decide. A newline, or any other
// character of bidi class B, starts a new paragraph. In a left-to-right language nothing changes. JavaScript has no bidi class
// lookup, so the classes come from the table generated from the Unicode Character Database (bidi-r-al.js).

import { STRONG_RIGHT_TO_LEFT } from "./bidi-r-al.js";

/** The direction marks: U+200F is class R and U+061C AL, but a mark never decides a paragraph. */
const DIRECTION_MARKS = new Set([0x200e, 0x200f, 0x061c]);

/** The characters of bidi class B, each of which ends a paragraph, kept with the paragraph before it in the split. */
const PARAGRAPH_SEPARATOR = /(?<=[\n\r\u001c-\u001e\u0085\u2029])/u;

/** Whether `text` holds a character of bidi class R or AL, the direction marks left out. */
export function holdsStrongRightToLeft(text) {
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (DIRECTION_MARKS.has(cp)) continue;
    let lo = 0;
    let hi = STRONG_RIGHT_TO_LEFT.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const [first, last] = STRONG_RIGHT_TO_LEFT[mid];
      if (cp < first) hi = mid - 1;
      else if (cp > last) lo = mid + 1;
      else return true;
    }
  }
  return false;
}

/** `text`'s paragraphs, each with the separator that ends it: joined again, they're `text`. */
export function paragraphs(text) {
  return String(text).split(PARAGRAPH_SEPARATOR);
}

/**
 * The `dir` a paragraph's own element takes on a screen in `screen` direction ("rtl" or "ltr"): on a right-to-left screen,
 * "rtl" when it holds a character of class R or AL, else "ltr"; on a left-to-right screen, none (the screen's own).
 */
export function paragraphDir(paragraph, screen) {
  if (screen !== "rtl") return "";
  return holdsStrongRightToLeft(paragraph) ? "rtl" : "ltr";
}

/**
 * [text] appended to `el`: on a right-to-left screen, each paragraph in its own block `span.line` with its own `dir`, drawn by
 * `draw(span, paragraph)` (its text, by default), the separator that ends it left out, since the block ends it; the element
 * around keeps the screen's direction, so a list's bullet or a cell stays on the screen's side. On a left-to-right screen,
 * `draw(el, text)`, as before.
 */
export function appendParagraphs(doc, el, text, screen, draw = (target, words) => target.append(doc.createTextNode(words))) {
  if (screen !== "rtl") {
    draw(el, text);
    return;
  }
  // "\r\n" is one line break when drawn, never a blank line between two.
  for (const p of paragraphs(String(text).replaceAll("\r\n", "\n"))) {
    const words = p.replace(PARAGRAPH_END, "");
    const line = doc.createElement("span");
    line.className = "line";
    line.dir = paragraphDir(words, screen);
    draw(line, words);
    el.append(line);
  }
}

/** The separator a paragraph from `paragraphs` ends with. */
export const PARAGRAPH_END = /[\n\r\u001c-\u001e\u0085\u2029]$/u;

/**
 * `el`'s words set to [text], by the rule: on a right-to-left screen, one paragraph in an inline span with its own `dir` (an
 * isolate, so `el` keeps the screen's side and direction around it), several each in its own `span.line`; on a
 * left-to-right screen, its text, as before.
 */
export function setWords(doc, el, text, screen) {
  if (screen !== "rtl") {
    el.textContent = text;
    return;
  }
  el.textContent = "";
  const parts = paragraphs(String(text).replaceAll("\r\n", "\n"));
  if (parts.length > 1) {
    appendParagraphs(doc, el, text, screen);
    return;
  }
  const span = doc.createElement("span");
  span.dir = paragraphDir(text, screen);
  span.textContent = text;
  el.append(span);
}
