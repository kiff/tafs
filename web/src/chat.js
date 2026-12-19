// A taf's chat and Coach's (docs/web.md, "Chats"): the same chats every app reads, through tafs cloud's own routes, with the
// Chrome extension's Coach client imported in place. A view-only browser reads and sends words, writes to a run at work,
// and answers a taf's question; a card that waits on the person's signature is answered on the phone, never here.

import { Coach } from "../../chrome/src/coach.js";
import { pollDelay } from "../../chrome/src/coachchat.js";

export { pollDelay };

/** The client for this session, in the page's language, at tafs cloud's host. */
export function chatClient({ fetch, base, session, lang }) {
  // Called as the client's own method, so a browser's `fetch` must come bound, or it throws "Illegal invocation".
  return new Coach({ token: session.token, fetch: (...args) => fetch(...args), base, lang });
}

/** A fresh id for a message this page sends, so a resend never makes two (`client_message_id`). */
export function clientID(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return "web_" + Array.from(random(12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * What a send does, by the chat's state, as the phones do (docs/chat.md): words to a taf's run at work are written to that
 * run (`steer`); otherwise they're a new message. Coach's chat always takes a message.
 */
export function sendKind(thread, isCoach) {
  return !isCoach && thread && thread.working && thread.run ? "steer" : "message";
}

/**
 * The thread's own messages and what's placed among them by time, as the Mac's `TafChatTimeline.placed`: an extra goes
 * before the first message later than it, the thread's own first on a tie; a message with no time keeps its place after
 * the one before it; extras later than every message come last. Returns `{message}` and `{extra}` slots, in order.
 */
export function placed(messages, extras) {
  const when = (at) => (typeof at === "string" && !Number.isNaN(Date.parse(at)) ? Date.parse(at) : undefined);
  const waiting = extras.map((x, i) => ({ x, i, at: when(x.at) ?? Infinity })).sort((a, b) => a.at - b.at || a.i - b.i);
  const out = [];
  let next = 0;
  for (const m of messages) {
    const at = when(m.at);
    if (at !== undefined) while (next < waiting.length && waiting[next].at < at) out.push({ extra: waiting[next++].x });
    out.push({ message: m });
  }
  while (next < waiting.length) out.push({ extra: waiting[next++].x });
  return out;
}
