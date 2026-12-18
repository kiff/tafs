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
