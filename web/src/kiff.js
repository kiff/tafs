// What tafs on the web asks KIFF (docs/web.md, "Calls"), as the macOS 12 app asks it: the Terms in force, signed reads of
// the account, and signing out (the Chrome extension's code, imported in place).

import { signOut } from "../../chrome/src/kiff.js";
import { signatureHeader } from "./signing.js";

/** The Terms version in force, read as the welcome shows (`GET /v1/auth/app/terms`), so the one sent is the one the person saw. */
export async function termsVersion({ fetch, base }) {
  const res = await fetch(base + "/v1/auth/app/terms", { headers: { accept: "application/json" } });
  if (!res.ok) throw Object.assign(new Error("terms"), { status: res.status });
  const data = await res.json();
  if (typeof data.terms_version !== "string" || !data.terms_version) throw new Error("terms");
  return data.terms_version;
}

/** A signed read of KIFF: `{status, data}`. */
export async function read({ fetch, base, session, keyPair, path }) {
  const signature = await signatureHeader(keyPair.privateKey, { tenant: session.tenant, method: "GET", path });
  const res = await fetch(base + path, { headers: { authorization: "Bearer " + session.token, accept: "application/json", "kiff-device-signature": signature } });
  return { status: res.status, data: await res.json().catch(() => null) };
}

/** Signs this browser out at KIFF (the shared sign-out flow): `ended` says whether it may forget the session. */
export function signOutAt({ fetch, base, session }) {
  return signOut({ fetch, base, token: session.token });
}
