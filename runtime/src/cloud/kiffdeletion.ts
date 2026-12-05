import type { Fetch } from "./kiff.js";
import { type Keys, PermitError, verifyPermit } from "./permit.js";

/**
 * An account deleted from KIFF's dashboard (not the app): KIFF's server, not the owner's phone, tells tafs cloud
 * to halt it at once, to resume it on a restore inside the grace window, and to erase it once that window has
 * ended. Each call carries a KIFF permit for exactly one step on one account, and tafs cloud reads the account's
 * state back from KIFF before it acts: a step whose state doesn't match is refused, and a state that can't be
 * read does nothing (the sweep asks again). The app's own deletion, signed on the phone, is never touched here.
 */

export const STEPS = ["halt", "resume", "erase"] as const;
export type KIFFDeletionStep = (typeof STEPS)[number];

/** The tool a deletion permit names, so it can never be taken for one of Coach's calls, nor theirs for this. */
export const PERMIT_TOOL = "kiff_deletion";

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
  put(h: DeletionHalt): Promise<void>;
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
 * The permit checked for exactly this step on this account and audience: KIFF's signature, issuer,
 * audience, tool, the arguments' hash ({step, tenant}), its lifetime, and the tenant and op it names.
 */
export async function checkStep(token: string | undefined, step: KIFFDeletionStep, tenant: string,
  want: { audience: string; issuer: string; keys: Keys; now: Date }): Promise<{ id: string }> {
  let p;
  try {
    p = await verifyPermit(token, { audience: want.audience, tool: PERMIT_TOOL, args: { step, tenant } }, want.keys, want.issuer, want.now);
  } catch (err) {
    if (err instanceof PermitError) throw new DeletionStepError(401, "bad_permit", err.message);
    throw err;
  }
  if (p.tenant !== tenant || p.op !== step) throw new DeletionStepError(401, "bad_permit", "the permit is for another account or step");
  return { id: p.id };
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
