/**
 * Coach's grant (docs/coach-grant.md): what a person lets Coach do in one chat with it, held
 * here, per chat, and checked on every one of Coach's tool calls before the tool runs. The person gives it from the app,
 * signed with the approval key as any approval is (`POST /v1/coach/grant`), as `{mode, hands, tafs, minutes}`:
 *
 * - **mode:** `ask` (Coach proposes each step; only reads and the app drive, whose every request is its own signed
 *   card), `go` (one job: the tafs named, their versions, results, trials and tasks; nothing account-wide), or `admin`
 *   (account-wide, for an owner or admin only, short).
 * - **hands:** which of the four Coach may use: `app` (the tafs app and its setup tools), `web` (websites), `device`
 *   (other apps on the device: none of tafs cloud's tools today) and `connections` (doors and sign-ins).
 * - **ends_at:** when it ends on its own. Stop ends it at once (`POST /v1/coach/grant/stop`).
 *
 * No mode removes a stamp: a Card, money, a first send, a delete, a key, the store, legal, an install are KIFF's and
 * planque's to refuse without the owner's signed answer, whatever the grant says. The grant only narrows what Coach's
 * calls may reach; it never widens what KIFF lets them do. Coach can't give, widen or renew one: only the person's
 * signed request makes one, and a new one for the same chat replaces the old.
 *
 * Every call checked against a grant is a line in the step log of the taf it reached (or the account's, for a call that
 * named none): its time, hand, tool, the mode, the decision and how it ended. Never its arguments or its answer.
 *
 * Until the apps give grants (`TAFS_COACH_GRANT=on`), a chat with no grant works as before. A grant that's there is
 * always held to, flag or not.
 */
import { randomBytes } from "node:crypto";
import type { CoachStore } from "./coach.js";

export const GRANT_MODES = ["ask", "go", "admin"] as const;
export type GrantMode = typeof GRANT_MODES[number];

export const GRANT_HANDS = ["app", "web", "device", "connections"] as const;
export type GrantHand = typeof GRANT_HANDS[number];

/** How far a tool reaches: a read changes nothing; a job's tool acts on the taf it names; an account's on all of them. */
export type Scope = "read" | "drive" | "job" | "account";

export const GRANT = {
  /** The longest each mode may be given for, in minutes: Admin is short, as the owner picks. */
  maxMinutes: { ask: 60, go: 24 * 60, admin: 4 * 60 } satisfies Record<GrantMode, number>,
  /** The most tafs one Go job may name. */
  jobTafs: 10,
  /** A grant's record is kept this long after it ends, so the app can show how it ended. */
  keptMs: 24 * 3600_000,
  /** A step log line is kept this long. */
  stepsKeptMs: 30 * 24 * 3600_000,
  /** The newest lines a step log read gives. */
  stepsShown: 200,
  /** The days a step log read looks back over, newest first, until it has stepsShown lines. */
  stepsDaysRead: 7,
} as const;

/**
 * Each of Coach's tools: the hand it uses and how far it reaches. A tool missing here is refused under any grant, so a
 * new tool must be placed before Coach can call it in a granted chat (the vector's `tools` checks this list).
 */
export const TOOL_REACH: Record<string, { hand: GrantHand; scope: Scope }> = {
  tafs_state: { hand: "app", scope: "read" },
  taf_run: { hand: "app", scope: "read" },
  taf_check: { hand: "app", scope: "read" },
  taf_estimate: { hand: "app", scope: "read" },
  taf_offering: { hand: "app", scope: "read" },
  web_read: { hand: "web", scope: "read" },
  app_look: { hand: "app", scope: "drive" },
  app_act: { hand: "app", scope: "drive" },
  taf_task: { hand: "app", scope: "job" },
  run_stop: { hand: "app", scope: "job" },
  taf_results: { hand: "app", scope: "job" },
  taf_dial: { hand: "app", scope: "job" },
  version_try: { hand: "app", scope: "job" },
  version_install: { hand: "app", scope: "job" },
  taf_door_api: { hand: "connections", scope: "job" },
  taf_phone_line: { hand: "connections", scope: "job" },
  taf_pause: { hand: "app", scope: "account" },
  taf_resume: { hand: "app", scope: "account" },
  taf_labels: { hand: "app", scope: "account" },
  mission_create: { hand: "app", scope: "account" },
  mission: { hand: "app", scope: "account" },
  business_context: { hand: "app", scope: "account" },
};

