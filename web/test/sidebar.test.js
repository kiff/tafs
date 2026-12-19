import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCREENS, relevant, readAccess, sharedWithMe, readSettingUp, readGallery, readPlanLine, sidebarLists, heldRows, heldLine, outcomeLine, accountLine } from "../src/sidebar.js";
import { readHome } from "../src/home.js";
import { readHolds } from "../src/held.js";

const sample = JSON.parse(readFileSync(new URL("../../ios/Tafs/Samples/gallery.json", import.meta.url), "utf8"));
const w = (k, v = {}) => (Object.keys(v).length ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
const NOW = Date.parse("2026-12-19T12:00:00Z");
const taf = (over) => ({ id: "t", name: "T", agent: "a", waiting: 0, state: "", ...over });

test("the screens under the name are the iPad's, in its order", () => {
  assert.deepEqual(SCREENS.map((s) => s.id), ["needsYou", "record", "calendar", "usage", "connectApps"]);
  assert.deepEqual(SCREENS.map((s) => s.key), ["needs_you.title", "record.title", "calendar.heading", "usage.title", "connect.apps.title"]);
});

test("a taf is listed when tafs cloud says so; else when it waits on the person or ran or changed in the last day", () => {
  assert.equal(relevant(taf({ relevantNow: false, waiting: 3 })), false, "tafs cloud's word wins");
  assert.equal(relevant(taf({ relevantNow: true })), true);
  assert.equal(relevant(taf({}), { held: true, now: NOW }), true);
  assert.equal(relevant(taf({ waiting: 1 }), { now: NOW }), true);
  assert.equal(relevant(taf({ state: "waiting" }), { now: NOW }), true);
  assert.equal(relevant(taf({ lastRun: "2026-12-19T01:00:00Z" }), { now: NOW }), true);
  assert.equal(relevant(taf({ lastChange: "2026-12-18T13:00:00Z" }), { now: NOW }), true);
  assert.equal(relevant(taf({ lastRun: "2026-12-17T12:00:00Z" }), { now: NOW }), false);
  assert.equal(relevant(taf({ lastRun: "not a time" }), { now: NOW }), false);
});

test("KIFF's access reads only whole: three booleans an agent, else that agent is left out", () => {
  const a = readAccess({ agents: { rae: { use: true, oversee: true, manage: false }, bo: { use: true, oversee: "yes", manage: true }, cy: null } });
  assert.deepEqual(a, { rae: { use: true, oversee: true, manage: false } });
  assert.deepEqual(readAccess(null), {});
  assert.deepEqual(readAccess({ agents: [] }), {});
  assert.equal(sharedWithMe(a.rae), true);
  assert.equal(sharedWithMe({ use: true, oversee: true, manage: true }), false);
  assert.equal(sharedWithMe(undefined), false, "no answer is not shared");
});

test("the lists: own then shared, held and the open taf listed, the rest left to the Overview", () => {
  const tafs = [taf({ id: "1", agent: "a1", relevantNow: true }), taf({ id: "2", agent: "a2", relevantNow: false }), taf({ id: "3", agent: "a3", relevantNow: false }), taf({ id: "4", agent: "a4" }), taf({ id: "5", agent: "a5", relevantNow: true })];
  const access = { a5: { use: true, oversee: false, manage: false } };
  const l = sidebarLists({ tafs, held: [{ agent: "a4" }], access, open: "3", now: NOW });
  assert.deepEqual(l.own.map((t) => t.id), ["1", "3", "4"]);
  assert.deepEqual(l.shared.map((t) => t.id), ["5"]);
});

test("Home's setting_up reads each on its own; its discard only with KIFF's button words", () => {
  const s = readSettingUp([{ name: "Rae", kiff_agent: "rae", color: 2, finish: { words: "Finish setting up" }, discard: { cards: ["c1", 4], words: { button: "Discard" } } }, { name: "", kiff_agent: "x" }, { name: "No agent" }, { name: "Bo", kiff_agent: "bo", discard: { words: {} } }]);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0], { name: "Rae", agent: "rae", color: 2, finishWords: "Finish setting up", discard: { cards: ["c1"], words: { button: "Discard", title: "", text: "", yes: "", no: "" } } });
  assert.equal(s[1].discard, undefined);
  assert.deepEqual(readSettingUp(undefined), []);
  assert.deepEqual(readHome({ tafs: [], setting_up: [{ name: "Rae", kiff_agent: "rae" }] }).settingUp.map((x) => x.name), ["Rae"]);
});

