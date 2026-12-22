import { describe, expect, it } from "vitest";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES, wordsIn } from "../src/cloud/words/index.js";
import { ITEM_CONNECTIONS, itemToolsGroup } from "../src/cloud/items-mcp.js";
import { coachToolsStep } from "../src/cloud/coach.js";

// Coach's tools step shows the item tools as one more group (items-mcp.ts itemToolsGroup). In every language written in
// full, the group's heading, its line and each tool's name are that language's words. No Card holds one, so a tool says no
// limit and no why.
describe("the items group of Coach's tools step", () => {
  const english = itemToolsGroup(ITEM_CONNECTIONS, wordsIn("en") as unknown as Record<string, unknown>);

  it("reads English as before", () => {
    expect(english.name).toBe("Keep your tafs' items");
    for (const t of english.tools) expect(t).toMatchObject({ does: "", why: "", asks: false, in_draft: false });
  });

  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES].filter((l) => l !== "en")) {
    it(`is written in ${lang}`, () => {
      const w = wordsIn(lang);
      const group = itemToolsGroup(ITEM_CONNECTIONS, w as unknown as Record<string, unknown>);
      expect(group.name).toBe(w.cts_g_items);
      expect(group.name).not.toBe(english.name);
      expect(group.line).not.toBe(english.line);
      for (const [i, tool] of group.tools.entries()) {
        expect(tool.name).toBe((w as unknown as Record<string, string>)[`ct_${tool.tool}`]);
        expect(tool.name).not.toBe(english.tools[i]!.name);
        expect(tool).toMatchObject({ does: "", why: "" });
      }
    });
  }
});

// With only the item tools left to give, the step says what's new (its title, intro and Coach screen row) in every
// language written in full: never English, never the first ask's title, and the row keeps the separator before what to tap.
describe("Coach's tools step with only new tools", () => {
  const again = { why: "items" as const, tools: [], cards: [] };
  const en = coachToolsStep("en", { again });
  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES].filter((l) => l !== "en")) {
    it(`is written in ${lang}`, () => {
      const w = wordsIn(lang);
      const step = coachToolsStep(lang, { again });
      expect(step).toMatchObject({ title: w.cts_title_new, intro: w.cts_intro_new, row: w.cts_row_new, groups: [] });
      for (const k of ["title", "intro", "row"] as const) expect(step[k]).not.toBe(en[k]);
      expect(step.title).not.toBe(w.cts_title);
      expect(step.row).not.toBe(w.cts_row);
      expect(step.row).toContain(w.cts_row.includes(" · ") ? " · " : "・"); // the separator the language's first ask uses
      expect(step.intro).toContain("Coach");
    });
  }
});

// Asked again for its own tools, the step says why in the person's language: each reason its own sentence, never the
// first ask's and never English.
describe("Coach's tools step asked again", () => {
  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES]) {
    it(`says why in ${lang}`, () => {
      const said = (["moved", "added", "cards"] as const).map((why) => coachToolsStep(lang, { again: { why, tools: ["tafs_state"], cards: [] } }).intro);
      expect(new Set([...said, wordsIn(lang).cts_intro, wordsIn(lang).cts_intro_new]).size).toBe(5);
      for (const [i, why] of (["moved", "added", "cards"] as const).entries()) {
        expect(said[i]).toContain("Coach");
        if (lang !== "en") expect(said[i]).not.toBe(coachToolsStep("en", { again: { why, tools: [], cards: [] } }).intro);
      }
    });
  }
});
