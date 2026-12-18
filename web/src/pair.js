// Adding this browser with the phone (docs/web.md, "Adding this browser with your phone"; tafs-macos docs/pairing.md,
// "Adding a Mac that is already signed in"). A browser signed in with KIFF is view-only and has no phone to ask: KIFF finds
// the phone a computer asks from the pairing that let it in. So, as the Mac does, it makes a new device key, shows KIFF's
// `kiff.pair.v1` QR with it, and once the phone has signed it and the claim hands over the new session, keeps that session
// and key first, and only then signs the old view-only session out. A pairing that doesn't happen changes nothing.

import { kiffOffer, claimProof, logout } from "../../chrome/src/kiff.js";
import { newKeyPair, publicSPKI, sha256 } from "../../chrome/src/crypto.js";

/** How tafs on the web names itself in the pairing's QR: KIFF's `web` device, with a software key and no approval key. */
export const WEB_PAIRING = Object.freeze({ platform: "web", kind: "browser" });

export const CLAIM_EVERY_MS = 3000;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, without padding, as every app's check code (tafs-macos `Encoding.base32`). */
export function base32(data) {
  let bits = 0, value = 0, out = "";
  for (const b of data) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** The 6-character check code this browser and the phone both show: base32 of SHA-256 of the device key's SPKI. */
export async function checkCode(spki) {
  return base32(await sha256(spki)).slice(0, 6);
}

/** A new pairing: a new key pair (never the one in use), KIFF's QR text, its check code, and the claim's proof. */
export async function newPairing({ name, now = Date.now() }) {
  const keyPair = await newKeyPair();
  const o = await kiffOffer(keyPair, { name, now, ...WEB_PAIRING });
  return { keyPair, text: o.text, nonce: o.nonce, pub: o.pub, exp: JSON.parse(o.text).exp, check: await checkCode(await publicSPKI(keyPair.publicKey)), proof: await claimProof(keyPair.privateKey, o.claimMessage) };
}

/**
 * One claim (`POST /v1/pair/claim`): `{session}` once the phone approved, `{pending}` until then, `{slowDown}`, `{expired}`, or
 * `{error}`. A browser paired by a phone asks that phone (`approval_mode: "phone"`); a session that would approve here (any
 * other mode but view) is ended at once and never kept.
 */
export async function claimPairing({ fetch, base, pairing, termsVersion }) {
  const body = { nonce: pairing.nonce, pub: pairing.pub, proof: pairing.proof, ...(termsVersion ? { terms_version: termsVersion } : {}) };
  const res = await fetch(base + "/v1/pair/claim", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.ok && typeof data.access_token === "string") {
    if (data.approval_mode !== "phone" && data.approval_mode !== "view") {
      await logout({ fetch, base, token: data.access_token }).catch(() => {});
      return { error: "not_view_only" };
    }
    return { session: { token: data.access_token, tenant: data.tenant, subject: data.subject, asksPhone: data.approval_mode === "phone" } };
  }
  const why = data.error || "";
  if (why === "authorization_pending") return { pending: true };
  if (why === "slow_down") return { slowDown: true };
  if (why === "expired_token") return { expired: true };
  return { error: why || String(res.status), status: res.status, ...(typeof data.words === "string" && data.words ? { words: data.words } : {}) };
}

/**
 * Runs one pairing: `show(p)` draws each code (the first and each silent renewal before KIFF's 5 minutes run out), `done(p,
 * session)` gets the new key and session, `failed(why)` ends it. Claims every 3 seconds; `slow_down` adds 5. Returns `stop()`:
 * a stopped pairing's late answer is dropped, and its key forgotten; a session it claimed meanwhile is signed out at KIFF,
 * never left live there.
 *
 * `expect` is the account and person the browser is signed in as: a phone on another account, or another person's,
 * would switch this browser to them, so a claimed session that isn't theirs is signed out and the pairing fails
 * (`another_account`), the old session kept. `failed` gets `{kind, status?, words?}`, which the page words itself.
 */
export function startPairing({ fetch, base, name, termsVersion, expect, show, done, failed, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let stopped = false;
  (async () => {
    try {
      let p = await newPairing({ name, now: now() });
      if (stopped) return;
      show(p);
      let wait = CLAIM_EVERY_MS;
      for (;;) {
        await sleep(wait);
        if (stopped) return;
        const r = Date.parse(p.exp) - now() <= wait ? { expired: true } : await claimPairing({ fetch, base, pairing: p, termsVersion });
        const drop = () => (r.session ? logout({ fetch, base, token: r.session.token }).catch(() => {}) : undefined);
        if (stopped) return drop();
        if (r.pending) continue;
        if (r.slowDown) { wait += 5000; continue; }
        if (r.expired) {
          p = await newPairing({ name, now: now() });
          if (!stopped) show(p);
          continue;
        }
        if (r.error) return failed({ kind: r.error, status: r.status, words: r.words });
        // Fail closed: with no account or person to compare (or none on the claimed session), never switch.
        if (!expect?.tenant || !expect?.subject || r.session.tenant !== expect.tenant || r.session.subject !== expect.subject) {
          await drop();
          return stopped ? undefined : failed({ kind: "another_account" });
        }
        return done(p, r.session);
      }
    } catch (e) {
      // Anything thrown here is the network (or the browser's crypto, which a new code tries again).
      if (!stopped) failed({ kind: "offline" });
    }
  })();
  return () => { stopped = true; };
}

/**
 * A pairing handed over: the new key and session are kept first, together, and only then is the old view-only session
 * signed out at KIFF. If either can't be kept, both old ones are put back, the new session is signed out instead, and the
 * old one stays. `{kept: true}` or `{kept: false}`.
 */
export async function keepPaired({ fetch, base, store, watch, keyPair, old, oldKey, session }) {
  try {
    await store.set("device_key", keyPair);
    await watch.keep(session);
  } catch {
    await store.set("device_key", oldKey).catch(() => {});
    await watch.keep(old).catch(() => {});
    await endOld({ fetch, base, session });
    return { kept: false };
  }
  await endOld({ fetch, base, session: old });
  return { kept: true };
}

/** The old view-only session ended at KIFF with its own bearer, once the new one is kept. KIFF's status, or 0. */
export async function endOld({ fetch, base, session }) {
  try {
    return await logout({ fetch, base, token: session.token });
  } catch {
    return 0;
  }
}

