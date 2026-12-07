// paragraphs.js: which way each paragraph reads (the one right-to-left rule), and how the panel draws it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendParagraphs, holdsStrongRightToLeft, paragraphDir, paragraphs, setWords } from "../src/paragraphs.js";
import { STRONG_RIGHT_TO_LEFT, UNICODE } from "../src/bidi-r-al.js";

function fakeDoc() {
  const node = (tag) => ({
    tag,
    children: [],
    className: "",
    dir: "",
    set textContent(v) {
      this.children = v === "" ? [] : [{ text: String(v) }];
    },
    append(...kids) {
      this.children.push(...kids);
    },
  });
  return { createElement: (t) => node(t), createTextNode: (text) => ({ text: String(text) }) };
}
const show = (n) => ("text" in n && !n.tag ? n.text : `<${n.tag}${n.className ? "." + n.className : ""}${n.dir ? `[${n.dir}]` : ""}>${n.children.map(show).join("")}</${n.tag}>`);

test("the table is sorted, apart, and holds Hebrew and Arabic letters but not Latin, digits or the marks' neighbours", () => {
  assert.match(UNICODE, /^\d+\.\d+\.\d+$/);
  STRONG_RIGHT_TO_LEFT.forEach(([a, b], i) => {
    assert.ok(a <= b);
    if (i) assert.ok(STRONG_RIGHT_TO_LEFT[i - 1][1] + 1 < a);
  });
  assert.ok(holdsStrongRightToLeft("א") && holdsStrongRightToLeft("ب") && holdsStrongRightToLeft("؟"));
  assert.ok(!holdsStrongRightToLeft("Refunds! 4471") && !holdsStrongRightToLeft("١٢") && !holdsStrongRightToLeft(""));
  // The marks never decide, though U+200F is class R and U+061C AL.
  assert.ok(!holdsStrongRightToLeft("\u200f\u061c\u200e"));
});

test("a line splits into paragraphs at each bidi class B character, and joins back to itself", () => {
  const line = "a\nb\r\nc\u2029d\u0085e";
  assert.equal(paragraphs(line).join(""), line);
  assert.equal(paragraphs(line).length, 6);
  assert.deepEqual(paragraphs("one"), ["one"]);
  assert.equal(paragraphDir("Refunds!", "ltr"), "");
});

test("setWords: on a right-to-left screen, one paragraph in an isolate with its own dir; several, a line each", () => {
  const doc = fakeDoc();
  const el = doc.createElement("div");
  setWords(doc, el, "Refunds!", "rtl");
  assert.equal(show(el), "<div><span[ltr]>Refunds!</span></div>");
  setWords(doc, el, "Invoice-bot\r\nموافقة", "rtl");
  assert.equal(show(el), "<div><span.line[ltr]>Invoice-bot</span><span.line[rtl]>موافقة</span></div>", "CR LF is one break");
  setWords(doc, el, "Refunds!\nب", "ltr");
  assert.equal(show(el), "<div>Refunds!\nب</div>", "a left-to-right screen: its text, unchanged");
  const box = doc.createElement("div");
  appendParagraphs(doc, box, "a\n\nb", "rtl");
  assert.equal(show(box), "<div><span.line[ltr]>a</span><span.line[ltr]></span><span.line[ltr]>b</span></div>", "a blank line stays");
});
