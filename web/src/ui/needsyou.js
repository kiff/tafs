// Needs you (docs/web.md, "Needs you"; tafs-macos docs/approvals.md, "The Needs you screen"): each held call on a card edged
// in amber: the taf, the time left counting down, KIFF's amount and name for the call, KIFF's reason, the taf's own words in
// a box of their own, "Nothing is sent until you approve.", and Refuse. This browser can't approve: it says so.

import { tafAvatar } from "./brand.js";
import { nothingWaitingArt } from "./illustration.js";
import { h } from "./dom.js";

import { timeLeft, refusable } from "../held.js";
import { anyPart } from "../needsparts.js";
import { outcomeLine } from "../sidebar.js";

/** Home's parts, in the Mac's order: Coach's waiting chats, a taf's questions, Your turn, sign-ins, then apps to sign in again. */
function partsView(w, home, { onOpenCoach, onOpenTaf, onApps, onStep, stepNotes = {}, stepBusy = {}, onSetAside, onSetAllAside, coachBusy = {}, onSignInAnswer, onWhy, onTurnOpen, onTurnDecline, onSignInOpen, handNotes = {} }) {
  const out = [];
  // Your step first, as the Mac lists it: tafs cloud's words, the taf's own in a box, Done and Skip it, and its link when
  // tafs cloud vouched for one.
  for (const s of home.steps) {
    const busy = Boolean(stepBusy[s.handoff]);
    out.push(h("section", { class: "hold part", "data-step": s.handoff }, h("div", { class: "hold-top" }, h("span", {}, s.taf.name), h("span", { class: "soft" }, s.words.title)),
      h("p", {}, s.words.line), s.why ? h("div", { class: "taf-says" }, h("p", {}, s.why)) : null,
      s.link ? h("a", { href: s.link, target: "_blank", rel: "noopener noreferrer" }, s.words.open) : null,
      stepNotes[s.handoff] ? h("p", { class: "no", role: "alert" }, stepNotes[s.handoff]) : null,
      h("div", { class: "actions" },
        h("button", { class: "approve", "data-done": s.handoff, disabled: busy, onclick: () => onStep(s, "done") }, s.words.done),
        h("button", { class: "quiet", "data-skip": s.handoff, disabled: busy, onclick: () => onStep(s, "skipped") }, s.words.skip))));
  }
  // "Set all aside" first, as the Mac's button above Coach's waiting chats (tafs cloud sends it for two or more).
  if (home.coachClear && home.coach.length > 1 && onSetAllAside) {
    out.push(h("p", {}, h("button", { class: "quiet", id: "set-all-aside", disabled: Boolean(coachBusy["*"]), onclick: () => onSetAllAside(home.coachClear) }, home.coachClear.button)));
  }
  for (const c of home.coach) {
    out.push(h("section", { class: "hold part", "data-coach": c.session }, h("p", {}, c.line),
      h("div", { class: "actions" },
        h("button", { class: "approve", onclick: () => onOpenCoach(c) }, c.open),
        c.setAside && onSetAside ? h("button", { class: "quiet", "data-set-aside": c.session, disabled: Boolean(coachBusy[c.session] || coachBusy["*"]), onclick: () => onSetAside(c) }, c.setAside) : null)));
  }
  for (const r of home.replies) {
    out.push(h("section", { class: "hold part", "data-reply": r.session }, h("div", { class: "hold-top" }, h("span", {}, r.taf.name)),
      h("p", {}, r.line), r.question ? h("div", { class: "taf-says" }, h("p", {}, r.question)) : null,
      h("button", { class: "approve", onclick: () => onOpenTaf(r) }, r.open)));
  }
  // Your turn and held sends (after a taf's questions, as the Mac lists them): tafs cloud's words, Open and Not now, or
  // a held send planque couldn't show with its OK. Open asks planque for its live view, opened in its own tab.
  const anyBusy = Object.keys(coachBusy).some((k) => k.startsWith("turn|"));
  for (const t of home.turns ?? []) {
    const key = "turn|" + t.hand;
    out.push(h("section", { class: "hold part", "data-turn": t.hand },
      h("strong", {}, t.words.title), t.words.ask ? h("p", {}, t.words.ask) : null, t.words.line ? h("p", {}, t.words.line) : null,
      t.words.until ? h("p", { class: "needs-you" }, t.words.until) : null,
      handNotes[key] ? h("p", { class: "no", role: "alert" }, handNotes[key]) : null,
      h("div", { class: "actions" },
        t.kind === "send_not_shown"
          ? (onTurnDecline ? h("button", { class: "quiet", "data-turn-ok": t.hand, disabled: anyBusy, onclick: () => onTurnDecline(t) }, t.words.ok) : null)
          : [onTurnOpen ? h("button", { class: "approve", "data-turn-open": t.hand, disabled: anyBusy, onclick: () => onTurnOpen(t) }, t.words.open) : null,
            onTurnDecline ? h("button", { class: "quiet", "data-turn-not-now": t.hand, disabled: anyBusy, onclick: () => onTurnDecline(t) }, t.words.notNow) : null])));
  }
  // Sign-ins the hosted browser needs (before apps to sign in again, as the Mac lists them): Sign in again opens planque's
  // sign-in view in its own tab; Why? in place; and Skip this run or Later.
  for (const s of home.signIns ?? []) {
    const key = `${s.grant}/${s.site}`;
    out.push(h("section", { class: "hold part", "data-sign-in": key },
      s.words.eyebrow ? h("div", { class: "hold-top" }, h("span", { class: "soft" }, s.words.eyebrow), h("span", {}, s.taf.name)) : h("div", { class: "hold-top" }, h("span", {}, s.taf.name)),
      h("strong", {}, s.words.title), h("p", {}, s.words.line),
      s.why && s.words.why ? h("p", { class: "soft why" }, s.words.why) : null,
      handNotes["sign|" + key] ? h("p", { class: "no", role: "alert" }, handNotes["sign|" + key]) : null,
      h("div", { class: "actions" },
        s.words.signIn && onSignInOpen ? h("button", { class: "approve", "data-sign-in-open": key, disabled: Boolean(coachBusy["sign|" + key]), onclick: () => onSignInOpen(s) }, s.words.signIn) : null,
        s.words.answer && onSignInAnswer ? h("button", { class: "quiet", "data-sign-in-answer": key, disabled: Boolean(coachBusy[key]), onclick: () => onSignInAnswer(s) }, s.words.answer) : null,
        s.words.why && s.words.whyTitle && !s.why ? h("button", { class: "quiet", "data-why": key, onclick: () => onWhy?.(s) }, s.words.whyTitle) : null)));
  }
  for (const c of home.reconnects) {
    out.push(h("section", { class: "hold part", "data-reconnect": c.id }, h("div", { class: "hold-top" }, h("span", {}, c.taf.name)),
      h("strong", {}, c.title), c.line ? h("p", { class: "soft" }, c.line) : null,
      h("button", { class: "approve", onclick: () => onApps(c) }, c.signIn)));
  }
  return out;
}

