/**
 * Voice Live answers one response at a time. A line the relay asks for while a response is open ("Conversation already
 * has an active response") waits for that response's end, then goes; a cancel drops what waits. A response that never
 * reports its end frees the next line after OPEN_LONGEST_MS.
 */
export const OPEN_LONGEST_MS = 20000;
const MOST_WAITING = 4;

/** An event to or from Voice Live: its type, and whatever else it carries. */
export type LiveEvent = { type: string; [field: string]: unknown };

export interface Responses {
  open: boolean;
  since: number;
  waiting: LiveEvent[];
}

export function responses(): Responses {
  return { open: false, since: 0, waiting: [] };
}

/** An event for the far end: sent now, or held while a response is open. */
export function toFar(r: Responses, ev: LiveEvent, send: (ev: LiveEvent) => void, now = Date.now()): "sent" | "waiting" {
  if (ev.type === "response.cancel") r.waiting.length = 0;
  if (ev.type === "response.create") {
    if (r.open && now - r.since < OPEN_LONGEST_MS) {
      if (r.waiting.length < MOST_WAITING) r.waiting.push(ev);
      return "waiting";
    }
    r.open = true;
    r.since = now;
  }
  send(ev);
  return "sent";
}

/** An event from the far end: a response's start and end. */
export function fromFar(r: Responses, ev: LiveEvent, send: (ev: LiveEvent) => void, now = Date.now()): void {
  if (ev.type === "response.created") {
    r.open = true;
    r.since = now;
  } else if (ev.type === "response.done") {
    r.open = false;
    const next = r.waiting.shift();
    if (next) toFar(r, next, send, now);
  }
}
