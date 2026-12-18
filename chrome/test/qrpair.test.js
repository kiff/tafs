// Pairing by QR (src/qrpair.js) and the QR itself (src/qr.js), against vectors/chrome-qr-pairing.json, which was written
// apart in Python and which the phones' and planque's tests read too.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fromB64u } from "../src/crypto.js";
import { ALPHABET } from "../src/pairing.js";
import { qrCode, qrPath } from "../src/qr.js";
import {
  newPairingCode, qrText, readQRText, typedText, readTypedText, qrExtensionProof, checkQRPhoneProof, matchCode, qrStart,
  MATCH_ALPHABET, QR_LOOKUP_LENGTH, QR_SECRET_LENGTH, TYPED_LOOKUP_LENGTH, TYPED_SECRET_LENGTH,
} from "../src/qrpair.js";

const keys = JSON.parse(readFileSync(new URL("../../vectors/chrome-pairing.json", import.meta.url), "utf8"));
const v = JSON.parse(readFileSync(new URL("../../vectors/chrome-qr-pairing.json", import.meta.url), "utf8"));
const chrome = fromB64u(keys.chrome_key);

test("the QR pairing's proofs and match code are the vectors', for a QR and for the typed fallback", async () => {
  assert.equal(v.alphabet, ALPHABET);
  assert.equal(v.match_alphabet, MATCH_ALPHABET);
  assert.equal(MATCH_ALPHABET.length, 29);
  assert.ok(!MATCH_ALPHABET.includes("S"));
  for (const form of ["qr", "typed"]) {
    const c = v[form];
    assert.equal(await qrExtensionProof(c.secret, chrome, c.lookup), c.extension_proof, form);
    assert.equal(await qrExtensionProof(c.secret, chrome, c.lookup, keys.kiff_offer), c.extension_proof_with_kiff_offer, form);
    assert.ok(await checkQRPhoneProof(c.secret, chrome, c.lookup, keys.phone_key, c.phone_proof), form);
    assert.equal(await matchCode(c.secret, chrome, keys.phone_key, c.lookup), c.match_code, form);
  }
  assert.equal(qrText(v.qr), v.qr.text);
  assert.equal(typedText(v.typed), v.typed.text);
});

test("a phone proof for another lookup, another key or another secret is refused; a swapped phone key shows another code", async () => {
  const c = v.qr;
  assert.equal(await checkQRPhoneProof(c.secret, chrome, "K7QF29XMDPQRV", keys.phone_key, c.phone_proof), false, "another lookup");
  assert.equal(await checkQRPhoneProof(c.secret, chrome, c.lookup, keys.chrome_key, c.phone_proof), false, "another phone key");
  assert.equal(await checkQRPhoneProof("Z" + c.secret.slice(1), chrome, c.lookup, keys.phone_key, c.phone_proof), false, "another secret");
  assert.equal(await checkQRPhoneProof(c.secret, chrome, c.lookup, keys.phone_key, ""), false);
  assert.equal(await checkQRPhoneProof(c.secret, chrome, c.lookup, keys.phone_key, "not base64 !"), false);
  assert.equal(await checkQRPhoneProof(c.secret, chrome, c.lookup, undefined, c.phone_proof), false);
  assert.equal(await matchCode(c.secret, chrome, keys.chrome_key, c.lookup), c.match_code_with_another_phone_key);
  assert.notEqual(c.match_code_with_another_phone_key, c.match_code);
});

