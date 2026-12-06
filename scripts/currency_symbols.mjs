#!/usr/bin/env node
// The currency symbols a view act's price check knows, generated from CLDR as this Node's ICU has it, never typed by hand.
//
// Every ISO 4217 code ICU knows is formatted in every language ICU has, with and without the currency's own region
// ("pl" and "pl-PL"), as its symbol and its narrow symbol. A symbol is kept when it has letters in it and isn't the code:
// "zł", "Kč", "kr", "ر.س.", "руб.", "元". It's kept without its abbreviation dot too ("ر.س", "руб"), as shops write it.
// Signs alone ("€", "₩") are already a price by their Unicode class, and codes ("PLN") by ICU's list, so neither is here.
// A lone cased letter ("R", "Q", "P.") is left out: the page's own language already brings the narrow ones every
// language has (`symbolsIn`), and taken from every other language too it would refuse more sizes and pages than prices.
// So is a symbol that is a whole word in the app's own shipped words (app/strings, every language): "Le" (the leone, and
// French's "Le 5 décembre"), "den" (the denar, and German's "Montag, den 5. Mai"), "lei", "din". On a page in its own
// currency's language it still counts (`symbolsIn`); taken from every other language it would refuse dates, not prices.
// And so is a symbol that is a unit's symbol in CLDR, in any case and any language: "Ft" (feet), "KM", "Kg".
//
// The list goes into vectors/browser-read.json (`currency_symbols`) and into the Chrome reader (chrome/src/page.js); the
// hosted reader keeps a byte-identical copy of both, and a test in each fails when its copy isn't the vector's.
//
//   node scripts/currency_symbols.mjs          write both
//   node scripts/currency_symbols.mjs --check  fail if either differs from what this ICU gives
//
// Run it again when Node's ICU moves to a newer CLDR, or when the shipped words gain or lose such a word.

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const VECTOR = new URL("vectors/browser-read.json", root);
const PAGE = new URL("chrome/src/page.js", root);
const BIDI_MARKS = /[\u200e\u200f\u061c\u2066-\u2069]/g;
const STRINGS = new URL("app/strings/", root);

/** Every unit symbol CLDR writes, short and narrow, in every language, folded to lower case. */
function unitSymbols(langs) {
  const found = new Set();
  for (const unit of Intl.supportedValuesOf("unit")) {
    for (const lang of langs) {
      for (const unitDisplay of ["short", "narrow"]) {
        try {
          for (const part of new Intl.NumberFormat(lang, { style: "unit", unit, unitDisplay }).formatToParts(5)) {
            if (part.type === "unit") found.add(part.value.replace(BIDI_MARKS, "").trim().toLocaleLowerCase("und"));
          }
        } catch {
          // A unit this ICU can't format in that language: nothing to add.
        }
      }
    }
  }
  return found;
}

/** Every whole word in the app's shipped words, in every language, as written and without a final dot. */
function shippedWords() {
  const words = new Set();
  const add = (value) => {
    if (typeof value === "string") {
      for (const word of value.split(/[^\p{L}\p{M}.]+/u)) for (const w of [word, word.replace(/\.+$/, "")]) if (w) words.add(w);
    } else if (value && typeof value === "object") {
      for (const v of Object.values(value)) add(v);
    }
  };
  for (const lang of readdirSync(STRINGS)) {
    if (!statSync(new URL(lang, STRINGS)).isDirectory()) continue;
    const dir = new URL(`${lang}/`, STRINGS);
    for (const file of readdirSync(dir)) if (file.endsWith(".json")) add(JSON.parse(readFileSync(new URL(file, dir), "utf8")));
  }
  return words;
}

/** Every language ICU formats numbers in, by its two-letter code. */
function languages() {
  const found = [];
  for (let a = 97; a <= 122; a++) {
    for (let b = 97; b <= 122; b++) {
      const tag = String.fromCharCode(a, b);
      if (Intl.NumberFormat.supportedLocalesOf(tag, { localeMatcher: "lookup" }).length) found.push(tag);
    }
  }
  return found;
}

/** Whether a symbol says a currency by itself: a sign in it, two letters or more, or one letter of a script with no case. */
function speaks(sym) {
  if (/\p{Sc}/u.test(sym)) return true;
  const letters = [...sym].filter((c) => /\p{L}/u.test(c));
  if (letters.length >= 2) return true;
  return letters.length === 1 && !/[\p{Lu}\p{Ll}\p{Lt}]/u.test(letters[0]);
}

export function currencySymbols() {
  const codes = Intl.supportedValuesOf("currency");
  const langs = languages();
  const words = shippedWords();
  const units = unitSymbols(langs);
  const found = new Set();
  for (const currency of codes) {
    const region = currency.slice(0, 2);
    for (const lang of langs) {
      for (const tag of [lang, `${lang}-${region}`]) {
        for (const currencyDisplay of ["symbol", "narrowSymbol"]) {
          let sym;
          try {
            sym = new Intl.NumberFormat(tag, { style: "currency", currency, currencyDisplay })
              .formatToParts(1)
              .find((p) => p.type === "currency")?.value;
          } catch {
            continue;
          }
          sym = (sym || "").replace(BIDI_MARKS, "").trim();
          if (!sym || sym === currency || !/\p{L}/u.test(sym)) continue;
          for (const s of [sym, sym.replace(/\.$/, "")]) if (s && speaks(s) && !words.has(s) && !units.has(s.toLocaleLowerCase("und"))) found.add(s);
        }
      }
    }
  }
  return [...found].sort();
}

const LINE = /^( *)const CURRENCY_SYMBOLS = \[.*\];$/m;

function withVector(text, symbols) {
  const v = JSON.parse(text);
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === "currency_symbols") continue;
    out[k] = val;
    if (k === "cart_paths") out.currency_symbols = symbols;
  }
  if (!("currency_symbols" in out)) out.currency_symbols = symbols;
  return JSON.stringify(out, null, 2) + "\n";
}

function withPage(text, symbols) {
  if (!LINE.test(text)) throw new Error("chrome/src/page.js has no `const CURRENCY_SYMBOLS = [...];` line");
  return text.replace(LINE, (_, indent) => `${indent}const CURRENCY_SYMBOLS = ${JSON.stringify(symbols)};`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const symbols = currencySymbols();
  const vector = readFileSync(VECTOR, "utf8");
  const page = readFileSync(PAGE, "utf8");
  const nextVector = withVector(vector, symbols);
  const nextPage = withPage(page, symbols);
  if (process.argv.includes("--check")) {
    const stale = [nextVector !== vector && "vectors/browser-read.json", nextPage !== page && "chrome/src/page.js"].filter(Boolean);
    if (stale.length) {
      console.error(`not what this ICU gives (${symbols.length} symbols): ${stale.join(", ")}; run node scripts/currency_symbols.mjs`);
      process.exit(1);
    }
    console.log(`currency symbols: ${symbols.length}, as this ICU gives them`);
  } else {
    writeFileSync(VECTOR, nextVector);
    writeFileSync(PAGE, nextPage);
    console.log(`currency symbols: ${symbols.length} written`);
  }
}
