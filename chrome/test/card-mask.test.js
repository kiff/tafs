// vectors/card-mask.json: a card number written with the separators pages and typesetting use (one to three between two
// groups: no-break, narrow no-break, thin, figure and ideographic spaces among them), or in fullwidth digits, masked to its
// last four. planque's MaskText reads a byte-for-byte copy, so a card number one browser masks and the other shows fails
// one of the two suites.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../src/mask.js";

const { maskText, secretSpans } = globalThis.TafsMask;
const v = JSON.parse(readFileSync(new URL("../../vectors/card-mask.json", import.meta.url), "utf8"));

test("maskText masks the vector's card numbers and leaves the rest as written", () => {
  assert.ok(v.cases.length > 0);
  for (const c of v.cases) assert.equal(maskText(c.text), c.masked, c.name);
});

test("each separator joins a card number's groups, alone and three in a row, and a picture covers it", () => {
  for (const sep of v.separators) {
    for (const n of [1, 3]) {
      const s = sep.repeat(n);
      const text = `card ${["4242", "4242", "4242", "4242"].join(s)} ok`;
      assert.equal(maskText(text), "card •••• 4242 ok", JSON.stringify(sep) + ` ×${n}`);
      assert.deepEqual(secretSpans(text), [[5, text.length - 3]], JSON.stringify(sep) + ` ×${n}`);
    }
  }
});

test("a run is read in one pass: a million characters of digits and separators", () => {
  for (const unit of ["4 ", "4  ", "４　", "4242 "]) {
    const long = unit.repeat(Math.floor(1_000_000 / unit.length));
    const start = performance.now();
    maskText(long);
    secretSpans(long);
    const took = performance.now() - start;
    assert.ok(took < 2000, `${JSON.stringify(unit)} repeated: ${took} ms`);
    console.log(`${JSON.stringify(unit)} repeated to 1M characters: ${Math.round(took)} ms`);
  }
});
