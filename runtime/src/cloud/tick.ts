/**
 * The scheduled tick's sweeps, one after another, each timed. One log line per sweep,
 * `{"event":"sweep","name","accounts","ms"}`, so a tick that grows toward the function's
 * timeout shows which sweep grew, and one that stops partway shows where. A sweep that
 * throws logs `"failed":true` (never its error, which may name an account) and ends the
 * tick as before.
 *
 * The accounts are read once a tick and handed to every sweep, instead of once per sweep. An account
 * whose deletion is accepted (halted, its erasure under way or to be retried) is left out of that
 * list, so no sweep writes for it while it's being erased, even one running beside the deletions
 * sweep in another group. An account the deletions sweep erased in this tick is taken out before
 * the next sweep too (`erasedBy`).
 *
 * The 5-minute rule sends one event per group (`GROUPS`), each its own invocation with its own
 * timeout, run side by side; `{"sweep":"deletions"}` still runs every sweep in one.
 */
import { type Deps, sweepBriefs, sweepConsent, sweepDeletions, sweepDeliveries, sweepFailingSchedules, sweepGoneAPI, sweepHandOvers, sweepHealth, sweepHeld, sweepInstalls, sweepLate, sweepLive, sweepMissionLog, sweepOpenItems, sweepPays, sweepReplies, sweepReviewHalts, sweepSenders, sweepStaleCoach, sweepYourSteps } from "./handler.js";

export type Sweep = [name: string, run: (d: Deps) => Promise<unknown>];

/** The 5-minute sweep's sweeps, in order (tick.ts). */
export const SWEEPS: Sweep[] = [
  ["deletions", sweepDeletions], ["handovers", sweepHandOvers], ["installs", sweepInstalls], ["replies", sweepReplies], ["live_doors", sweepLive], ["deliveries", sweepDeliveries], ["open_items", sweepOpenItems], ["senders", sweepSenders],
  ["failing", sweepFailingSchedules], ["health", sweepHealth], ["held", sweepHeld], ["late", sweepLate], ["your_steps", sweepYourSteps], ["pays", sweepPays],
  ["consent", sweepConsent], ["stale_coach", sweepStaleCoach], ["mission_log", sweepMissionLog], ["briefs", sweepBriefs], ["api_gone", sweepGoneAPI],
  ["review_halts", sweepReviewHalts],
];

/**
 * The tick's groups, each one event of the 5-minute rule, run side by side: about even by the first tick's times,
 * deletions first. Two sweeps that write the same items go in one group (docs/maintaining.md lists what each writes),
 * and so does a new sweep that writes what another does.
 */
export const GROUPS: Record<string, readonly string[]> = {
  // deletions erases a taf's items and open_items lifts their expiry: one group, so never side by side.
  // installs writes a taf's record and its schedules, which handovers (a new version) and deletions write too.
  // senders writes a taf's record too, once for each account.
  // live_doors writes a phone door's mode, which deletions erases with the account: the same group.
  "tick-1": ["deletions", "handovers", "installs", "replies", "live_doors", "deliveries", "open_items", "senders"],
  // api_gone writes only a removed api door's request keys and its own list: no other sweep writes them.
  // review_halts only reads the review accounts' halts and logs: it writes nothing.
  "tick-2": ["failing", "health", "api_gone", "review_halts"],
  "tick-3": ["late", "your_steps", "pays"],
  // held and consent both replay an account's held door messages (replayHeld): one group, so never side by side.
  "tick-4": ["held", "consent"],
  "tick-5": ["stale_coach", "mission_log", "briefs"],
};

/** The sweeps an event runs, in order: one group's, every sweep for "deletions", none for another name. */
export function sweepsFor(event: string, all: Sweep[]): Sweep[] {
  if (event === "deletions") return all;
  const names = GROUPS[event];
  return names ? all.filter(([n]) => names.includes(n)) : [];
}

/** The accounts whose own data the deletions sweep erased: its `tafs` step done. */
export function erasedBy(name: string, result: unknown): string[] {
  if (name !== "deletions" || !Array.isArray(result)) return [];
  return result.flatMap((r: { tenant?: unknown; done?: unknown }) =>
    typeof r?.tenant === "string" && Array.isArray(r.done) && r.done.includes("tafs") ? [r.tenant] : []);
}

export async function tick(d: Deps, sweeps: Sweep[], log: (line: string) => void = console.log): Promise<Record<string, unknown>> {
  // An accepted deletion (not one still waiting on KIFF's accept, which KIFF may drop) is halted: nothing sweeps it.
  const deleting = new Set((await d.deletions?.pending() ?? []).filter((x) => !x.accepting).map((x) => x.tenant));
  let listed = (await d.tafs.tenants()).filter((t) => !deleting.has(t));
  const once: Deps = { ...d, tafs: Object.assign(Object.create(d.tafs) as Deps["tafs"], { tenants: async () => listed }) };
  const out: Record<string, unknown> = {};
  for (const [name, run] of sweeps) {
    const start = Date.now();
    const accounts = listed.length;
    let failed = false;
    try {
      out[name] = await run(once);
      const erased = new Set(erasedBy(name, out[name]));
      if (erased.size > 0) listed = listed.filter((t) => !erased.has(t));
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      log(JSON.stringify({ event: "sweep", name, accounts, ms: Date.now() - start, ...(failed ? { failed } : {}) }));
    }
  }
  return out;
}
