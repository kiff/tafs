// Why a site refused a run's page (src/refused.js), against vectors/page-refused.json, which planque's hosted browser reads too
// (internal/browser RefusedOf): the same page is refused in both browsers, for the same reason, or in neither.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOT_CHECK_HOSTS, CAPTCHA_HOSTS, CHALLENGE_PATHS, emptyRead, newLoads, noteLoad, refusedOf, refusedOfLoads } from "../src/refused.js";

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

test("a tab's record, load by load, answers each page of the vector as refusedOf does, and keeps no address", () => {
  for (const c of V.cases) {
    const rec = newLoads();
    for (const l of c.page.loads) noteLoad(rec, l);
    rec.status = c.page.status;
    assert.equal(refusedOfLoads(rec, c.page.empty), c.expect.refused, c.name);
    assert.deepEqual(Object.keys(rec).sort(), ["host", "path", "status"]);
    for (const v of [rec.host, rec.path]) assert.ok(["", "captcha", "bot_check"].includes(v), c.name);
  }
});
