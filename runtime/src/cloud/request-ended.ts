import { appLabel, type ApprovalGrant } from "./approval.js";
import { type Lang, wordsIn } from "./words/index.js";

/**
 * A card in a chat whose request for a connection has ended (docs/chat.md): nobody answered it in time, it was turned down
 * on another device, or a newer request for the same app took its place. Nothing can be approved over it any more, which
 * isn't "couldn't be read": trying again never brings it back. tafs cloud says it once, and every app draws it.
 */

/** How long a card with none after it is taken as waiting before its request is read for having ended: planque ends none sooner. */
export const MAY_HAVE_ENDED_MS = 24 * 3600_000;
/** How long that a request ended is kept, so an old chat doesn't ask planque again at each read. It never opens again. */
export const ENDED_KEPT_MS = 30 * 24 * 3600_000;
export const endedKey = (tenant: string, grant: string) => `${tenant}#request-ended#${grant}`;

/**
 * What's known of an ended request, in no language: when, the app by its name, and whether it can be asked for anew. That it
 * ended never changes; whether a newer one took its place does, so `looked` has the later requests held against it already.
 */
export interface EndedRequest { at?: string; app: string; why: "over" | "declined" | "replaced"; of: Asked; looked: string[] }
interface Asked { app?: string; agent?: string }

type Read = ApprovalGrant & { entry?: string; events?: Array<{ at?: unknown }> };
const asked = (g: Read): Asked => ({ app: g.entry || g.vendor || g.request.server, agent: g.request.agent });

/** Whether this request ended, by planque's own state for it; undefined while it's open, in use or signed out. */
export function requestEnded(grant: ApprovalGrant): EndedRequest | undefined {
  if (grant.status !== "failed" && grant.status !== "disconnected") return undefined;
  const g = grant as Read, at = g.events?.at(-1)?.at;
  return { app: appLabel(g), why: g.failed_cause === "declined" ? "declined" : "over", of: asked(g), looked: [],
    ...(typeof at === "string" && !Number.isNaN(Date.parse(at)) ? { at: new Date(at).toISOString() } : {}) };
}

/** An ended request beside those asked for after it in the chat: a newer one for the same app and taf took its place. */
export function besideLater(e: EndedRequest, later: ReadonlyArray<ApprovalGrant>): EndedRequest {
  const same = (g: Read) => e.of.app !== undefined && asked(g).app === e.of.app && asked(g).agent === e.of.agent;
  return { ...e, ...(later.some(same) ? { why: "replaced" as const } : {}), looked: [...e.looked, ...later.map((g) => g.id)] };
}

/**
 * The card's `ended`, as the apps draw it: its line, when, and, where nothing newer took its place and its person didn't
 * turn it down, a button that sends `ask` to the same chat as the person's own words. It opens and connects nothing itself.
 */
export function endedView(e: EndedRequest, lang: Lang): { at?: string; words: string; again?: { words: { button: string }; ask: string } } {
  const w = wordsIn(lang);
  return { ...(e.at ? { at: e.at } : {}), words: e.why === "replaced" ? w.approval_replaced : w.approval_gone,
    ...(e.why === "over" ? { again: { words: { button: w.request_ask_again }, ask: w.request_ask_again_ask(e.app) } } : {}) };
}