/** One chat's grant, as tafs cloud keeps it. */
export interface Grant {
  id: string;
  /** The person who signed it: KIFF's subject, the permit's actor on each call. */
  person: string;
  /** Coach's chat it is for (kiff/agents' session). */
  session: string;
  mode: GrantMode;
  hands: GrantHand[];
  /** Go's job: the tafs it may act on, by id. Empty for the other modes. */
  tafs: string[];
  granted_at: string;
  ends_at: string;
  stopped?: { at: string; by: "person" | "replaced" };
}

/** Why a call is refused under the grant, as the step log and the vector say it. */
export const REFUSALS = ["no_grant", "no_chat", "stopped", "ended", "hand_off", "ask_mode", "account_wide", "outside_job", "unknown_tool"] as const;
export type Refusal = typeof REFUSALS[number];

/** What Coach reads for each refusal: why, and what the person can do. Coach never asks for a wider grant itself. */
export const REFUSAL_WORDS: Record<Refusal, string> = {
  no_grant: "this chat has no grant from the person yet: ask them to choose how you work (Ask each step, Go or Admin) in the app",
  no_chat: "this tool isn't told which chat it's in yet, so while the person has a grant it only reads: it never borrows another chat's grant",
  stopped: "the person stopped you in this chat: nothing more is done until they give you a new grant",
  ended: "this chat's grant has ended: the person gives a new one in the app if they want you to go on",
  hand_off: "the person didn't give you this hand in this chat",
  ask_mode: "in Ask each step you only read and propose: the person does each step, or gives you Go for this job",
  account_wide: "Go covers only this job's tafs: account-wide changes (labels, missions, the business text, pausing) need Admin",
  outside_job: "Go covers only the tafs of this job: this taf isn't one of them",
  unknown_tool: "this tool isn't placed in any grant yet, so it can't be used in a granted chat",
};

export type Decision = { allowed: true } | { allowed: false; why: Refusal };

/**
 * Whether one tool call may run, under the chat's grant (none: undefined). `taf` is the taf the call names, as its own
 * id once resolved (undefined: it names none, or none of the account's). `enforce` is `TAFS_COACH_GRANT=on`: without it,
 * a chat with no grant works as before.
 */
export function decide(grant: Grant | undefined, tool: string, taf: string | undefined, now: Date, enforce: boolean): Decision {
  const reach = TOOL_REACH[tool];
  if (!grant) {
    if (!enforce) return { allowed: true };
    if (!reach) return { allowed: false, why: "unknown_tool" };
    return reach.scope === "read" || reach.scope === "drive" ? { allowed: true } : { allowed: false, why: "no_grant" };
  }
  if (grant.stopped) return { allowed: false, why: "stopped" };
  if (now.getTime() >= Date.parse(grant.ends_at)) return { allowed: false, why: "ended" };
  if (!reach) return { allowed: false, why: "unknown_tool" };
  if (!grant.hands.includes(reach.hand)) return { allowed: false, why: "hand_off" };
  // A read changes nothing, and each drive request is its own signed card: both in every mode, on a hand that's on.
  if (reach.scope === "read" || reach.scope === "drive") return { allowed: true };
  if (grant.mode === "ask") return { allowed: false, why: "ask_mode" };
  if (grant.mode === "admin") return { allowed: true };
  if (reach.scope === "account") return { allowed: false, why: "account_wide" };
  return taf && grant.tafs.includes(taf) ? { allowed: true } : { allowed: false, why: "outside_job" };
}

