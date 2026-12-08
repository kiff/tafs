import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { factsOf, grantBuys, tafSkillFiles, tafSkills } from "../src/cloud/taf-skills.js";
import { TAF_SKILLS } from "../src/taf-skills.js";
// @ts-expect-error: a plain module, no types
import { readSkills, render, SETS } from "../scripts/coach-skills.mjs";

// The skills a taf carries are tafs cloud's choice from the taf's record, never the model's: the purchase companion only
// for a taf whose tools include a checkout. Loading a skill grants nothing; what a call may do is still its Card's.
describe("the skills a taf carries", () => {
  it("names the purchase companion only for a taf whose tools include a checkout", () => {
    expect(grantBuys([{ tool: "browse_checkout_4vxj" }])).toBe(true);
    expect(grantBuys([{ tool: "browse_checkout" }])).toBe(true);
    expect(grantBuys([{ tool: "browse_open_4vxj" }, { tool: "browse_pay_4vxj" }, { tool: "stripe_refund" }])).toBe(false);
    expect(grantBuys([{ tool: "not_browse_checkout_x" }])).toBe(false);
    expect(tafSkills(factsOf(["browse_open_4vxj", "browse_checkout_4vxj"]))).toEqual([{ name: "purchase-companion", version: TAF_SKILLS[0]!.version }]);
    expect(tafSkills(factsOf(["browse_open_4vxj"]))).toEqual([]);
    expect(tafSkills(factsOf(undefined))).toEqual([]);
  });

  it("is packed from skills/taf as the files say, each in the Agent Skills shape, within its budget", () => {
    const root = new URL("../skills/taf/", import.meta.url);
    const files = readSkills(root.pathname);
    expect(readFileSync(new URL("../src/taf-skills.ts", import.meta.url), "utf8")).toBe(render(files, SETS[1]));
    expect(TAF_SKILLS.map((s) => `${s.name}@${s.version}`)).toEqual(["purchase-companion@1"]);
    for (const s of TAF_SKILLS) {
      expect(s.skill_md.startsWith(`---\nname: ${s.name}\ndescription: `), s.name).toBe(true);
      expect(s.body).toContain("## When to use");
      expect(s.body).toContain("## Procedure");
      expect(s.body).toContain("## Verification");
      // About four characters a token: the companion's procedure stays under 1,300 tokens (its EU and route lines included).
      expect(Math.ceil(s.body.length / 4), s.name).toBeLessThanOrEqual(1300);
    }
    expect(tafSkillFiles().map((f) => f.skillMD)).toEqual(TAF_SKILLS.map((s) => s.skill_md));
  });

  it("keeps the companion's rules: the offer is never the approval to pay, and a stop is a pause it resumes from", () => {
    const body = TAF_SKILLS.find((s) => s.name === "purchase-companion")!.body;
    expect(body).toContain("A yes to the offer is never a yes to pay");
    expect(body).toContain("A shop's own MCP or API comes first");
    expect(body).toContain("**A stop is a pause.**");
    expect(body).toContain("Never press a Pay button on a page");
    expect(body).toContain("Only the person's own message resumes");
    expect(body).toContain("never a newsletter, marketing, account or data-sharing box");
  });
});
