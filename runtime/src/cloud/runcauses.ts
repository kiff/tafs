import { createHash } from "node:crypto";
import { type Run, type RunStatus, stoppedAtFreeSum } from "./agents.js";
import { TOOLS } from "./coach.js";
import { TOOL_NAMES } from "./tool-names.js";

/**
 * Why an account's runs didn't run to done, as counts by cause (scripts/runs-read.ts): every value printed comes from a
 * closed list held here (a status, a code, a stop, a state, a known tool), and anything else prints as `other`, so
 * nothing a person typed (an error's words, a waiting run's reason, a connector's tool name) is ever printed or logged.
 */

/** The accounts the read may be run on: the sha256 of each test account's id, so no id is written here. */
export const TEST_ACCOUNTS: readonly string[] = ["66671e67789d79863a9c4d9b1f4dc4bda083c68fd99c0fa34c8351ca8ee68fdc"];

/** Whether the read may be run on an account: one of TEST_ACCOUNTS, never another person's. */
export function isTestAccount(account: string, list: readonly string[] = TEST_ACCOUNTS): boolean {
  return list.includes(createHash("sha256").update(account).digest("hex"));
}

/** A failed read, as one fixed line: never the error's message or stack, which can carry a path with an id in it. */
export function readFailed(where: "dynamo" | "agents", err: unknown): string {
  const status = (err as { status?: unknown })?.status;
  return `read_failed: ${where}${typeof status === "number" && Number.isInteger(status) ? ` ${status}` : ""}`;
}

const STATUSES: readonly RunStatus[] = ["PENDING", "RUNNING", "PAUSED", "COMPLETED", "ERROR", "CANCELLED"];
/** kiff/agents' error codes (agents.ts `Run.code`) and the stops tafs cloud reads. */
const CODES = ["ai_unavailable", "ai_limit_account", "ai_limit_service", "turn_cap", "cost_cap", "allowance_share", "allowance_used", "refused", "answered"];
const STATES = ["retrying", "needs_you"];
/** The hosted and Chrome browser's tools, by name before their grant's suffix (`browse_act_hxqb` is `browse_act`). */
const BROWSE_TOOLS = ["browse_act", "browse_checkout", "browse_close", "browse_find", "browse_hand", "browse_look",
  "browse_open", "browse_pay", "browse_payment", "browse_read", "browse_read_page", "browse_view"];

/** The browser a taf works in: the hosted one, the owner's Chrome, or none chosen. */
export type BrowserWay = "cloud" | "chrome" | "none";

/** How long a run may stay RUNNING or PENDING before the read counts it as stuck. */
export const STUCK_MS = 60 * 60_000;

/** A value from one of the closed lists, or `other`: undefined only when there's none. */
const known = (v: unknown, list: readonly string[]): string | undefined =>
  v === undefined || v === null || v === "" ? undefined : typeof v === "string" && list.includes(v) ? v : "other";

/** Why a run stopped: its code, else its stop, and for one stopped at the account's sum before a plan, which part of it. */
const whyOf = (run: Pick<Run, "code" | "stop" | "stop_why">): string | undefined =>
  known(run.code, CODES) ?? known(stoppedAtFreeSum(run) ? run.stop_why : run.stop, CODES);

/** A tool's name as printed: a browser tool by its name, Coach's tools and a managed app's catalog codes as written, else `other`. */
export function toolName(tool: string): string {
  if (BROWSE_TOOLS.includes(tool) || TOOLS.some((t) => t.name === tool) || Object.hasOwn(TOOL_NAMES, tool)) return tool;
  const base = tool.replace(/_[a-z0-9]{4}$/, "");
  return BROWSE_TOOLS.includes(base) ? base : "other";
}

