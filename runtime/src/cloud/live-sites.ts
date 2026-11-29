import type { CoachStore } from "./coach.js";
import type { AccountConnection } from "./connections.js";

/**
 * The sites each taf's browser connections are signed for, as planque lists the account's connected ones, kept for the
 * moment a version is made: tafs cloud makes it from Coach's result with no person's session, so it can't read planque
 * then. Read with the person's own session wherever tafs cloud has one and reads the list anyway (a Coach conversation's
 * start, an approval the phone reports, the taf's setup), and kept whole for the account each time, so a removed or
 * replaced connection's sites go with the next read. A version's instructions are checked against them
 * (instruction-sites.ts).
 */

export const liveSitesKey = (tenant: string) => `${tenant}#browser-sites`;

/** Kept past any conversation it was read in; each read replaces it. */
export const LIVE_SITES_KEPT_MS = 400 * 24 * 3600_000;

/** Per KIFF agent: its connected browser connections' sites (lower case, each once), or "any" for one signed for any public site. */
export interface LiveSites { agents: Record<string, string[] | "any">; at: string }

export function liveSitesOf(conns: ReadonlyArray<AccountConnection>, now: Date): LiveSites {
  const agents: Record<string, string[] | "any"> = {};
  for (const c of conns) {
    if (c.kind !== "browser" || c.status !== "connected" || !c.agent) continue;
    if (c.any_site || agents[c.agent] === "any") { agents[c.agent] = "any"; continue; }
    agents[c.agent] = [...new Set([...((agents[c.agent] as string[] | undefined) ?? []), ...(c.sites ?? [])])].sort();
  }
  return { agents, at: now.toISOString() };
}

/** Keeps the account's live sites from a list just read with the person's session. Never fails what it rides on. */
export async function keepLiveSites(store: CoachStore | undefined, tenant: string, conns: ReadonlyArray<AccountConnection>, now: Date): Promise<void> {
  if (!store) return;
  await store.put(liveSitesKey(tenant), liveSitesOf(conns, now), new Date(now.getTime() + LIVE_SITES_KEPT_MS)).catch(() => undefined);
}

/**
 * The live sites kept for an agent: its sites, "any", [] when the account was read and the agent has no connected browser
 * connection, or undefined when the account hasn't been read since this was kept. Throws when the store can't be read.
 */
export async function keptLiveSites(store: CoachStore, tenant: string, agent: string): Promise<string[] | "any" | undefined> {
  const kept = (await store.get(liveSitesKey(tenant))) as LiveSites | undefined;
  if (!kept) return undefined;
  return kept.agents?.[agent] ?? [];
}
