import type { CaseStatus } from "./doors/cases.js";
import type { Run } from "./agents.js";
import type { Words } from "./words/index.js";
import { pausedOn } from "./paused.js";

/**
 * "What I'm handling": the taf's open work, served beside its chat (`handling` on GET /v1/tafs/{id}/conversation), so the
 * person reads what the taf is on without opening Activity: a running list, never a to-do screen. It's one
 * block of the chat: behind its own switch (TAFS_CHAT_HANDLING, off by default), computed from the cases and the paused
 * runs on each read, never stored, so it can't drift, and it reads no other block's output.
 *
 * Each item's `line` is tafs cloud's own words for its state, in the person's language, never a stranger's: no writer's
 * name, subject or words, and no taf's reason. The apps open the item by its id for the rest.
 */

/** The most items one read serves: the rest are counted in `more`, so one busy door never makes every read heavy. */
export const HANDLING_MAX = 20;

/** An open case, as the case list gives it: closed and handled cases aren't open. */
export interface OpenCase {
  id: string;
  status: CaseStatus;
  at: string;
  /** The door's channel in the person's language, as the case list words it ("email", "WhatsApp"): none when it can't be named. */
  channel?: string;
  /** The case's handle in the person's language ("Case 12"): none until it has a number. */
  handle?: string;
}

export interface HandlingItem {
  /** The case's or the run's id. */
  item: string;
  kind: "case" | "run";
  /** What the item waits on: the person, the taf, or the other side. */
  state: "waiting_on_you" | "working" | "waiting_on_them";
  /** tafs cloud's words for that state, in the person's language. */
  line: string;
  /** When the item last moved (RFC 3339). */
  since: string;
  /**
   * A case's door, in the person's language ("email", or the app's own name): for the apps' "From {door}". Never the
   * writer, the subject or an address; absent on a run, and on a case whose door can't be named.
   */
  door?: string;
  /** A case's handle ("Case 12"), tafs cloud's words that name it with no writer's: none on a run, or a case without one. */
  handle?: string;
}

/** The chat's line: every open item, those that need the person, and tafs cloud's words for both ("Handling 11 · 2 need you"). */
export interface HandlingCount { open: number; need_you: number; line: string }

export interface Handling { handling: HandlingItem[]; more: number; handling_count?: HandlingCount }

const OPEN: ReadonlySet<CaseStatus> = new Set(["waiting_on_you", "working", "waiting_on_them"]);

/**
 * The list, from the taf's cases and its runs. A run paused on the person is listed once, as a run, unless a case already
 * stands for it (`caseRuns`, the runs a case started): then the case says it. Items that wait on the person come first, then
 * the rest, each newest first; at most HANDLING_MAX, the rest counted.
 */
export function handlingOf(cases: readonly OpenCase[], runs: readonly Pick<Run, "id" | "status" | "updated" | "requirements">[], caseRuns: ReadonlySet<string>, w: Words): Handling {
  const lineOf: Record<HandlingItem["state"], string> = {
    waiting_on_you: w.case_state_waiting_on_you,
    working: w.case_state_working,
    waiting_on_them: w.case_state_waiting_on_them,
  };
  const items: HandlingItem[] = [
    ...cases.filter((c) => OPEN.has(c.status)).map((c) => {
      const state = c.status as HandlingItem["state"];
      return { item: c.id, kind: "case" as const, state, line: lineOf[state], since: c.at, ...(c.channel ? { door: c.channel } : {}), ...(c.handle ? { handle: c.handle } : {}) };
    }),
    ...runs.filter((r) => r.status === "PAUSED" && !caseRuns.has(r.id))
      .map((r) => {
        // Paused on the person needs them; paused on nothing but the vendor's event waits on them (paused.ts).
        const state = pausedOn(r) === "you" ? "waiting_on_you" as const : "waiting_on_them" as const;
        return { item: r.id, kind: "run" as const, state, line: lineOf[state], since: r.updated };
      }),
  ];
  const first = (i: HandlingItem) => (i.state === "waiting_on_you" ? 0 : 1);
  items.sort((a, b) => first(a) - first(b) || b.since.localeCompare(a.since));
  return { handling: items.slice(0, HANDLING_MAX), more: Math.max(0, items.length - HANDLING_MAX) };
}

/** Where a row of the full page opens: the case, or the taf's Activity at the run. */
/**
 * Where a row opens. A run waiting on the person opens Needs you at its card, where its answer is: Activity is a record
 * with no buttons. A run waiting on someone else has nothing for the person to do, so it opens its
 * record in Activity.
 */
