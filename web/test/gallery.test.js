// The gallery behind + New and Explore jobs (src/recipes.js), as the iPad's `TafsCloud.Gallery`: read item by item, its
// title and its one button by why it's open, and "Say it in your own words" only from + New, for someone who may use Coach.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readGallery } from "../src/sidebar.js";
import { galleryRecipes, galleryTitle, galleryHand, gallerySample, galleryOwnWords, groups } from "../src/recipes.js";

const sample = JSON.parse(readFileSync(new URL("../../ios/Tafs/Samples/gallery.json", import.meta.url), "utf8"));

test("the gallery reads as recipes, a job or category that doesn't read left out and the rest kept", () => {
  const g = readGallery(sample);
  const r = galleryRecipes(g);
  assert.equal(r.recipes.length, 5);
  assert.equal(r.categories.length, 3);
  assert.equal(r.labels.hand, "Hand it to Coach");
  assert.ok(groups(r).every((x) => x.recipes.length));
  const broken = readGallery({ ...sample, recipes: [...sample.recipes, { id: "x", title: "X", line: 7 }], categories: [...sample.categories, { id: 3 }] });
  const kept = galleryRecipes(broken);
  assert.equal(kept.recipes.length, 5, "the job whose line isn't words is left out");
  assert.equal(kept.categories.length, 3);
  assert.equal(galleryRecipes(readGallery({ ...sample, labels: undefined }), { hand: "From recipes" }).labels.hand, "From recipes", "the sheet's words from /v1/recipes when the gallery sends none");
  assert.equal(galleryRecipes(undefined), undefined);
});

test("browsing: tafs cloud's Explore title and Try it with Coach; from + New: its title and the sheet's own button", () => {
  const g = readGallery({ ...sample, words: { ...sample.words, try: "Try it with Coach", sample: "What it reported" } });
  const labels = galleryRecipes(g).labels;
  assert.equal(galleryTitle(g, true), "Explore jobs");
  assert.equal(galleryTitle(g, false), "New taf");
  assert.equal(galleryTitle(readGallery({ ...sample, words: { title: "New taf" } }), true), "New taf", "no explore words: its title");
  assert.equal(galleryHand(g, true, labels), "Try it with Coach");
  assert.equal(galleryHand(g, false, labels), "Hand it to Coach");
  assert.equal(galleryHand(readGallery(sample), true, labels), "Hand it to Coach", "a tafs cloud from before `try`");
  assert.equal(galleryHand(g, true, undefined), "Try it with Coach");
  assert.equal(galleryHand(readGallery(sample), false, { hand: "  " }), undefined, "no words, no button");
  assert.equal(gallerySample(g), "What it reported");
  assert.equal(gallerySample(readGallery(sample)), undefined);
});

test("Say it in your own words only from + New, for someone who may use Coach, where tafs cloud sends it", () => {
  const g = readGallery(sample);
  assert.deepEqual(galleryOwnWords(g, true, true), { title: "Say it in your own words", line: "Tell Coach the job, and it builds the taf with you." });
  assert.equal(galleryOwnWords(g, false, true), undefined, "browsing");
  assert.equal(galleryOwnWords(g, true, false), undefined, "no Coach");
  assert.equal(galleryOwnWords(readGallery({ ...sample, words: { title: "New taf" } }), true, true), undefined);
});
