import { createHash } from "node:crypto";
import type { CoachStore } from "./coach.js";
import type { CaseStatus } from "./doors/cases.js";
import type { Run } from "./agents.js";
import { pausedOn } from "./paused.js";
import type { Words } from "./words/index.js";

/**
 * State lines: one line in the taf's chat per case or paused run, written by tafs cloud from the item's state and never
 * by a model (`chat_lines` on GET /v1/tafs/{id}/conversation; docs/chat.md "State lines"). It's one block of the chat,
 * behind its own switch (TAFS_CHAT_STATE_LINES, off by default), reading the case and run store and no other block's
 * output: the running list (handling.ts) is served with it off, and it's served with the running list off.
 *
 * - **One line per item, updated in place.** A new state for the same item replaces that item's line, so a case that
 *   goes working → needs you → handled is one row that changes, never three.
 * - **Never a turn in the taf's session.** A line is a served field of the read, kept beside the session; nothing here
 *   starts a run or says anything to the taf, so a stranger's name, subject or words never reach its model.
 * - **No words kept.** A line keeps its kind and state; its words are tafs cloud's own for that state, in the reader's
 *   language, at each read. It never holds a writer's name, subject or words, or a taf's reason, and it carries no
 *   action: Send comes only from the case's own served actions, never from a line.
 * - **Done only when a read shows it.** A line turns done when the read lists its case as handled or closed, or its run
 *   as ended: finished is handled, failed or cancelled is stopped, never "handled". An item the read doesn't list (past the runs read's window, or a read that failed) keeps its
 *   line as it was, so a line never says done for something that's still open.
 */

/** A line's kind: something moved, something needs the person, or the item closed. */
export type ChatLineKind = "update" | "needs_you" | "done";

/** The item's state a line was written for: an open case's or a paused run's, or the done state it closed in. */
export type ChatLineState = "waiting_on_you" | "working" | "waiting_on_them" | "handled" | "closed" | "stopped";

/** A line as kept: no words, so the reader's language gives them. */
export interface KeptLine {
  id: string;
  kind: ChatLineKind;
  /** The case's or the run's id. */
  item: string;
  item_kind: "case" | "run";
  state: ChatLineState;
  /** When the line last changed (RFC 3339). */
  at: string;
}

/** A line as served: the kept line, with tafs cloud's words for its state in the reader's language. */
export interface ChatLine { id: string; kind: ChatLineKind; item: string; item_kind: "case" | "run"; words: string; at: string }

/** Lines past this many lose their oldest done lines first; an open item's line is never dropped, so a taf with more open items keeps a line for each. */
export const CHAT_LINES_MAX = 50;
/** A done line is kept this long, then dropped. */
export const CHAT_LINES_DONE_KEPT_MS = 7 * 24 * 3600_000;
/** The taf's lines are kept until this long after their last change. */
const CHAT_LINES_KEPT_MS = 30 * 24 * 3600_000;

const OPEN: ReadonlySet<CaseStatus> = new Set(["waiting_on_you", "working", "waiting_on_them"]);

/**
 * What the read found: the taf's cases (open and closed, as the case list gives them) and its runs, each with whether
 * it was read at all. A store that wasn't read closes nothing.
 */
export interface Seen {
  cases?: ReadonlyArray<{ id: string; status: CaseStatus; at: string }>;
  runs?: ReadonlyArray<Pick<Run, "id" | "status" | "updated" | "requirements">>;
  /** The runs a case started: a paused run a case stands for gets no line of its own. */
  caseRuns: ReadonlySet<string>;
}

/**
 * What a read of the cases and runs gives the lines: without the case runs, a paused run a case stands for can't be told
 * apart from one of its own, so the runs are left out and their lines stay as they were. A store that wasn't read is
 * left out the same way: it closes nothing.
 */
export function seenFrom(read: { cases?: Seen["cases"]; caseRuns?: ReadonlySet<string>; runs?: Seen["runs"] }): Seen {
  return { ...(read.cases ? { cases: read.cases } : {}), caseRuns: read.caseRuns ?? new Set<string>(), ...(read.runs && read.caseRuns ? { runs: read.runs } : {}) };
}

/** A line's id: from the taf and the item, so two reads that write the same line give it the same id. */
export function lineID(taf: string, item: string): string {
  return "ln_" + createHash("sha256").update(`${taf}\n${item}`).digest("hex").slice(0, 20);
}

const kindOf = (state: ChatLineState): ChatLineKind =>
  state === "waiting_on_you" ? "needs_you" : state === "handled" || state === "closed" || state === "stopped" ? "done" : "update";

/**
 * The taf's lines after this read, from the lines kept before it: changed is whether anything is to be written back.
 * Pure: the clock and the read come in.
 */
