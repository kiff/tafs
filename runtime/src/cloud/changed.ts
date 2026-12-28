import { randomBytes } from "node:crypto";

import type { CoachStore } from "./coach.js";
import { errorKind } from "./logsafe.js";

/**
 * The mark that an open computer reads (docs/approvals.md, "Live updates"): it has no push, so it asks whether anything
 * changed since the Home it holds, and reads Home again only then. It says that something changed and never what: no taf, no
 * kind, no time. Two parts, each written new at a change: the account's, for what everybody on it may meet, and the person's
 * own, for what ended in a chat of theirs. The app gets one word made of both, and only ever compares it.
 *
 * Kept under the account's prefix, so deleting the account erases it.
 */
export const changedKey = (tenant: string, subject?: string) => (subject === undefined ? `${tenant}#changed` : `${tenant}#changed#${subject}`);
/** A mark past this is gone, and reads as "none": an app that held the older one reads Home once more. */
export const CHANGED_MS = 30 * 24 * 3600_000;

/**
 * Something changed: for the person, or for the whole account without one. Never in the way of the change: a store that can't
 * take it is logged, and the app hears at its next read of Home.
 */
export async function markChanged(store: Pick<CoachStore, "put">, tenant: string, subject: string | undefined, now: Date): Promise<void> {
  try {
    await store.put(changedKey(tenant, subject), randomBytes(8).toString("hex"), new Date(now.getTime() + CHANGED_MS));
  } catch (err) {
    console.error(JSON.stringify({ event: "changed_not_marked", error: errorKind(err) }));
  }
}

/** The person's mark as it stands. Throws where it can't be read: that's never "nothing changed". */
export async function changedMark(store: Pick<CoachStore, "get">, tenant: string, subject: string): Promise<string> {
  const parts = await Promise.all([store.get(changedKey(tenant)), store.get(changedKey(tenant, subject))]);
  return parts.map((p) => (typeof p === "string" ? p : "none")).join(".");
}
