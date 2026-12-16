import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

/**
 * A request's trace (work's design/what-may-be-logged.md §3): the W3C `traceparent` an app or another of our services
 * sent, taken only in its shape (version 00, a trace id and a parent id that aren't all zeros, two hex of flags), else a
 * new trace. Each request served is one span. Its line carries `trace`, `span` and `parent`, and every request to
 * kiff/agents carries `traceparent` with this span as the parent. A label, never an authority: it authorizes, dedups
 * and looks up nothing. `tracestate` and `baggage` are never read or sent, and the raw header is never logged.
 */
export interface Trace {
  trace: string;
  span: string;
  /** The caller's span, when it sent one in shape. */
  parent?: string;
}

const W3C = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;
const ZEROS = /^0+$/;

/** The caller's trace and span, or undefined for anything not in the W3C shape. */
export function parseTraceparent(header: string | undefined): { trace: string; parent: string } | undefined {
  const m = typeof header === "string" ? W3C.exec(header) : null;
  if (!m || ZEROS.test(m[1]!) || ZEROS.test(m[2]!)) return undefined;
  return { trace: m[1]!, parent: m[2]! };
}

const hex = (bytes: number) => {
  for (;;) {
    const h = randomBytes(bytes).toString("hex");
    if (!ZEROS.test(h)) return h;
  }
};

const current = new AsyncLocalStorage<Trace>();

/** Runs work as one span of the trace the header names, or of a new trace. */
export function withTrace<T>(header: string | undefined, work: () => Promise<T>): Promise<T> {
  const caller = parseTraceparent(header);
  const t: Trace = caller ? { trace: caller.trace, span: hex(8), parent: caller.parent } : { trace: hex(16), span: hex(8) };
  return current.run(t, work);
}

/** The trace of the request being served; undefined outside one. */
export function currentTrace(): Trace | undefined {
  return current.getStore();
}

/** The `traceparent` for a request to our next service, with this span as its parent; undefined outside a request. */
export function outgoingTraceparent(): string | undefined {
  const t = current.getStore();
  return t ? `00-${t.trace}-${t.span}-01` : undefined;
}

/** A request's header, whatever its case. */
export function headerOf(headers: Record<string, string | undefined> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() === name) return v;
  return undefined;
}
