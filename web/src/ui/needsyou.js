// Needs you (docs/web.md, "Needs you"; tafs-macos docs/approvals.md, "The Needs you screen"): each held call on a card edged
// in amber: the taf, the time left counting down, KIFF's amount and name for the call, KIFF's reason, the taf's own words in
// a box of their own, "Nothing is sent until you approve.", and Refuse. This browser can't approve: it says so.

import { h } from "./dom.js";
import { timeLeft } from "../held.js";

export function needsYouView({ w, list, tafs, note, now = Date.now(), device, asksPhone, onBack, onRefuse, onPair }) {
  const top = h("header", { class: "top" }, h("button", { class: "quiet", id: "back", onclick: onBack }, w("common.back")), h("h1", {}, w("needs_you.title")),
    // A browser with no phone to ask can be added with one, as a view-only Mac is ("Add this Mac").
    !asksPhone && onPair ? h("button", { class: "quiet", id: "pair", onclick: onPair }, w("pair.title", { device })) : null);
  if (!list) return h("main", {}, top, h("p", { class: "soft" }, w("common.loading")));
  if (list.unreadable) return h("main", {}, top, h("p", { role: "alert" }, w("common.could_not_read_why", { what: w("needs_you.title"), why: list.why ?? "" })));
  const parts = [top];
  if (note) parts.push(h("p", { class: "no", role: "alert" }, note));
  if (list.unread) parts.push(h("p", { class: "needs-you" }, w.count("needs_you.held_unread", list.unread)));
  if (!list.holds.length) {
    parts.push(h("section", { class: "half" }, h("p", {}, w("needs_you.nothing")), h("p", { class: "soft small" }, w("needs_you.empty_hint"))));
    return h("main", {}, parts);
  }
  for (const hold of list.holds) {
    const taf = tafs.find((t) => t.agent && t.agent === hold.agent);
    const left = hold.expiresAt ? timeLeft(hold.expiresAt, now) : undefined;
    parts.push(h("section", { class: "hold", "data-hold": hold.id },
      h("div", { class: "hold-top" },
        h("span", {}, taf ? taf.name : w("needs_you.a_taf")),
        hold.expiresAt ? h("span", { class: "clock", "data-expires": hold.expiresAt }, left ? w("needs_you.left", { time: left }) : w("needs_you.expired")) : null),
      hold.amount?.text ? h("div", { class: "amount" }, hold.amount.text) : null,
      hold.amount?.unread ? h("p", { class: "soft" }, w("needs_you.moves_unread")) : null,
      h("div", { class: "hold-title" }, hold.title),
      hold.reason ? h("span", { class: "pill" }, hold.reason) : null,
      hold.tafAbout || hold.tafReason ? h("div", { class: "taf-says" }, h("div", { class: "eyebrow" }, w("needs_you.taf_says")), hold.tafAbout ? h("p", {}, hold.tafAbout) : null, hold.tafReason ? h("p", {}, hold.tafReason) : null) : null,
      h("p", { class: "soft small" }, w("needs_you.nothing_sent")),
      hold.purchase || hold.version === undefined ? null : h("button", { class: "refuse", onclick: () => onRefuse(hold) }, w("needs_you.refuse")),
      h("p", { class: "soft small" }, w("approval.device_can_not_approve_approve"))));
  }
  return h("main", {}, parts);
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
