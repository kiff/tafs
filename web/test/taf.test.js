import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stateChip, tafHead, halts, issuer, readCard, readCards, ruleSummary, eachFact, outsideWords, figure, frontCard, stacked, shade, pending, unitWords } from "../src/taf.js";
import { sharedWith } from "../src/overview.js";
import { readHome } from "../src/home.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url), "utf8")).answer;
const w = (k, v = {}) => (Object.keys(v).length ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
w.lang = "en";
w.count = (k, n, v = {}) => w(k, { count: n, ...v });
const eur = (minor) => ({ minor, unit: "EUR", scale: 2 });

test("the head: Working only while a run is open, else tafs cloud's work line, else Ready; no chip while it needs the person", () => {
  assert.deepEqual(tafHead({ state: "working", workStatus: "working" }), { chip: { key: "taf.state.working", tone: "ok" } });
  assert.deepEqual(tafHead({ state: "working", workStatus: "idle", workLine: " Next run Thu 19:00 " }), { line: "Next run Thu 19:00" });
  assert.deepEqual(tafHead({ state: "working", workStatus: "idle" }), { chip: { key: "taf.state.ready", tone: "soft" } });
  assert.equal(tafHead({ state: "working", workStatus: "idle", attention: true, workLine: "x" }), undefined);
  assert.equal(tafHead({ state: "working", attention: true }), undefined);
  assert.deepEqual(tafHead({ state: "waiting" }), { chip: { key: "taf.state.waiting", tone: "amber" } });
  for (const [s, key, tone] of [["idle", "ready", "soft"], ["paused", "paused", "soft"], ["stopped", "stopped", "no"], ["revoked", "stopped", "no"], ["halted", "halted", "no"]]) {
    assert.deepEqual(stateChip(s, false), { key: `taf.state.${key}`, tone });
  }
  assert.equal(tafHead({ state: "something new" }), undefined);
});

test("halt shows for whoever manages a live taf; the issuer is You for them, else the account's name", () => {
  assert.equal(halts(true, "idle"), true);
  assert.equal(halts(true, "revoked"), false);
  assert.equal(halts(false, "idle"), false);
  assert.equal(issuer(true, "Acme", w), "common.you");
  assert.equal(issuer(false, "Acme", w), "Acme");
  assert.equal(issuer(false, undefined, w), "card.issued_by_account");
});

test("tafs cloud's own Home: Rae's refund Card, its figure, face fact and rule as the Mac says them", () => {
  const home = readHome(contract("home.json"));
  const t = home.tafs[0];
  assert.equal(t.timeZoneWords, "Times in UTC");
  assert.equal(t.workStatus, "idle");
  const [card] = readCards(t.cards);
  assert.equal(card.title, "Create refund");
  assert.equal(card.live, true);
  assert.deepEqual(figure(card, w), { big: "€800", line: "card.hero.left_of(window=card.window.today,limit=€1,000)" });
  assert.equal(eachFact(card.rules[0], w), "card.rule.up_to_each(amount=€100)");
  assert.equal(outsideWords(card.rules[0], w), "card.outside_held");
  assert.equal(ruleSummary(card.rules[0], w),
    "card.rule.up_to_each(amount=€100) · card.rule.total_then_asks(amount=€1,000,window=card.window.a_day) · card.rule.calls_then_asks(count=20,window=card.window.a_day)");
});

test("a rule refused above its limits, its extra room apart from the Card's own total, and a count of 0", () => {
  const refused = readCard({ id: "c", title: "T", rules: [{ label: "Pay", outside: "refuse", per_action: eur(15000), per_window: eur(250000), base_limit: eur(200000), extra_room: eur(50000), count_per_window: 3, window: "week" }] }).rules[0];
  assert.equal(ruleSummary(refused, w),
    "card.rule.at_most_each(amount=€150) · €2,000 card.window.a_week · card.extra_room(extra=€500,window=card.window.this_week) · card.calls_window(count=3,window=card.window.a_week)");
  // No base_limit: per_window already holds the room, said once.
  const one = readCard({ id: "c", title: "T", rules: [{ label: "Pay", outside: "hold", per_window: eur(250000), extra_room: eur(50000), count_per_window: 0, window: "odd", window_words: { each: "a fortnight", now: "this fortnight" } }] }).rules[0];
  assert.equal(ruleSummary(one, w), "card.rule.total_then_asks(amount=€2,500,window=a fortnight) · card.held.each_call_asks");
  const unknown = readCard({ id: "c", title: "T", rules: [{ label: "Pay", outside: "later" }] }).rules[0];
  assert.equal(outsideWords(unknown, w), undefined);
  assert.equal(ruleSummary(unknown, w), "");
});

test("the figure: money or nothing, else calls; never a guess", () => {
  assert.equal(figure(readCard({ id: "c", title: "T", total: { limit: eur(1000), used: null }, calls: { limit: 5, used: 1 } }), w), undefined);
  assert.equal(figure(readCard({ id: "c", title: "T", total: { limit: eur(1000), used: { minor: 1, unit: "USD", scale: 2 } } }), w), undefined);
  assert.deepEqual(figure(readCard({ id: "c", title: "T", calls: { limit: 20, used: 25, window: "calendar_day" } }), w),
    { big: "0", line: "card.hero.calls_left_of(count=0,window=card.window.today,limit=20)" });
  assert.equal(figure(readCard({ id: "c", title: "T", calls: { limit: 20, used: null } }), w), undefined);
});

test("a Card read: KIFF's lines only when every Card of a group is worded; counted tools without words left out", () => {
  const one = readCard({ id: "c", title: "T", lines: ["May move money", " ", "Buys: asks you each time"] });
  assert.deepEqual(one.kiffLines, [["May move money", "Buys: asks you each time"]]);
  const both = readCard({ id: "c", title: "T", ids: ["a", "b"], cards: [{ id: "a", lines: ["A1"] }, { id: "b", lines: ["B1", "B2"] }] });
  assert.deepEqual(both.kiffLines, [["A1"], ["B1", "B2"]]);
  const some = readCard({ id: "c", title: "T", ids: ["a", "b"], cards: [{ id: "a", lines: ["A1"] }, { id: "b", lines: [] }] });
  assert.deepEqual(some.kiffLines, [], "never some Cards' words with another's missing");
  const ignored = readCard({ id: "c", title: "T", cards: [{ id: "a", lines: ["A1"] }] });
  assert.deepEqual(ignored.kiffLines, [], "a cards list without the ids it covers is never read");
  const counted = readCard({ id: "c", title: "T", counted: [{ tool: "a", title: "Refunds", lines: ["Each refund counts once", ""] }, { tool: "b", title: " ", lines: ["x"] }, { tool: "c", title: "C", lines: [] }, { tool: "d", title: "D", lines: [7] }] }).counted;
  assert.deepEqual(counted, [{ tool: "a", title: "Refunds", lines: ["Each refund counts once"] }]);
  assert.equal(readCard({ id: "c" }), undefined);
  assert.deepEqual(readCards([{ id: "a", title: "A" }, null, { title: "no id" }]).map((c) => c.id), ["a"]);
  const card = readCard({ id: "c", title: "T", each_item: ["1 call in any 7 days for each invoice id", "  "] });
  assert.deepEqual(card.eachItem, ["1 call in any 7 days for each invoice id"]);
  assert.equal(card.active, true);
  assert.equal(card.live, false);
});

test("pending is said only for a live and active Card; why a total has no currency", () => {
  const raw = { id: "c", title: "T", total: { limit: eur(1000), used: eur(10), pending_text: "€5 refused, counted until KIFF confirms", unit_words: "Its tool isn't connected any more" }, calls: { limit: 3, used: 1, pending_text: "1 call refused" } };
  assert.deepEqual(pending(readCard({ ...raw, live: true })), ["€5 refused, counted until KIFF confirms", "1 call refused"]);
  assert.deepEqual(pending(readCard(raw)), []);
  assert.deepEqual(pending(readCard({ ...raw, live: true, active: false })), []);
  assert.equal(unitWords(readCard(raw)), "Its tool isn't connected any more");
});

test("the wallet: the chosen Card in front, the rest behind it furthest first, each a shade darker", () => {
  const cards = readCards([{ id: "a", title: "A" }, { id: "b", title: "B" }, { id: "c", title: "C" }]);
  assert.equal(frontCard(cards, undefined).id, "a");
  assert.equal(frontCard(cards, "gone").id, "a");
  assert.deepEqual(stacked(cards, undefined).map((c) => c.id), ["c", "b", "a"]);
  assert.deepEqual(stacked(cards, "b").map((c) => c.id), ["c", "a", "b"]);
  assert.deepEqual([0, 1, 2, 5].map(shade), [0, 0.12, 0.2, 0.32]);
});

test("who a taf is shared with: everyone's group in its own words, never the person signed in, not shared, sharing", () => {
  const groups = [{ id: "g0", name: "All", everyone: true, members: [] }, { id: "g1", name: "Support", members: [] }];
  const people = [{ subject: "s1", email: "ana@acme.com" }, { subject: "s2", email: "Me@Acme.com" }, { subject: "s3", you: true }];
  assert.equal(sharedWith(undefined, groups, people, "me@acme.com", w), "people.sharing");
  assert.equal(sharedWith([], groups, people, "me@acme.com", w), "people.not_shared");
  assert.equal(sharedWith([{ group: "g0" }], groups, people, undefined, w), "people.shared_with_everyone");
  assert.equal(sharedWith([{ subject: "s2" }, { subject: "s3" }], groups, people, "me@acme.com", w), "people.not_shared");
  assert.equal(sharedWith([{ group: "g1" }, { subject: "s1" }, { subject: "s2" }, { subject: "zz" }], groups, people, "me@acme.com", w),
    "people.shared_with_prefixSupport, ana@acme.com, and zz");
  assert.equal(sharedWith([{ group: "g0" }, { group: "g1" }], groups, people, undefined, w), "people.shared_with_prefixpeople.everyone_group and Support");
});
