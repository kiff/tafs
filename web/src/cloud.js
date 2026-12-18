// What tafs on the web reads from tafs cloud (docs/web.md, "Calls"): with the KIFF session's bearer, in the person's language
// and time zone, saying which app asks, as tafs-macos `CloudClient` does. tafs cloud counts and words; the web draws.

import { APP } from "./config.js";

/** The path for an id, escaped as every app escapes it: what a path allows stays as it is, `/` and the rest are escaped. */
export function escaped(id) {
  return encodeURIComponent(id).replace(/%40/g, "@");
}

/** A refusal's words, as every app says it: tafs cloud's `words`, else its `error`, else the app's line with the status. */
export function refusalWords(status, data, w) {
  if (data && typeof data.words === "string" && data.words) return data.words;
  if (data && typeof data.error === "string" && data.error) return data.error;
  return w("error.cloud_answered", { status });
}

export async function cloudGet({ fetch, base, session, path, lang, timeZone }) {
  const res = await fetch(base + path, {
    headers: { authorization: "Bearer " + session.token, accept: "application/json", "accept-language": lang, "x-time-zone": timeZone, "x-tafs-app": APP },
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
