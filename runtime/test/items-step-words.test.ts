import { describe, expect, it } from "vitest";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES, wordsIn } from "../src/cloud/words/index.js";
import { ITEM_CONNECTIONS, itemToolsGroup } from "../src/cloud/items-mcp.js";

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
