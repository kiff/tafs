// vectors/may-do-lines.json: the check on a Card's generated lines, by category id, never by words (the protect-the-job
// design, section 4). Each app draws the lines a card passed with; this reference walk runs every case.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIVE, mayDoOff } from "../src/cloud/may-do.js";
import { CATEGORY_IDS } from "../src/cloud/protect-ask.js";

interface Case {
  name: string;
  role: "valid" | "refused" | "shape";
  opened: unknown;
  lines: unknown;
  live?: string[];
  off: unknown;
}

const vector = JSON.parse(readFileSync(new URL("../../vectors/may-do-lines.json", import.meta.url), "utf8")) as {
  categories: string[];
  live: string[];
  kinds: string[];
  cases: Case[];
};

/** Words in several languages, none of which may change what's decided. */
const WORDS = ["Goes ahead", "Only reads", "Never pays", "Pays for you", "Lit seulement", "支払いません", "Sends nothing", ""];

describe("a Card's lines are checked by id (vectors/may-do-lines.json)", () => {
  for (const c of vector.cases) {
    it(c.name, () => {
      expect(mayDoOff(structuredClone(c.lines), structuredClone(c.opened), (c.live ?? vector.live) as never) ?? null).toEqual(c.off);
    });
  }

  it("the words of a line never change what's decided: every valid or refused case under other words", () => {
    for (const c of vector.cases.filter((x) => x.role !== "shape")) {
      for (const w of WORDS.filter((x) => x.trim() !== "")) {
        const lines = (c.lines as { text: string }[]).map((l) => ({ ...l, text: w }));
        expect(mayDoOff(lines, structuredClone(c.opened), (c.live ?? vector.live) as never) ?? null, `${c.name} as ${w}`).toEqual(c.off);
      }
    }
  });

  it("the vector's categories, live list and kinds are tafs cloud's", () => {
    expect(vector.categories).toEqual(Object.values(CATEGORY_IDS));
    expect(vector.live).toEqual([...LIVE]);
    expect(vector.kinds).toEqual(["goes_ahead", "asks_first", "hands_to_you", "cant"]);
  });

  it("keeps its coverage: every refusal code, every kind valid somewhere, and both always-asking categories tried as going ahead", () => {
    const codes = new Set(vector.cases.map((c) => (c.off as { code?: string } | null)?.code).filter(Boolean));
    for (const code of ["may_do_shape", "may_do_opened_shape", "may_do_sign_in_opened", "may_do_twice", "may_do_missing", "may_do_not_live",
      "may_do_never_goes_ahead", "may_do_not_opened", "may_do_kind"]) expect(codes, code).toContain(code);
    const valid = vector.cases.filter((c) => c.off === null).flatMap((c) => c.lines as { kind: string }[]);
    for (const k of vector.kinds) expect(valid.map((l) => l.kind), k).toContain(k);
    for (const cat of ["send", "data_leaving", "money"]) {
      expect(vector.cases.some((c) => (c.off as { code?: string; category?: string } | null)?.code === "may_do_never_goes_ahead" &&
        (c.off as { category: string }).category === cat), cat).toBe(true);
    }
  });

  it("sign-in and money are only ever handed to the person, opened or not, whatever the live list says", () => {
    const all = ["read", "search", "change", "send", "sign_in", "data_leaving", "money"] as const;
    for (const cat of ["sign_in", "money"] as const) {
      for (const opened of cat === "money" ? [["read"], ["read", "money"]] : [["read"]]) {
        for (const live of [LIVE, all]) {
          for (const kind of vector.kinds) {
            const off = mayDoOff([{ kind: "goes_ahead", category: "read", text: "x" }, { kind, category: cat, text: "x" }], opened, live);
            if (kind === "hands_to_you") expect(off, `${cat} ${kind} ${opened}`).toBeUndefined();
            else expect(off, `${cat} ${kind} ${opened}`).toEqual({ code: kind === "goes_ahead" ? "may_do_never_goes_ahead" : "may_do_kind", category: cat });
          }
        }
      }
    }
  });

  it("the closed group is never one of Coach's lines", () => {
    for (const kind of vector.kinds) {
      expect(mayDoOff([{ kind: "goes_ahead", category: "read", text: "x" }, { kind, category: "closed", text: "x" }], ["read"]))
        .toEqual({ code: "may_do_shape", line: 1 });
    }
  });

  it("a live list that names a send, data leaving or money still never lets one go ahead", () => {
    for (const cat of ["send", "data_leaving", "money"] as const) {
      expect(mayDoOff([{ kind: "goes_ahead", category: cat, text: "x" }], [cat], ["read", "search", "change", "send", "data_leaving", "money"]))
        .toEqual({ code: "may_do_never_goes_ahead", category: cat });
    }
  });
});
