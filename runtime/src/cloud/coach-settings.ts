/**
 * A person's Coach settings (docs/coach-grant.md#settings): how a chat with Coach starts, as the settings page on
 * app.kiff.dev shows and changes them, and as the apps show them read-only, with a link to that page.
 *
 * Settings give Coach nothing. They are what the app's grant sheet starts from: the mode, the hands and how long. Each
 * chat's grant is still given by the person, signed with the approval key (`POST /v1/coach/grant`), and only a grant
 * lets Coach act. So a change here needs the person's own session and nothing more, and a setting can never say more
 * than a grant could: Admin is a default only for whoever may give Admin.
 *
 * The page's other parts are fixed, and only read here: the stamps, which no mode and no setting removes, and where a
 * taf's step log is.
 */
import { GRANT, GRANT_HANDS, GRANT_MODES, type GrantHand, type GrantMode } from "./grant.js";
import type { CoachStore } from "./coach.js";

/** How a person's chats with Coach start. */
export interface CoachSettings {
  mode: GrantMode;
  hands: GrantHand[];
  /** How long a grant runs, in minutes, at most the mode's longest. */
  minutes: number;
}

/**
 * The stamps, in work#229's order: each is refused by KIFF or planque without the owner's signed answer, in every
 * mode, Admin included. Listed so the page shows them as ones that can't be switched off; never read from settings.
 */
export const STAMPS = ["money_and_cards", "first_send", "deletes", "sign_ins_and_keys", "store", "legal_and_owner", "install"] as const;

/** The hands Coach has tools for today: `device` (other apps on the device) has none yet, so it's never on by default. */
const DEFAULT_HANDS: GrantHand[] = ["app", "web", "connections"];

/** The default minutes for each mode: an hour, as short as Admin's own default. */
const DEFAULT_MINUTES = 60;

/**
 * What a person gets when they never changed their settings (the owner's 14:16): Admin for whoever may give it, Go for
 * everyone else.
 */
export function defaultSettings(mayAdmin: boolean): CoachSettings {
  return { mode: mayAdmin ? "admin" : "go", hands: [...DEFAULT_HANDS], minutes: DEFAULT_MINUTES };
}

/** Why a settings change is refused: the field, and what it must be. */
export class SettingsError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * The settings a change asks for, checked whole, as `grantOf` checks a grant: a known mode, Admin only for whoever may
 * give it; known hands, at least one, each once; minutes a whole number from 1 to the mode's most. Anything else in the
 * body is refused.
 */
export function settingsOf(body: Record<string, unknown>, mayAdmin: boolean): CoachSettings {
  const bad = (what: string): never => { throw new SettingsError(400, `the settings: ${what}`); };
  const extra = Object.keys(body).find((k) => !["mode", "hands", "minutes"].includes(k));
  if (extra) bad(`${extra} isn't part of them`);
  const mode = body.mode;
  if (typeof mode !== "string" || !(GRANT_MODES as readonly string[]).includes(mode)) bad(`mode is one of ${GRANT_MODES.join(", ")}`);
  const m = mode as GrantMode;
  if (m === "admin" && !mayAdmin) throw new SettingsError(403, "the settings: Admin is for the account's owner or an admin");
  const hands = body.hands;
  if (!Array.isArray(hands) || hands.length === 0 || new Set(hands).size !== hands.length
    || !hands.every((h) => typeof h === "string" && (GRANT_HANDS as readonly string[]).includes(h))) {
    bad(`hands are one or more of ${GRANT_HANDS.join(", ")}, each once`);
  }
  const minutes = body.minutes;
  const most = GRANT.maxMinutes[m];
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > most) bad(`minutes are a whole number from 1 to ${most}`);
  // In GRANT_HANDS' order, so the same choice always reads the same.
  return { mode: m, hands: GRANT_HANDS.filter((h) => (hands as string[]).includes(h)), minutes: minutes as number };
}

/** Settings are kept until changed: a store entry needs an end, so a far one, moved on every change. */
const KEPT_MS = 5 * 365 * 24 * 3600_000;

export const settingsKey = (tenant: string, person: string) => `${tenant}#coach-settings#${person}`;

/**
 * The person's settings as they stand: their own, or the default when they never changed them. Kept settings that say
 * more than the person may now give (Admin, after they stopped being an admin) read as the default, never as kept.
 */
export async function settingsFor(store: CoachStore, tenant: string, person: string, mayAdmin: boolean): Promise<{ settings: CoachSettings; changed: boolean }> {
  const kept = (await store.get(settingsKey(tenant, person))) as Record<string, unknown> | undefined;
  if (kept) {
    try {
      return { settings: settingsOf(kept, mayAdmin), changed: true };
    } catch {
      // Kept under rules that no longer hold for this person: the default, which never says more than they may.
    }
  }
  return { settings: defaultSettings(mayAdmin), changed: false };
}

export async function keepSettings(store: CoachStore, tenant: string, person: string, s: CoachSettings, now: Date): Promise<void> {
  await store.put(settingsKey(tenant, person), s, new Date(now.getTime() + KEPT_MS));
}

/**
 * The page's answer: the person's settings, what each mode may be set to for them, the hands, and the stamps. Ids only:
 * the page and the apps word them, in the person's language.
 */
export function settingsView(s: CoachSettings, changed: boolean, mayAdmin: boolean) {
  return {
    settings: s,
    changed,
    modes: GRANT_MODES.map((id) => ({ id, max_minutes: GRANT.maxMinutes[id], allowed: id !== "admin" || mayAdmin })),
    hands: GRANT_HANDS.map((id) => ({ id, tools: id !== "device" })),
    stamps: [...STAMPS],
  };
}
