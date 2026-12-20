/**
 * Which tools KIFF asks the owner about on every call, as every reader of a rules notice can tell it (the full (B), 20 Dec):
 * a read-only tool KIFF classes money, and a browser's fill or click. The gate lines are written from it, so a notice never
 * says a read "goes ahead" where KIFF asks each time, on the chat, the streams, the record and Approve alike.
 *
 * "Read-only" comes only from the session's own planque `request` calls that planque answered with a grant, as tafs cloud
 * recorded them: never from chat text, a tool's result or a page. KIFF's class comes from its connection list, read with the
 * reader's own session. Approve still checks the real grants (approval.ts rules_kiff_asks, rules_gates_unsaid).
 */
import { grantSuffix } from "./rules.js";

/** A tool as the session's planque request asked for it, with the grant planque answered it with. */
export interface RequestedTool { tool: string; name: string; readOnly: boolean; suffix: string }

/** The tools KIFF asks about every call (`asks`), and those it may but can't be told (`unknown`), by every name a rule may give them. */
export interface KiffAsks { asks: ReadonlySet<string>; unknown: ReadonlySet<string> }

const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const isBrowseAct = (name: string) => /^browse_act(_[a-z0-9]+)?$/.test(name);

/**
 * The tools of each planque `request` in `events` that planque answered with a grant ("grt_…" in its result), with that grant's
 * suffix. A request planque refused, or one with no answer yet, names nothing.
 */
export function requestedTools(events: ReadonlyArray<{ kind?: string; body?: unknown }>): RequestedTool[] {
  const granted = new Map<string, string>();
  for (const e of events) {
    const b = (e.body ?? {}) as { tool?: unknown; call_id?: unknown; text?: unknown };
    if (e.kind !== "tool_result" || b.tool !== "planque" || typeof b.call_id !== "string" || typeof b.text !== "string") continue;
    const grant = /\b(grt_[A-Za-z0-9]+)\b/.exec(b.text)?.[1];
    if (grant) granted.set(b.call_id, grant);
  }
  const out: RequestedTool[] = [];
  for (const e of events) {
    const b = (e.body ?? {}) as { tool?: unknown; call_id?: unknown; input?: { action?: unknown; tools?: unknown } };
    if (e.kind !== "tool_call" || b.tool !== "planque" || typeof b.call_id !== "string" || b.input?.action !== "request") continue;
    const grant = granted.get(b.call_id);
    if (!grant || !Array.isArray(b.input.tools)) continue;
    for (const t of b.input.tools as Array<{ tool?: unknown; name?: unknown; read_only?: unknown }>) {
      const tool = fold(t?.tool) || fold(t?.name);
      if (!tool) continue;
      out.push({ tool, name: fold(t?.name) || tool, readOnly: t?.read_only === true, suffix: grantSuffix(grant) });
    }
  }
  return out;
}

/**
 * KIFF's asks for these tools, from its classes by KIFF name (`classes`, as approval.ts classesOf reads the connection list), or
 * `undefined` when the list couldn't be read: then a read-only tool, or a fill or click, is `unknown`, never "goes ahead".
 */
export function kiffAsksOf(tools: readonly RequestedTool[], classes: ReadonlyMap<string, string> | undefined): KiffAsks {
  const asks = new Set<string>();
  const unknown = new Set<string>();
  for (const t of tools) {
    const names = [t.name, t.tool];
    const kiffName = t.suffix && !t.name.endsWith(t.suffix) ? `${t.name}${t.suffix}` : t.name;
    if (isBrowseAct(t.name) || isBrowseAct(t.tool)) { for (const n of names) asks.add(n); continue; }
    if (!t.readOnly) continue;
    if (!classes) { for (const n of names) unknown.add(n); continue; }
    if (fold(classes.get(kiffName)) === "money") for (const n of names) asks.add(n);
  }
  return { asks, unknown };
}
