// This browser as a KIFF device (docs/web.md, "Signing in"): a P-256 key made here, never exported, that signs only this
// device's own requests. It never approves: KIFF pairs it view-only, and the phone signs every act.

import { newKeyPair } from "../../chrome/src/crypto.js";

/** The device key, kept in `store` (the one key pair this browser pairs with), made the first time. */
export async function deviceKey(store) {
  const kept = await store.get("device_key");
  if (kept) return kept;
  const made = await newKeyPair();
  await store.set("device_key", made);
  return made;
}
