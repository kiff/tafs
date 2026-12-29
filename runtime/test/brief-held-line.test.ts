import { describe, expect, it } from "vitest";
import { briefHeldLine } from "../src/cloud/handler.js";

const NOW = new Date("2026-12-29T17:00:00Z");
const hold = (id: string) => ({ id: `hold:${id}`, ref: { kind: "hold" as const, id, taf: "taf_1" }, taf: { id: "taf_1", name: "Office pens" },
  question: "Fill in and click on a page", answers: [], meanwhile: "" });
const step = { id: "step:s1", ref: { kind: "step" as const, id: "s1", taf: "taf_2" }, taf: { id: "taf_2", name: "Other" }, question: "q", answers: [], meanwhile: "" };

// 29 Dec: a hold stood in Needs you and not in Your brief, and nothing in the log said why. Each brief says it by count.
describe("Your brief's line of what it did with KIFF's held calls", () => {
  it("counts each hold once: drawn, put off by this person, or past the brief's room", () => {
    const made = [hold("a"), hold("b"), hold("c"), step];
    const later = new Map([["hold:b", "2026-12-30T08:00:00Z"], ["hold:c", "2026-12-29T16:00:00Z"]]);
    const line = JSON.parse(briefHeldLine("t_one", { read: 4, no_taf: 1 }, made, [{ id: "hold:a" }, { id: "step:s1" }], later, NOW));
    expect(line).toEqual({ event: "brief_held", tenant: "t_one", read: 4, no_taf: 1, made: 3, drawn: 1, later: 1, more: 1 });
  });

  it("counts an urgent hold that was put off as drawn, where it is", () => {
    const line = JSON.parse(briefHeldLine("t_one", { read: 1, no_taf: 0 }, [hold("a")], [{ id: "hold:a" }], new Map([["hold:a", "2026-12-30T08:00:00Z"]]), NOW));
    expect(line).toMatchObject({ made: 1, drawn: 1, later: 0, more: 0 });
  });

  it("names no call: counts, the tenant and whether a label was asked", () => {
    const text = briefHeldLine("t_one", { read: 1, no_taf: 0 }, [hold("secret-id")], [], new Map(), NOW, "lbl_private");
    expect(text).not.toContain("secret-id");
    expect(text).not.toContain("Office pens");
    expect(text).not.toContain("lbl_private");
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["drawn", "event", "label", "later", "made", "more", "no_taf", "read", "tenant"]);
  });
});