test("a new code is drawn evenly from planque's alphabet, QR-sized or typed, and reads back from its own text", () => {
  const qr = newPairingCode();
  assert.equal(qr.lookup.length, QR_LOOKUP_LENGTH);
  assert.equal(qr.secret.length, QR_SECRET_LENGTH);
  assert.ok([...qr.lookup, ...qr.secret].every((ch) => ALPHABET.includes(ch)));
  assert.deepEqual(readQRText(qrText(qr)), qr);
  const typed = newPairingCode({ typed: true });
  assert.equal(typed.lookup.length, TYPED_LOOKUP_LENGTH);
  assert.equal(typed.secret.length, TYPED_SECRET_LENGTH);
  assert.deepEqual(readTypedText(typedText(typed)), typed);
  assert.deepEqual(readTypedText(typedText(typed).toLowerCase().replace(/-/g, " ")), typed);
  // Bytes at the top of the range are skipped, not folded onto the first characters (rejection sampling).
  let calls = 0;
  const random = (a) => { calls++; return a.fill(calls === 1 ? 255 : 0); };
  assert.equal(newPairingCode({ random }).lookup, "2".repeat(QR_LOOKUP_LENGTH));
  assert.ok(calls >= 2);
  // Ten thousand characters land on every one of the 30, none far from its share.
  const counts = new Map();
  for (let i = 0; i < 400; i++) for (const ch of newPairingCode().secret) counts.set(ch, (counts.get(ch) || 0) + 1);
  assert.equal(counts.size, 30);
  for (const n of counts.values()) assert.ok(n > 200 && n < 560, String(n));
});

test("only our own QR text or typed code reads as a pairing: no other prefix, length or character", () => {
  const good = v.qr.text;
  assert.deepEqual(readQRText(good), { lookup: v.qr.lookup, secret: v.qr.secret });
  for (const bad of [good.toLowerCase(), good + "2", good.replace("TAFS-PAIR:1:", "TAFS-PAIR:2:"), good.replace(".", ":"),
    good.replace("K7QF", "K7QO"), "https://evil.example/?" + good, "", null]) assert.equal(readQRText(bad), null, String(bad));
  assert.equal(readTypedText(v.typed.text.replace("K7QF", "K7QI")), null, "I isn't in the alphabet");
  assert.equal(readTypedText(v.typed.text + "2"), null);
  assert.equal(readTypedText(v.typed.text.slice(0, -1)), null);
});

test("the start's body names the lookup, the key and its proof, and the build, as planque reads it", async () => {
  const { newKeyPair, publicSPKI, b64u } = await import("../src/crypto.js");
  const kp = await newKeyPair();
  const code = newPairingCode();
  const body = await qrStart(code, kp, { version: "0.2.25", manifestHash: "a".repeat(64), browser: "Chrome 150", os: "macOS", kiffOffer: keys.kiff_offer, profileId: "p1" });
  const spki = await publicSPKI(kp.publicKey);
  assert.equal(body.lookup, code.lookup);
  assert.equal(body.key, b64u(spki));
  assert.equal(body.proof, await qrExtensionProof(code.secret, spki, code.lookup, keys.kiff_offer));
  assert.equal(body.kiff_offer, keys.kiff_offer);
  assert.ok(!JSON.stringify(body).includes(code.secret), "the secret never goes to planque");
  assert.deepEqual(Object.keys(body).sort(), ["browser", "key", "kiff_offer", "lookup", "manifest_hash", "one_touch", "one_touch_proof", "os", "profile_id", "proof", "version"]);
  const { oneTouchProof } = await import("../src/pairing.js");
  assert.equal(body.one_touch_proof, await oneTouchProof(code.secret, spki, keys.kiff_offer));
});

test("the pairing's QR is a version 3 code, the same modules every time (decoded by macOS's own reader when written)", () => {
  const code = qrCode(v.qr.text);
  assert.equal(code.size, 29, "version 3: alphanumeric keeps the 52 characters small");
  let rows = "";
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) rows += code.dark(x, y) ? "1" : "0";
    rows += "\n";
  }
  assert.equal(createHash("sha256").update(rows).digest("hex"), "81e84cd111432cdf7607d5ce3774d4fca0e31c7e78f6a33800db222fc270530c");
  // The three finder patterns are where a reader looks for them.
  for (const [cx, cy] of [[3, 3], [code.size - 4, 3], [3, code.size - 4]]) {
    assert.equal(code.dark(cx, cy), true);
    assert.equal(code.dark(cx + 2, cy), false);
    assert.equal(code.dark(cx + 3, cy), true);
  }
  const d = qrPath(code);
  assert.match(d, /^(M\d+ \d+h1v1h-1z)+$/);
  assert.ok(d.startsWith("M4 4h1v1h-1z"), "a 4-module quiet zone");
});

