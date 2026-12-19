import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, createVerify } from "node:crypto";
import { readTurns, planqueMessage, routeOf, viewOpens, openView, decline, BODY } from "../src/hands.js";
import { needsParts, anyPart } from "../src/needsparts.js";
import { newKeyPair, publicSPKI } from "../../chrome/src/crypto.js";

export const TURN = { kind: "turn", grant: "grt_AbCdEfGh12345678", hand: "hnd_1", site: "portal.example", taf: { id: "taf-aaaa0000000000000000", name: "Rae" }, words: { title: "Your turn on portal.example", ask: "“Type the code from your letter.”", until: "Open until 18:30", open: "Open", not_now: "Not now" } };
export const SEND = { kind: "send", grant: "grt_AbCdEfGh12345678", hand: "hnd_2", site: "mail.example", words: { title: "A send waits for you", line: "Nothing was sent yet.", open: "Open", not_now: "Not now" } };
export const NOT_SHOWN = { kind: "send_not_shown", grant: "grt_AbCdEfGh12345678", hand: "hnd_3", site: "mail.example", words: { title: "A send couldn't be shown", line: "Nothing was sent.", ok: "OK" } };

test("Your turn reads as the Mac reads it: turns, then held sends; each with its buttons, or left out", () => {
  const turns = readTurns({ your_turns: [TURN], held_sends: [SEND, NOT_SHOWN] });
  assert.deepEqual(turns.map((t) => [t.kind, t.hand]), [["turn", "hnd_1"], ["send", "hnd_2"], ["send_not_shown", "hnd_3"]]);
  assert.deepEqual(turns[0].words, { title: "Your turn on portal.example", ask: "“Type the code from your letter.”", line: undefined, until: "Open until 18:30", open: "Open", notNow: "Not now", ok: undefined });
  assert.equal(turns[2].words.ok, "OK");
  // Half ones are left out, never drawn half.
  assert.deepEqual(readTurns({ your_turns: [{ ...TURN, words: { ...TURN.words, not_now: "" } }] }), [], "a turn without Not now");
  assert.deepEqual(readTurns({ held_sends: [{ ...NOT_SHOWN, words: { title: "x" } }] }), [], "one not shown without its OK");
  assert.deepEqual(readTurns({ your_turns: [{ ...TURN, kind: "buy" }] }), [], "a kind the web doesn't draw");
  assert.deepEqual(readTurns({ your_turns: [{ ...TURN, grant: "" }] }), [], "no connection");
  assert.deepEqual(readTurns({ your_turns: [{ ...TURN, hand: undefined }] }), [], "no hand");
  assert.deepEqual(readTurns({ your_turns: "x" }), []);
  // A turn with no kind is a turn, as the Mac reads it.
  assert.equal(readTurns({ your_turns: [{ ...TURN, kind: undefined }] })[0].kind, "turn");
  // Needs you counts them.
  assert.equal(needsParts({ your_turns: [TURN] }).turns.length, 1);
  assert.equal(anyPart(needsParts({ held_sends: [NOT_SHOWN] })), true);
});

test("a sign-in's Sign in again word is read with it", () => {
  const s = { kind: "sign_in_stopped", grant: "g", site: "s", taf: { id: "t", name: "n" }, words: { title: "x", line: "y", skip: "Skip this run", sign_in: "Sign in again" } };
  assert.equal(needsParts({ sign_ins: [s] }).signIns[0].words.signIn, "Sign in again");
  assert.equal(needsParts({ sign_ins: [{ ...s, words: { ...s.words, sign_in: undefined } }] }).signIns[0].words.signIn, undefined);
});

test("planque's routes: the grant and the hand each one escaped segment", () => {
  assert.equal(routeOf("t1", { kind: "view", grant: "g1", hand: "h1" }), "/v1/accounts/t1/grants/g1/hands/h1/view");
  assert.equal(routeOf("t1", { kind: "decline", grant: "g1", hand: "h1" }), "/v1/accounts/t1/grants/g1/hands/h1/decline");
  assert.equal(routeOf("t1", { kind: "sign_in", grant: "g1" }), "/v1/accounts/t1/grants/g1/sign-in");
  assert.equal(routeOf("t1", { kind: "view", grant: "g/../x", hand: "h?y" }), "/v1/accounts/t1/grants/g%2F..%2Fx/hands/h%3Fy/view");
  assert.throws(() => routeOf("t1", { kind: "send", grant: "g", hand: "h" }), "no other route, never send");
});

test("a view opens only on planque's own https origin, compared exactly", () => {
  const base = "https://planque.kiff.dev";
  assert.equal(viewOpens("https://planque.kiff.dev/browser/sign-in/abc", base), true);
  assert.equal(viewOpens("https://planque.kiff.dev:443/browser/x", base), true);
  for (const bad of ["http://planque.kiff.dev/x", "https://evil.planque.kiff.dev/x", "https://planque.kiff.dev.evil.com/x", "https://planque.kiff.dev:8443/x",
    "https://user:pw@planque.kiff.dev/x", "javascript:alert(1)", "data:text/html,hi", "//planque.kiff.dev/x", "", "not a url"]) {
    assert.equal(viewOpens(bad, base), false, bad);
  }
  // http only for the local fake, on its own origin.
  assert.equal(viewOpens("http://localhost:4173/fake/planque/view/1", "http://localhost:4173/fake/planque"), true);
  assert.equal(viewOpens("http://planque.example/x", "http://planque.example"), false, "a planque base off https opens nothing");
});

