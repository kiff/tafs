// A chat (docs/web.md, "Chats"; tafs-macos docs/coach.md and docs/taf.md): its name and Back, the messages (the taf's in the
// apps' Markdown, the person's as written), the work in progress, a turn that failed in tafs cloud's words, a taf's question
// with its choices, Coach's cards where they came (a card that waits on the phone says so), and the message box.

import { h } from "./dom.js";
import { placed } from "../chat.js";
import { render } from "../../../chrome/src/chatmd.js";
import { setWords } from "../../../chrome/src/paragraphs.js";
import { direction } from "../../../chrome/src/direction.js";
import { readCards } from "../coachcards.js";
import { coachCardView, setupShapeView } from "./coachcards.js";

/**
 * `held(exception)`, on a taf's page: a held call's card where the taf made it, from Needs you's list; null for one Needs you
 * no longer lists (answered), and undefined, before Needs you is read, for its line alone.
 */
export function chatView({ w, title, thread, note, sending, onBack, onSend, onAnswer, start, embedded = false, held, coachCards, intro }) {
  const screen = direction(w.lang);
  // On a taf's page the chat is its first tab: the page draws the taf's name. Alone, it's Coach's, as the iPad's: its
  // title in the bar, inline, on Coach's own wash; no Back, since the sidebar stays beside it (the iPad's split view).
  const top = embedded ? null : h("header", { class: "top chat-bar" }, h("h1", { class: "chat-title" }, title));
  const page = embedded ? "chat" : "chat coach-chat";
  if (!thread && start) return h(embedded ? "div" : "main", { class: page }, top, startAskView(w, start));
  if (!thread) return h(embedded ? "div" : "main", { class: page }, top, h("p", { class: "soft" }, note ?? w("common.loading")));
  const list = h("ol", { class: "messages", "aria-live": "polite" });
  // Coach's chat draws its cards where tafs cloud placed them (docs/web.md, "Coach's cards"); a taf's, its held calls.
  const cards = coachCards ? readCards(thread.cards) : [];
  const extras = held ? (thread.held ?? []) : cards.map((card) => ({ at: card.at, card }));
  for (const slot of placed(thread.messages, extras)) {
    if (slot.extra?.card) {
      const drawn = coachCardView({ w, card: slot.extra.card, cards, ...coachCards });
      if (drawn) list.append(h("li", { class: "coach-card-slot", "data-key": slot.extra.card.key }, drawn));
      continue;
    }
    if (slot.extra) {
      const card = held(slot.extra.exception);
      if (card === undefined) list.append(h("li", { class: "held-call", "data-held": slot.extra.exception }, needsYouLine(w)));
      else if (card) list.append(h("li", { class: "held-call", "data-held": slot.extra.exception }, card));
      continue;
    }
    const m = slot.message;
    const body = h("div", { class: "body" });
    if (m.from === "taf") body.append(render(document, m.text, screen));
    else setWords(document, body, m.text, screen);
    list.append(h("li", { class: `msg ${m.from === "owner" ? "mine" : "theirs"}`, "data-message": m.id }, body));
  }
  // An empty chat with an intro (Improve's, as the iPad's) shows the intro in the list's place until the first message.
  const parts = [top, intro && !thread.messages.length && !extras.length ? intro : list];
  if (thread.working) parts.push(h("p", { class: "soft working" }, w("chat.working")));
  if (thread.failed?.words) parts.push(h("p", { class: "no", role: "alert" }, thread.failed.words));
  // Each card says itself where Coach's cards are drawn; elsewhere one line says a card waits on the phone.
  if (thread.waitsOnPhone && !coachCards) parts.push(h("p", { class: "needs-you" }, w("coach.needs_you_approve")));
  if (thread.question) {
    const q = thread.question;
    parts.push(h("section", { class: "question" },
      h("p", { class: "needs-you" }, w("coach.needs_you_question")),
      q.title ? h("p", { class: "q-title" }, q.title) : null,
      q.text ? h("p", {}, q.text) : null,
      h("div", { class: "choices" }, q.choices.map((c) => h("button", { class: "quiet choice", onclick: () => onAnswer(q, c) }, c.label)))));
  }
  if (note) parts.push(h("p", { class: "no", role: "alert" }, note));
  // The box wraps and grows to six lines, then scrolls; Return sends, Shift-Return or Option-Return adds a line, as the
  // Mac's composer (tafs-macos#493). A key that finishes an input method's composition never sends.
  const grow = () => { box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight, sixLines(box)) + "px"; };
  // As the iPad's: "Message <the taf>", and "Write the next message" while it's working on one.
  const hint = sending || !title ? w("chat.write_next") : w("chat.message_taf", { taf: title });
  const box = h("textarea", { id: "message", rows: 1, maxlength: 2000, placeholder: hint, "aria-label": hint,
    oninput: () => { grow(); send.disabled = sending || !box.value.trim(); },
    onkeydown: (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      form.requestSubmit();
    } });
  // Send is the iPad's round brand button with its arrow, named for a screen reader, and off while the box is empty.
  const send = h("button", { id: "send", class: "send-round", type: "submit", disabled: true, "aria-label": sending ? w("common.sending") : w("common.send"),
    title: w("common.send") }, h("span", { "aria-hidden": "true" }, "↑"));
  const form = h("form", { class: "composer", onsubmit: (e) => { e.preventDefault(); if (box.value.trim()) onSend(box.value); } }, box, send);
  parts.push(form);
  // Coach's chat on a wide Coach: "Taking shape" beside it, as the Mac's and the iPad's, at 780 across or wider (a container
  // query in app.css); there the plan is the panel's, and narrower the panel is gone and the plan is in the chat.
  if (coachCards) return h("main", { class: "chat coach-chat coach-shaped" }, h("div", { class: "coach-split" }, h("div", { class: "coach-thread" }, parts), setupShapeView(w, cards, coachCards.drafts, coachCards.grants)));
  return h(embedded ? "div" : "main", { class: page }, parts);
}

