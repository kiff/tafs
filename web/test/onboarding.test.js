// How tafs works' cards as the iPad's `OnboardingSteps` and `Onboarding.showsCards` (docs/web.md, "How tafs works").

import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGES, pageTitle, pageLines, steps, advance, forward, back, skip, isLast, showsCards, cardsSeen, CARDS_SEEN_KEY } from "../src/onboarding.js";

test("four cards in the iPad's order, each with its title and lines", () => {
  assert.deepEqual(PAGES, ["tafs", "coach", "card", "credits"]);
  assert.deepEqual(PAGES.map(pageTitle), ["onboarding.tafs_title", "onboarding.coach_title", "onboarding.card_title", "onboarding.credits_title"]);
  assert.deepEqual(PAGES.map(pageLines), [["onboarding.tafs_lead"], ["onboarding.home_lead"], ["onboarding.card_lead"], ["billing.credits_buy"]]);
});

test("Next goes on and ends on the last; the arrows never pass either end; Skip ends from any card", () => {
  let s = steps();
  assert.equal(s.page, "tafs");
  assert.equal(back(s).page, "tafs");
  s = advance(advance(advance(s)));
  assert.equal(s.page, "credits");
  assert.equal(isLast(s), true);
  assert.equal(forward(s).page, "credits");
  assert.equal(forward(s).finished, false, "only its button ends the cards");
  assert.equal(advance(s).finished, true);
  assert.equal(skip(steps("coach")).finished, true);
  assert.equal(steps("card").page, "card");
  assert.equal(steps("nope").page, "tafs");
});

test("the cards show once on this browser; a store that can't be read shows none rather than fail", () => {
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(showsCards(store), true);
  cardsSeen(store);
  assert.equal(m.get(CARDS_SEEN_KEY), "1");
  assert.equal(showsCards(store), false);
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.equal(showsCards(broken), false);
  assert.doesNotThrow(() => cardsSeen(broken));
});