/** The tools whose calls failed or were refused in a run, by name, sorted: where it stopped, as its tally kept it. */
export function stoppedAt(run: Pick<Run, "tally">): string[] {
  return Object.entries(run.tally ?? {})
    .filter(([, t]) => (t.failed ?? 0) > 0 || (t.refused ?? 0) > 0)
    .map(([tool, t]) => `${toolName(tool)}${(t.refused ?? 0) > 0 ? "(refused)" : "(failed)"}`)
    .sort();
}

/**
 * A run's cause, as one line's key: undefined for a run that ran to done (COMPLETED with nothing failed or refused) or
 * is still well within its time. Every other run is a cause: its status, its code or stop, a waiting run's state and
 * reason, the tools that failed or were refused, and the taf's browser.
 */
export function causeOf(run: Pick<Run, "status" | "code" | "stop" | "stop_why" | "state" | "reason" | "tally" | "requirements" | "created" | "updated">, way: BrowserWay, now: Date): string | undefined {
  const tools = stoppedAt(run);
  const parts: string[] = [known(run.status, STATUSES) ?? "other"];
  if (run.status === "COMPLETED" && tools.length === 0) return undefined;
  if ((run.status === "RUNNING" || run.status === "PENDING")) {
    if (now.getTime() - Date.parse(run.updated || run.created) < STUCK_MS) return undefined;
    parts.push("stuck");
  }
  const why = whyOf(run);
  if (why) parts.push(why);
  // A waiting run's reason is KIFF's words: never printed, only its state.
  const state = known(run.state, STATES);
  if (state) parts.push(state);
  // What a waiting run waits on: each call's tool, and a card shown to the owner or a call KIFF holds.
  const needs = (run.requirements ?? []).filter((r) => !r.answered).map((r) => `${toolName(String(r.tool))}:${r.kind === "card" ? "card" : "held"}`);
  if (needs.length) parts.push(`needs=${[...new Set(needs)].sort().join("+")}`);
  if (tools.length) parts.push(`at=${tools.join("+")}`);
  parts.push(`browser=${way}`);
  return parts.join(" ");
}

/**
 * Why a run stopped, for the run's own API answer (GET /v1/tafs/{id}/runs): its status, its code or stop, and the tools
 * whose calls failed or were refused, each from the closed lists above (else `other`), so the app and the run-to-done
 * check can say where a run stopped without reading kiff/agents' words.
 */
export function runStop(run: Pick<Run, "status" | "code" | "stop" | "stop_why" | "tally">): { status: string; code?: string; stopped_at?: string[] } {
  const why = whyOf(run);
  const at = stoppedAt(run);
  return { status: known(run.status, STATUSES) ?? "other", ...(why ? { code: why } : {}), ...(at.length ? { stopped_at: at } : {}) };
}

/** The read's lines: each cause with its count, most first, then the runs that ran to done. */
export function summary(runs: ReadonlyArray<{ run: Parameters<typeof causeOf>[0]; way: BrowserWay }>, now: Date): string[] {
  const counts = new Map<string, number>();
  let done = 0;
  for (const { run, way } of runs) {
    const c = causeOf(run, way, now);
    if (c === undefined) done++;
    else counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const lines = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c, n]) => `${n} × ${c}`);
  return [...lines, `${done} ran to done or are still going, of ${runs.length}`];
}

/**
 * The log line for a run's end, from kiff/agents' note (POST /v1/runs/ended): its status, and for a run read back, its
 * code or stop and a waiting run's state and reason, codes only. A failed run answers its request 200, so without this
 * line tafs cloud's logs never show it. Only values from the closed lists above, else `other`: never an id, a name or
 * words, and never a waiting run's reason.
 */
export function runEndedLine(status: string, run?: Pick<Run, "code" | "stop" | "stop_why" | "state">): Record<string, string> {
  const line: Record<string, string> = { event: "run_ended", status: known(status, STATUSES) ?? "other" };
  const why = run && whyOf(run);
  if (why) line.code = why;
  const state = known(run?.state, STATES);
  if (state) line.state = state;
  return line;
}
