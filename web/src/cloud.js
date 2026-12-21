// What tafs on the web reads from tafs cloud (docs/web.md, "Calls"): with the KIFF session's bearer, in the person's language
// and time zone, saying which app asks, as tafs-macos `CloudClient` does. tafs cloud counts and words; the web draws.

import { APP } from "./config.js";
import { pathPart } from "../../chrome/src/path.js";

/**
 * The path for an id, escaped as every app escapes it: what a path allows stays as it is, `/` and the rest are escaped. An
 * id that is empty, `.` or `..` is refused: a browser reads `..` (and `%2E%2E` alike) as a step up, so `/v1/tafs/../halt`
 * would go to `/v1/halt`, every taf's.
 */
export function escaped(id) {
  return pathPart(id).replace(/%40/g, "@");
}

/** A refusal's words, as every app says it: tafs cloud's `words`, else its `error`, else the app's line with the status. */
export function refusalWords(status, data, w) {
  if (data && typeof data.words === "string" && data.words) return data.words;
  if (data && typeof data.error === "string" && data.error) return data.error;
  return w("error.cloud_answered", { status });
}

export async function cloudGet({ fetch, base, session, path, lang, timeZone, proof }) {
  // `proof`: this browser's planque proof, sent on a taf's setup read alone, which tafs cloud forwards to planque's grants read.
  const res = await fetch(base + path, {
    headers: { authorization: "Bearer " + session.token, accept: "application/json", "accept-language": lang, "x-time-zone": timeZone, "x-tafs-app": APP,
      ...(proof ? { "planque-device-signature": proof } : {}) },
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

/** A read whose answer is kept as sent (`{status, text, data}`): an export whose bytes are the person's record. */
export async function cloudGetText({ fetch, base, session, path, lang, timeZone }) {
  const res = await fetch(base + path, {
    headers: { authorization: "Bearer " + session.token, accept: "application/json", "accept-language": lang, "x-time-zone": timeZone, "x-tafs-app": APP },
  });
  const text = await res.text().catch(() => "");
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON: no data */ }
  return { status: res.status, text, data };
}

/** A read of bytes (`{status, bytes}`), at tafs cloud's own base and path only: the brand kit's logo, checked by its hash. */
export async function cloudGetBytes({ fetch, base, session, path, lang, timeZone }) {
  const res = await fetch(base + path, {
    headers: { authorization: "Bearer " + session.token, "accept-language": lang, "x-time-zone": timeZone, "x-tafs-app": APP },
  });
  const buf = await res.arrayBuffer().catch(() => new ArrayBuffer(0));
  return { status: res.status, bytes: new Uint8Array(buf) };
}

/** A JSON write to tafs cloud, as `cloudGet` reads: `{status, data}`. */
export async function cloudSend({ fetch, base, session, method, path, body, lang, timeZone }) {
  const res = await fetch(base + path, {
    method,
    headers: { authorization: "Bearer " + session.token, accept: "application/json", "content-type": "application/json", "accept-language": lang, "x-time-zone": timeZone, "x-tafs-app": APP },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
