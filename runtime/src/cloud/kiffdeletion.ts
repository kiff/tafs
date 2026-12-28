import { verify as verifySignature } from "node:crypto";
import type { Fetch } from "./kiff.js";
import type { Keys } from "./permit.js";

/**
 * An account deleted from KIFF's dashboard (not the app): KIFF's server, not the owner's phone, tells tafs cloud
 * to halt it at once, to resume it on a restore inside the grace window, and to erase it once that window has
 * ended. Each call carries KIFF's signed step for exactly one step on one account, and tafs cloud reads the account's
 * state back from KIFF before it acts: a step whose state doesn't match is refused, and a state that can't be
 * read does nothing (the sweep asks again). The app's own deletion, signed on the phone, is never touched here.
 */

export const STEPS = ["halt", "resume", "erase"] as const;
export type KIFFDeletionStep = (typeof STEPS)[number];

/**
 * KIFF's signed step: its own JWT type, signed with KIFF's permit keys, so a permit verifier refuses it and it is never
 * taken for a permit, nor a permit for it (as KIFF's halt confirm to planque).
 */
export const STEP_TYPE = "kiff-deletion-step+jwt";
const ALG = "Ed25519";
/** The longest exp - iat accepted, and the clock skew allowed. */
const LIFETIME_MS = 60_000;
const TOLERANCE_MS = 30_000;

/** The account as KIFF reports it for a deletion step. */
export interface DeletionState {
  state: "active" | "deleted_pending" | "erasing" | string;
  /** "app" for a deletion the phone signed: never this path's. */
  deleted_via?: string;
  /** When the grace window ends (RFC 3339), while deleted_pending or erasing. */
  window_ends?: string;
}

/** What tafs cloud keeps between a deletion's halt and its resume or erase, outside the account's own items. */
export interface DeletionHalt {
  tenant: string;
  at: string;
  /** The account was already halted by its owner: a resume leaves that halt as it was. */
  was_halted: boolean;
}

export interface DeletionHalts {
  get(tenant: string): Promise<DeletionHalt | undefined>;
  /** Keeps the first halt's record: a repeated put leaves it as it was. */
  put(h: DeletionHalt): Promise<void>;
  /** The person resumed the halt they had set before it: a restore lifts all of it. Nothing with no record. */
  resumed(tenant: string): Promise<void>;
  remove(tenant: string): Promise<void>;
}

/** A refusal with its status and typed code. */
export class DeletionStepError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export function stepOf(s: string | undefined): KIFFDeletionStep | undefined {
  return (STEPS as readonly string[]).includes(s ?? "") ? (s as KIFFDeletionStep) : undefined;
}

/**
 * KIFF's signed step checked for exactly this step on this account and server: its type and KIFF's signature, the
 * issuer, the audience, the account, the step, and a lifetime of a minute at most.
 */
export async function checkStep(token: string | undefined, step: KIFFDeletionStep, tenant: string, want: StepWanted): Promise<{ id: string }> {
  const c = await checkSigned(token, STEP_TYPE, tenant, want);
  if (c.step !== step) throw new DeletionStepError(401, "bad_step", "the step is for another account or step");
  return { id: c.jti };
}

/** Whom a step has to be from and for, and the keys KIFF publishes. */
export interface StepWanted { audience: string; issuer: string; keys: Keys; now: Date }

/** A step of KIFF's of one type, signed for this account and server and a minute at most: its claims. */
export async function checkSigned(token: string | undefined, type: string, tenant: string, want: StepWanted): Promise<{ jti: string; step?: unknown; agent?: unknown; draft?: unknown }> {
  const bad = (why: string) => new DeletionStepError(401, "bad_step", why);
  const parts = (token ?? "").trim().split(".");
  if (parts.length !== 3) throw bad("no signed step from KIFF");
  const [h64, c64, s64] = parts as [string, string, string];
  const header = decode(h64) as { alg?: string; typ?: string; kid?: string } | undefined;
  if (!header || header.typ !== type || header.alg !== ALG || !header.kid) throw bad("not a signed step from KIFF");
  let ok = false;
  try {
    ok = verifySignature(null, Buffer.from(`${h64}.${c64}`), await want.keys(header.kid), Buffer.from(s64, "base64url"));
  } catch { ok = false; }
  if (!ok) throw bad("the step's signature does not verify with a key KIFF publishes");
  const c = decode(c64) as { iss?: unknown; aud?: unknown; iat?: unknown; exp?: unknown; jti?: unknown; tenant?: unknown; step?: unknown; agent?: unknown; draft?: unknown } | undefined;
  if (!c || typeof c.iat !== "number" || typeof c.exp !== "number" || typeof c.jti !== "string" || !c.jti) throw bad("not a signed step from KIFF");
  if (c.iss !== want.issuer) throw bad("the step is not from KIFF");
  if (c.aud !== want.audience) throw bad("the step is for another server");
  if (c.tenant !== tenant) throw bad("the step is for another account or step");
  const iat = c.iat * 1000, exp = c.exp * 1000, t = want.now.getTime();
  if (exp < iat || exp - iat > LIFETIME_MS || iat > t + TOLERANCE_MS) throw bad("the step's lifetime is not one this server accepts");
  if (t >= exp + TOLERANCE_MS) throw bad("the step has expired");
  return { jti: c.jti, step: c.step, agent: c.agent, draft: c.draft };
}

function decode(part: string): unknown {
  try { return JSON.parse(Buffer.from(part, "base64url").toString("utf8")); } catch { return undefined; }
}

/** Whether KIFF's state allows the step now. */
export function allowed(step: KIFFDeletionStep, s: DeletionState, now: Date): boolean {
  if (s.deleted_via === "app") return false;
  if (step === "halt") return s.state === "deleted_pending";
  if (step === "resume") return s.state === "active";
  const ends = Date.parse(s.window_ends ?? "");
  return s.state === "erasing" && Number.isFinite(ends) && ends <= now.getTime();
}

/** KIFF's state for the account, read with the step's own permit. Any failure is a 503: nothing is done. */
export async function readState(kiffBase: string, tenant: string, token: string, net: Fetch): Promise<DeletionState> {
  let res: Response;
  try {
    res = await net(`${kiffBase}/v1/deletion-steps/${encodeURIComponent(tenant)}`, {
      headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new DeletionStepError(503, "state_unread", "KIFF's state for the account couldn't be read; nothing was done");
  }
  if (!res.ok) throw new DeletionStepError(503, "state_unread", "KIFF's state for the account couldn't be read; nothing was done");
  const body = (await res.json().catch(() => undefined)) as Partial<DeletionState> | undefined;
  if (!body || typeof body.state !== "string") throw new DeletionStepError(503, "state_unread", "KIFF's state for the account couldn't be read; nothing was done");
  return {
    state: body.state,
    ...(typeof body.deleted_via === "string" ? { deleted_via: body.deleted_via } : {}),
    ...(typeof body.window_ends === "string" ? { window_ends: body.window_ends } : {}),
  };
}