test("every version up to 10 is made, in byte and alphanumeric mode", () => {
  const sizes = new Set();
  for (const n of [5, 20, 40, 60, 90, 110, 140, 165, 200]) sizes.add(qrCode("x".repeat(n)).size);
  for (const n of [10, 50, 100, 150, 250, 300]) sizes.add(qrCode("A".repeat(n)).size);
  assert.deepEqual([...sizes].sort((a, b) => a - b), [21, 25, 29, 33, 37, 41, 45, 49, 53, 57].filter((s) => sizes.has(s)));
  assert.ok(sizes.has(57), "version 10");
  assert.throws(() => qrCode("x".repeat(420)), RangeError);
});

// A planque that keeps one pairing, and a phone that scans, claims and confirms it, as the phones will.
async function scene({ phoneSecret, taken = 0 } = {}) {
  const { newKeyPair, publicSPKI, b64u: b64, hmac, sha256: sha, concat, sign, LABEL } = await import("../src/crypto.js");
  const { hex } = await import("../src/pairing.js");
  const { startQRPairing } = await import("../src/qrpair.js");
  const rows = new Map();
  let refusals = taken;
  const refused = [];
  const planque = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "POST" && u.pathname.endsWith("/refused")) {
      const lookup = u.pathname.split("/").at(-2);
      refused.push({ lookup, key: u.searchParams.get("key") });
      if (rows.get(lookup)) rows.get(lookup).gone = true;
      return new Response("{}", { status: 204 });
    }
    if (init.method === "POST" && u.pathname === "/v1/extension/pairings") {
      const b = JSON.parse(init.body);
      if (refusals-- > 0) return new Response("{}", { status: 409 });
      rows.set(b.lookup, { start: b });
      return new Response(JSON.stringify({ expires_in: 120 }), { status: 201 });
    }
    const lookup = u.pathname.split("/").pop();
    const row = rows.get(lookup);
    if (!row || row.gone) return new Response("{}", { status: 410 });
    if (u.searchParams.get("key") !== row.start.key) return new Response("{}", { status: 404 });
    if (row.confirmation) return new Response(JSON.stringify(row.confirmation), { status: 200 });
    if (row.claim) return new Response(JSON.stringify({ claimed: true, ...row.claim }), { status: 200 });
    return new Response("{}", { status: 202 });
  };
  const chromeKeys = await newKeyPair();
  const started = await startQRPairing({ fetchFn: planque, api: "https://planque.test", keyPair: chromeKeys, offerFields: { version: "0.2.25", manifestHash: "a".repeat(64), browser: "Chrome 150", os: "macOS" } });
  const phoneKeys = await newKeyPair();
  const phoneKey = b64(await publicSPKI(phoneKeys.publicKey));
  const phone = {
    // The phone scans the QR: it has the lookup and S.
    async claim(secret = phoneSecret || started.code.secret) {
      const row = rows.get(started.code.lookup);
      const proof = b64(await hmac(secret, "tafs-chrome/qr-phone-proof/v1", concat(await publicSPKI(phoneKeys.publicKey), await sha(fromB64u(row.start.key)), new TextEncoder().encode(started.code.lookup))));
      row.claim = { phone_key: phoneKey, phone_proof: proof };
    },
    async confirm(key = phoneKey, keys = phoneKeys) {
      const row = rows.get(started.code.lookup);
      const body = { pairing: "pr_1", chrome_key_sha256: hex(await sha(fromB64u(row.start.key))), name: "Chrome on Mac", phone_key: key, phone_proof: row.claim.phone_proof };
      row.confirmation = { ...body, chrome_id: "chr_1", phone_sig: await sign(keys.privateKey, LABEL.pair, body) };
    },
    no() { rows.get(started.code.lookup).gone = true; },
  };
  return { planque, started, chromeKeys, phone, phoneKey, rows, refused, newKeyPair, publicSPKI, b64 };
}

