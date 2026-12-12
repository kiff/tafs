import { describe, expect, it } from "vitest";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES, wordsIn } from "../src/cloud/words/index.js";
import { ITEM_CORE_CONNECTIONS as ITEM_CONNECTIONS, itemToolsGroup } from "../src/cloud/items-mcp.js";
import { coachToolsStep } from "../src/cloud/coach.js";

// Coach's tools step shows the item tools as one more group (items-mcp.ts itemToolsGroup). In every language written in
// full, the group's heading, its line, each tool's limit and why are that language's words, and the limit carries the
// number as the language writes it.
describe("the items group of Coach's tools step", () => {
  const english = itemToolsGroup(ITEM_CONNECTIONS, wordsIn("en") as unknown as Record<string, unknown>, "en");

  it("reads English as before", () => {
    expect(english.name).toBe("Keep your tafs' items");
    expect(english.tools.map((t) => t.does)).toEqual([
      "Up to 500 a day for each taf, then refused.", "Up to 500 a day for each taf, then refused.",
      "Up to 2,000 a day for each taf, then refused.", "Up to 2,000 a day for each taf, then refused."]);
    expect(new Set(english.tools.map((t) => t.why))).toEqual(new Set(["Only a taf whose own Card allows it, and only for its own items."]));
  });

  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES].filter((l) => l !== "en")) {
    it(`is written in ${lang}`, () => {
      const w = wordsIn(lang);
      const group = itemToolsGroup(ITEM_CONNECTIONS, w as unknown as Record<string, unknown>, lang);
      expect(group.name).toBe(w.cts_g_items);
      expect(group.name).not.toBe(english.name);
      expect(group.line).not.toBe(english.line);
      const big = new Intl.NumberFormat(lang).format(2000);
      for (const [i, tool] of group.tools.entries()) {
        expect(tool.name).toBe((w as unknown as Record<string, string>)[`ct_${tool.tool}`]);
        expect(tool.name).not.toBe(english.tools[i]!.name);
        expect(tool.does).toBe(w.cts_items_limit(new Intl.NumberFormat(lang).format(tool.limit)));
        expect(tool.why).not.toBe(english.tools[0]!.why);
        expect(tool.why).toContain("Card");
      }
      expect(group.tools.filter((t) => t.limit === 2000).every((t) => t.does.includes(big))).toBe(true);
    });
  }
});

// With only the item tools left to give, the step says what's new (its title, intro and Coach screen row) in every
// language written in full: never English, never the first ask's title, and the row keeps the separator before what to tap.
describe("Coach's tools step with only new tools", () => {
  const en = coachToolsStep("en", { newOnly: true });
  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES].filter((l) => l !== "en")) {
    it(`is written in ${lang}`, () => {
      const w = wordsIn(lang);
      const step = coachToolsStep(lang, { newOnly: true });
      expect(step).toMatchObject({ title: w.cts_title_new, intro: w.cts_intro_new, row: w.cts_row_new, groups: [] });
      for (const k of ["title", "intro", "row"] as const) expect(step[k]).not.toBe(en[k]);
      expect(step.title).not.toBe(w.cts_title);
      expect(step.row).not.toBe(w.cts_row);
      expect(step.row).toContain(w.cts_row.includes(" · ") ? " · " : "・"); // the separator the language's first ask uses
      expect(step.intro).toContain("Coach");
    });
  }
});
