import { type Fetch, KIFF_API, KIFFError, sessionRefusal } from "./kiff.js";

/**
 * GET /v1/ready: the Get tafs ready checklist for the person asking (contracts/tafs-ready.json). Each step is read from
 * the record that answers it, with the person's own session, and is only ever done, todo or unknown: unknown when that
 * record couldn't be read, never done. No words: a step's title and button are the apps' own strings.
 */

/** The steps, in the order the apps draw them. */
export const READY_STEPS = ["plan", "alerts", "app", "job", "card", "chrome", "computer", "watch"] as const;
export type ReadyStep = (typeof READY_STEPS)[number];
export type StepState = "done" | "todo" | "unknown";

/** The steps that aren't counted in `left`. */
const OPTIONAL: ReadonlySet<ReadyStep> = new Set(["chrome", "computer", "watch"]);

/** The platforms KIFF names a paired computer by. */
export const COMPUTER_PLATFORMS: ReadonlySet<string> = new Set(["macos", "windows", "linux"]);

export interface ReadyAnswer {
  steps: Array<{ id: ReadyStep; state: StepState; optional?: true }>;
  /** The counted steps that aren't done (unknown counts as not done). */
  left: number;
}

/** The answer from each step's state. */
export function readyAnswer(states: Record<ReadyStep, StepState>): ReadyAnswer {
  const steps = READY_STEPS.map((id) => ({ id, state: states[id], ...(OPTIONAL.has(id) ? { optional: true as const } : {}) }));
  return { steps, left: steps.filter((s) => !s.optional && s.state !== "done").length };
}

/** A step's state from the check that answers it: a check that fails is unknown, never done. */
export async function settle(check: () => Promise<boolean>): Promise<StepState> {
  try {
    return (await check()) ? "done" : "todo";
  } catch {
    return "unknown";
  }
}

/** The person's devices that approve on this account, as KIFF lists them (GET /v1/me/devices): their platforms alone. */
export async function readDevicePlatforms(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string[]> {
  const res = await doFetch(`${base}/v1/me/devices`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  if (!res.ok) throw new KIFFError(502, `KIFF answered ${res.status} for the devices`);
  const got = (await res.json()) as { devices?: unknown };
  if (!Array.isArray(got.devices)) throw new KIFFError(502, "KIFF's devices could not be read");
  return got.devices.map((d) => (d && typeof d === "object" && typeof (d as { platform?: unknown }).platform === "string" ? (d as { platform: string }).platform : ""));
}
