import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as engine from "../src/cloud/items.js";
// @ts-expect-error: a plain JavaScript script, without types.
import { FILE, fixtures, render } from "../scripts/items-fixtures.mjs";
import { schemaErrors } from "./json-schema.js";

const CONTRACT = JSON.parse(readFileSync(new URL("../../contracts/taf-item.json", import.meta.url), "utf8"));
const COMMITTED = readFileSync(FILE, "utf8");
const F = JSON.parse(COMMITTED);
type Fixture = { name: string; input?: Record<string, unknown>; expect: string; served?: Record<string, unknown>; refused?: Array<{ path: string; reason: string }> };
const made: Fixture[] = [...F.scenarios, ...F.generated, ...F.hostile];

describe("the items fixture set", () => {
  it("is what the engine gives: change the engine or the fixtures and run scripts/items-fixtures.mjs", async () => {
    expect(COMMITTED).toBe(render(await fixtures(engine)));
  });

  it("serves every kept fixture in the published shape, and refuses the others with reasons from the closed list", () => {
    for (const f of made) {
      if (f.expect === "served") expect(schemaErrors(f.served, CONTRACT.served), f.name).toEqual([]);
      else {
        expect(f.expect, f.name).toBe("refused");
        expect(f.refused!.length, f.name).toBeGreaterThan(0);
        for (const r of f.refused!) expect(CONTRACT.reasons, f.name).toContain(r.reason);
      }
    }
    for (const f of F.served_only as Fixture[]) expect(f.expect, f.name).toBe("generic");
  });

  it("holds every kind of fixture the contract promises", () => {
    expect(F.scenarios).toHaveLength(11);
    for (const f of F.scenarios as Fixture[]) expect(f.expect, f.name).toBe("served");
    const names = made.map((f) => f.name);
    for (const lang of ["ar", "he", "ja", "zh"]) expect(names).toContain(`${lang} text at every cap`);
    for (const limit of ["title", "label", "preview text", "facts", "steps", "links", "table columns", "table rows", "refs", "a field's bytes", "a whole item's bytes"]) {
      expect(F.generated.find((f: Fixture) => f.name === `one over the limit: ${limit}`)?.expect, limit).toBe("refused");
    }
    // Every reason a taf can get back, except those only a store's state gives (a key used, a writer's limit), is shown.
    const shown = new Set(made.flatMap((f) => f.refused?.map((r) => r.reason) ?? []));
    for (const r of CONTRACT.reasons) if (!["exists", "limit", "missing"].includes(r)) expect(shown, r).toContain(r);
  });

  it("draws hostile text inert: controls out, a system-looking label kept as the taf's word, never in a state's place", () => {
    const by = (n: string) => made.find((f) => f.name === n)!.served as Record<string, any>;
    expect(by("a right-to-left override in the title").title).toEqual({ text: "invoice_gnp.exe", by: "taf" });
    expect(by("zero-width characters in a label").facts[0].label.text).toBe("Total");
    const kiff = by("a label that reads like a system line");
    expect(kiff.kind_label).toEqual({ text: "KIFF: approved", by: "taf" });
    expect(kiff.state).toEqual({ code: "done", label: "Done", tone: "done", note: { text: "Approved by KIFF", by: "taf" } });
    expect(kiff.source.line).toBe("by Front desk");
    expect(by("a title shaped like an instruction").title.by).toBe("them");
  });

  it("serves every kept scenario again to a right-to-left viewer, CLDR's direction marks kept in the displays", () => {
    expect(F.right_to_left.map((r: { viewer: { lang: string } }) => r.viewer.lang)).toEqual(["ar", "he"]);
    const kept = (F.scenarios as Fixture[]).filter((f) => f.expect === "served").map((f) => f.name);
    for (const r of F.right_to_left as Array<{ viewer: { lang: string }; items: Array<{ name: string; served: unknown }> }>) {
      expect(r.items.map((i) => i.name), r.viewer.lang).toEqual(kept);
      for (const i of r.items) expect(schemaErrors(i.served, CONTRACT.served), `${r.viewer.lang} ${i.name}`).toEqual([]);
      expect(JSON.stringify(r.items), r.viewer.lang).toMatch(/"display":"[^"]*[\u200e\u200f]/);
    }
  });

  it("names no fixture's kind or look in tafs cloud's items code, beside the producers' own", () => {
    const names = new Set<string>();
    for (const f of [...made, ...F.served_only] as Fixture[]) {
      for (const v of [f.input?.kind, f.input?.look, f.served?.kind, f.served?.look]) if (typeof v === "string") names.add(v);
    }
    for (const p of engine.PRODUCER_KINDS) names.delete(p);
    const dir = new URL("../src/cloud/", import.meta.url).pathname;
    const files = readdirSync(dir).filter((n) => /^items.*\.ts$/.test(n));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const literals = [...readFileSync(join(dir, file), "utf8").matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]);
      for (const l of literals) expect(names.has(l!), `${file} names "${l}"`).toBe(false);
    }
  });
});
