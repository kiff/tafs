import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { pickLanguage, makeWords, loadTable, FILES } from "../src/words.js";

const ROOT = new URL("../../", import.meta.url);
const languages = JSON.parse(readFileSync(new URL("app/strings/languages.json", ROOT), "utf8"));
const fsFetch = async (url) => {
  try {
    return new Response(readFileSync(new URL(url)), { status: 200 });
  } catch {
    return new Response("", { status: 404 });
  }
};

test("the language: the first shipped one the person prefers, its base or variant, else English", () => {
  assert.equal(pickLanguage(["fr-CA", "de"], languages), "fr");
  assert.equal(pickLanguage(["pt-BR"], languages), "pt-BR");
  assert.equal(pickLanguage(["xx", "ja"], languages), "ja");
  assert.equal(pickLanguage(["xx"], languages), "en");
  assert.equal(pickLanguage(["zh-CN", "ja"], languages), "ja", "Simplified Chinese never reads as Traditional");
  assert.equal(pickLanguage(["zh-TW"], languages), "zh-Hant");
  assert.equal(pickLanguage(["sr-Cyrl"], languages), "en");
  assert.equal(pickLanguage(["sr-Latn-RS"], languages), "sr-Latn");
  assert.equal(pickLanguage(["pt-PT"], languages), "pt");
});

test("a line fills its values; a count takes the language's plural form", () => {
  const w = makeWords({ a: "Hi {name}", c: { one: "{count} taf", other: "{count} tafs" }, pl: { one: "{count} plik", few: "{count} pliki", many: "{count} plików", other: "{count} pliku" } }, "en");
  assert.equal(w("a", { name: "Ana" }), "Hi Ana");
  assert.equal(w("a"), "Hi {name}", "a value not given stays, so a test sees it");
  assert.equal(w.count("c", 1), "1 taf");
  assert.equal(w.count("c", 3), "3 tafs");
  assert.equal(w("missing"), "missing");
  const pl = makeWords({ pl: { one: "{count} plik", few: "{count} pliki", many: "{count} plików", other: "{count} pliku" } }, "pl");
  assert.equal(pl.count("pl", 3), "3 pliki");
  assert.equal(pl.count("pl", 5), "5 plików");
});

function namedKeys() {
  const keys = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = new URL(e.name + (e.isDirectory() ? "/" : ""), dir);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js")) for (const m of readFileSync(p, "utf8").matchAll(/\bw(?:\.count)?\("([a-z_]+\.[a-z_.]+)"/g)) keys.add(m[1]);
    }
  };
  walk(new URL("web/src/", ROOT));
  return [...keys];
}

test("every key the web names is an English line, in a file it reads", async () => {
  const en = await loadTable(fsFetch, new URL("app/strings", ROOT).href, "en");
  const keys = namedKeys();
  assert.ok(keys.length > 20);
  for (const k of keys) assert.ok(k in en, `missing: ${k}`);
  for (const f of FILES) assert.ok(readdirSync(new URL("app/strings/en/", ROOT)).includes(f + ".json"), f);
});

test("every shipped language fills every line the web names, with no brace left", async () => {
  const keys = namedKeys();
  const values = { email: "E", note: "N", device: "D", why: "W", status: 409, account: "A", devices: "Ds", add: "Ad", time: "T", kiff_terms: "K", tafs_terms: "T", kiff_privacy: "KP", tafs_privacy: "TP", what: "X", app: "Ap", tafs: "Ts", words: "Wd", title: "Ti", window: "Wi", limit: "L", extra: "E", amount: "Am", taf: "Tf", who: "Wh", changed: "Ch", try_with: "Tw", name: "Nm", date: "Dt", n: "2", role: "Ro", at: "At", month: "Mo", year: "Y", weekday: "Wd", day: "Dy", from_day: "Fd", to_day: "Td", from_month: "Fm", to_month: "Tm", from_year: "Fy", to_year: "Ty", first: "Fi", count: 2, size: "Sz", label: "Lb", page: "Pg", files: "Fs", vendor: "Vn", done: 1, total: 2, version: 3, task: "Tk", owner: "Refunds", answered: 1, text: "Tx" };
  for (const lang of languages.shipped) {
    const w = makeWords(await loadTable(fsFetch, new URL("app/strings", ROOT).href, lang), lang);
    for (const k of keys) {
      // A count key is filled through its plural form, as the code names it with `w.count`.
      const line = w(k, values) === k && typeof w.count === "function" && w.count(k, 2, values) !== k ? w.count(k, 2, values) : w(k, values);
      assert.notEqual(line, k, `${lang}: ${k}`);
      if (!["onboarding.consent_tick", "onboarding.privacy_links"].includes(k)) assert.ok(!/\{[a-z_]+\}/.test(line), `${lang}: ${k} → ${line}`);
    }
  }
});

test("a variant reads its base language under it: no named line is English where the language or its base has its own", async () => {
  const base = new URL("app/strings", ROOT).href;
  const keys = namedKeys();
  const en = await loadTable(fsFetch, base, "en");
  for (const [variant, of] of Object.entries(languages.variants ?? {})) {
    const table = await loadTable(fsFetch, base, variant, languages.variants);
    const own = { ...(await loadTable(fsFetch, base, of)) };
    for (const k of keys) {
      if (own[k] !== undefined && JSON.stringify(own[k]) !== JSON.stringify(en[k])) assert.notDeepEqual(table[k], en[k], `${variant}: ${k} reads as English`);
    }
  }
});

test("a name's possessive and \"this name\" follow the line's language, as every app's generated words", () => {
  const w = (lang, line) => makeWords({ k: line }, lang);
  assert.equal(w("en", "{owner|possessive} Card")("k", { owner: "Refunds" }), "Refunds' Card");
  assert.equal(w("en", "{owner|possessive} Card")("k", { owner: "Rae" }), "Rae's Card");
  assert.equal(w("en-GB", "{owner|possessive} Card")("k", { owner: "Rae" }), "Rae's Card", "a variant takes its base's rule");
  assert.equal(w("de", "{owner|possessive} Card")("k", { owner: "Klaus" }), "Klaus' Card");
  assert.equal(w("de", "{owner|possessive} Card")("k", { owner: "Rae" }), "Raes Card");
  assert.equal(w("es", "{owner|possessive}")("k", { owner: "Rae" }), "Rae", "no rule: the name as it is");
  assert.equal(w("fr", "{device|This} est prêt, {device|this}")("k", { device: "appareil" }), "Cet appareil est prêt, cet appareil");
  assert.equal(w("fr", "{device|this}")("k", { device: "Mac" }), "ce Mac");
  assert.equal(w("en", "{owner|possessive}")("k", {}), "{owner|possessive}", "a missing value stays, so a test catches it");
});
