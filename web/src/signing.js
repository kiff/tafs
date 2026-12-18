// A signed request to KIFF (KIFF's `docs/desktop-client.md` §2, tafs-macos `Signing.header`): `kiff.request.v1` over the
// tenant, the method, the path and query, the exact body's SHA-256 and the time, signed with the device key and sent as
// `KIFF-Device-Signature: t=<time>,v1=<signature>`. It signs reads and this device's own acts, never an approval.

import { bytes, sha256 } from "../../chrome/src/crypto.js";
import { hex } from "../../chrome/src/pairing.js";
import { rawToDERBase64 } from "../../chrome/src/kiff.js";

/** The message a request's signature covers: fields joined by a line feed, with none after the last. */
export function requestMessage({ tenant, method, path, bodyHash, signedAt }) {
  return ["kiff.request.v1", tenant, method, path, bodyHash, signedAt].join("\n");
}

let last = 0;

/** A time KIFF reads (RFC 3339, UTC, to the millisecond), never the same twice in this page: KIFF refuses a signature it has seen. */
export function signingTime(now = Date.now()) {
  last = Math.max(now, last + 1);
  return new Date(last).toISOString();
}

/** The `KIFF-Device-Signature` value for `body` (the exact bytes sent; empty for none). */
export async function signatureHeader(privateKey, { tenant, method, path, body = "", signedAt = signingTime() }) {
  const bodyHash = hex(await sha256(bytes(body)));
  const message = requestMessage({ tenant, method, path, bodyHash, signedAt });
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(message)));
  return `t=${signedAt},v1=${rawToDERBase64(raw)}`;
}
