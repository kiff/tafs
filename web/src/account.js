// The KIFF account page (docs/web.md, "Account"; tafs-macos `Sources/Core/account/Account.swift`, `DataExport.swift`; the
// iPad's `AccountView` in SignInView.swift): KIFF's own `GET /v1/me` as the Mac reads it, and Download my data's state as
// tafs cloud keeps it. Nothing here deletes: Delete account says where it's done.

import { bytes, sha256 } from "../../chrome/src/crypto.js";
import { hex } from "../../chrome/src/pairing.js";
import { rawToDERBase64 } from "../../chrome/src/kiff.js";
import { signingTime } from "./signing.js";
import { escaped } from "./cloud.js";
import { planqueMessage } from "./hands.js";

const text = (v) => (typeof v === "string" && v.trim() ? v : undefined);

/**
 * KIFF's `GET /v1/me`, as the Mac's `Me`: the account's name (`tenant_display_name`, else its slug), its id (the slug,
 * only when the name isn't it), the person's email, the zone, the role and what they may do. Nil for no answer.
 */
export function readMe(data) {
  if (!data || typeof data !== "object") return null;
  const slug = text(data.tenant_slug);
  const account = text(data.tenant_display_name) ?? slug;
  const email = text(data.email);
  const capabilities = Array.isArray(data.capabilities) ? data.capabilities.filter((c) => typeof c === "string") : undefined;
  return {
    account, slug, email, capabilities,
    accountId: slug && slug !== account ? slug : undefined,
    // The "Signed in as" row: the email, unless it is the account's own name (a Solo account), as on the iPad.
    signedInAs: email && !(account && email.trim().toLowerCase() === account.trim().toLowerCase()) ? email.trim() : undefined,
    timeZone: text(data.time_zone),
    role: text(data.member_role),
    // KIFF's `account.delete`; a KIFF that lists no capabilities may.
    mayDeleteAccount: capabilities ? capabilities.includes("account.delete") : true,
    // KIFF's `account.export`: an admin's Download my data is the whole account's, which the web never starts (below).
    exportsAccount: capabilities ? capabilities.includes("account.export") : false,
    deviceId: text(data.device_id),
  };
}

export const DATA_EXPORT_PATH = "/v1/me/data-export";
/** How often a preparing download is read again while its row shows, as every app. */
export const DATA_EXPORT_POLL_MS = 5000;

/** An https link to a host, with no user or password in it: the only link a ready download is fetched from. */
export function usableLink(s) {
  if (typeof s !== "string") return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname && !u.username && !u.password ? u.href : undefined;
  } catch { return undefined; }
}

/**
 * tafs cloud's answer, read leniently as the Mac's `DataExport.read`: an unknown status is none; ready counts only with a
 * usable link (else it reads failed, so the person can start again); a size that isn't a whole number from 0 is left out.
 */
export function readDataExport(data) {
  const status = ["none", "preparing", "ready", "failed"].includes(data?.status) ? data.status : "none";
  const at = text(data?.at);
  if (status !== "ready") return { status, at };
  const url = usableLink(data?.url);
  if (!url) return { status: "failed", at };
  const size = Number.isInteger(data?.size) && data.size >= 0 ? data.size : undefined;
  return { status, at, size, url };
}

/** The zip's size as a Mac writes a file's ("12.4 MB", in thousands), in the page's language; "" with none. */
export function fileSize(n, lang = "en") {
  if (!Number.isInteger(n) || n < 0) return "";
  const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"];
  let i = 0, v = n;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return new Intl.NumberFormat(lang, { style: "unit", unit: units[i], unitDisplay: i === 0 ? "long" : "short", maximumFractionDigits: i < 2 ? 0 : 1 }).format(v);
}

/** "Ready · {size}", or with no size, the same line with the separator trimmed, so it reads "Ready" as on every app. */
export function readyLine(w, size) {
  if (size) return w("export.download_ready", { size });
  return w("export.download_ready", { size: "" }).replace(/[\s\u00A0\u00B7]+$/u, "").replace(/^[\s\u00A0\u00B7]+/u, "");
}

/** The zip's name, as every app's: `tafs-data-<day>.zip`, the day of the click that made it (tafs cloud's `at`), else today, in the person's zone. */
export function exportFileName(at, timeZone, now = new Date()) {
  const when = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : now;
  let day;
  try { day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(when); }
  catch { day = when.toISOString().slice(0, 10); }
  return `tafs-data-${day}.zip`;
}

/** What a refusal says when tafs cloud gave no words: a session it no longer takes, a right the person hasn't, else not prepared. */
export function refusedKey(status) {
  if (status === 401) return "error.youre_signed_out";
  if (status === 403) return "error.not_allowed";
  return "export.download_failed";
}

/** What Save says when the read at its click fails, as the Mac's `tapFailedKey`. */
export function tapFailedKey(status) {
  if (status === 401) return "error.youre_signed_out";
  if (status === 403) return "error.not_allowed";
  if (status === 0) return "error.offline";
  return "error.ours";
}

/**
 * planque's read of the person's own data (`export/mine`), the one proof the web signs for Download my data. The whole
 * account's export (planque's `export` and KIFF's `kiff_signature` over `GET /v1/me/export`) carries other members' chats
 * and records: a browser's key isn't held to the Mac's standard (any script on the page can sign with it, a shared
 * computer keeps it), so the web never signs or sends either, and an admin starts it on their phone or Mac.
 */
export function exportMinePath(tenant) {
  return `/v1/accounts/${escaped(tenant)}/export/mine`;
}

/**
 * A `Planque-Device-Signature` value for one GET by this browser, over planque's own request message, as the Mac's
 * `readProof`: tafs cloud only forwards it. It stays a read: GET, an empty body, nothing approved. Nil with no device id.
 */
export async function readProof({ base, tenant, path, keyPair, deviceId, now = Date.now() }) {
  if (!text(deviceId) || !keyPair?.privateKey) return undefined;
  const signedAt = signingTime(now);
  const message = planqueMessage({ base, tenant, method: "GET", uri: path, bodyHash: hex(await sha256(bytes(""))), signedAt });
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, bytes(message)));
  return `t=${signedAt},v1=${rawToDERBase64(raw)},d=${deviceId}`;
}

/**
 * One signed read of planque by this browser (`GET`, an empty body, over `readProof`), sent to planque itself, which
 * answers this page's origin alone: `{status, data}`, status 0 with no device id or when it can't be reached. Nothing
 * else is sent: no cookie, no session token (planque checks the signature at KIFF).
 */
export async function planqueGet({ fetch, base, tenant, path, keyPair, deviceId, timeZone, now = Date.now() }) {
  const proof = await readProof({ base, tenant, path, keyPair, deviceId, now });
  if (!proof) return { status: 0 };
  const headers = { accept: "application/json", "planque-device-signature": proof };
  if (text(timeZone)) headers["x-time-zone"] = timeZone;
  const res = await fetch(base.replace(/\/+$/, "") + path, { method: "GET", headers, credentials: "omit" });
  return { status: res.status, data: await res.json().catch(() => null) };
}

/** The start's body: the person's own proof where there is one, nothing else; with none, planque's part is left out and the zip's README says so. */
export function startBody(mine) {
  return mine ? { planque_signatures: { mine } } : {};
}
