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

/**
 * What the apps read: `show` is true only until this person's first Let's go, then false with when that was. An app
 * that finds no `show` (an older tafs cloud, a 404) draws no sheet.
 */
export interface WelcomeView { show: boolean; seen_at?: string }

/**
 * Whether to show this person the welcome. Nothing kept means not seen yet: show it. A read that fails, or no store,
 * shows nothing: missing the sheet once is better than showing it to someone who has seen it.
 */
export async function welcomeOf(store: CoachStore | undefined, tenant: string, subject: string): Promise<WelcomeView> {
  if (!store) return { show: false };
  let kept: { at?: unknown } | undefined;
  try {
    kept = await store.get(welcomeKey(tenant, subject)) as { at?: unknown } | undefined;
  } catch {
    return { show: false };
  }
  return typeof kept?.at === "string" ? { show: false, seen_at: kept.at } : { show: true };
}

/**
 * Records that this person has seen it. The first time stays: seeing it again changes nothing. A read that fails throws,
 * so the route answers an error and the app tries again: never "seen" without it kept, or the sheet would show again.
 */
export const markWelcomeSeen = (store: CoachStore, tenant: string, subject: string, now: Date): Promise<WelcomeView> => markSeen(store, welcomeKey(tenant, subject), now);

/** Where it's kept that one person has read what their fingerprint says. */
export const yesKey = (tenant: string, subject: string) => `${tenant}#yes-seen#${subject}`;

/**
 * Whether to show this person what their fingerprint says, before the first one we ask of them (contracts/flows/welcome.json,
 * its page `yes`). Kept once per person, as the welcome is, but unread the other way round: a second reading costs them
 * nothing, and a fingerprint asked for with no word of what it does is what the page is there to end. So only "seen", read
 * whole, hides it.
 */
export async function yesOf(store: CoachStore | undefined, tenant: string, subject: string): Promise<WelcomeView> {
  const kept = await store?.get(yesKey(tenant, subject)).catch(() => undefined) as { at?: unknown } | undefined;
  return typeof kept?.at === "string" ? { show: false, seen_at: kept.at } : { show: true };
}

/** Records that they've read it, as markWelcomeSeen does. */
export const markYesSeen = (store: CoachStore, tenant: string, subject: string, now: Date): Promise<WelcomeView> => markSeen(store, yesKey(tenant, subject), now);

/** Where it's kept that one person has given their first Card yes, as KIFF told tafs cloud of it (`/v1/me/kiff-yes`). */
export const cardYesKey = (tenant: string, subject: string) => `${tenant}#card-yes#${subject}`;

/** What the apps read of the page about a first Card (contracts/flows/welcome.json, `first_card`): its `tafs_approved` is 0 while `show`. */
export interface FirstCardView { show: boolean; approved_at?: string }

/**
 * Whether to show this person the page about their first Card: until tafs cloud has heard of a Card yes of theirs, from
 * KIFF's own word of it, whatever app it was given on, so no app counts it from its own list. A read that fails shows it,
 * as the yes page does: a second reading costs nothing. A yes given before this mark was kept has none.
 */
export async function firstCardOf(store: CoachStore | undefined, tenant: string, subject: string): Promise<FirstCardView> {
  const kept = await store?.get(cardYesKey(tenant, subject)).catch(() => undefined) as { at?: unknown } | undefined;
  return typeof kept?.at === "string" ? { show: false, approved_at: kept.at } : { show: true };
}

/** Keeps a person's first Card yes, once: a later one keeps the first's time. */
export async function markCardYes(store: CoachStore, tenant: string, subject: string, now: Date): Promise<void> {
  await markSeen(store, cardYesKey(tenant, subject), now);
}

async function markSeen(store: CoachStore, key: string, now: Date): Promise<WelcomeView> {
  const kept = await store.get(key) as { at?: unknown } | undefined;
  if (typeof kept?.at === "string") return { show: false, seen_at: kept.at };
  await store.put(key, { at: now.toISOString() }, new Date(now.getTime() + WELCOME_KEPT_MS));
  return { show: false, seen_at: now.toISOString() };
}
