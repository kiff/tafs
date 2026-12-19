import { test } from "node:test";
import assert from "node:assert/strict";
import { readBalance, readCredits, readBilling, balanceTone, buysOnPhone, managesBilling, creditsPath, PERIODS, APPLE_SUBSCRIPTIONS } from "../src/usage.js";
import { defaultCredits } from "../fake/server.mjs";

const balance = (over = {}, root = {}) => ({ balance: { state: "ok", words: "588 credits left", meter_pct: 41, detail: "Solo", warning: null, buy: { solo: false, packs: true }, ...over }, plan_line: "Solo", ...root });

test("the balance needs its state and words; the meter is kept within 0 to 100, and no number is no bar", () => {
  assert.equal(readBalance({}), undefined);
  assert.equal(readBalance({ balance: { words: "x" } }), undefined);
  assert.equal(readBalance({ balance: { state: "ok" } }), undefined);
  assert.equal(readBalance(balance()).meter, 41);
  assert.equal(readBalance(balance({ meter_pct: 140 })).meter, 100);
  assert.equal(readBalance(balance({ meter_pct: -3 })).meter, 0);
  assert.equal(readBalance(balance({ meter_pct: null })).meter, undefined);
  assert.equal(readBalance(balance({ meter_pct: "41" })).meter, undefined);
  assert.equal(readBalance(balance({ detail: "  " })).detail, undefined);
  assert.equal(readBalance(balance({ credits_panel: false })).creditsPanel, false);
  assert.equal(readBalance(balance()).creditsPanel, true);
});

test("the balance's tone: red while the tafs wait, amber with a warning", () => {
  assert.equal(balanceTone(readBalance(balance({ state: "waiting" }))), "bad");
  assert.equal(balanceTone(readBalance(balance({ state: "warning" }))), "amber");
  assert.equal(balanceTone(readBalance(balance({ warning: "Running low" }))), "amber");
  assert.equal(balanceTone(readBalance(balance())), "good");
});

test("the phone's line only for whoever manages billing, and only where buy offers packs or Solo", () => {
  const b = (buy) => readBalance(balance({ buy }));
  assert.equal(buysOnPhone(b({ solo: false, packs: true }), true), true);
  assert.equal(buysOnPhone(b({ solo: { price: 1 }, packs: false }), true), true, "an object offers it");
  assert.equal(buysOnPhone(b({ solo: false, packs: false }), true), false);
  assert.equal(buysOnPhone(b({ solo: null, packs: null }), true), false);
  assert.equal(buysOnPhone(b(null), true), false, "a company's agreement: nothing offered");
  assert.equal(buysOnPhone(b({ packs: true }), false), false, "a member asks an admin, on the phone");
  assert.equal(managesBilling(["billing.manage"]), true);
  assert.equal(managesBilling(["cards.manage"]), false);
  assert.equal(managesBilling(undefined), true, "a KIFF that lists no capabilities leaves it on");
});

test("the credits: a row that doesn't read is left out, never the period; why each wasn't counted, line by line", () => {
  const c = readCredits(defaultCredits().current);
  assert.equal(c.words, "412 credits used this period");
  assert.deepEqual(c.rows, [
    { taf: "taf-aaaa0000000000000000", words: "Rae · 400 credits · 50 runs", pace: "At this pace, about 640 this month" },
    { taf: undefined, words: "Removed tafs · 12 credits", pace: undefined },
  ]);
  assert.equal(c.coach, "Coach, past what's included · 30 credits");
  assert.equal(c.notCounted, "19 runs weren't counted");
  assert.deepEqual(c.notCountedLines, ["Coach, included · 16 runs", "Failed runs · 3 runs"]);
  assert.equal(c.note, "Credits are counted when a run ends.");
  const last = readCredits(defaultCredits().previous);
  assert.equal(last.coach, undefined);
  assert.equal(last.notCounted, undefined);
  assert.equal(last.note, undefined);
  assert.equal(readCredits({ words: "x" }), undefined, "no list of tafs is unreadable");
  assert.equal(readCredits({ tafs: [] }), undefined);
  assert.deepEqual(PERIODS, ["current", "previous"]);
  assert.equal(creditsPath("previous"), "/v1/usage/credits?period=previous");
  assert.equal(creditsPath("current"), "/v1/usage/credits");
});

test("who bills: each source's line, Manage only for Apple, Solo still renewing only after a move to KIFF", () => {
  assert.deepEqual(readBilling({ billing: { source: "apple" } }), { line: "billing.by_apple", apple: true, soloRenews: undefined });
  assert.equal(readBilling({ billing: { source: "google" } }).line, "billing.by_google_play");
  assert.equal(readBilling({ billing: { source: "contract" } }).line, "billing.by_agreement");
  const moved = readBilling({ billing: { source: "stripe", apple_solo_until: "2027-01-12T00:00:00Z" } });
  assert.deepEqual(moved, { line: "billing.by_kiff", apple: false, soloRenews: "2027-01-12T00:00:00Z" });
  assert.equal(readBilling({ billing: { source: "apple", apple_solo_until: "2027-01-12T00:00:00Z" } }).soloRenews, undefined);
  assert.equal(readBilling({ billing: { source: "stripe", apple_solo_until: "not a date" } }), undefined, "a date that doesn't read is no billing");
  assert.equal(readBilling({ billing: { source: "paypal" } }), undefined);
  assert.equal(readBilling({ billing: {} }), undefined);
  assert.equal(readBilling({}), undefined);
  assert.equal(APPLE_SUBSCRIPTIONS, "https://apps.apple.com/account/subscriptions");
});
