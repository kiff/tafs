import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { TOOLS } from "../src/cloud/coach.js";
import { FRESH_CORE_LINES, freshCore } from "../src/cloud/fresh-coach.js";
import { SETUP_CORE } from "../src/cloud/setupdef.js";
import { COACH_SKILLS } from "../src/coach-skills.js";
import { FRESH_COACH_SKILLS } from "../src/fresh-coach-skills.js";
// @ts-expect-error: a plain module, no types
import { readSkills, render, SETS } from "../scripts/coach-skills.mjs";

describe("the fresh Coach's skills", () => {
  test("are packed from skills/fresh-coach as the files say, apart from today's Coach's", () => {
    const set = (SETS as Array<{ dir: string }>).find((s) => s.dir === "fresh-coach");
    expect(set).toBeDefined();
    const files = readSkills(new URL("../skills/fresh-coach/", import.meta.url).pathname);
    expect(readFileSync(new URL("../src/fresh-coach-skills.ts", import.meta.url), "utf8")).toBe(render(files, set));
    expect(FRESH_COACH_SKILLS.map((s) => `${s.name}@${s.version}`)).toEqual(["setting-up-a-taf@1"]);
  });

  test("take no name of today's Coach's, so neither one's stored versions can meet the other's", () => {
    const today = new Set(COACH_SKILLS.map((s) => s.name));
    for (const s of FRESH_COACH_SKILLS) expect(today.has(s.name), s.name).toBe(false);
  });

  test("each is short: the page that sets up a taf is half of today's the-mission or less", () => {
    const mission = COACH_SKILLS.find((s) => s.name === "the-mission")!;
    const page = FRESH_COACH_SKILLS.find((s) => s.name === "setting-up-a-taf")!;
    expect(Buffer.byteLength(page.body, "utf8")).toBeLessThanOrEqual(Buffer.byteLength(mission.body, "utf8") / 2);
  });
});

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