/**
 * A call from a tool that isn't told its chat (kiff/agents' SESSION_ARG): it never borrows a grant, not the person's newest,
 * not their narrowest. While the person holds any live grant (`live`), or grants are on (`enforce`), it's decided as a chat
 * with no grant: reads and the drive only. Otherwise it works as before.
 */
export function decideUntold(tool: string, now: Date, enforce: boolean, live: boolean): Decision {
  if (!enforce && !live) return { allowed: true };
  const reach = TOOL_REACH[tool];
  if (!reach) return { allowed: false, why: "unknown_tool" };
  return reach.scope === "read" || reach.scope === "drive" ? { allowed: true } : { allowed: false, why: "no_chat" };
}

/** Why a grant request is refused, in the person's words: a field, and what it must be. */
export class GrantError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * The grant a signed request asks for, checked whole: a session; a known mode; known hands, at least one, each once; for
 * Go, 1 to 10 of the tafs the person manages (`tafs`), each once; minutes a whole number from 1 to the mode's most; Admin
 * only for the account's owner or an admin (`admin`: the role, and managing every live taf, as KIFF answers it). Coach calls
 * as its own agent, so KIFF never checks the person's own reach on its calls: the grant carries that limit. Anything else in
 * the body is refused, so what's signed is what's kept.
 */
export function grantOf(body: Record<string, unknown>, ctx: { person: string; admin: boolean; tafs: ReadonlySet<string>; now: Date }): Grant {
  const bad = (what: string): never => { throw new GrantError(400, `the grant: ${what}`); };
  const known = new Set(["session", "mode", "hands", "tafs", "minutes"]);
  const extra = Object.keys(body).find((k) => !known.has(k));
  if (extra) bad(`${extra} isn't part of it`);
  const session = typeof body.session === "string" ? body.session : "";
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(session)) bad("session is the chat with Coach it is for");
  const mode = body.mode;
  if (typeof mode !== "string" || !(GRANT_MODES as readonly string[]).includes(mode)) bad(`mode is one of ${GRANT_MODES.join(", ")}`);
  const m = mode as GrantMode;
  if (m === "admin" && !ctx.admin) throw new GrantError(403, "the grant: Admin is for the account's owner or an admin, who manage every taf");
  const hands = body.hands;
  if (!Array.isArray(hands) || hands.length === 0 || new Set(hands).size !== hands.length
    || !hands.every((h) => typeof h === "string" && (GRANT_HANDS as readonly string[]).includes(h))) {
    bad(`hands are one or more of ${GRANT_HANDS.join(", ")}, each once`);
  }
  let tafs: string[] = [];
  if (m === "go") {
    const t = body.tafs;
    if (!Array.isArray(t) || t.length === 0 || t.length > GRANT.jobTafs || new Set(t).size !== t.length || !t.every((x) => typeof x === "string")) {
      bad(`tafs are the job's, 1 to ${GRANT.jobTafs}, each once`);
    }
    const unknown = (t as string[]).find((x) => !ctx.tafs.has(x));
    if (unknown !== undefined) throw new GrantError(403, "the grant: a taf in the job isn't one you manage");
    tafs = t as string[];
  } else if (body.tafs !== undefined) {
    bad("tafs are only for Go");
  }
  const minutes = body.minutes;
  const most = GRANT.maxMinutes[m];
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 1 || minutes > most) bad(`minutes are a whole number from 1 to ${most}`);
  return {
    id: `grant_${randomBytes(9).toString("base64url")}`, person: ctx.person, session, mode: m, hands: hands as GrantHand[], tafs,
    granted_at: ctx.now.toISOString(), ends_at: new Date(ctx.now.getTime() + (minutes as number) * 60_000).toISOString(),
  };
}

export const grantKeys = {
  grant: (tenant: string, person: string, session: string) => `${tenant}#coach-grant#${person}#${session}`,
  /**
   * The chats the person gave grants in on one day (UTC, `YYYY-MM-DD`), appended, kept two days: no grant passes 24 hours,
   * so today's and yesterday's hold every live one, and no list grows past a day's grants.
   */
  live: (tenant: string, person: string, day: string) => `${tenant}#coach-grant-chats#${person}#${day}`,
  /** A taf's step log for one hour (UTC, `YYYY-MM-DDTHH`), so no record nears its size limit; `account` for the calls that named no taf. */
  steps: (tenant: string, taf: string, hour: string) => `${tenant}#coach-steps#${taf}#${hour}`,
};