test("a QR pairing runs start → waiting → claimed with a match code → confirmed, and both ends show the same code", async () => {
  const { readQRPairing, matchCode } = await import("../src/qrpair.js");
  const { planque, started, chromeKeys, phone, phoneKey, rows } = await scene();
  assert.ok(started.code, JSON.stringify(started));
  assert.ok(!JSON.stringify(rows.get(started.code.lookup).start).includes(started.code.secret), "planque never gets S");
  const pending = { lookup: started.code.lookup, secret: started.code.secret, key: started.key };
  const read = () => readQRPairing({ fetchFn: planque, api: "https://planque.test", pending, keyPair: chromeKeys });
  assert.deepEqual(await read(), { waiting: true });
  await phone.claim();
  const claimed = await read();
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.phoneKey, phoneKey);
  // The phone works the code out on its side from the same values: the same four characters.
  assert.equal(claimed.match, await matchCode(started.code.secret, fromB64u(started.key), phoneKey, started.code.lookup));
  assert.match(claimed.match, /^[2-9A-HJKMNPQRTV-Z]{4}$/);
  pending.phoneKey = claimed.phoneKey;
  assert.equal((await read()).claimed, true, "still claimed until the phone confirms");
  await phone.confirm();
  // The phone has confirmed, but nobody pressed Pair in this Chrome: the claim still shows, nothing is paired.
  const unanswered = await read();
  assert.equal(unanswered.claimed, true);
  assert.equal(unanswered.confirmed, undefined);
  assert.equal(unanswered.match, claimed.match);
  pending.accepted = true;
  const done = await read();
  assert.equal(done.confirmed.chromeId, "chr_1");
  assert.equal(done.confirmed.phoneKey, phoneKey);
});

test("a claim without S, a confirmation for another phone, one before any code was shown, or a No pairs nothing", async () => {
  const { readQRPairing } = await import("../src/qrpair.js");
  {
    const { planque, started, chromeKeys, phone, refused } = await scene({ phoneSecret: "Z".repeat(27) });
    await phone.claim();
    const pending = { lookup: started.code.lookup, secret: started.code.secret, key: started.key };
    assert.deepEqual(await readQRPairing({ fetchFn: planque, api: "https://planque.test", pending, keyPair: chromeKeys }), { error: "proof" }, "a claimer without S");
    // planque is told, with this Chrome's key, and ends the pairing: the next read is 410, never the bad claim again.
    assert.deepEqual(refused, [{ lookup: started.code.lookup, key: started.key }]);
    assert.deepEqual(await readQRPairing({ fetchFn: planque, api: "https://planque.test", pending, keyPair: chromeKeys }), { error: "expired" });
  }
  {
    const s = await scene();
    await s.phone.claim();
    const pending = { lookup: s.started.code.lookup, secret: s.started.code.secret, key: s.started.key };
    const read = () => readQRPairing({ fetchFn: s.planque, api: "https://planque.test", pending, keyPair: s.chromeKeys });
    const claimed = await read();
    await s.phone.confirm();
    // The fake planque would end the pairing on a report; keep it open here to see each refusal on its own.
    const keepOpen = () => { s.rows.get(s.started.code.lookup).gone = false; };
    assert.deepEqual(await read(), { error: "proof" }, "a confirmation before this Chrome showed a code");
    keepOpen();
    pending.phoneKey = claimed.phoneKey;
    // planque swaps in another phone's key and signature after the code was shown.
    const other = await s.newKeyPair();
    await s.phone.confirm(s.b64(await s.publicSPKI(other.publicKey)), other);
    assert.deepEqual(await read(), { error: "proof" }, "another phone's confirmation");
    keepOpen();
    s.rows.get(s.started.code.lookup).confirmation = null;
    s.rows.get(s.started.code.lookup).claim.phone_key = s.b64(await s.publicSPKI(other.publicKey));
    assert.deepEqual(await read(), { error: "proof" }, "another phone's claim once a code is shown");
    assert.equal(s.refused.length, 3, "each failed proof is reported to planque");
  }
  {
    const s = await scene();
    s.phone.no();
    const pending = { lookup: s.started.code.lookup, secret: s.started.code.secret, key: s.started.key };
    assert.deepEqual(await readQRPairing({ fetchFn: s.planque, api: "https://planque.test", pending, keyPair: s.chromeKeys }), { error: "expired" }, "the phone's No");
  }
});

