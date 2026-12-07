// Unpair, as far as KIFF goes, follows the shared flow contracts/flows/sign-out.json: KIFF answering 2xx, or 401 (it had ended the
// session already), lets this Chrome forget its session; any other answer, or none, keeps it paired, and the panel says why in the
// app's own words. The extension registers no alerts with tafs cloud, so it runs the file's `alerts: none` cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { signOut, signOutEnds, kiffErrorWords } from "../src/kiff.js";

const flow = JSON.parse(readFileSync(new URL("../../contracts/flows/sign-out.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));

/** KIFF as the case has it: a status, or not reached ("offline"). */
function kiff(answer, calls) {
  return async (url, init) => {
    calls.push([url, init.method, init.headers.authorization]);
    if (answer === "offline") throw new TypeError("Failed to fetch");
    return { status: answer, ok: answer >= 200 && answer <= 299 };
  };
}

test("Unpair asks KIFF, and KIFF's answer alone says whether this Chrome forgets its session", async () => {
  assert.equal(flow.flow, "sign-out");
  let ran = 0;
  for (const c of flow.cases) {
    if (c.given.alerts !== "none") continue;
    const calls = [];
    const out = await signOut({ fetch: kiff(c.kiff, calls), base: "https://kiff.test", token: "kiff_v" });
    assert.equal(calls.length > 0, c.expect.kiff_asked, c.id);
    assert.deepEqual(calls[0], ["https://kiff.test/v1/auth/device/logout", "POST", "Bearer kiff_v"], c.id);
    assert.equal(out.ended, c.expect.signed_out, `${c.id}: KIFF answered ${c.kiff}`);
    assert.equal(out.status, c.kiff === "offline" ? 0 : c.kiff, c.id);
    if (c.expect.says_why) {
      // Why, in the panel's own words for KIFF's answer: never KIFF's text, never a bare status.
      const why = kiffErrorWords(out.status);
      assert.ok(en[why] && en[why].message, `${c.id}: ${why} is in the catalog`);
    }
    ran++;
  }
  assert.ok(ran >= 5, `the file's cases without alerts: ${ran}`);
});

test("a status in between is no sign-out: only a 2xx or a 401 ends the session", () => {
  for (const s of [200, 204, 299, 401]) assert.equal(signOutEnds(s), true, String(s));
  for (const s of [0, 199, 300, 302, 400, 403, 404, 409, 429, 500, 503]) assert.equal(signOutEnds(s), false, String(s));
});

test("the line that says why reads in every shipped language, with KIFF's answer in the app's words", () => {
  const dirs = new URL("../_locales/", import.meta.url);
  const keys = ["unpair_not_done", "unpair_what", ...new Set([0, 403, 409, 429, 503, 418].map(kiffErrorWords))];
  for (const folder of readdirSync(dirs).filter((f) => !f.startsWith("."))) {
    const m = JSON.parse(readFileSync(new URL(folder + "/messages.json", dirs), "utf8"));
    for (const k of keys) assert.ok(m[k] && m[k].message, `${folder}: ${k}`);
    assert.match(m.unpair_not_done.message, /\$WHAT\$/, folder);
    assert.match(m.unpair_not_done.message, /\$WHY\$/, folder);
  }
});
