import { TAF_SKILLS } from "../taf-skills.js";

/**
 * The skills a taf carries (skills/taf, packed by scripts/coach-skills.mjs), named in its definition by tafs cloud from the
 * taf's own record, never by the taf's model: the purchase companion only for a taf whose kept tools include a checkout
 * (`buys`). Those tools are the ones Coach's results named for the taf and each connection approved since, not a read of
 * its Card: loading a skill grants nothing, and what a call may do is still its Card's.
 */
export interface TafSkillFacts {
  /**
   * Its kept tools (Taf.tools: the tools Coach's results named for it, and each connection approved since) hold a checkout
   * tool (browse_checkout…). That's not proof of the grant: KIFF refuses a checkout no Card covers, and the skill grants nothing.
   */
  buys?: boolean;
}

/** A tool that checks out at a shop, as a browser grant names it (planque's names, with or without the grant's suffix). */
export const CHECKOUT_TOOL = /^browse_checkout(_[a-z0-9]+)?$/;

/** Whether a grant's tools let the taf check out: what `buys` is set from. */
export function grantBuys(tools: ReadonlyArray<{ tool?: string; name?: string }>): boolean {
  return tools.some((t) => CHECKOUT_TOOL.test(String(t.tool ?? t.name ?? "").trim().toLowerCase()));
}

/** The facts from a taf's record: its tools in KIFF, as tafs cloud keeps them (Taf.tools). */
export function factsOf(tools: readonly string[] | undefined): TafSkillFacts {
  return { buys: grantBuys((tools ?? []).map((tool) => ({ tool }))) };
}

/** The skills a taf's definition names, at the versions packed: none for a taf that can't buy. */
export function tafSkills(facts: TafSkillFacts): Array<{ name: string; version: string }> {
  const names = new Set<string>();
  if (facts.buys) names.add("purchase-companion");
  return TAF_SKILLS.filter((s) => names.has(s.name)).map((s) => ({ name: s.name, version: s.version }));
}

/** Every taf skill as kiff/agents stores it, so a definition that names one finds it there. */
export function tafSkillFiles(): Array<{ name: string; version: string; skillMD: string }> {
  return TAF_SKILLS.map((s) => ({ name: s.name, version: s.version, skillMD: s.skill_md }));
}