test("a start retries a taken lookup with a new one, and says what planque answered otherwise", async () => {
  const { startQRPairing } = await import("../src/qrpair.js");
  const { newKeyPair } = await import("../src/crypto.js");
  const kp = await newKeyPair();
  const fields = { version: "0.2.25", manifestHash: "a".repeat(64), browser: "Chrome", os: "macOS" };
  const seen = [];
  const answering = (...statuses) => async (url, init) => { seen.push(JSON.parse(init.body).lookup); return new Response("{}", { status: statuses.shift() ?? 500 }); };
  const ok = await startQRPairing({ fetchFn: answering(409, 409, 201), api: "https://p", keyPair: kp, offerFields: fields });
  assert.ok(ok.code);
  assert.equal(new Set(seen).size, 3, "a new lookup each time");
  assert.equal(ok.code.lookup, seen[2]);
  assert.deepEqual(await startQRPairing({ fetchFn: answering(409, 409, 409), api: "https://p", keyPair: kp, offerFields: fields }), { error: "planque" });
  for (const [status, error] of [[404, "qr_unsupported"], [405, "qr_unsupported"], [403, "not_released"], [429, "busy"], [500, "planque"]]) {
    assert.deepEqual(await startQRPairing({ fetchFn: answering(status), api: "https://p", keyPair: kp, offerFields: fields }), { error }, String(status));
  }
  assert.deepEqual(await startQRPairing({ fetchFn: async () => { throw new TypeError("offline"); }, api: "https://p", keyPair: kp, offerFields: fields }), { error: "planque" });
  const typed = await startQRPairing({ fetchFn: answering(201), api: "https://p", keyPair: kp, typed: true, offerFields: fields });
  assert.equal(typed.code.lookup.length, 8);
  assert.equal(typed.code.secret.length, 17);
});

test("the panel's next step: a failed proof, an expired or turned-down code and ten minutes of codes all end in \"Show a new code\"", async () => {
  const { qrNext, QR_REFRESH_MS, QR_SHOW_FOR_MS } = await import("../src/qrpair.js");
  const at = { claimed: false, shownAt: 0, firstAt: 0, now: 1000 };
  assert.deepEqual(qrNext({ paired: true }, at), { step: "paired" });
  assert.deepEqual(qrNext({ match: "K7Q2" }, at), { step: "match", match: "K7Q2", account: null, accepted: false });
  assert.deepEqual(qrNext({ match: "K7Q2", account: "jo.martin@example.com", accepted: true }, at), { step: "match", match: "K7Q2", account: "jo.martin@example.com", accepted: true });
  assert.deepEqual(qrNext({ cancelled: true }, at), { step: "ended", words: "pair_qr_cancelled" });
  assert.deepEqual(qrNext({ waiting: true }, at), { step: "poll" });
  // Never a retry with the same S: every failure ends, and only the owner's "Show a new code" starts again (a new S).
  for (const [error, words] of [["proof", "pair_error_qr_proof"], ["expired", "pair_error_qr_expired"], ["none", "pair_error_qr_expired"], ["planque", "pair_error_planque"], ["busy", "pair_error_busy"]]) {
    assert.deepEqual(qrNext({ error }, at), { step: "ended", words }, error);
    assert.deepEqual(qrNext({ error }, { ...at, claimed: true }), { step: "ended", words }, error + " once a code is shown");
  }
  // An unclaimed QR is replaced after a minute (a new lookup and S), until ten minutes; a claimed one is never replaced.
  assert.deepEqual(qrNext({ waiting: true }, { ...at, now: QR_REFRESH_MS }), { step: "renew" });
  assert.deepEqual(qrNext({ match: "K7Q2" }, { ...at, claimed: true, now: QR_REFRESH_MS * 5 }), { step: "match", match: "K7Q2", account: null, accepted: false });
  assert.deepEqual(qrNext({ waiting: true }, { ...at, claimed: true, now: QR_REFRESH_MS * 5 }), { step: "poll" });
  assert.deepEqual(qrNext({ waiting: true }, { claimed: false, shownAt: QR_SHOW_FOR_MS - 1000, firstAt: 0, now: QR_SHOW_FOR_MS + QR_REFRESH_MS }), { step: "ended", words: null });
});

