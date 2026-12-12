import { describe, expect, it } from "vitest";
import { checkPicks, PICKS_LIMITS } from "../src/cloud/items.js";

// A products item's picks (create_item's picks, update_item's set.picks): the taf's own part of it. The shop's facts come from planque's kept reads, and the how line is
// tafs cloud's, so the call takes read ids, their order and the taf's own lines, and nothing else.
const reasons = (r: ReturnType<typeof checkPicks>) => ("refused" in r ? r.refused.map((x) => `${x.path} ${x.reason}`) : []);

describe("a products item's picks", () => {
  it("takes ranked picks, then late finds, with the taf's reasons and what it left out", () => {
    const r = checkPicks({ title: "A TV", 
      picks: [
        { read_id: "prd_A1", rank: 1, reason: "The lowest price with delivery", trade_off: "No wall mount" },
        { read_id: "prd_B2", rank: 2 },
        { read_id: "prd_C3", late: true },
      ],
      left_out: "Two sets past the budget once delivery was added",
    });
    expect(r).toEqual({ ok: {
      title: "A TV",
      picks: [
        { read_id: "prd_A1", rank: 1, reason: "The lowest price with delivery", trade_off: "No wall mount" },
        { read_id: "prd_B2", rank: 2 },
        { read_id: "prd_C3", late: true },
      ],
      left_out: "Two sets past the budget once delivery was added",
    } });
  });

  it("never takes a how line or a shop fact from the taf", () => {
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1 }], how: "Best deals!" }))).toEqual(["how unknown_field"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1, price: 100 }] }))).toEqual(["picks[0].price unknown_field"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1, title: "x", image: "https://a.example/i.jpg" }] })))
      .toEqual(["picks[0].title unknown_field", "picks[0].image unknown_field"]);
  });

  it("holds the order: 1, 2, 3 each once, late finds after them, each read once", () => {
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 2 }] }))).toEqual(["picks[0].rank bad_value"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", late: true }, { read_id: "prd_B2", rank: 1 }] }))).toEqual(["picks[1].rank bad_value"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1 }, { read_id: "prd_A1", rank: 2 }] }))).toEqual(["picks[1].read_id exists"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1, late: true }] }))).toEqual(["picks[0].late not_allowed"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1" }] }))).toEqual(["picks[0].rank missing"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 9 }] }))).toEqual(["picks[0].rank bad_value"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", late: false }] }))).toEqual(["picks[0].late bad_value"]);
  });

  it("takes only planque's read ids, at most twelve picks, and lines within their caps", () => {
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "https://shop.example/p/1", rank: 1 }] }))).toEqual(["picks[0].read_id bad_value"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [] }))).toEqual(["picks empty"]);
    expect(reasons(checkPicks({ title: "A TV", }))).toEqual(["picks missing"]);
    const many = Array.from({ length: PICKS_LIMITS.picks + 1 }, (_, i) => ({ read_id: `prd_N${i}`, late: true }));
    expect(reasons(checkPicks({ title: "A TV",  picks: many }))).toEqual(["picks too_many"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1, reason: "x".repeat(PICKS_LIMITS.line + 1) }] }))).toEqual(["picks[0].reason too_long"]);
    expect(reasons(checkPicks({ title: "A TV",  picks: [{ read_id: "prd_A1", rank: 1 }], left_out: "" }))).toEqual(["left_out empty"]);
    expect(reasons(checkPicks("prd_A1"))).toEqual([" bad_value"]);
  });
});
