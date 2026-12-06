/*
 * The first-run welcome sheet, shown once per person. The apps raise it right after a person's first sign-in and never
 * again: not on a later sign-in and not on a new device. So whether a person has seen it is kept here, on their own
 * record (tenant and subject), not on the device. The apps may keep a local copy as a cache, so the sheet never waits on
 * this read. It's a person's, never the account's: someone invited to a company account sees it once too.
 */
import type { CoachStore } from "./coach.js";

/** Kept as long as the consents are: a person who saw it stays seen. */
const WELCOME_KEPT_MS = 10 * 365 * 24 * 3600_000;

/** Where one person's "seen" is kept. */
export const welcomeKey = (tenant: string, subject: string) => `${tenant}#welcome-seen#${subject}`;

/** What the apps read: whether this person has seen the welcome, and when they first did. */
export interface WelcomeView { seen: boolean; seen_at?: string }

/** Whether this person has seen the welcome. Nothing kept, or nothing readable, reads as not seen. */
export async function welcomeOf(store: CoachStore | undefined, tenant: string, subject: string): Promise<WelcomeView> {
  if (!store) return { seen: false };
  const kept = await store.get(welcomeKey(tenant, subject)).catch(() => undefined) as { at?: unknown } | undefined;
  return typeof kept?.at === "string" ? { seen: true, seen_at: kept.at } : { seen: false };
}

/** Records that this person has seen it. The first time stays: seeing it again changes nothing. */
export async function markWelcomeSeen(store: CoachStore, tenant: string, subject: string, now: Date): Promise<WelcomeView> {
  const seen = await welcomeOf(store, tenant, subject);
  if (seen.seen) return seen;
  await store.put(welcomeKey(tenant, subject), { at: now.toISOString() }, new Date(now.getTime() + WELCOME_KEPT_MS));
  return { seen: true, seen_at: now.toISOString() };
}
