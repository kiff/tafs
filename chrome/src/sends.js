// What a press sends, as this Chrome says it to planque (docs/chrome.md, "A yes that comes late"): the page makes one digest of it
// (page.js `pressesOf`), and the worker keys it here before the read goes anywhere. planque compares two reads of this Chrome by
// it, so a yes given hours later runs only where everything it would send is as it was shown. Nobody without the key can try a
// guess against it, and the key can't be read, not even here.

import { b64u, bytes } from "./crypto.js";

const DIGEST = /^[0-9a-f]{64}$/;

/** This pairing's key for it, in `store` (the kept IndexedDB store, wiped with the pairing): made once, and not extractable. */
export async function keptSendsKey(store) {
  const kept = await store.get("sends_key");
  if (kept) return kept;
  const key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  await store.set("sends_key", key);
  return key;
}

/** `page` with each press's digest keyed by `key`, in place. With no key, or a digest of another shape, the press says none. */
export async function keySends(page, key) {
  const keyed = new Map();
  for (const x of [...(page.fields || []), ...(page.controls || [])]) {
    const said = x.sends;
    delete x.sends;
    if (!key || typeof said !== "string" || !DIGEST.test(said)) continue;
    if (!keyed.has(said)) keyed.set(said, b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes(said))).slice(0, 16)));
    x.sends = keyed.get(said);
  }
}
