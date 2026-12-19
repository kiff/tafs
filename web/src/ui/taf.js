// A taf's page (docs/web.md, "A taf's page"; tafs-macos docs/taf.md, TafView and TafCardTab): its avatar, name and state;
// who it's shared with, for whoever manages it; its tabs; and the tab chosen. Chat has the Cards beside it; Card is the
// wallet, what the front Card lets the taf do, how KIFF counts it, and what's pending on it.

import { h } from "./dom.js";
import { TABS, tafHead, frontCard, stacked, shade, figure, eachFact, ruleSummary, outsideWords, pending, unitWords } from "../taf.js";

const COLORS = 8;

/**
 * The page. `tabs`: the tabs drawn, in the iPad's order; `tab`: the one chosen; `chat`: the chat's own element, for the
 * Chat tab; `cards`: the taf's Cards as read; `front`: the Card chosen to the front; `counting`: the Card whose "How this is
 * counted" is open; `share`: who it's shared with, for whoever manages it (undefined draws no line), and whether Share was
 * clicked; `day(iso)`: a day as the page writes it.
 */
export function tafPage({ w, taf, tabs = TABS, tab = "chat", chat, cards = [], front, issuedBy, manages = false, share, counting, day, on = {} }) {
  const head = tafHead(taf);
  const parts = [
    h("header", { class: "taf-head" },
      h("span", { class: `avatar c${taf.color % COLORS}`, "aria-hidden": "true" }),
      h("h1", { class: "taf-name" }, taf.name),
      head?.chip ? h("span", { class: `state-chip ${head.chip.tone}`, id: "taf-state" }, w(head.chip.key))
        : head?.line ? h("span", { class: "soft work-line", id: "taf-state" }, head.line) : null),
  ];
  if (manages && share) parts.push(shareLine(w, share, on));
  parts.push(h("div", { class: "taf-tabs", role: "tablist", "aria-label": taf.name },
    tabs.map((t) => h("button", { role: "tab", id: `tab-${t}`, "aria-selected": t === tab ? "true" : "false", "aria-controls": "taf-panel",
      tabindex: t === tab ? "0" : "-1", onclick: () => on.tab?.(t), onkeydown: (e) => arrows(e, tabs, tab, on) }, w(`taf.section.${t}`)))));
  const panel = tab === "card" ? cardTab({ w, taf, cards, front, issuedBy, manages, day, on })
    : h("div", { class: "taf-chat-row" }, chat, cardColumn({ w, taf, cards, front, issuedBy, day, on }));
  parts.push(h("section", { id: "taf-panel", role: "tabpanel", "aria-labelledby": `tab-${tab}`, class: `taf-panel ${tab}` }, panel));
  if (counting) parts.push(countedSheet(w, counting, on));
  return h("main", { class: "taf-page" }, parts);
}

/** Left and right move between the tabs, Home and End to the first and last, as a tab list does. */
function arrows(e, tabs, tab, on) {
  const i = tabs.indexOf(tab);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  on.tab?.(tabs[(next + tabs.length) % tabs.length]);
}

/**
 * Who uses the taf, under its head (the Mac's `ShareLine`): Share, then the line. Sharing is an approval KIFF takes from a
 * key this browser hasn't, so Share says where it's done (`approval.device_can_not_approve_approve`) and sends nothing.
 */
function shareLine(w, share, on) {
  return h("div", { class: "share-line" },
    h("div", { class: "share-row" },
      h("button", { class: "quiet share-button", id: "taf-share", onclick: () => on.share?.() }, w("people.share.action")),
      h("span", { class: "soft", id: "taf-shared-with" }, share.line)),
    share.said ? h("p", { class: "soft", role: "status" }, w("approval.device_can_not_approve_approve")) : null);
}

/** The Cards beside the chat (the Mac's `cardColumn`): their heading, the wallet, and the way to the Card tab. None with no Card. */
function cardColumn({ w, taf, cards, front, issuedBy, day, on }) {
  if (!cards.length) return null;
  return h("aside", { class: "card-column", "aria-label": w.count("card.heading", cards.length) },
    h("p", { class: "eyebrow" }, w.count("card.heading", cards.length)),
    wallet({ w, taf, cards, front, issuedBy, day, on }),
    h("button", { class: "quiet all-of", id: "card-all-of", onclick: () => on.tab?.("card") }, w.count("card.all_of", cards.length)));
}

/**
 * The Cards as a wallet (the Mac's `CardStack`): the furthest back on top, each a band above the one in front and a shade
 * darker, so Cards of one colour read apart. A click brings one to the front.
 */
function wallet({ w, taf, cards, front, issuedBy, day, on }) {
  const order = stacked(cards, front);
  return h("div", { class: "wallet" }, order.map((card, i) => {
    const depth = order.length - 1 - i;
    const face = cardFace({ w, taf, card, issuedBy, day });
    const dark = shade(depth);
    // The shade's own layer, its opacity set through the page's style object: the page takes no style attribute.
    const veil = h("span", { class: "veil", "aria-hidden": "true" });
    veil.style.opacity = String(dark);
    const button = h("button", { class: "wallet-card", "data-card": card.id, "aria-label": w("taf.show_card", { title: card.title }),
      "aria-pressed": depth === 0 ? "true" : "false", onclick: () => on.front?.(card.id) }, face, veil);
    return button;
  }));
}

