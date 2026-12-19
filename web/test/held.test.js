import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, createVerify, createHash } from "node:crypto";
import { readHolds, timeLeft, answerMessage, refuse } from "../src/held.js";
import { defaultHolds } from "../fake/server.mjs";
import { newKeyPair, publicSPKI } from "../../chrome/src/crypto.js";

test("KIFF's held list reads; a hold that doesn't read is counted, never dropped", () => {
  const r = readHolds({ exceptions: defaultHolds() });
  assert.equal(r.holds.length, 2);
  assert.equal(r.unread, 1);
  assert.deepEqual(r.holds[0].amount, { text: "€640.00" });
  assert.equal(r.holds[1].purchase, true);
  assert.deepEqual(readHolds({}), { unreadable: true });
  assert.deepEqual(readHolds({ exceptions: [] }), { holds: [], unread: 0 });
});

test("a money amount is KIFF's text, strictly read; any other shape says KIFF couldn't read it", () => {
  const one = (moves) => readHolds({ exceptions: [{ id: "a", created_at: "t", moves }] }).holds[0].amount;
  assert.deepEqual(one({ read: true, minor: 2000, scale: 2, currency: "EUR", text: " €20.00 " }), { text: "€20.00" });
  assert.deepEqual(one({ read: false }), { unread: true });
  assert.deepEqual(one({ read: true, minor: -1, scale: 2, currency: "EUR", text: "x" }), { unread: true });
  assert.deepEqual(one({ read: true, minor: 1, scale: 2, currency: "eur", text: "x" }), { unread: true });
  assert.equal(one(undefined), undefined);
  assert.equal(one(null), undefined);
});

test("the time left is a clock, then over", () => {
  const now = Date.parse("2026-12-18T04:00:00Z");
  assert.equal(timeLeft("2026-12-18T04:08:06Z", now), "8:06");
  assert.equal(timeLeft("2026-12-18T05:02:05Z", now), "1:02:05");
  assert.equal(timeLeft("2026-12-18T04:00:00Z", now), undefined);
});

test("a refusal signs kiff.answer.v1 over the hold as seen, and is sent signed", async () => {
  const k = await newKeyPair();
  const seen = [];
  const fetch = async (url, init) => { seen.push({ url, init }); return new Response("{}", { status: 200 }); };
  const hold = { id: "exc/1", version: 3, purchase: false };
  const r = await refuse({ fetch, base: "https://k", session: { token: "t", tenant: "ten" }, keyPair: k, hold, now: new Date("2026-12-18T04:00:00.500Z") });
  assert.deepEqual(r, { ok: true });
  assert.equal(seen[0].url, "https://k/v1/me/card-exceptions/exc%2F1/reject");
  const body = JSON.parse(seen[0].init.body);
  assert.equal(body.signature.signed_at, "2026-12-18T04:00:00Z");
  const key = createPublicKey({ key: Buffer.from(await publicSPKI(k.publicKey)), format: "der", type: "spki" });
  const message = answerMessage({ tenant: "ten", callID: "exc/1", answer: "reject", version: 3, signedAt: "2026-12-18T04:00:00Z" });
  assert.equal(message, "kiff.answer.v1\nten\nexc/1\nreject\n\n\n3\n2026-12-18T04:00:00Z");
  assert.ok(createVerify("SHA256").update(message).verify(key, Buffer.from(body.signature.value, "base64")));
  assert.match(seen[0].init.headers["kiff-device-signature"], /^t=.+,v1=/);
});

test("a purchase, or a hold with no accounting version, is never refused from here: nothing is signed or sent", async () => {
  const k = await newKeyPair();
  const fetch = async () => assert.fail("nothing is sent");
  assert.equal((await refuse({ fetch, base: "https://k", session: { token: "t", tenant: "ten" }, keyPair: k, hold: { id: "a", version: 1, purchase: true } })).error, "not_here");
  assert.equal((await refuse({ fetch, base: "https://k", session: { token: "t", tenant: "ten" }, keyPair: k, hold: { id: "a", purchase: false } })).error, "not_here");
});

import { refusable } from "../src/held.js";

test("a sealed fill isn't refused from here: its answer signs a browser block the web doesn't draw", async () => {
  const { holds } = readHolds({ exceptions: [{ id: "s1", created_at: "2026-12-18T07:00:00Z", accounting_version: 2, expires_at: "2026-12-18T09:00:00Z", browser_sha256: "ab".repeat(32), browser: { site: "x" } }] });
  assert.equal(holds[0].sealed, true);
  assert.equal(refusable(holds[0]), false);
  assert.equal(refusable({ version: 1 }), true);
  assert.equal(refusable({ version: 1, purchase: true }), false);
  assert.equal(refusable({}), false);
});

import { asksOnce } from "../src/held.js";