export type HandlingOpen = { screen: "case"; taf: string; case: string } | { screen: "needs_you"; taf: string; run: string; hold?: string } | { screen: "activity"; taf: string; run: string };

/** The hold a run waiting on the person waits on first: KIFF's id for its first unanswered held call, none for a card. */
function holdOf(r: Pick<Run, "requirements">): string | undefined {
  return (r.requirements ?? []).find((q) => !q.answered && q.kind !== "card" && q.kind !== "event" && q.exception)?.exception;
}

/** A row of the full page: the chat's item, with closed cases too, and where tapping it goes. */
export interface HandlingRow extends Omit<HandlingItem, "state"> {
  state: HandlingItem["state"] | "handled" | "closed";
  open: HandlingOpen;
}

export type HandlingGroupID = "need_you" | "today" | "this_week" | "earlier";
export interface HandlingGroup { group: HandlingGroupID; title: string; items: HandlingRow[] }
export interface HandlingPage { groups: HandlingGroup[]; next?: string }

/** The most rows one page of the full page serves, and how many when the app names none: every list pages at 20. */
export const HANDLING_PAGE_MAX = 20;
export const HANDLING_PAGE_DEFAULT = 20;

/** A cursor tafs cloud didn't make: the route answers 400. */
export class HandlingCursorError extends Error {}

/** The chat's line: every open item, and those that need the person. */
export function handlingCountOf(cases: readonly OpenCase[], runs: readonly Pick<Run, "id" | "status" | "updated" | "requirements">[], caseRuns: ReadonlySet<string>): { open: number; need_you: number } {
  const items = openItems(cases, runs, caseRuns);
  return { open: items.length, need_you: items.filter((i) => i.state === "waiting_on_you").length };
}

/** The open cases and the runs paused on the person or the other side, a run listed once (as its case when one stands for it). */
function openItems(cases: readonly OpenCase[], runs: readonly Pick<Run, "id" | "status" | "updated" | "requirements">[], caseRuns: ReadonlySet<string>) {
  return [
    ...cases.filter((c) => OPEN.has(c.status)).map((c) => ({ state: c.status as HandlingItem["state"] })),
    ...runs.filter((r) => r.status === "PAUSED" && !caseRuns.has(r.id)).map((r) => ({ state: pausedOn(r) === "you" ? "waiting_on_you" as const : "waiting_on_them" as const })),
  ];
}

/**
 * The running list's full page: the items that need the person first, then every other, closed cases included, newest
 * first, 20 to a page, in tafs cloud's groups: today and this week in the
 * account's time zone (the day a Card's day is), the week starting on the person's locale's first day (CLDR), and the
 * rest earlier. The cursor is a keyset on (since, item) and the part it ended in, so a newer item never shifts a later page. The apps draw the
 * titles and never count a week themselves. Each row opens its item.
 */
