// contracts/flows/rtl-lines.json, the right-to-left rule every app runs: which way each paragraph of a line reads, and which
// side a line sits on. The side panel gives each paragraph its own element with this `dir`, and lays every line out on the
// screen's side. Plant: count a direction mark (U+200F, U+061C) and the mark cases fail; count letters alone and ؟ fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { direction } from "../src/direction.js";
import { appendParagraphs, paragraphDir, paragraphs } from "../src/paragraphs.js";

const flow = JSON.parse(readFileSync(new URL("../../contracts/flows/rtl-lines.json", import.meta.url), "utf8"));

/** A bare document, enough for appendParagraphs: what the panel draws, as elements with their `dir`. */
const node = (tag) => ({ tag, className: "", dir: "", children: [], append(...kids) { this.children.push(...kids); } });
const doc = { createElement: node, createTextNode: (text) => ({ text }) };

test("each paragraph of a line reads as the rule marks it, in every case, as the panel draws it", () => {
  assert.ok(flow.cases.length >= 20, "the flow has its cases");
  for (const c of flow.cases) {
    const screen = direction(c.lang);
    // On a right-to-left screen, the `dir` of each line element the panel draws; on a left-to-right one, the panel draws the
    // text as it is, in the screen's direction, so each paragraph's is "".
    const box = node("div");
    appendParagraphs(doc, box, c.line, screen);
    const lines = box.children.filter((n) => n.className === "line");
    const dirs = screen === "rtl" ? lines.map((l) => l.dir) : paragraphs(c.line).map((p) => paragraphDir(p, screen));
    if (screen !== "rtl") assert.equal(lines.length, 0, `${c.id}: a left-to-right screen draws the text as it is`);
    assert.equal(dirs.length, c.marks.length, `${c.id}: one paragraph per mark`);
    dirs.forEach((dir, i) => {
      // A marked paragraph reads right to left; on a right-to-left screen, any other reads as written; on a left-to-right
      // screen, nothing changes.
      const want = c.marks[i] ? "rtl" : screen === "rtl" ? "ltr" : "";
      assert.equal(dir, want, `${c.id}, paragraph ${i + 1}`);
    });
    assert.equal(paragraphs(c.line).join(""), c.line, `${c.id}: nothing in the line changes`);
  }
});

test("a line sits on the screen's side, whatever its own letters", () => {
  assert.ok(flow.align.cases.length > 0);
  // A line laid out at its own start would follow its own dir; the panel puts a right-to-left line at its start and a
  // left-to-right one at its end, so on a right-to-left screen both sit at the right.
  const css = readFileSync(new URL("../sidepanel/panel.css", import.meta.url), "utf8");
  const align = (dir) => css.match(new RegExp(`\\.line\\[dir="${dir}"\\]\\s*\\{[^}]*text-align:\\s*(\\w+)`))?.[1];
  const side = { rtl: { start: "right", end: "left" }, ltr: { start: "left", end: "right" } };
  // What the panel draws for a line (appendParagraphs, as panel.js calls it), into the bare document: on a right-to-left
  // screen a block `span.line` per paragraph with its own `dir`, on a left-to-right one the text in the screen's direction.
  for (const c of flow.align.cases) {
    const screen = direction(c.lang);
    const box = node("div");
    appendParagraphs(doc, box, c.line, screen);
    const lines = box.children.filter((n) => n.className === "line");
    if (screen === "rtl") assert.equal(lines.length, paragraphs(c.line).length, `${c.id}: a line element per paragraph`);
    // Each paragraph's element sits on its own: every one on the case's side. Text outside a line keeps the screen's start.
    const drawn = lines.length ? lines.map((l) => side[l.dir][align(l.dir)]) : [side[screen].start];
    drawn.forEach((at, i) => assert.equal(at, c.side, `${c.id}, paragraph ${i + 1}`));
  }
});

test("every key in the flow is one this runner reads, or a note for people", () => {
  const notes = ["why", "found"];
  assert.deepEqual(Object.keys(flow).sort(), ["about", "align", "cases", "flow", "open", "rule"]);
  assert.deepEqual(Object.keys(flow.align).sort(), ["about", "cases", "rule"]);
  for (const c of flow.cases) for (const k of Object.keys(c)) assert.ok(["id", "lang", "line", "marks", ...notes].includes(k), `${c.id}: ${k}`);
  for (const c of flow.align.cases) for (const k of Object.keys(c)) assert.ok(["id", "lang", "line", "side", ...notes].includes(k), `${c.id}: ${k}`);
});