test("Approve once is offered only where the Mac and Android offer it: each case that leaves it out fails closed", () => {
  const base = { id: "a", created_at: "2026-12-18T07:00:00Z", accounting_version: 3, action: "refund", summary: "Refund", details: ["x"], reason_text: "Over €500 a call" };
  assert.equal(asksOnce(base), true);
  for (const [why, extra] of [
    ["KIFF says no", { can_approve_once: false }],
    ["not a Boolean", { can_approve_once: "yes" }],
    ["no accounting version", { accounting_version: undefined }],
    ["a fill in Chrome", { browser: { fill: { site: "x" } } }],
    ["a sealed fill", { browser: { sealed_fill: {} } }],
    ["a browser block that doesn't read", { browser: "x" }],
    ["a purchase", { purchase: { case_id: "c" } }],
    ["an unreadable purchase", { purchase: "x" }],
    ["an install", { action: "version_install" }],
    ["a summary not read", { summary: 3 }],
    ["details not read", { details: [1] }],
    ["arguments without details", { arguments: { a: 1 }, details: undefined }],
    ["parameters not read", { parameters: { n: 1.5 } }],
    ["units without a scale", { parameter_units: { n: { unit: "EUR" } } }],
    ["arguments unavailable", { arguments_unavailable: true }],
  ]) assert.equal(asksOnce({ ...base, ...extra }), false, why);
  assert.equal(asksOnce({ ...base, can_approve_once: true, browser: { site: "x" } }), true, "a browser block with no fill");
  assert.equal(readHolds({ exceptions: [{ ...base, askable: true, can_approve_once: false }] }).holds[0].approveOnce, false);
  // KIFF's own rule decides first: without its `askable: true`, no ask, however the card reads.
  assert.equal(readHolds({ exceptions: [{ ...base, askable: true }] }).holds[0].approveOnce, true);
  assert.equal(readHolds({ exceptions: [base] }).holds[0].approveOnce, false);
  assert.equal(readHolds({ exceptions: [{ ...base, askable: false, askable_reason: "expired" }] }).holds[0].approveOnce, false);
  assert.equal(readHolds({ exceptions: [{ ...base, askable: "true" }] }).holds[0].approveOnce, false);
  // Approved only as it's shown: with no reason of KIFF's that draws, Refuse only.
  assert.equal(readHolds({ exceptions: [{ ...base, askable: true, reason_text: undefined }] }).holds[0].approveOnce, false);
});

import { readFileSync } from "node:fs";
import { shown } from "../src/held.js";
import { outcomeLine } from "../src/sidebar.js";
import { makeWords, loadTable } from "../src/words.js";

const englishWords = async () => {
  const fsFetch = async (url) => {
    try { const text = readFileSync(new URL(url)); return { ok: true, json: async () => JSON.parse(text) }; } catch { return { ok: false }; }
  };
  return makeWords(await loadTable(fsFetch, new URL("../../app/strings", import.meta.url).href, "en"), "en");
};

// The shared held-shown table (tafs vectors/held-shown.json, E1 table B), read by every app. KIFF serves `askable` and an
// accounting version on every held call the web reads; the row's own fields decide the rest.
test("every row of the shared held-shown table draws as it says, as the apps draw it", async () => {
  const table = JSON.parse(readFileSync(new URL("../../vectors/held-shown.json", import.meta.url)));
  assert.ok(table.rows.length >= 13, "the table holds every row");
  const w = await englishWords();
  for (const row of table.rows) {
    const { holds, unread } = readHolds({ exceptions: [{ askable: true, accounting_version: 1, ...row.hold }] });
    assert.equal(unread, 0, `${row.id}: the hold reads`);
    const hold = holds[0], expect = row.expect;
    if (expect.reason !== undefined) {
      assert.equal(hold.reason, expect.reason, `${row.id}: one line`);
      assert.equal(hold.reasonLines, expect.reason_lines ?? expect.reason, `${row.id}: the card`);
    }
    if (expect.outcome !== undefined) {
      assert.equal(shown(row.hold.reason_text), undefined, `${row.id}: no reason of KIFF's read`);
      assert.equal(hold.reason, undefined, `${row.id}: no reason drawn`);
      assert.equal(hold.outcome ?? "", expect.outcome, `${row.id}: outcome`);
      assert.ok(outcomeLine(hold.outcome, w), `${row.id}: drawn in the shared words`);
    }
    assert.equal(hold.approveOnce, expect.approve_once, `${row.id}: approve once`);
  }
});

// The rows the table takes next, as the Linux and Windows readers carry them: U+2028 and U+2029 break the card, and words
// made only of characters that draw nothing are no words. One inside real words is drawn as sent.
test("line separators break the card, and words that draw nothing are no reason", () => {
  const hold = (why) => readHolds({ exceptions: [{ id: "h", created_at: "2026-10-30T22:50:00Z", askable: true, accounting_version: 1, can_approve_once: true, action: "taf_results", breaches: [{ outcome: "limit_reached" }], reason_text: why }] }).holds[0];
  const b1g = hold("Sends to:\u2028shop A\u2029shop B");
  assert.deepEqual([b1g.reason, b1g.reasonLines, b1g.approveOnce], ["Sends to: shop A shop B", "Sends to:\nshop A\nshop B", true]);
  for (const why of ["\u200B", "\u2060 \uFEFF", "\u200E\u200B\u0007  \uFEFF", "\u00AD\u180E\u200C\u200D \u2061\u2064\u206A\u206F\u{E0000}\u{E007F}"]) {
    const h = hold(why);
    assert.deepEqual([h.reason, h.outcome, h.approveOnce], [undefined, "limit_reached", false], JSON.stringify(why));
  }
  for (const why of ["Over\u200Bthe limit", "Soft\u00ADware"]) assert.deepEqual([hold(why).reason, hold(why).approveOnce], [why, true]);
});