export function needsYouView({ w, list, home, tafs, note, now = Date.now(), device, asksPhone, asks = {}, lineOf, onBack, onRefuse, onPair, onAsk, onCancelAsk, onOpenCoach, onOpenTaf, onApps, onStep, stepNotes, stepBusy, onSetAside, onSetAllAside, coachBusy, onSignInAnswer, onWhy, onTurnOpen, onTurnDecline, onSignInOpen, handNotes }) {
  // The iPad's title, 34 bold rounded, and no Back: the sidebar stays beside it, as in the iPad's split view.
  const top = h("header", { class: "top" }, h("h1", { class: "display s34" }, w("needs_you.title")),
    // A browser with no phone to ask can be added with one, as a view-only Mac is ("Add this Mac").
    !asksPhone && onPair ? h("button", { class: "quiet", id: "pair", onclick: onPair }, w("pair.title", { device })) : null);
  if (!list) return h("main", { class: "wide" }, top, h("p", { class: "soft" }, w("common.loading")));
  if (list.unreadable) return h("main", { class: "wide" }, top, h("p", { role: "alert" }, w("common.could_not_read_why", { what: w("needs_you.title"), why: list.why ?? "" })));
  const parts = [top];
  if (note) parts.push(h("p", { class: "no", role: "alert" }, note));
  // Home's parts first, as the Mac lists them before held calls.
  if (home) parts.push(...partsView(w, home, { onOpenCoach, onOpenTaf, onApps, onStep, stepNotes, stepBusy, onSetAside, onSetAllAside, coachBusy, onSignInAnswer, onWhy, onTurnOpen, onTurnDecline, onSignInOpen, handNotes }));
  // Held calls KIFF listed that this page couldn't read still wait: the count, in a panel edged in amber, after the held
  // calls, as the iPad's (`needs-you.held-unread`), even when nothing else is shown.
  const unread = list.unread ? h("section", { class: "panel-ipad amber-edge", id: "held-unread" }, h("p", { class: "ink" }, w.count("needs_you.held_unread", list.unread))) : null;
  // Nothing waiting only when every list is empty and nothing unread waits: Board 6 above the iPad's two lines, the hint
  // the browser's own (`needs_you.empty_hint_here`: the iPad's sentence up to its lock screen, which a browser hasn't).
  if (!list.holds.length && !anyPart(home)) {
    if (unread) parts.push(unread);
    else parts.push(nothingWaitingArt(), h("section", { class: "panel-ipad", id: "nothing-waiting" },
      h("p", { class: "strong" }, w("needs_you.nothing_waiting")), h("p", { class: "soft" }, w("needs_you.empty_hint_here"))));
    return h("main", { class: "needs-you-screen wide" }, parts);
  }
  for (const hold of list.holds) {
    const taf = tafs.find((t) => t.agent && t.agent === hold.agent);
    const left = hold.expiresAt ? timeLeft(hold.expiresAt, now) : undefined;
    // The iPad's held card (`HeldCallCard`, the design book's page 3): the taf's initial and name with the time left, then
    // KIFF's amount leading when money moves, else the action; the taf's own words in their box; why it's held in its
    // own amber band, every line, right above the answers.
    const leadsWithMoney = Boolean(hold.amount);
    parts.push(h("section", { class: "hold", "data-hold": hold.id },
      h("div", { class: "hold-top" },
        taf ? tafAvatar(taf, 32) : null,
        h("span", { class: "hold-taf" }, taf ? taf.name : w("needs_you.a_taf")),
        hold.expiresAt ? h("span", { class: "clock", "data-expires": hold.expiresAt }, left ? w("needs_you.left", { time: left }) : w("needs_you.expired")) : null),
      hold.amount?.text ? h("div", { class: "amount" }, hold.amount.text) : null,
      hold.amount?.unread ? h("p", { class: "moves-unread" }, w("needs_you.moves_unread")) : null,
      h("div", { class: `hold-title${leadsWithMoney ? "" : " leads"}` }, hold.title),
      hold.tafAbout || hold.tafReason ? h("div", { class: "taf-says" }, h("div", { class: "taf-says-head" }, w("needs_you.taf_says")), hold.tafAbout ? h("p", { class: "about" }, hold.tafAbout) : null, hold.tafReason ? h("p", {}, hold.tafReason) : null) : null,
      // Why it's held: KIFF's words with their breaks, else its outcome in the shared words. A held call always says why.
      h("div", { class: typeof hold.reasonLines === "string" && hold.reasonLines.includes("\n") ? "why lines" : "why" }, hold.reasonLines ?? outcomeLine(hold.outcome, w)),
      h("p", { class: "soft nothing-sent" }, w("needs_you.nothing_sent")),
      askPart({ w, hold, asksPhone, state: asks[hold.id], waiting: Object.entries(asks).some(([id, s]) => id !== hold.id && (s?.kind === "waiting" || s?.kind === "sending")), lineOf, onAsk, onCancelAsk }),
      !refusable(hold) ? null : h("button", { class: "refuse", onclick: () => onRefuse(hold) }, w("needs_you.refuse"))));
  }
  if (unread) parts.push(unread);
  return h("main", { class: "needs-you-screen wide" }, parts);
}

