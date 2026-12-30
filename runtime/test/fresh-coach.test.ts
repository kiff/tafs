import { describe, expect, test } from "vitest";
import { TOOLS } from "../src/cloud/coach.js";
import { FRESH_CORE_LINES, freshCore } from "../src/cloud/fresh-coach.js";
import { SETUP_CORE } from "../src/cloud/setupdef.js";

const bytes = (s: string) => Buffer.byteLength(s, "utf8");

describe("the fresh Coach's core", () => {
  test("each line says why it's here", () => {
    expect(FRESH_CORE_LINES.length).toBeGreaterThan(0);
    for (const l of FRESH_CORE_LINES) {
      expect(l.text.trim()).not.toBe("");
      expect(l.why.trim()).not.toBe("");
    }
  });

  test("stays short: its lines are a small part of today's core", () => {
    const lines = FRESH_CORE_LINES.map((l) => l.text).join("\n");
    expect(bytes(lines)).toBeLessThanOrEqual(1_200);
    expect(bytes(lines)).toBeLessThan(bytes(SETUP_CORE) / 5);
  });

  test("names none of Coach's tools: each tool says what it does itself", () => {
    const core = freshCore([]);
    for (const t of TOOLS) expect(core).not.toContain(t.name);
  });

  test("ends with the map of the skills it is given, one line each, and no other", () => {
    const core = freshCore([{ name: "a-skill", description: "when a thing happens" }, { name: "another", description: "when another does" }]);
    expect(core.endsWith("- a-skill: when a thing happens\n- another: when another does")).toBe(true);
    for (const l of FRESH_CORE_LINES) expect(core).toContain(l.text);
    expect(freshCore([])).not.toContain("- ");
  });
});