export function handlingPage(input: {
  taf: string;
  cases: readonly OpenCase[];
  runs: readonly Pick<Run, "id" | "status" | "updated" | "requirements">[];
  caseRuns: ReadonlySet<string>;
  w: Words;
  titles: Record<HandlingGroupID, string>;
  now: Date;
  zone: string;
  lang: string;
  cursor?: string;
  limit?: number;
}): HandlingPage {
  const { taf, w } = input;
  const lineOf: Record<HandlingRow["state"], string> = {
    waiting_on_you: w.case_state_waiting_on_you,
    working: w.case_state_working,
    waiting_on_them: w.case_state_waiting_on_them,
    handled: w.case_state_handled,
    closed: w.case_state_closed,
  };
  const rows: HandlingRow[] = [
    ...input.cases.map((c) => ({
      item: c.id, kind: "case" as const, state: c.status, line: lineOf[c.status], since: c.at,
      ...(c.channel ? { door: c.channel } : {}), ...(c.handle ? { handle: c.handle } : {}), open: { screen: "case" as const, taf, case: c.id },
    })),
    ...input.runs.filter((r) => r.status === "PAUSED" && !input.caseRuns.has(r.id)).map((r) => {
      const state = pausedOn(r) === "you" ? "waiting_on_you" as const : "waiting_on_them" as const;
      const hold = holdOf(r);
      const open: HandlingOpen = state === "waiting_on_you" ? { screen: "needs_you", taf, run: r.id, ...(hold ? { hold } : {}) } : { screen: "activity", taf, run: r.id };
      return { item: r.id, kind: "run" as const, state, line: lineOf[state], since: r.updated, open };
    }),
  ];
  // By code unit, as the cursor's filter below compares: ids are base64url and mix case, and a locale's order would
  // put a row on neither side of the cursor.
  const unit = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  const newest = (a: HandlingRow, b: HandlingRow) => unit(b.since, a.since) || unit(b.item, a.item);
  const after = input.cursor === undefined ? undefined : readCursor(input.cursor);
  const limit = Math.min(HANDLING_PAGE_MAX, Math.max(1, Math.trunc(input.limit ?? HANDLING_PAGE_DEFAULT) || 1));
  // One order: what needs the person first, then the rest, each newest first; a page is the next `limit` of it, so
  // Needs you counts in the page and goes on to the next one past it. The cursor names the last row served and its part.
  const older = (r: HandlingRow) => !after || r.since < after.since || (r.since === after.since && r.item < after.item);
  const needs = rows.filter((r) => r.state === "waiting_on_you").sort(newest).filter((r) => !after || (after.need && older(r)));
  const rest = rows.filter((r) => r.state !== "waiting_on_you").sort(newest).filter((r) => !after || after.need || older(r));
  const all = [...needs, ...rest];
  const shown = all.slice(0, limit);
  const groups: HandlingGroup[] = [];
  const dayOf = calendar(input.now, input.zone, input.lang);
  for (const r of shown) {
    const g = r.state === "waiting_on_you" ? "need_you" as const : dayOf(r.since);
    const last = groups.at(-1);
    if (last?.group === g) last.items.push(r);
    else groups.push({ group: g, title: input.titles[g], items: [r] });
  }
  const end = shown.at(-1);
  return { groups, ...(end && all.length > limit ? { next: makeCursor(end) } : {}) };
}

function makeCursor(r: HandlingRow): string {
  return Buffer.from(JSON.stringify({ s: r.since, i: r.item, ...(r.state === "waiting_on_you" ? { n: 1 } : {}) })).toString("base64url");
}

function readCursor(c: string): { since: string; item: string; need: boolean } {
  try {
    const v = JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as { s?: unknown; i?: unknown; n?: unknown };
    if (typeof v.s === "string" && typeof v.i === "string" && !Number.isNaN(Date.parse(v.s))) return { since: v.s, item: v.i, need: v.n === 1 };
  } catch { /* below */ }
  throw new HandlingCursorError("not a cursor of this list");
}

/** Which group a moment falls in: today, this week (before today) or earlier, in zone, the week starting on lang's first day. */
function calendar(now: Date, zone: string, lang: string): (at: string) => "today" | "this_week" | "earlier" {
  const day = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(d).map((x) => [x.type, x.value]));
    return { n: Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / 86_400_000, weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday!) + 1 };
  };
  const today = day(now);
  const first = firstDayOf(lang);
  const weekStart = today.n - ((today.weekday - first + 7) % 7);
  return (at) => {
    const n = day(new Date(at)).n;
    if (n >= today.n) return "today";
    return n >= weekStart ? "this_week" : "earlier";
  };
}

/** The first day of the week in lang's locale, 1 (Monday) to 7 (Sunday), from CLDR; Monday when the runtime can't say. */
function firstDayOf(lang: string): number {
  try {
    const l = new Intl.Locale(lang) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const d = l.getWeekInfo?.().firstDay ?? l.weekInfo?.firstDay;
    if (d && d >= 1 && d <= 7) return d;
  } catch { /* below */ }
  return 1;
}

/**
 * Who gets the list, from tafs cloud's settings: the switch (TAFS_CHAT_HANDLING, "on") and the accounts
 * (TAFS_CHAT_HANDLING_TENANTS, ";" between tenant ids), the same pattern as voice's TAFS_VOICE_TENANTS. With the switch
 * on and a list, only those accounts get it, as a test account does before everyone; on with no list, every account;
 * off, none, whatever the list says.
 */
export interface ChatHandlingAccess { on: boolean; tenants?: string[] }

export function chatHandlingAccess(env: Record<string, string | undefined>): ChatHandlingAccess {
  const tenants = (env.TAFS_CHAT_HANDLING_TENANTS ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  return { on: env.TAFS_CHAT_HANDLING === "on", ...(tenants.length ? { tenants } : {}) };
}

/** Whether this account gets the list: the switch on, and the account in the list when there is one. */
export function handlingFor(access: ChatHandlingAccess | boolean | undefined, tenant: string): boolean {
  if (typeof access === "boolean" || access === undefined) return access === true;
  return access.on && (!access.tenants || access.tenants.includes(tenant));
}

