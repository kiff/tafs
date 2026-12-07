// contracts/flows/rtl-lines.json, the right-to-left rule every app runs: which way each paragraph of a line reads, and which
// side a line sits on. The side panel gives each paragraph its own element with this `dir`, and lays every line out on the
// screen's side. Plant: count a direction mark (U+200F, U+061C) and the mark cases fail; count letters alone and ؟ fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { direction } from "../src/direction.js";
import { PARAGRAPH_END, paragraphDir, paragraphs } from "../src/paragraphs.js";

const flow = JSON.parse(readFileSync(new URL("../../contracts/flows/rtl-lines.json", import.meta.url), "utf8"));

test("each paragraph of a line reads as the rule marks it, in every case", () => {
  assert.ok(flow.cases.length >= 20, "the flow has its cases");
  for (const c of flow.cases) {
    const screen = direction(c.lang);
    const dirs = paragraphs(c.line).map((p) => paragraphDir(p, screen));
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
  for (const c of flow.align.cases) {
    const screen = direction(c.lang);
    // Each paragraph is its own element, so each one sits on its own: every one of them on the case's side.
    paragraphs(c.line).forEach((p, i) => {
      const dir = paragraphDir(p.replace(PARAGRAPH_END, ""), screen);
      // On a left-to-right screen a line keeps the panel's own start.
      const drawn = dir ? side[dir][align(dir)] : "left";
      assert.equal(drawn, c.side, `${c.id}, paragraph ${i + 1}`);
    });
  }
});

test("every key in the flow is one this runner reads, or a note for people", () => {
  const notes = ["why", "found"];
  assert.deepEqual(Object.keys(flow).sort(), ["about", "align", "cases", "flow", "open", "rule"]);
  assert.deepEqual(Object.keys(flow.align).sort(), ["about", "cases", "rule"]);
  for (const c of flow.cases) for (const k of Object.keys(c)) assert.ok(["id", "lang", "line", "marks", ...notes].includes(k), `${c.id}: ${k}`);
  for (const c of flow.align.cases) for (const k of Object.keys(c)) assert.ok(["id", "lang", "line", "side", ...notes].includes(k), `${c.id}: ${k}`);
});
