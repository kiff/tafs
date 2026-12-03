// vectors/card-guard.json: a Card's count KIFF marks as its own guard is never the owner's limit on any app's face.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Mandate, cardView, rules } from "../src/cloud/home.js";

const vector = JSON.parse(readFileSync(new URL("../../vectors/card-guard.json", import.meta.url), "utf8")) as {
  cases: { name: string; mandate: Mandate; expect: { calls: unknown; count_per_window: number | null; lines?: string[]; total_limit_minor?: number } }[];
};

describe("a guard count is KIFF's, never the owner's limit (vectors/card-guard.json)", () => {
  for (const c of vector.cases) {
    it(c.name, () => {
      const v = cardView(c.mandate);
      expect(v.calls).toEqual(c.expect.calls);
      expect(rules(c.mandate)[0]?.count_per_window ?? null).toBe(c.expect.count_per_window);
      if (c.expect.lines) expect(v.lines).toEqual(c.expect.lines);
      if (c.expect.total_limit_minor !== undefined) expect(v.total?.limit.minor).toBe(c.expect.total_limit_minor);
    });
  }
});