/** Refuse asks first, as every app does before the device key signs: the hold's name, Refuse and Cancel. */
export function refuseConfirmView({ w, hold, onConfirm, onCancel }) {
  return h("div", { class: "consent-screen", role: "dialog", "aria-modal": "true", "aria-labelledby": "refuse-title",
    onkeydown: (e) => { if (e.key === "Escape") onCancel(); } },
    h("h2", { id: "refuse-title" }, hold.title),
    h("p", {}, w("needs_you.nothing_sent")),
    h("div", { class: "actions" },
      h("button", { class: "quiet", id: "refuse-cancel", onclick: onCancel }, w("common.cancel")),
      h("button", { class: "refuse", id: "refuse-confirm", onclick: onConfirm }, w("needs_you.refuse"))));
}

/**
 * Approve once on this browser: it asks the phone it was added with (a purchase never; the phone answers). Without one, it
 * says this device can't approve. While an ask waits, its line and the time left, and Cancel; after, its outcome.
 */
function askPart({ w, hold, asksPhone, state, waiting, lineOf, onAsk, onCancelAsk }) {
  // Only on a hold the phone can read whole and approve (`approveOnce`, the Mac's `HeldAsk.offers`).
  if (!asksPhone || !hold.approveOnce) return h("p", { class: "soft small" }, w("approval.device_can_not_approve_approve"));
  // One ask at a time: while another card's ask waits, this one offers nothing yet.
  if (!state && waiting) return null;
  if (!state) return h("button", { class: "approve", "data-ask": hold.id, onclick: () => onAsk(hold) }, w("needs_you.approve_once"));
  const line = lineOf(state);
  return h("div", { class: "ask" },
    h("p", { class: state.kind === "waiting" ? "needs-you" : "soft", "aria-live": "polite" }, line.text),
    state.kind === "waiting" && state.ask ? h("span", { class: "clock", "data-expires": state.ask.expiresAt }, "") : null,
    line.cancel ? h("button", { class: "quiet", "data-cancel": hold.id, onclick: () => onCancelAsk(hold) }, w("common.cancel")) : null,
    line.again && !waiting ? h("button", { class: "approve", "data-ask": hold.id, onclick: () => onAsk(hold) }, w("approval.ask_again")) : null);
}

/** "Set all aside", asked first in tafs cloud's words (`coach_waiting_clear`), with No in focus. */
export function setAllAsideConfirmView({ clear, onConfirm, onCancel }) {
  return h("div", { class: "consent-screen", role: "dialog", "aria-modal": "true", "aria-labelledby": "set-all-title",
    onkeydown: (e) => { if (e.key === "Escape") onCancel(); } },
    h("h2", { id: "set-all-title" }, clear.title),
    clear.text ? h("p", {}, clear.text) : null,
    h("div", { class: "actions" },
      h("button", { class: "quiet", id: "set-all-no", onclick: onCancel }, clear.no),
      h("button", { class: "refuse", id: "set-all-yes", onclick: onConfirm }, clear.yes)));
}
