// contracts/flows/rtl-lines.json, the right-to-left rule every app runs: which way each paragraph of a line reads, and which
// side a line sits on. The side panel gives each paragraph its own element with this `dir`, and lays every line out on the
// screen's side. Plant: count a direction mark (U+200F, U+061C) and the mark cases fail; count letters alone and ؟ fails.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { direction } from "../src/direction.js";
import { paragraphDir, paragraphs } from "../src/paragraphs.js";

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
  for (const c of flow.align.cases) {
    assert.equal(direction(c.lang) === "rtl" ? "right" : "left", c.side, c.id);
  }
});
