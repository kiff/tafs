/**
 * Hands KIFF's alert to kiff/agents' alerts function, as KIFF signed it.
 * Two of its answers ask for the alert again, and fail here so tafs cloud
 * answers 502 (409 for an early answer, NotPausedYet) and KIFF delivers it
 * again:
 *
 * - 401: the alert didn't check against the secret kiff/agents has for the
 *   account, or it has none. tafs cloud checked the signature and wrote the
 *   secret that signed it just before, so this is that write being replaced
 *   by a concurrent alert's (another target), or not read yet: the retry
 *   writes this alert's secret again.
 * - 404: no run has paused on the hold yet. The owner can answer before the
 *   run's pause is stored; kiff/agents answers 404 only within its
 *   PauseWindow of the decision, and 200 after it, so the retries end.
 *
 * Any other 4xx is final (an alert kiff/agents doesn't take): logged, and KIFF
 * isn't asked again. A 5xx or no answer fails too.
 */
/** kiff/agents' answers that ask for the alert again. */
const AGAIN = new Set([401, 404]);

/**
 * kiff/agents' 404 for a hold no run has paused on yet: expected, since the owner can answer before the
 * run's pause is stored. tafs cloud asks KIFF to send it again with a 409 and a warning, never a 502 and an
 * error: nothing failed, the answer is early.
 */
export class NotPausedYet extends Error {}
const NOT_PAUSED = "no run has paused on this hold yet";

/** The run an answer left waiting for nothing more, as kiff/agents names it (kiffalert.Ready). */
export interface ReadyRun {
  id: string;
  agent: string;
}

/**
 * The 200 to the answer that leaves a run ready names it, so tafs cloud can
 * continue it at once instead of leaving it to kiff/agents' sweep
 * (kiff/tafs#138). Any other 200 names nothing.
 */
export async function forwardAlert(doFetch: typeof fetch, url: string, signature: string, raw: string): Promise<ReadyRun | undefined> {
  const res = await doFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "kiff-signature": signature },
    body: raw,
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) {
    const named = await res.json().catch(() => undefined) as { run?: { id?: unknown; agent?: unknown } } | undefined;
    const run = named?.run;
    return typeof run?.id === "string" && run.id && typeof run.agent === "string" && run.agent ? { id: run.id, agent: run.agent } : undefined;
  }
  const text = (await res.text().catch(() => "")).slice(0, 200);
  if (res.status >= 400 && res.status < 500 && !AGAIN.has(res.status)) {
    // Its status and typed code, never its words: they can quote what was sent.
    console.error(`alert: kiff/agents answered ${res.status}${codeOf(text)}`);
    return;
  }
  if (res.status === 404 && text.includes(NOT_PAUSED)) throw new NotPausedYet(`kiff/agents answered 404: ${text.trim()}`);
  throw new Error(`kiff/agents answered ${res.status}: ${text}`);
}

/** kiff/agents' typed code in an answer's body, as " code=…", or "". */
function codeOf(body: string): string {
  try {
    const code = (JSON.parse(body) as { error?: unknown }).error;
    return typeof code === "string" && /^[a-z0-9_]{1,40}$/.test(code) ? ` code=${code}` : "";
  } catch {
    return "";
  }
}

/** The run planque's answer left ready, and its account, as kiff/agents names them once it checked the note. */
export interface ReadyHand extends ReadyRun {
  tenant: string;
}

/** How kiff/agents took a note: handed on (the run it left ready, if any), early, or refused for good. */
export type HandOutcome =
  | { kind: "taken"; ready?: ReadyHand }
  | { kind: "early" }
  | { kind: "refused"; status: number; code?: string };

/**
 * kiff/agents' address for planque's notes, only when it is https: a note and its signature never go out in the clear.
 * Anything else, or nothing, leaves POST /v1/planque/hands off (404).
 */
export function handsAddress(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Hands planque's signed note that a hand-over was answered (done, skipped or expired) to kiff/agents' alerts function,
 * the bytes and `Planque-Signature` exactly as planque sent them. tafs cloud reads nothing in the note: kiff/agents
 * checks planque's signature, the label, the fields, the time, the tenant, the run and its pause, and answers it once.
 * Its 200 names the run it left ready with that run's account, which tafs cloud takes from kiff/agents' answer only,
 * never from the note.
 *
 * A 404 for a pause not stored yet is early (planque sends it again); any other 4xx is final, by status and typed code.
 * A 5xx or no answer throws, so tafs cloud answers 502 and planque sends it again. A redirect is never followed (fetch
 * would carry the note and `Planque-Signature` to wherever it pointed, and a 200 there would read as taken): it throws too.
 */
export async function forwardHand(doFetch: typeof fetch, url: string, signature: string, body: Uint8Array<ArrayBuffer>): Promise<HandOutcome> {
  const res = await doFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "planque-signature": signature },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) throw new Error(`kiff/agents answered a redirect (${res.status})`);
  if (res.ok) {
    const named = await res.json().catch(() => undefined) as { run?: { id?: unknown; agent?: unknown; tenant?: unknown } } | undefined;
    const run = named?.run;
    const ready = typeof run?.id === "string" && run.id && typeof run.agent === "string" && run.agent && typeof run.tenant === "string" && run.tenant
      ? { id: run.id, agent: run.agent, tenant: run.tenant } : undefined;
    return { kind: "taken", ...(ready ? { ready } : {}) };
  }
  const text = (await res.text().catch(() => "")).slice(0, 200);
  if (res.status === 404 && text.includes(NOT_PAUSED)) return { kind: "early" };
  if (res.status >= 400 && res.status < 500) {
    const code = codeOf(text).replace(" code=", "");
    return { kind: "refused", status: res.status, ...(code ? { code } : {}) };
  }
  throw new Error(`kiff/agents answered ${res.status}`);
}
