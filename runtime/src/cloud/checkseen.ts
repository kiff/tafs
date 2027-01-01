import type { SessionEvent } from "./agents.js";
import { grantSuffix } from "./rules.js";

/**
 * Whether a check's list (`items`, a dotted path) is where the reads Coach made in its conversation found one, from
 * the conversation's own events: each planque read Coach made and what it answered. Coach is told never to hand over
 * a check it hasn't seen read, but copied a skill's example path (`data.messages`) that the app's answer doesn't have,
 * and every Gmail taf's first check failed (14 Nov). So the hand-over says it, with the paths the reads do have.
 *
 * Undefined when the check fits, when no read in the conversation answered JSON (nothing to judge by), or when any read
 * answered text that isn't whole JSON: kiff/agents cuts a long answer (32 KB), and a cut list read may be the very one
 * that has the list, so nothing is judged by the reads left. The first check still tells then.
 * Otherwise the words for Coach.
 */
export function checkMisfitSeen(events: SessionEvent[], check: unknown): string | undefined {
  const items = typeof (check as { items?: unknown } | null)?.items === "string" ? (check as { items: string }).items.trim() : "";
  if (!items) return undefined;
  // Only reads of this list's own tool judge it: another app's read lists elsewhere (Stripe under data, a mailbox under
  // value), so with two apps it would call a right list wrong (1 Jan: a new taf's yes sent back, and nothing made).
  const tool = typeof (check as { tool?: unknown } | null)?.tool === "string" ? (check as { tool: string }).tool : "";
  const reads = new Set<string>();
  const answers: unknown[] = [];
  let unread = false;
  for (const e of events) {
    const b = (e.body ?? {}) as { tool?: unknown; input?: unknown; call_id?: unknown; text?: unknown; is_error?: unknown };
    if (e.kind === "tool_call" && b.tool === "planque" && (b.input as { action?: unknown } | null)?.action === "read" && typeof b.call_id === "string" && readsTool(b.input, tool)) {
      reads.add(b.call_id);
    }
    if (e.kind === "tool_result" && typeof b.call_id === "string" && reads.has(b.call_id) && b.is_error !== true && typeof b.text === "string") {
      const parsed = jsonOf(b.text);
      if (parsed !== undefined) answers.push(parsed);
      else unread = true;
    }
  }
  if (answers.length === 0 || unread) return undefined;
  if (answers.some((a) => Array.isArray(at(a, items)))) return undefined;
  const lists = [...new Set(answers.flatMap((a) => listPaths(a, "", 0)))].slice(0, 8);
  return lists.length
    ? `the check's items, ${items}, isn't a list in what the reads you made answered: their lists are at ${lists.join(", ")}. Take items (and its cursor and id, inside each item) from a read you've seen, and hand over again`
    : `the check's items, ${items}, isn't a list in what the reads you made answered, and they have no list: read the app with the check's own tool and arguments, take items from what it answers, and hand over again`;
}

/** The JSON a read answered: the whole text, or the first {…} or […] in it. */
function jsonOf(text: string): unknown {
  try { return JSON.parse(text); } catch { /* the text may carry words around it */ }
  const start = text.search(/[[{]/);
  if (start < 0) return undefined;
  try { return JSON.parse(text.slice(start)); } catch { return undefined; }
}

/** The value at a dotted path. */
function at(v: unknown, path: string): unknown {
  let cur: unknown = v;
  for (const k of path.split(".")) {
    if (!cur || typeof cur !== "object" || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** The dotted paths of the lists in a value, not inside a list, at most 4 deep. */
function listPaths(v: unknown, prefix: string, depth: number): string[] {
  if (!v || typeof v !== "object" || Array.isArray(v) || depth > 4) return [];
  const out: string[] = [];
  for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 50)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(val)) out.push(p);
    else out.push(...listPaths(val, p, depth + 1));
  }
  return out;
}

/**
 * The same for each list a new taf reads (a result's `checks`, or its one `check`): the first whose list isn't where Coach's
 * reads found one, named by its place among them where there are several, or undefined when each fits or can't be judged.
 */
export function listsMisfitSeen(events: SessionEvent[], taf: { check?: unknown; checks?: unknown }): string | undefined {
  const lists: unknown[] = Array.isArray(taf.checks) ? taf.checks : taf.check !== undefined ? [taf.check] : [];
  for (const [i, c] of lists.entries()) {
    const misfit = checkMisfitSeen(events, c);
    if (misfit) return lists.length > 1 ? `checks[${i}]: ${misfit}` : misfit;
  }
  return undefined;
}

/**
 * Whether a planque read is one of a list's own tool: the same name, or the name the connection gives it, the read's name
 * with its connection's four letters (grantSuffix). A list with no tool named is judged by every read, as before.
 */
function readsTool(input: unknown, tool: string): boolean {
  if (!tool) return true;
  const i = input as { tool?: unknown; grant?: unknown } | null;
  const read = typeof i?.tool === "string" ? i.tool.trim().toLowerCase() : "";
  if (!read) return false;
  const want = tool.trim().toLowerCase();
  return read === want || (typeof i?.grant === "string" && `${read}${grantSuffix(i.grant)}` === want);
}
