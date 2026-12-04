// vectors/card-mask.json: a card number written in any decimal digits, with one to three separators between two groups
// (spaces of every kind, line breaks, dashes, zero-width and bidi characters, marks), masked to its last four as ASCII.
// planque's MaskText reads a byte-for-byte copy, so a card number one browser masks and the other shows fails one of the two
// suites. The vector holds the Unicode tables both read by, too.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../src/mask.js";

const { maskText, secretSpans, digitOf, DIGIT_ZEROS, SEPARATOR_RANGES } = globalThis.TafsMask;
const v = JSON.parse(readFileSync(new URL("../../vectors/card-mask.json", import.meta.url), "utf8"));
const MASKED = "card \u2022\u2022\u2022\u2022 4242 ok";

test("the tables are the vector's, every digit folds to its value, and no separator is a digit", () => {
  assert.deepEqual(DIGIT_ZEROS, v.digit_zeros, "DIGIT_ZEROS: write it again from the vector's digit_zeros");
  assert.deepEqual(SEPARATOR_RANGES, v.separator_ranges, "SEPARATOR_RANGES: write it again from the vector's separator_ranges");
  for (const z of DIGIT_ZEROS) {
    for (let d = 0; d <= 9; d++) {
      assert.equal(digitOf(z + d), d, `U+${(z + d).toString(16)}`);
      // This browser's Unicode, newer or the same, says so too.
      assert.ok(/^\p{Nd}$/u.test(String.fromCodePoint(z + d)), `U+${(z + d).toString(16)} is a decimal digit`);
    }
  }
  for (const [a, b] of SEPARATOR_RANGES) {
    for (let c = a; c <= b; c++) {
      assert.equal(digitOf(c), -1, `separator U+${c.toString(16)}`);
      assert.ok(!/^\p{Nd}$/u.test(String.fromCodePoint(c)), `separator U+${c.toString(16)} isn't a digit here either`);
    }
  }
  for (const sep of v.separators) {
    const c = sep.codePointAt(0);
    assert.ok(SEPARATOR_RANGES.some(([a, b]) => c >= a && c <= b), `${JSON.stringify(sep)} is in the ranges`);
  }
});

test("every decimal digit and separator this engine's Unicode knows is in the tables, so a newer one fails here, not silently", () => {
  // The tables are the newest Unicode Chrome's V8 knows. A V8 that knows more digits or separators than they hold would read
  // a card written in them as plain text: this test fails first, and the tables are written again from the newer Unicode.
  const separator = /^[\p{Z}\p{Pd}\p{Cf}\p{M}]$/u;
  const missing = [];
  for (let c = 0; c <= 0x10ffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    const s = String.fromCodePoint(c);
    if (/^\p{Nd}$/u.test(s) && digitOf(c) < 0) missing.push(`digit U+${c.toString(16)}`);
    if (separator.test(s) && !SEPARATOR_RANGES.some(([a, b]) => c >= a && c <= b)) missing.push(`separator U+${c.toString(16)}`);
    if (missing.length > 10) break;
  }
  assert.deepEqual(missing, [], `Unicode ${process.versions.unicode}`);
});

test("maskText masks the vector's card numbers and leaves the rest as written", () => {
  assert.ok(v.cases.length > 0);
  for (const c of v.cases) assert.equal(maskText(c.text), c.masked, c.name);
});

test("each separator joins a card number's groups, alone and three in a row, and a picture covers it", () => {
  for (const sep of v.separators) {
    for (const n of [1, 3]) {
      const s = sep.repeat(n);
      const text = `card ${["4242", "4242", "4242", "4242"].join(s)} ok`;
      assert.equal(maskText(text), MASKED, JSON.stringify(sep) + ` \u00d7${n}`);
      assert.deepEqual(secretSpans(text), [[5, text.length - 3]], JSON.stringify(sep) + ` \u00d7${n}`);
    }
  }
});

test("a run is read in one pass: a million characters for each kind of digit and separator", () => {
  for (const unit of [
    "4 ", "4\u00a0\u00a0", "4242 ", "4.", "4\n\n\n", // ASCII digits: space, no-break space, dot, line feed
    "\uff14\u3000", // fullwidth, ideographic space (Zs)
    "\u0664\u2028", // Arabic-Indic, line separator (Zl)
    "\u096a\u2013\u2014", // Devanagari, en and em dash (Pd)
    "\u{1d7d2}\u200b", // mathematical bold, zero width space (Cf)
    "4\u0301\ufe0f\u20dd", // combining marks (Mn, Me)
    "4\u200b\u200b\u200b\u200b", // four in a row: no run spans them
  ]) {
    const long = unit.repeat(Math.floor(1_000_000 / [...unit].length));
    // The bound is relative to this runner, measured beside the mask: a pass that only reads each character once (the
    // middle of three, so one pause doesn't set it). A loaded runner slows both alike. Here the mask takes 8 to 25 times
    // that pass; one that read a run again for each character would take thousands of times it at a million.
    const scans = [0, 1, 2].map(() => {
      const t = performance.now();
      linearScan(long);
      return performance.now() - t;
    }).sort((a, b) => a - b);
    const start = performance.now();
    maskText(long);
    secretSpans(long);
    const took = performance.now() - start;
    const times = took / Math.max(scans[1], 1);
    assert.ok(times < LINEAR_TIMES, `${JSON.stringify(unit)} repeated: ${Math.round(took)} ms, ${times.toFixed(1)}\u00d7 a linear scan of the same text (${Math.round(scans[1])} ms), not under \u00d7${LINEAR_TIMES}`);
    console.log(`${JSON.stringify(unit)} repeated to 1M characters: ${Math.round(took)} ms, ${times.toFixed(1)}\u00d7 a linear scan`);
  }
});

// The one-pass bound: how many times a linear scan of the same text the mask may take.
const LINEAR_TIMES = 100;

/** A pass that reads each character once and asks whether it's a decimal digit: the linear work the mask is held to. */
function linearScan(text) {
  let digits = 0;
  for (const c of text) if (/\p{Nd}/u.test(c)) digits++;
  return digits;
}
