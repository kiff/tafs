// Why a site refused a run's page (src/refused.js), against vectors/page-refused.json, which planque's hosted browser reads too
// (internal/browser RefusedOf): the same page is refused in both browsers, for the same reason, or in neither.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOT_CHECK_HOSTS, CAPTCHA_HOSTS, CHALLENGE_PATHS, emptyRead, pageLoads, refusedOf } from "../src/refused.js";

const V = JSON.parse(readFileSync(new URL("../../vectors/page-refused.json", import.meta.url), "utf8"));

test("the challenge hosts and paths are the vector's, entry for entry", () => {
  assert.deepEqual(CAPTCHA_HOSTS, V.hosts.captcha);
  assert.deepEqual(BOT_CHECK_HOSTS, V.hosts.bot_check);
  assert.deepEqual(CHALLENGE_PATHS, V.paths);
});

test("each page of the vector is refused as it says, or not at all", () => {
  assert.ok(V.cases.length >= 37);
  for (const c of V.cases) assert.equal(refusedOf(c.page.status, c.page.loads, c.page.empty), c.expect.refused, c.name);
});

test("a read is empty only with no text, field, control, link, payment frame or checkout", () => {
  assert.equal(emptyRead({ text: "  \n", fields: [], controls: [], links: [] }), true);
  assert.equal(emptyRead({ text: "Blue pen" }), false);
  assert.equal(emptyRead({ text: "", links: [{ ref: "a" }] }), false);
  assert.equal(emptyRead({ text: "", payment_frame: true }), false);
  assert.equal(emptyRead({ text: "", checkout: { total: "1" } }), false);
});

test("a page's loads are its document first, then what it loaded in order, and its status only when Chrome gives it", () => {
  const saved = { performance: globalThis.performance, location: globalThis.location };
  const entries = { navigation: [{ name: "https://shop.example/p", responseStatus: 403 }], resource: [{ name: "https://shop.example/a.js" }, { name: "https://js.datadome.co/tags.js" }] };
  try {
    Object.defineProperty(globalThis, "performance", { value: { getEntriesByType: (t) => entries[t] || [] }, configurable: true, writable: true });
    globalThis.location = { href: "https://shop.example/p#x" };
    assert.deepEqual(pageLoads(), { status: 403, loads: ["https://shop.example/p", "https://shop.example/a.js", "https://js.datadome.co/tags.js"] });
    entries.navigation = [];
    assert.deepEqual(pageLoads(), { status: 0, loads: ["https://shop.example/p#x", "https://shop.example/a.js", "https://js.datadome.co/tags.js"] });
  } finally {
    Object.defineProperty(globalThis, "performance", { value: saved.performance, configurable: true, writable: true });
    if (saved.location === undefined) delete globalThis.location;
    else globalThis.location = saved.location;
  }
});