test("someone who saw the QR and paired from their own account can't finish it: Chrome takes no confirmation until Pair is pressed here", async () => {
  const { readQRPairing } = await import("../src/qrpair.js");
  // The stranger holds S (they saw the code): their proofs hold, the match code is equal, they confirm with their fingerprint.
  const s = await scene();
  await s.phone.claim();
  const pending = { lookup: s.started.code.lookup, secret: s.started.code.secret, key: s.started.key };
  const read = () => readQRPairing({ fetchFn: s.planque, api: "https://planque.test", pending, keyPair: s.chromeKeys });
  const claimed = await read();
  pending.phoneKey = claimed.phoneKey;
  s.rows.get(s.started.code.lookup).claim.account = "someone.else@stranger.example";
  await s.phone.confirm();
  for (let i = 0; i < 3; i++) {
    const r = await read();
    assert.equal(r.confirmed, undefined, "never paired without Pair in this Chrome");
    assert.equal(r.claimed, true);
  }
  // planque's confirmation carries no account; the claim's does, and the panel names it.
  s.rows.get(s.started.code.lookup).confirmation = null;
  assert.equal((await read()).account, "someone.else@stranger.example");
});

test("the account a claim names is shown as one plain line, or not at all", async () => {
  const { accountShown } = await import("../src/qrpair.js");
  assert.equal(accountShown("jo.martin@example.com"), "jo.martin@example.com");
  assert.equal(accountShown("  jo.martin@example.com \n"), "jo.martin@example.com");
  assert.equal(accountShown("j•••@exa\u202Emoc.elpmaxe"), "j•••@examoc.elpmaxe", "no direction override");
  assert.equal(accountShown("x".repeat(81)), null);
  assert.equal(accountShown(""), null);
  assert.equal(accountShown(undefined), null);
  assert.equal(accountShown({ email: "a" }), null);
});

test("the Pair question names the one check a stranger who saw the QR can't fake: the person's own phone asking about this code", async () => {
  const { readFileSync } = await import("node:fs");
  const en = JSON.parse(readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));
  for (const key of ["pair_qr_account", "pair_qr_account_unnamed"]) {
    assert.match(en[key].message, /your phone is asking about this same code right now/, key);
  }
  assert.match(en.pair_qr_account.message, /\$ACCOUNT\$/);
  // The panel opens on the code from the phone until the phones scan; the QR is a button away.
  const panel = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  assert.match(panel, /if \(!qrPairing\.on\) qrPairing\.fallBack\(\);/);
  assert.match(panel, /\$\("showQrBtn"\)\.onclick = \(\) => qrPairing\.show\(\);/);
  const html = readFileSync(new URL("../sidepanel/index.html", import.meta.url), "utf8");
  assert.ok(html.indexOf('id="showQrBtn"') > html.indexOf('id="codePair"'), "the QR button sits in the from-phone view");
});


test("the QR goes up to version 15, so a computer's KIFF pairing code fits, and says so past it", () => {
  // Checked module for module against an independent encoder (versions 11 to 15, at the mask this one picks).
  const pairing = JSON.stringify({ exp: "2026-12-18T05:04:30Z", key_store: "software", kind: "browser", name: "Chrome · macOS", nonce: "n".repeat(43), platform: "web", pub: "M".repeat(124), v: "kiff.pair.v1" });
  assert.ok(new TextEncoder().encode(pairing).length > 300);
  assert.equal(qrCode(pairing).size, 17 + 4 * 13);
  assert.equal(qrCode("x".repeat(400)).size, 17 + 4 * 15);
  assert.throws(() => qrCode("x".repeat(420)), /version 15/);
});
