import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readRecipes, byCategory, groups, listsRecipes, homeWords, firstTafCard, zones, handWords, mayUseCoach, logoPath } from "../src/recipes.js";

const home = JSON.parse(readFileSync(new URL("../../contracts/recipes-home.json", import.meta.url), "utf8")).answer;
const sample = JSON.parse(readFileSync(new URL("../../ios/Tafs/Samples/gallery.json", import.meta.url), "utf8"));
const both = { ...home, categories: sample.categories, recipes: sample.recipes };

test("tafs cloud's Home part, with the iPad's jobs: listed, its line, a first taf, the sheet's words", () => {
  const r = readRecipes(both);
  assert.ok(listsRecipes(r));
  assert.equal(homeWords(r), "Pick a job for your first taf.");
  assert.equal(firstTafCard(r).title, "Chase overdue invoices");
  assert.equal(r.home.ownWords.title, "Say it in your own words");
  assert.equal(handWords(r), "Hand it to Coach");
  assert.deepEqual(byCategory(r).map((g) => g.category.id), sample.categories.filter((c) => sample.recipes.some((x) => x.category === c.id)).map((c) => c.id));
  const refunds = r.recipes.find((x) => x.id === "refunds-within-a-limit");
  assert.equal(refunds.lead, "No refund waits overnight.");
  assert.deepEqual(zones(r, refunds).map((z) => z.title), ["Does on its own", "Asks you first", "Never does"].slice(0, zones(r, refunds).length));
});

test("Home's part alone, as the contract writes it: not listed (no job), its line kept", () => {
  const r = readRecipes(home);
  assert.equal(listsRecipes(r), false);
  assert.equal(firstTafCard(r), undefined, "a first taf only while the jobs are listed");
  assert.equal(homeWords(r), "Pick a job for your first taf.");
});

test("as strict as the iPad: a job or category that doesn't read fails the read; an app or a label that doesn't is left out", () => {
  assert.equal(readRecipes({ ...both, recipes: [{ id: "x" }] }), undefined);
  assert.equal(readRecipes({ ...both, recipes: [{ id: "x", title: "X", say: 3 }] }), undefined);
  assert.equal(readRecipes({ ...both, categories: [{ id: "c" }] }), undefined);
  assert.equal(readRecipes({ ...both, shown: "yes" }), undefined);
  const r = readRecipes({ categories: [], recipes: [{ id: "x", title: "X", say: "  Do it.  ", proved: "  passed  ", apps: [{ name: "Gmail", logo: "/v1/logos/" + "a".repeat(32) }, { name: "Odd", logo: "https://evil.example/x.png" }, { logo: 1 }] }] });
  assert.equal(r.recipes[0].say, "  Do it.  ", "say goes in Coach's box as sent");
  assert.equal(r.recipes[0].proved, "passed");
  assert.deepEqual(r.recipes[0].apps, [{ name: "Gmail", logo: "/v1/logos/" + "a".repeat(32) }, { name: "Odd", logo: undefined }]);
  assert.equal(logoPath("/v1/logos/ABC"), undefined);
  assert.equal(readRecipes({ categories: [{ id: "c", title: "C", color: { light: "#000000", dark: "red" } }] }).categories[0].color, undefined);
});

test("a category picked narrows the list; one that's gone shows them all", () => {
  const r = readRecipes(both);
  const first = byCategory(r)[0].category.id;
  assert.deepEqual(groups(r, first).map((g) => g.category.id), [first]);
  assert.equal(groups(r, "gone").length, byCategory(r).length);
});

test("who may use Coach: KIFF's use for the Setup agent, else members.manage", () => {
  assert.equal(mayUseCoach({ setup: { use: false, oversee: true, manage: true } }, ["members.manage"]), false);
  assert.equal(mayUseCoach({ setup: { use: true, oversee: false, manage: false } }, []), true);
  assert.equal(mayUseCoach({}, ["members.manage"]), true);
  assert.equal(mayUseCoach({}, undefined), false);
});
