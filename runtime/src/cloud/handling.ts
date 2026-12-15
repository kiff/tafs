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
}

export interface Handling { handling: HandlingItem[]; more: number }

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
      return { item: c.id, kind: "case" as const, state, line: lineOf[state], since: c.at, ...(c.channel ? { door: c.channel } : {}) };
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

