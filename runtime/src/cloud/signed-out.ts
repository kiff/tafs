import type { CoachStore } from "./coach.js";
import type { AccountConnection } from "./connections.js";

/**
 * Which of an account's tafs have an app signed out, as planque last said it on a person's own session (a Home, a Coach
 * chat's start, a connection approved): Coach reads its tafs with no such session (tafs_state), and sent a person to a taf
 * whose app was signed out, saying how much it could still do that day (29 Dec). Kept whole for the account each time, so
 * one signed in again goes with the next read.
 */
export const signedOutKey = (tenant: string) => `${tenant}#signed-out`;

/** Past this it's no longer said either way: nobody has opened tafs since. */
export const SIGNED_OUT_KEPT_MS = 24 * 3600_000;

/** Per KIFF agent, the names of its signed-out apps as planque gives them (connections.ts signedOutApp), each once; and when that was read. */
export interface SignedOut { agents: Record<string, string[]>; at: string }

export function signedOutOf(conns: ReadonlyArray<Pick<AccountConnection, "agent" | "vendor" | "status">>, now: Date): SignedOut {
  const agents: Record<string, string[]> = {};
  for (const c of conns) {
    if (c.status !== "needs_reconnect" || !c.agent) continue;
    agents[c.agent] = [...new Set([...(agents[c.agent] ?? []), c.vendor || "an app"])].sort();
  }
  return { agents, at: now.toISOString() };
}

/** Keeps them from a list just read with the person's session. Never fails what it rides on. */
export async function keepSignedOut(store: CoachStore | undefined, tenant: string, conns: ReadonlyArray<Pick<AccountConnection, "agent" | "vendor" | "status">>, now: Date): Promise<void> {
  if (!store) return;
  await store.put(signedOutKey(tenant), signedOutOf(conns, now), new Date(now.getTime() + SIGNED_OUT_KEPT_MS)).catch(() => undefined);
}

/** What's kept, or undefined when nobody read it in the last day, or it can't be read now: then nothing is said of it. */
export async function keptSignedOut(store: CoachStore | undefined, tenant: string, now: Date): Promise<SignedOut | undefined> {
  const kept = await store?.get(signedOutKey(tenant)).catch(() => undefined) as SignedOut | undefined;
  return kept?.agents && now.getTime() - Date.parse(kept.at) < SIGNED_OUT_KEPT_MS ? kept : undefined;
}