const keptUntil = (g: Grant) => new Date(Date.parse(g.stopped?.at ?? g.ends_at) + GRANT.keptMs);

/** The chat's grant, kept or ended; undefined when none was given. */
export async function grantFor(store: CoachStore, tenant: string, person: string, session: string): Promise<Grant | undefined> {
  return (await store.get(grantKeys.grant(tenant, person, session))) as Grant | undefined;
}

/** Keeps a new grant for its chat, in place of any before it. */
export async function keepGrant(store: CoachStore, tenant: string, g: Grant): Promise<void> {
  // The chat joins the person's list first, by an atomic append, never a read and rewrite: two grants kept at once both
  // stay, nothing is capped, and a failed append fails before the grant exists, so no live grant is ever unlisted. Its time
  // moves on with each grant, past the longest one's end.
  const at = new Date(g.granted_at);
  if (!g.stopped) await store.append(grantKeys.live(tenant, g.person, dayOf(at)), g.session, new Date(at.getTime() + 2 * 24 * 3600_000));
  await store.put(grantKeys.grant(tenant, g.person, g.session), g, keptUntil(g));
}

/** Stop: the chat's grant ends now, on the server. Stopping one that ended already changes nothing. */
export async function stopGrant(store: CoachStore, tenant: string, person: string, session: string, now: Date): Promise<Grant | undefined> {
  const g = await grantFor(store, tenant, person, session);
  if (!g || g.stopped || now.getTime() >= Date.parse(g.ends_at)) return g;
  const stopped: Grant = { ...g, stopped: { at: now.toISOString(), by: "person" } };
  await keepGrant(store, tenant, stopped);
  return stopped;
}

/** One line of a step log: what was called and how it went, never with what. */
export interface Step {
  at: string;
  tool: string;
  hand: GrantHand | "unknown";
  /** The grant's mode, or `none` for a chat with no grant. */
  mode: GrantMode | "none";
  decision: "allowed" | Refusal;
  /** How an allowed call ended: done, refused by the tool, failed, or a version Coach installed without the owner (line B). */
  outcome?: "done" | "refused_by_tool" | "failed" | "installed_unattended";
}