test("the gallery, as the iPad's sample: Explore, the strip in its order with each category's colour, See all", () => {
  const g = readGallery(sample);
  assert.equal(g.explore, "Explore jobs");
  assert.equal(g.seeAll, "See all jobs");
  assert.equal(g.stripTitle, "More jobs to hand off");
  assert.deepEqual(g.strip.map((r) => r.id), sample.strip.ids);
  for (const r of g.strip) {
    const recipe = sample.recipes.find((x) => x.id === r.id);
    assert.equal(r.lead, recipe.headline.trim() || recipe.title, "what leads it: the headline, else the title");
    assert.equal(r.color, sample.categories.find((c) => c.id === recipe.category).color.dark);
  }
});

test("the gallery offers nothing it can't open, and never guesses a colour", () => {
  assert.equal(readGallery({}), undefined);
  const none = readGallery({ ...sample, recipes: [] });
  assert.equal(none.explore, undefined, "nothing to explore");
  assert.equal(none.seeAll, undefined);
  assert.deepEqual(none.strip, []);
  const all = readGallery({ ...sample, strip: { shown: true, title: "S", ids: sample.recipes.map((r) => r.id) } });
  assert.equal(all.seeAll, undefined, "the strip shows them all already");
  assert.deepEqual(readGallery({ ...sample, strip: { shown: false, ids: ["x"] } }).strip, []);
  const odd = readGallery({ ...sample, categories: sample.categories.map((c) => ({ ...c, color: { light: c.color.light, dark: "red" } })) });
  assert.ok(odd.strip.every((r) => r.color === undefined));
  assert.equal(readGallery({ ...sample, words: { ...sample.words, see_all: undefined } }).seeAll, "All jobs");
  assert.equal(readGallery({ recipes: [{ id: "x", title: "X", headline: "  " }] }).recipes[0].lead, "X");
});

test("the plan's line: tafs cloud's home_line only, red only when its tone waits", () => {
  assert.equal(readPlanLine({}), undefined);
  assert.equal(readPlanLine({ home_line: "  " }), undefined);
  assert.deepEqual(readPlanLine({ home_line: "Your trial ends Friday", plan_tone: "waiting" }), { line: "Your trial ends Friday", tone: "waiting" });
  assert.deepEqual(readPlanLine({ home_line: "Few tasks left", plan_tone: "anything" }), { line: "Few tasks left", tone: "ok" });
});

test("a held row names its taf when the list has it (and opens it), else the call alone; its line as the Mac's", () => {
  const tafs = [taf({ id: "t1", name: "Rae", agent: "rae" })];
  const [listed, alone] = heldRows([{ id: "h1", agent: "rae", title: "Refund", reason: "Over €500", expiresAt: "2026-12-19T13:00:00Z" }, { id: "h2", agent: "bo", title: "Pay", outcome: "limit_reached" }], tafs);
  assert.equal(listed.title, "Rae: Refund");
  assert.equal(listed.taf.id, "t1");
  assert.equal(alone.title, "Pay");
  assert.equal(alone.taf, undefined);
  const time = (iso) => `T${iso.slice(11, 16)}`;
  assert.equal(heldLine(listed, w, time), "home.reason_answer_by(why=Over €500,time=T13:00)");
  assert.equal(heldLine(alone, w, time), "card.outcome.over_total");
  assert.equal(heldLine({ ...alone, expiresAt: "2026-12-19T13:00:00Z" }, w, time), "home.reason_answer_by(why=card.outcome.over_total,time=T13:00)");
});

test("KIFF's outcome in the shared words; a held call always says why", () => {
  assert.equal(outcomeLine("per_action_exceeded", w), "card.outcome.over_one_action");
  assert.equal(outcomeLine("resource_not_on_card", w), "card.outcome.not_a_resource");
  assert.equal(outcomeLine(undefined, w), "card.outcome.outside");
  const one = (c) => readHolds({ exceptions: [{ id: "a", created_at: "t", ...c }] }).holds[0].outcome;
  assert.equal(one({ breaches: [{ outcome: "per_action_exceeded" }, { outcome: "limit_reached" }] }), "per_action_exceeded");
  assert.equal(one({ can_approve_once: false, breaches: [{ outcome: "per_action_exceeded" }, { outcome: "limit_reached" }] }), "limit_reached", "can't be approved once: over a total");
  assert.equal(one({}), undefined);
});

test("Account's line is KIFF's email, else the account", () => {
  assert.equal(accountLine({ email: "a@b.c", account: "acct" }), "a@b.c");
  assert.equal(accountLine({ account: "acct" }), "acct");
  assert.equal(accountLine(null), undefined);
});