/** A fetch that records each request and answers as given. */
function fakeFetch(answer) {
  const sent = [];
  const fetch = async (url, init) => { sent.push({ url, ...init }); const [status, data] = answer(url, init); return { ok: status >= 200 && status < 300, status, json: async () => data }; };
  return { fetch, sent };
}

const session = { tenant: "01tenant", token: "tok" };

test("each call signs planque.request.v1 over the body {} with the device key, d= KIFF's device id, and no session token", async () => {
  const keyPair = await newKeyPair();
  const { fetch, sent } = fakeFetch(() => [200, { view: "https://planque.kiff.dev/browser/hand/v1" }]);
  const r = await openView({ fetch, base: "https://planque.kiff.dev", session, keyPair, deviceId: "dev_1", route: { kind: "view", grant: "g1", hand: "h1" } });
  assert.deepEqual(r, { view: "https://planque.kiff.dev/browser/hand/v1" });
  const [req] = sent;
  assert.equal(req.url, "https://planque.kiff.dev/v1/accounts/01tenant/grants/g1/hands/h1/view");
  assert.equal(req.method, "POST");
  assert.equal(req.body, BODY);
  assert.equal(req.headers.authorization, undefined, "planque never gets KIFF's session token");
  const [, t, sig, d] = /^t=([^,]+),v1=([^,]+),d=(.+)$/.exec(req.headers["planque-device-signature"]);
  assert.equal(d, "dev_1");
  const message = ["planque.request.v1", "https://planque.kiff.dev", "01tenant", "POST", "/v1/accounts/01tenant/grants/g1/hands/h1/view", createHash("sha256").update("{}").digest("hex"), t].join("\n");
  assert.equal(planqueMessage({ base: "https://planque.kiff.dev/", tenant: "01tenant", method: "POST", uri: "/v1/accounts/01tenant/grants/g1/hands/h1/view", bodyHash: createHash("sha256").update("{}").digest("hex"), signedAt: t }), message, "planque's base, no trailing slash");
  const key = createPublicKey({ key: Buffer.from(await publicSPKI(keyPair.publicKey)), format: "der", type: "spki" });
  assert.ok(createVerify("SHA256").update(message).verify(key, Buffer.from(sig, "base64")));
  // Plant: the first line changed doesn't verify, so planque would refuse it.
  assert.ok(!createVerify("SHA256").update(message.replace("planque.request.v1", "kiff.request.v1")).verify(key, Buffer.from(sig, "base64")));
});

test("no device id sends nothing; a view off planque's origin opens nothing; 410 is gone; window_required says so", async () => {
  const keyPair = await newKeyPair();
  const base = "https://planque.kiff.dev";
  const none = fakeFetch(() => [200, {}]);
  assert.deepEqual(await openView({ fetch: none.fetch, base, session, keyPair, deviceId: undefined, route: { kind: "view", grant: "g", hand: "h" } }), { status: 0, error: "no_device" });
  assert.equal(none.sent.length, 0);
  const off = fakeFetch(() => [200, { view: "https://evil.example/hand" }]);
  assert.deepEqual(await openView({ fetch: off.fetch, base, session, keyPair, deviceId: "d", route: { kind: "view", grant: "g", hand: "h" } }), { changed: true });
  const noView = fakeFetch(() => [200, { words: "x" }]);
  assert.deepEqual(await openView({ fetch: noView.fetch, base, session, keyPair, deviceId: "d", route: { kind: "sign_in", grant: "g" } }), { changed: true });
  const gone = fakeFetch(() => [410, { error: "gone" }]);
  assert.deepEqual(await openView({ fetch: gone.fetch, base, session, keyPair, deviceId: "d", route: { kind: "view", grant: "g", hand: "h" } }), { gone: true });
  const win = fakeFetch(() => [403, { error: "…", code: "window_required" }]);
  assert.deepEqual(await openView({ fetch: win.fetch, base, session, keyPair, deviceId: "d", route: { kind: "view", grant: "g", hand: "h" } }), { status: 403, error: "window_required" });
});

test("Not now and OK go to decline; 410 counts as done; another refusal is said", async () => {
  const keyPair = await newKeyPair();
  const base = "https://planque.kiff.dev";
  const ok = fakeFetch(() => [204, null]);
  assert.deepEqual(await decline({ fetch: ok.fetch, base, session, keyPair, deviceId: "d", route: { kind: "view", grant: "g", hand: "h" } }), { ok: true });
  assert.match(ok.sent[0].url, /\/hands\/h\/decline$/, "always the decline route, whatever route it was given");
  const gone = fakeFetch(() => [410, null]);
  assert.deepEqual(await decline({ fetch: gone.fetch, base, session, keyPair, deviceId: "d", route: { grant: "g", hand: "h" } }), { ok: true });
  const no = fakeFetch(() => [500, { error: "x" }]);
  assert.deepEqual(await decline({ fetch: no.fetch, base, session, keyPair, deviceId: "d", route: { grant: "g", hand: "h" } }), { status: 500, error: "x" });
});
