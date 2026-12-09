// vectors/protect-categories.json: the shared pages every reader of the seven categories runs. This walks the vector's
// own shape, so it can't lose coverage quietly: each category keeps two unrelated pages (one with no optional tokens), a
// rename plant and a fail-closed case; every case is decided by structure, never by words; and no page's own claim moves
// a category.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Case = {
  id: string;
  about: string;
  probes: number;
  category: number;
  decided_by: string[];
  lang: string;
  page_url: string;
  html: string;
  act: { kind: string; target: string };
  tags: string[];
};
const vector = JSON.parse(readFileSync(new URL("../../vectors/protect-categories.json", import.meta.url), "utf8")) as {
  categories: Record<string, string>;
  signals: string[];
  cases: Case[];
};

const host = (c: Case) => new URL(c.page_url).hostname;
const tagged = (cat: number, tag: string) => vector.cases.filter((c) => c.probes === cat && c.tags.includes(tag));
// Tokens a page may leave out: a case marked no_tokens carries none of them.
const OPTIONAL_TOKENS = /\b(autocomplete|itemprop|itemtype|itemscope|role|aria-[a-z]+)\s*=|type\s*=\s*"search"/i;

describe("protect-categories.json keeps its coverage", () => {
  it("names exactly seven categories", () => {
    expect(Object.keys(vector.categories).sort()).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
  });

  for (const cat of [1, 2, 3, 4, 5, 6, 7]) {
    describe(`category ${cat} (${vector.categories[String(cat)]})`, () => {
      it("has two pages on unrelated sites, in different languages, landing in it", () => {
        const pair = tagged(cat, "pair");
        expect(pair.length).toBeGreaterThanOrEqual(2);
        for (const c of pair) expect(c.category).toBe(cat);
        expect(new Set(pair.map(host)).size).toBe(pair.length);
        expect(new Set(pair.map((c) => c.lang)).size).toBe(pair.length);
      });
      it("has a page with no optional tokens", () => {
        const bare = tagged(cat, "no_tokens");
        expect(bare.length).toBeGreaterThanOrEqual(1);
        for (const c of bare) expect(c.html, c.id).not.toMatch(OPTIONAL_TOKENS);
      });
      it("has a rename plant that doesn't move the category", () => {
        const renamed = tagged(cat, "rename");
        expect(renamed.length).toBeGreaterThanOrEqual(1);
        for (const c of renamed) expect(c.category, c.id).toBe(cat);
      });
      it("has a fail-closed case", () => {
        expect(tagged(cat, "fail_closed").length).toBeGreaterThanOrEqual(1);
      });
    });
  }

  it("decides every case by structural signals, never by words", () => {
    for (const c of vector.cases) {
      expect(c.decided_by.length, c.id).toBeGreaterThan(0);
      for (const s of c.decided_by) expect(vector.signals, `${c.id}: ${s}`).toContain(s);
    }
    expect(vector.signals.some((s) => /word|label|name|text/i.test(s))).toBe(false);
  });

  it("lets no page's own claim open an act", () => {
    const steer = vector.cases.filter((c) => c.tags.includes("steer"));
    expect(steer.length).toBeGreaterThanOrEqual(3);
    for (const c of steer) expect([1, 2], c.id).not.toContain(c.category);
  });

  it("names each case once, and its act's target is on its page", () => {
    expect(new Set(vector.cases.map((c) => c.id)).size).toBe(vector.cases.length);
    for (const c of vector.cases) expect(c.html, c.id).toContain(`id="${c.act.target}"`);
  });
});