/** Needs you's line: a held call is answered in Needs you, never in the chat. */
function needsYouLine(w) {
  return h("p", { class: "held-needs" }, h("span", { class: "dot", "aria-hidden": "true" }), w("coach.needs_you_approve"));
}

/**
 * A call KIFF holds, where the taf made it in its chat (the Mac's `TafChatHeldCard`, the iPad's `HeldCallCard`): KIFF's read
 * of what it moves, what it is, KIFF's reason (else its outcome in the shared words), and Needs you's line.
 */
export function heldCallCard(w, hold, why) {
  return h("div", { class: "held-card" },
    hold.amount?.text ? h("p", { class: "held-amount" }, hold.amount.text) : null,
    h("p", { class: "held-title" }, hold.title),
    why ? h("p", { class: "held-why" }, why) : null,
    needsYouLine(w));
}

/** Six lines of the box's own text, its padding included: as tall as it grows before it scrolls. */
function sixLines(box) {
  const s = getComputedStyle(box);
  const line = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.45 || 20;
  return line * 6 + (parseFloat(s.paddingTop) || 0) + (parseFloat(s.paddingBottom) || 0) + (parseFloat(s.borderTopWidth) || 0) + (parseFloat(s.borderBottomWidth) || 0);
}

/** tafs cloud's consent screen over the chat: its title, its lines, Allow and Not now. No key allows: only a click. */
export function consentView({ screen, onAllow, onNotNow, busy = false, keys = { tabbed: false, lastKey: "" } }) {
  // No key allows by accident. The screen opens with Not now in focus, so a person still typing their message answers
  // nothing. A pointer's click on Allow allows. A key's click (Return or Space: it carries no pointer, `detail` 0) allows
  // only once the person has Tabbed to Allow themselves, so the keyboard alone can still give it.
  // `keys` is held with the screen's state by its caller, so a redraw (a read every few seconds) keeps the Tab.
  const allowClick = (e) => { if (e.detail > 0 || keys.tabbed) onAllow(); };
  const dialog = h("div", { class: "consent-screen", role: "dialog", "aria-modal": "true", "aria-labelledby": "consent-title",
    onkeydown: (e) => { keys.lastKey = e.key; if (e.key === "Escape" && !busy) onNotNow(); } },
    h("h2", { id: "consent-title" }, screen.title),
    // What's new, for a yes at an earlier version: above the lines it brings.
    screen.whatsNew && h("p", { class: "whats-new" }, screen.whatsNew),
    screen.lines.map((l) => h("p", {}, l)),
    h("div", { class: "actions" },
      // While Allow is on its way, Not now waits for its answer: tafs cloud may already be recording the yes.
      h("button", { class: "quiet", id: "consent-not-now", type: "button", disabled: busy, "aria-disabled": busy ? "true" : undefined, onclick: () => { if (!busy) onNotNow(); } }, screen.notNow),
      h("button", { id: "consent-allow", type: "button", onclick: allowClick, onfocus: () => { if (!keys.redrawing) keys.tabbed = keys.lastKey === "Tab"; }, onblur: () => { if (!keys.redrawing) keys.tabbed = false; } }, screen.allow)));
  return dialog;
}

/**
 * Coach's start on a browser that asks its phone (tafs-macos `PhoneAskArea`, #496): "This device can't approve…", then Start,
 * which asks the phone; while the ask waits, its line ("Sent to {phone}") and Cancel; once it's over, its outcome and Ask
 * again where the design offers it. The phone starts Coach; this page follows it.
 */
export function startAskView(w, { line, busy, onAsk, onCancel }) {
  const first = !line;
  return h("section", { class: "start-ask", id: "coach-start" },
    h("p", {}, w("approval.device_can_not_approve_approve")),
    // A line that repeats the one above (a refused "can't approve") isn't drawn twice.
    line && line.text !== w("approval.device_can_not_approve_approve") ? h("p", { class: line.cancel ? "needs-you" : "soft", "aria-live": "polite" }, line.text) : null,
    line?.cancel ? h("button", { class: "quiet", id: "coach-start-cancel", onclick: onCancel }, w("common.cancel")) : null,
    first || line.again ? h("button", { class: "approve", id: "coach-start-ask", disabled: Boolean(busy), onclick: onAsk }, busy ? w("common.sending") : first ? w("coach.start") : w("approval.ask_again")) : null);
}