export function linesOf(taf: string, kept: readonly KeptLine[], seen: Seen, now: Date): { lines: KeptLine[]; changed: boolean } {
  const at = now.toISOString();
  const byItem = new Map(kept.map((l) => [l.item, l] as const));
  const next = new Map(byItem);
  let changed = false;
  const write = (item: string, item_kind: "case" | "run", state: ChatLineState, since: string) => {
    const was = byItem.get(item);
    if (was && was.state === state) return;
    // An item that has no line yet and is already closed never gets one: there was nothing to tell.
    if (!was && kindOf(state) === "done") return;
    // A line moves forward only: a change older than the line itself is dated now, so the thread order holds.
    const when = was && !(since > was.at) ? at : since || at;
    next.set(item, { id: lineID(taf, item), kind: kindOf(state), item, item_kind, state, at: when });
    changed = true;
  };
  for (const c of seen.cases ?? []) {
    if (OPEN.has(c.status) || c.status === "handled" || c.status === "closed") write(c.id, "case", c.status, c.at);
  }
  for (const r of seen.runs ?? []) {
    if (seen.caseRuns.has(r.id)) continue;
    // Paused on the person is "needs you"; paused on nothing but the vendor's event waits on them (paused.ts).
    if (r.status === "PAUSED") { write(r.id, "run", pausedOn(r) === "you" ? "waiting_on_you" : "waiting_on_them", r.updated); continue; }
    // A run that had a line goes on from it: answered and running again is working, finished is handled, and one that
    // failed or was cancelled stopped, never "handled". A run that never paused gets no line.
    const was = byItem.get(r.id);
    if (was?.item_kind !== "run" || was.kind === "done") continue;
    write(r.id, "run", r.status === "PENDING" || r.status === "RUNNING" ? "working" : r.status === "COMPLETED" ? "handled" : "stopped", r.updated);
  }
  // Done lines past their week go, then the oldest done lines past the cap: an open item's line is never dropped.
  let lines = [...next.values()].filter((l) => l.kind !== "done" || now.getTime() - Date.parse(l.at) < CHAT_LINES_DONE_KEPT_MS);
  if (lines.length > CHAT_LINES_MAX) {
    const done = lines.filter((l) => l.kind === "done").sort((a, b) => a.at.localeCompare(b.at));
    const drop = new Set(done.slice(0, lines.length - CHAT_LINES_MAX).map((l) => l.id));
    lines = lines.filter((l) => !drop.has(l.id));
  }
  if (lines.length !== next.size) changed = true;
  lines.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return { lines, changed };
}

/** The lines as served, in thread order, with tafs cloud's words for each state in the reader's language. */
export function servedLines(lines: readonly KeptLine[], w: Words): ChatLine[] {
  const words: Record<ChatLineState, string> = {
    waiting_on_you: w.case_state_waiting_on_you,
    working: w.case_state_working,
    waiting_on_them: w.case_state_waiting_on_them,
    handled: w.case_state_handled,
    closed: w.case_state_closed,
    stopped: w.work_stopped,
  };
  return lines.map((l) => ({ id: l.id, kind: l.kind, item: l.item, item_kind: l.item_kind, words: words[l.state], at: l.at }));
}

/** The taf's lines' key, under the account's prefix so deleting the account erases them (account.ts). */
export const chatLinesKey = (tenant: string, taf: string) => `${tenant}#chat-lines#${taf}`;

interface Kept { version: number; lines: KeptLine[] }

const STATES: ReadonlySet<string> = new Set(["waiting_on_you", "working", "waiting_on_them", "handled", "closed", "stopped"]);
const KINDS: ReadonlySet<string> = new Set(["update", "needs_you", "done"]);

/** The kept lines, each checked field by field: a malformed one is left out, never served. */
export async function readLines(store: CoachStore, tenant: string, taf: string): Promise<Kept> {
  const kept = await store.get(chatLinesKey(tenant, taf)) as Partial<Kept> | undefined;
  const lines = (Array.isArray(kept?.lines) ? kept.lines : []).filter((l): l is KeptLine =>
    !!l && typeof l.id === "string" && typeof l.item === "string" && (l.item_kind === "case" || l.item_kind === "run") &&
    STATES.has(l.state) && KINDS.has(l.kind) && typeof l.at === "string" && !Number.isNaN(Date.parse(l.at)));
  return { version: typeof kept?.version === "number" ? kept.version : 0, lines };
}

/**
 * This read's lines, written back in one conditional write on the version read when they changed. A write that loses
 * to another read's changes nothing: this read still serves its lines, and the next read starts from the winner's.
 */
export async function keepLines(store: CoachStore, tenant: string, taf: string, seen: Seen, now: Date): Promise<KeptLine[]> {
  const kept = await readLines(store, tenant, taf);
  const { lines, changed } = linesOf(taf, kept.lines, seen, now);
  if (changed) {
    await store.putAt(chatLinesKey(tenant, taf), { version: kept.version + 1, lines }, new Date(now.getTime() + CHAT_LINES_KEPT_MS), kept.version)
      .catch(() => false);
  }
  return lines;
}

/**
 * Who gets the lines, from tafs cloud's settings: the switch (TAFS_CHAT_STATE_LINES, "on") and the accounts
 * (TAFS_CHAT_STATE_LINES_TENANTS, ";" between tenant ids), the running list's pattern. With the switch on and a list,
 * only those accounts; on with no list, every account; off, none, whatever the list says.
 */
export interface ChatLinesAccess { on: boolean; tenants?: string[] }

export function chatLinesAccess(env: Record<string, string | undefined>): ChatLinesAccess {
  const tenants = (env.TAFS_CHAT_STATE_LINES_TENANTS ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  return { on: env.TAFS_CHAT_STATE_LINES === "on", ...(tenants.length ? { tenants } : {}) };
}

/** Whether this account gets the lines: the switch on, and the account in the list when there is one. */
export function linesFor(access: ChatLinesAccess | boolean | undefined, tenant: string): boolean {
  if (typeof access === "boolean" || access === undefined) return access === true;
  return access.on && (!access.tenants || access.tenants.includes(tenant));
}
