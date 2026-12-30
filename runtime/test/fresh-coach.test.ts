import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { coachCardsDraft, coachCardsOffered, coachOffers, TOOLS } from "../src/cloud/coach.js";
import { definitionOf, SETUP_JOB } from "../src/cloud/definition-of.js";
import { FRESH_COACH_TOOLS, FRESH_CORE_LINES, freshCore, freshSetupDefinition } from "../src/cloud/fresh-coach.js";
import { SETUP_CORE, setupDefinition } from "../src/cloud/setupdef.js";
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

describe("the fresh Coach's definition", () => {
  const ID = "taf-5e70000000000000000a";
  test("is today's settings with its own core, skills, cards and tools", () => {
    const today = setupDefinition(ID), fresh = freshSetupDefinition(ID);
    expect(fresh.instructions).toBe(freshCore(FRESH_COACH_SKILLS));
    expect(fresh.skills).toEqual(FRESH_COACH_SKILLS.map((s) => ({ name: s.name, version: s.version })));
    expect(fresh.coach_types).toEqual(["questions", "notice", "approval", "result"]);
    expect(fresh.deferred_tools).toEqual(["tafs_state", "taf_run"]);
    expect(fresh.deferred_tools).not.toContain("taf_task");
    expect(fresh.planque_actions).toEqual(["search", "guide", "request", "grants", "status", "catalog", "tools", "read", "withdraw"]);
    for (const way of ["server", "api", "browser", "describe", "events", "reads_again"]) expect(fresh.planque_actions, way).not.toContain(way);
    expect(today.planque_actions).toBeUndefined();
    const { instructions: _a, skills: _b, coach_types: _c, deferred_tools: _d, planque_actions: _p, ...rest } = fresh;
    const { instructions: _e, skills: _f, deferred_tools: _g, ...was } = today;
    expect(rest).toEqual(was);
  });

  test("is built only for a Coach marked fresh: today's for every other, a new sign-up's included", () => {
    const coach = { id: ID, name: "Setup", job: SETUP_JOB, kiffAgent: "a", nameClaim: "c", created: "2026-12-30T00:00:00Z" };
    expect(definitionOf(coach)).toEqual(setupDefinition(ID));
    expect(setupDefinition(ID).coach_types).toBeUndefined();
    expect(definitionOf({ ...coach, freshCoach: true })).toEqual(freshSetupDefinition(ID));
  });
});

describe("the fresh Coach's Cards", () => {
  test("a Coach marked fresh is offered its own tools alone, so only the Card that reads what a person has is asked for", () => {
    const fresh = coachOffers("t_acme", FRESH_COACH_TOOLS);
    for (const t of TOOLS) expect(fresh(t.name), t.name).toBe(FRESH_COACH_TOOLS.includes(t.name));
    expect(coachCardsOffered(fresh).map((c) => c.id)).toEqual(["coach-reads"]);
    expect(coachCardsDraft("agent-1", undefined, fresh).cards.map((c) => (c as { id: string }).id)).toEqual(["coach-reads"]);
  });

  test("every other Coach is offered what it was, taf_task's Card among them", () => {
    const today = coachOffers("t_acme");
    expect(today("taf_task")).toBe(true);
    expect(coachCardsOffered(today).map((c) => c.id)).toContain("coach-taf-task");
    expect(coachCardsOffered(today).length).toBeGreaterThan(1);
  });
});