/** Adds a line to the step log of the taf the call reached, or the account's. */
export async function logStep(store: CoachStore, tenant: string, taf: string | undefined, step: Step, now: Date): Promise<void> {
  await store.append(grantKeys.steps(tenant, taf ?? "account", hourOf(now)), step, new Date(now.getTime() + GRANT.stepsKeptMs));
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const hourOf = (d: Date) => d.toISOString().slice(0, 13);

/**
 * A step log's newest lines, newest last, at most GRANT.stepsShown, over the last GRANT.stepsDaysRead days: read a day of
 * hours at a time, newest day first, stopping once it has enough.
 */
export async function stepsOf(store: CoachStore, tenant: string, taf: string, now: Date): Promise<Step[]> {
  const hour = 3600_000;
  let kept: Step[] = [];
  for (let day = 0; day < GRANT.stepsDaysRead && kept.length < GRANT.stepsShown; day++) {
    const hours = Array.from({ length: 24 }, (_, i) => hourOf(new Date(now.getTime() - (day * 24 + 23 - i) * hour)));
    const lists = await Promise.all(hours.map((h) => store.get(grantKeys.steps(tenant, taf, h))));
    kept = [...lists.flatMap((l) => (Array.isArray(l) ? (l as Step[]) : [])), ...kept];
  }
  return kept.slice(-GRANT.stepsShown);
}

/**
 * Whether the person holds any live grant, in any chat: read for a call that isn't told its chat, which is then held to reads
 * (decideUntold). Every chat they've given a grant in is listed, each read back through its own record, so a stopped or
 * ended one isn't live and a live one is never missed.
 */
export async function liveGrant(store: CoachStore, tenant: string, person: string, now: Date): Promise<boolean> {
  const days = [dayOf(now), dayOf(new Date(now.getTime() - 24 * 3600_000))];
  const lists = await Promise.all(days.map((d) => store.get(grantKeys.live(tenant, person, d))));
  for (const chat of new Set(lists.flatMap((l) => (Array.isArray(l) ? (l as string[]) : [])))) {
    const g = await grantFor(store, tenant, person, chat);
    if (g && !g.stopped && now.getTime() < Date.parse(g.ends_at)) return true;
  }
  return false;
}

/**
 * Install line B (the owner's pick): when Coach may install a version without the owner, under its chat's grant. Every
 * condition must hold, each read fresh on the server and failing closed; otherwise the install waits for the owner, as
 * today. A Card is a stamp in every mode, so a version that carries any Card draft waits, `window` included.
 */
export interface UnattendedInstall {
  /** The chat's grant reaches this taf's changes: Go with it in the job, or Admin, on the `app` hand. */
  granted: boolean;
  /** The version's change, as versionChange works it out now: `words` (only its instructions) and `tap`. */
  change: { kind: "words" | "narrow" | "widen"; confirm: "tap" | "fingerprint" } | undefined;
  /** Whether the version carries a Card draft of its own. */
  draft: boolean;
  /**
   * Whether the Cards the version last ran under, as KIFF recorded them, aren't the Cards in force at the same revisions:
   * the owner's install restores those first (`/live`), so line B never installs it. False only when it has none recorded,
   * or the same ones.
   */
  cardsMoved: boolean;
  /**
   * A trial of this very version (its own sources and settings), as KIFF counts it: ended, how many calls it ran, and how
   * many it refused, KIFF's and planque's alike. Undefined: none, or unread.
   */
  trial: { n: number; ended: boolean; calls: number; refused: number } | undefined;
  /** The version's number. */
  n: number;
  /** Whether a Card in force pays or buys (a money quantity, a payment or purchase action). Undefined: unread. */
  money: boolean | undefined;
  /** A switch under way, or the account halted. */
  busy: boolean;
}

/** Why an install waits for the owner. */
export const INSTALL_WAITS = ["not_granted", "change_unread", "widens", "card_draft", "cards_moved", "no_clean_trial", "money", "money_unread", "busy"] as const;
export type InstallWait = typeof INSTALL_WAITS[number];

/** Whether Coach may install the version itself, or why it waits for the owner, in that order. */
export function unattendedInstall(i: UnattendedInstall): { unattended: true } | { unattended: false; why: InstallWait } {
  // Each field is compared to its one passing value, never read as truthy or falsy: a field missing, null or of another
  // kind (a string "yes", NaN) waits for the owner, so the rule fails closed whatever reaches it.
  const wait = (why: InstallWait) => ({ unattended: false as const, why });
  const x = i as unknown as Record<string, unknown> | null | undefined;
  if (!x || typeof x !== "object" || x.granted !== true) return wait("not_granted");
  if (x.busy !== false) return wait("busy");
  const change = x.change as Record<string, unknown> | null | undefined;
  if (!change || typeof change !== "object") return wait("change_unread");
  if (x.draft !== false) return wait("card_draft");
  if (change.kind !== "words" || change.confirm !== "tap") return wait("widens");
  if (x.cardsMoved !== false) return wait("cards_moved");
  const trial = x.trial as Record<string, unknown> | null | undefined;
  if (!trial || typeof trial !== "object" || trial.n !== x.n || !Number.isInteger(x.n) || trial.ended !== true
    || !Number.isInteger(trial.calls) || (trial.calls as number) < 1 || trial.refused !== 0) return wait("no_clean_trial");
  if (x.money !== true && x.money !== false) return wait("money_unread");
  if (x.money) return wait("money");
  return { unattended: true };
}
