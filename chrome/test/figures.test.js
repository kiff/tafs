// A checkout's figure (docs/chrome.md, "Steps"), against vectors/page-figures.json, which planque's own browser reads too
// (internal/browserworker/page.js `figure`): the whole number the shop wrote, never part of it, and a quantity next to a
// price never run into it. The amounts reader is page.js's own, taken from its source, with no browser.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync(new URL("../src/page.js", import.meta.url), "utf8");
const V = JSON.parse(readFileSync(new URL("../../vectors/page-figures.json", import.meta.url), "utf8"));

// page.js's amounts reader: from its currency codes to the checkout read, which needs a page.
const from = SRC.indexOf("  const CODES = ");
const to = SRC.indexOf("  function checkoutOf()");
assert.ok(from > 0 && to > from, "page.js keeps its amounts reader between CODES and checkoutOf");
const amountsIn = new Function(`${SRC.slice(from, to)}\nreturn amountsIn;`)();

test("a total's figure reads as planque's browser reads it, or not at all, never a part of it", () => {
  assert.ok(V.cases.length >= 44, "planque's cases, the quantity words included");
  for (const c of V.cases) {
    const want = c.total === null ? [] : [{ amount: c.total, currency: c.currency }];
    assert.deepEqual(amountsIn(`Total ${c.text}`), want, c.text);
  }
});
