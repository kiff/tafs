import { describe, expect, it } from "vitest";
import { balanceView, type KIFFBalance } from "../src/cloud/credits.js";

// Real asks about credits and plans, replayed through the balance read's own words (balanceView), as Plan & usage and
// Home draw them: what each person reads must be what their plan does.
const NOV = { start: "2026-11-01T00:00:00Z", end: "2026-12-01T00:00:00Z" };
const solo = (over: Partial<KIFFBalance> = {}): KIFFBalance => ({
  kind: "solo", state: "ok", meter_pct: 40, included: 500, used: 200, left: 300, packs_left: 0, over: 0,
  beyond: 0, beyond_cents: 0, limit_cents: 0, seats: 1, period: NOV, can_raise: false, raise_to_cents: 0,
  can_buy: { solo: false, packs: true }, billed_by: "google", tier: "solo", ...over,
}) as KIFFBalance;

describe("cases batch 40: what a person reads about their credits", () => {
  it("“I've used 450 of my 500, will my tafs stop?”: 50 left, the warning offers a pack, nothing says they stopped", () => {
    const v = balanceView(solo({ used: 450, left: 50, meter_pct: 90, state: "warning" }));
    expect(v.balance).toMatchObject({ state: "warning", meter_pct: 90, words: "Solo · 50 credits left this period",
      warning: "90% of this period's credits are used. A pack lets your tafs go on past them." });
    expect(v.home_line).toBe("90% of this period's credits are used");
  });

  it("“I bought a pack, why does it say 50%?”: the bar is the plan's own credits, the pack is its own line, and it says the tafs go on", () => {
    // KIFF's meter counts the pack in (500 used of 1,000); the plan's own credits are all used.
    const v = balanceView(solo({ used: 500, left: 500, packs_left: 500, meter_pct: 50, state: "ok" }));
    expect(v.balance).toMatchObject({ meter_pct: 100, words: "Solo · 0 credits left this period", detail: "500 credits in packs, which never expire",
      warning: "100% of this period's credits are used. After them, your tafs go on with your packs." });
    expect(v.balance.warning).not.toMatch(/wait|buy/i);
  });

  it("“Everything's used, what now?” on Play, where a pack can be bought: a pack, or the day it starts again", () => {
    const v = balanceView(solo({ used: 500, left: 0, state: "waiting", why: "credits_used_up", meter_pct: 100 }));
    expect(v.balance.warning).toBe("Your tafs are waiting: this period's credits are used, and none are left in packs. A pack lets them go on, or they go on when the period starts again on 1 Dec.");
    expect(v.home_line).toBe(v.balance.warning);
    expect(v.balance.buy).toMatchObject({ packs: true });
  });

  it("the same, where no pack can be bought: no pack offered, only the day", () => {
    const v = balanceView(solo({ used: 500, left: 0, state: "waiting", why: "credits_used_up", meter_pct: 100, can_buy: { solo: false, packs: false } }));
    expect(v.balance.warning).toBe("Your tafs are waiting: this period's credits are used, and none are left in packs. They go on when the period starts again on 1 Dec.");
    expect(v.balance.buy).toBeNull();
  });

  it("“I'm at 450 with 300 in packs”: the warning says the packs carry on, never “buy one”", () => {
    const v = balanceView(solo({ used: 450, left: 350, packs_left: 300, meter_pct: 56, state: "ok" }));
    expect(v.balance).toMatchObject({ meter_pct: 90, words: "Solo · 50 credits left this period", detail: "300 credits in packs, which never expire",
      warning: "90% of this period's credits are used. After them, your tafs go on with your packs." });
  });

  it("a new account with no plan and no run: Solo to start, no Credits panel", () => {
    const v = balanceView(solo({ kind: "none", state: "waiting", why: "no_plan", included: 0, used: 0, left: 0, tier: undefined, can_buy: { solo: true, packs: false } }), "en", false);
    expect(v.balance).toMatchObject({ words: "No plan", warning: "Choose a plan to start your tafs.", meter_pct: null, credits_panel: false,
      buy: { solo: true, packs: false, first_month: null } });
  });

  it("Solo Max used up: its own name, never Solo", () => {
    const v = balanceView(solo({ tier: "max", included: 6000, used: 6000, left: 0, state: "waiting", why: "credits_used_up", meter_pct: 100 }));
    expect(v.balance.words).toBe("Solo Max · this period's credits are used, and none are left in packs");
    expect(v.plan_line).toBe("Solo Max · waiting: this period's credits are used");
  });

  it("“My last run went past, was I charged?”: the credits past the balance read as not charged", () => {
    const v = balanceView(solo({ used: 530, left: 0, over: 30, state: "waiting", why: "credits_used_up", meter_pct: 100 }));
    expect(v.balance.detail).toBe("30 credits used past your balance weren't charged");
  });

  it("a Company member, not an admin, at the spend limit: an admin raises it, no raise offered to them", () => {
    const v = balanceView(solo({ kind: "company", seats: 3, included: 1500, used: 1500, beyond: 400, beyond_cents: 8000, limit_cents: 8000,
      state: "waiting", why: "limit_reached", meter_pct: 100, can_raise: false, can_buy: { solo: false, packs: false }, billed_by: "stripe" }));
    expect(v.balance).toMatchObject({ raise: null, buy: null, words: "Company · 3 seats · €80 of the €80 spend limit used",
      warning: "Your tafs are waiting: the spend limit is reached. An admin of this account can raise it." });
    expect(v.plan_line).toBe("Company · waiting: the spend limit is reached");
  });
});
