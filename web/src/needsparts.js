// What Needs you lists beside KIFF's held calls, from tafs cloud's Home (docs/web.md, "Needs you"; tafs-macos
// docs/approvals.md and NeedsYou.swift, in the Mac's order): Coach's chats waiting on the person, a taf's question waiting
// for a reply, and an app whose connection needs signing in again. Each opens where it's answered (the chat, or Connect
// apps); nothing is sent from here. Every word is tafs cloud's, in the person's language. An item that doesn't read whole
// is left out, never drawn half.

import { readSteps } from "./yourstep.js";
import { readTurns } from "./hands.js";

const text = (v) => (typeof v === "string" && v.trim() ? v : undefined);
const tafOf = (t) => (t && text(t.id) && text(t.name) ? { id: t.id, name: t.name } : undefined);

/** Coach's chats waiting on the person (`coach_waiting`): `{session, line, open, setAside?}`. */
function coachWaiting(list) {
  return (Array.isArray(list) ? list : []).flatMap((c) => {
    const line = text(c?.words?.line), open = text(c?.words?.open), session = text(c?.session);
    return line && open && session ? [{ session, line, open, ...(text(c.words.set_aside) ? { setAside: c.words.set_aside } : {}) }] : [];
  });
}

/** "Set all aside" (`coach_waiting_clear`, sent for two or more): its button and its confirm's words, or undefined. */
function coachClear(c) {
  const w = c?.words ?? {};
  return text(w.button) && text(w.title) && text(w.yes) && text(w.no) ? { button: w.button, title: w.title, text: text(w.text), yes: w.yes, no: w.no } : undefined;
}

/** A taf's question waiting for a reply (`replies_waiting`), oldest first: `{taf, session, question, line, open}`. */
function repliesWaiting(list) {
  return (Array.isArray(list) ? list : []).flatMap((r) => {
    const taf = tafOf(r?.taf), line = text(r?.words?.line), open = text(r?.words?.open), session = text(r?.session);
    return taf && line && open && session ? [{ taf, session, question: text(r.question), line, open }] : [];
  });
}

/** An app to sign in again (`reconnects`): `{id, taf, title, line, signIn}`. */
function reconnects(list) {
  return (Array.isArray(list) ? list : []).flatMap((c) => {
    const taf = tafOf(c?.taf), title = text(c?.words?.title), line = text(c?.words?.line), signIn = text(c?.words?.sign_in);
    return c?.kind === "reconnect" && text(c.id) && taf && title && signIn ? [{ id: c.id, taf, title, line, signIn }] : [];
  });
}

/**
 * A sign-in at a site the hosted browser uses (`sign_ins`): one that stopped working and holds a run (Skip this run), or
 * one that needs the person soon (Later), each with Why? in tafs cloud's words. `{kind, grant, site, taf, words}`.
 */
function signIns(list) {
  return (Array.isArray(list) ? list : []).flatMap((s) => {
    const w = s?.words ?? {}, taf = tafOf(s?.taf);
    const kind = s?.kind === "sign_in_stopped" || s?.kind === "sign_in_soon" ? s.kind : undefined;
    if (!kind || !text(s.grant) || !text(s.site) || !taf || !text(w.title) || !text(w.line)) return [];
    // Its own answer only with its words: Skip for one that stopped, Later for one soon.
    const answer = kind === "sign_in_stopped" ? text(w.skip) : text(w.later);
    return [{ kind, grant: s.grant, site: s.site, taf, words: { eyebrow: text(w.eyebrow), title: w.title, line: w.line, answer, why: text(w.why), whyTitle: text(w.why_title), signIn: text(w.sign_in) } }];
  });
}

/** Home's parts of Needs you, as the page draws them (Your turn and held sends: hands.js). */
export function needsParts(home) {
  return { steps: readSteps(home?.your_steps), coach: coachWaiting(home?.coach_waiting), coachClear: coachClear(home?.coach_waiting_clear), replies: repliesWaiting(home?.replies_waiting), turns: readTurns(home), signIns: signIns(home?.sign_ins), reconnects: reconnects(home?.reconnects) };
}

/** Whether any part has something waiting. */
export const anyPart = (p) => Boolean(p && (p.steps.length || p.coach.length || p.replies.length || p.turns.length || p.signIns.length || p.reconnects.length));

/**
 * Set aside ("not now") one of Coach's waiting chats, or every one (`POST /v1/home/coach-waiting[/{session}]/set-aside`):
 * its run ends and nothing is approved. Sent with no planque proof, so tafs cloud withdraws none of the connections its
 * cards asked for (the Mac sends its signed planque read for that). `{ok}` (with tafs cloud's `done` words) or `{status}`.
 */
export async function setAside(cloudSend, ctx, session) {
  const path = "/v1/home/coach-waiting" + (session ? "/" + encodeURIComponent(session) : "") + "/set-aside";
  const r = await cloudSend({ ...ctx, method: "POST", path, body: {} });
  return r.status === 200 ? { ok: true, done: text(r.data?.words?.done) } : { status: r.status };
}

/**
 * A sign-in's answer, at tafs cloud: Later hides one needed soon until planque's next check of that site
 * (`POST /v1/needs-you/sign-in/{grant}/{site}/later`); Skip skips the run a stopped one holds
 * (`POST /v1/tafs/{taf}/held-sign-in/skip`; 409 once nothing is held, which is done too). `{ok}` or `{status}`.
 */
export async function answerSignIn(cloudSend, ctx, item) {
  const path = item.kind === "sign_in_soon"
    ? `/v1/needs-you/sign-in/${encodeURIComponent(item.grant)}/${encodeURIComponent(item.site)}/later`
    : `/v1/tafs/${encodeURIComponent(item.taf.id)}/held-sign-in/skip`;
  const r = await cloudSend({ ...ctx, method: "POST", path, body: {} });
  return r.status === 200 || (item.kind === "sign_in_stopped" && r.status === 409) ? { ok: true } : { status: r.status };
}
