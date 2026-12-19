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

/** An answer that would give authority: the phone's alone, never this browser's key. */
const APPROVING = new Set(["approve", "approved", "approve_once", "approved_once", "allow", "allowed", "accept", "accepted", "yes"]);

/**
 * Whether the device key may sign this: reads, Refuse, a step's Done or Skip, an ask sent to the phone, a hand's view or
 * decline. Never a DELETE, never a route whose step approves (`approve`, `approve-once`, `approvals`), never the whole
 * account's export (an `export` step not followed by `mine`), and never an
 * answer that approves, whether named (`answer`) or in the body's own top-level `answer` or `decision`. An ask's body
 * names the phone's approve route inside it, which is the phone's to answer, so only the top level counts.
 */
export function mayDeviceSign({ method = "GET", path = "", body = "", answer } = {}) {
  if (String(method).toUpperCase() === "DELETE") return false;
  const steps = String(path).split("?")[0].split("/").map((s) => { try { return decodeURIComponent(s).toLowerCase(); } catch { return s.toLowerCase(); } });
  if (steps.some((s) => /^approv/.test(s))) return false;
  // The whole account's export carries other members' chats: only an admin's tafs app on a phone or computer starts it.
  // Only the person's own (`export/mine`) is this key's to read.
  if (steps.some((s, i) => s === "export" && steps[i + 1] !== "mine")) return false;
  const approving = (v) => typeof v === "string" && APPROVING.has(v.trim().toLowerCase());
  if (approving(answer)) return false;
  let top;
  try { top = body ? JSON.parse(body) : undefined; } catch { top = undefined; }
  if (top && typeof top === "object" && (approving(top.answer) || approving(top.decision))) return false;
  return true;
}

/**
 * The device key's one signer: every signature this page makes goes through here. ECDSA P-256 over SHA-256, the raw
 * signature (r‖s). It throws before signing anything `mayDeviceSign` refuses.
 */
export async function deviceSign(privateKey, message, what) {
  if (!mayDeviceSign(what)) throw new Error("the device key never approves or deletes: that asks the phone");
  return new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, typeof message === "string" ? new TextEncoder().encode(message) : message));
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
  const raw = await deviceSign(privateKey, message, { method, path, body });
  return `t=${signedAt},v1=${rawToDERBase64(raw)}`;
}
