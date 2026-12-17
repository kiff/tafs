import type { AccountConnection } from "./connections.js";
import { type Lang, wordsIn } from "./words/index.js";

/**
 * Needs you's reconnects: an app connection a taf uses that needs its owner to sign in again (planque's
 * `needs_reconnect`), one per taf and app, as the brief's connection decision is (brief.ts connectionDecision). The brief
 * counts it as urgent, so Needs you lists it too: every count the person sees leads to its row.
 *
 * - Only for the tafs this person manages, as signing in again needs that; a viewer is given none and counts none.
 * - `entry` is the Connect-apps entry the sign-in starts from, as planque names it, so Sign in again opens that sign-in,
 *   as the Connect-apps row does. Absent when planque names none: the app then opens Connect apps.
 * - The brief's own words, so nothing new is translated.
 */
export interface ReconnectItem {
  kind: "reconnect";
  /** Stable, the brief decision's own id: `connection:<taf>:<vendor>`. */
  id: string;
  taf: { id: string; name: string };
  vendor: string;
  entry?: string;
  words: { title: string; line: string; sign_in: string };
}

export function reconnectsOf(
  conns: readonly Pick<AccountConnection, "agent" | "vendor" | "status" | "entry">[],
  tafs: ReadonlyArray<{ id: string; name: string; kiffAgent: string }>,
  lang: Lang,
): ReconnectItem[] {
  const w = wordsIn(lang);
  const byAgent = new Map(tafs.map((t) => [t.kiffAgent, t]));
  const out = new Map<string, ReconnectItem>();
  for (const c of conns) {
    const t = byAgent.get(c.agent);
    if (!t || c.status !== "needs_reconnect" || !c.vendor) continue;
    const id = `connection:${t.id}:${c.vendor}`;
    // One per taf and app: the one that names its sign-in's entry, if any.
    if (out.has(id) && (out.get(id)!.entry || !c.entry)) continue;
    out.set(id, {
      kind: "reconnect", id, taf: { id: t.id, name: t.name }, vendor: c.vendor, ...(c.entry ? { entry: c.entry } : {}),
      words: { title: w.brief_connection_question(c.vendor), line: w.brief_connection_meanwhile(t.name, c.vendor), sign_in: w.brief_sign_in_again },
    });
  }
  return [...out.values()];
}