/** A Card's face (the Mac's `CardFace`): title, the figure, its first fact and tools, who issued it and until when. */
function cardFace({ w, taf, card, issuedBy, day }) {
  const fig = figure(card, w);
  const fact = card.rules.length ? card.rules.map((r) => eachFact(r, w)).find(Boolean) : w("card.no_actions_short");
  const ends = !card.active ? [h("span", { class: "strong" }, w("card.ended"))]
    : card.expires ? [h("span", { class: "small" }, w("card.until")), h("span", { class: "strong" }, day(card.expires))]
    : [h("span", { class: "small" }, w("card.ends")), h("span", { class: "strong" }, w("card.no_end_date"))];
  return h("div", { class: `card-face c${taf.color % COLORS}${card.active ? "" : " faded"}` },
    h("span", { class: "card-title mono" }, card.title),
    fig ? h("span", { class: "card-figure" }, fig.big) : null,
    fig ? h("span", { class: "card-figure-line" }, fig.line) : null,
    fact ? h("span", { class: "mono small" }, fact) : null,
    card.rules.length > 1 ? h("span", { class: "mono small" }, w.count("card.tools", card.rules.length)) : null,
    h("span", { class: "card-foot" },
      h("span", { class: "issued" }, h("span", { class: "small" }, w("card.issued_by")), h("span", { class: "strong" }, issuedBy)),
      h("span", { class: "ends" }, ends)));
}

/**
 * The Card tab (the Mac's `TafCardTab`): tafs cloud's words for its time zone, the wallet, what the front Card lets the taf
 * do (KIFF's own lines when it sent them for every Card, else each rule with its limits), its totals for each item, how KIFF
 * counts it, what's pending, and why its total has no currency.
 */
function cardTab({ w, taf, cards, front, issuedBy, manages, day, on }) {
  const parts = [];
  if (taf.timeZoneWords) parts.push(h("p", { class: "soft" }, taf.timeZoneWords));
  if (taf.scheduleTimeZoneWords) parts.push(h("p", { class: "amber-text" }, taf.scheduleTimeZoneWords));
  const shown = frontCard(cards, front);
  if (shown) {
    parts.push(wallet({ w, taf, cards, front, issuedBy, day, on }));
    // A Card with no rules has no panel under it, never an empty one.
    if (shown.kiffLines.length) {
      parts.push(h("div", { class: "panel rules", id: "card-rules" },
        shown.kiffLines.map((group) => h("div", { class: "kiff-lines" }, group.map((l) => h("p", {}, l))))));
    } else if (shown.rules.length) {
      parts.push(h("div", { class: "panel rules", id: "card-rules" }, shown.rules.map((r) => {
        const outside = outsideWords(r, w), summary = ruleSummary(r, w);
        return h("div", { class: "rule" },
          h("div", {}, h("p", { class: "rule-label" }, r.label), outside ? h("p", { class: "soft small" }, outside) : null),
          summary ? h("p", { class: "mono rule-summary" }, summary) : null);
      })));
    }
    for (const line of shown.eachItem) parts.push(h("p", { class: "each-item" }, line));
    if (shown.counted.length) parts.push(h("button", { class: "panel-link", id: "card-counted", onclick: () => on.counted?.(shown.id) }, w("card.how_counted")));
    for (const line of pending(shown)) parts.push(h("p", { class: "soft" }, line));
    const unit = unitWords(shown);
    if (unit) {
      parts.push(h("div", { class: "unit-words" },
        h("p", { class: "soft" }, unit),
        manages && on.reconnect ? h("button", { class: "quiet amber-text", id: "card-reconnect", onclick: () => on.reconnect() }, w("connect.reconnect_in_coach")) : null));
    }
  }
  return h("div", { class: "card-tab" }, parts);
}

/** Card › How this is counted (the Mac's `CountedView`): for each tool, KIFF's lines under its title. Escape or Done closes it. */
function countedSheet(w, card, on) {
  return h("div", { class: "sheet-backdrop" },
    h("div", { class: "sheet counted", role: "dialog", "aria-modal": "true", "aria-labelledby": "counted-title",
      onkeydown: (e) => { if (e.key === "Escape") on.closeCounted?.(); } },
      h("header", { class: "sheet-head" },
        h("h2", { id: "counted-title" }, w("card.how_counted")),
        h("button", { class: "quiet", id: "counted-done", onclick: () => on.closeCounted?.() }, w("common.done"))),
      card.counted.map((t) => h("section", { class: "counted-tool" },
        h("p", { class: "eyebrow" }, t.title),
        h("div", { class: "panel" }, t.lines.map((l) => h("p", {}, l)))))));
}
