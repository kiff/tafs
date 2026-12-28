// Your brief's screen, as the iPad's `BriefView` (Missions design v2.1): the title at 34 rounded, its when line and the
// label chips; then, on a wide screen, the decisions (and Coach's chats waiting) beside what got done, the next move and
// the rest; the credits line under both. A recommendation is shown, never acted on, and nothing is signed from here.

import { h } from "./dom.js";
import { icon, tafAvatar } from "./brand.js";
import { recommended } from "../brief.js";

/** One decision's card, as the iPad's: its taf, Urgent and its deadline; the question; Coach's pick and why; meanwhile. */
function decisionCard({ w, d, words, taf, busy, on }) {
  const pick = recommended(d);
  const others = d.answers.filter((a) => a !== pick);
  const head = h("div", { class: "brief-head" },
    taf ? tafAvatar(taf, 26) : null, h("span", { class: "brief-taf" }, taf?.name ?? ""),
    d.urgent ? h("span", { class: "brief-urgent" }, words.urgent) : null,
    d.deadline ? h("span", { class: "brief-deadline" }, d.deadline) : null);
  return h("article", { class: `panel brief-decision${d.urgent ? " urgent" : ""}`, "data-decision": d.id },
    head,
    h("p", { class: "brief-question" }, d.question),
    d.moves ? (d.moves.read ? h("p", { class: "brief-moves" }, w("needs_you.moves", { amount: d.moves.text }))
      : h("p", { class: "brief-moves unread" }, w("needs_you.moves_unread"))) : null,
    pick ? h("div", { class: "brief-recommends" }, h("p", { class: "brief-pick" }, icon("sparkle"), `${words.recommends}: ${pick.words}`), h("p", {}, d.why)) : null,
    d.meanwhile ? h("p", { class: "brief-meanwhile" }, h("strong", {}, words.meanwhile), " ", d.meanwhile) : null,
    d.cantWait ? h("p", { class: "brief-cant-wait" }, icon("clock"), d.cantWait) : null,
    pick ? h("button", { class: "brand brief-answer", "data-answer": pick.answer, disabled: busy, onclick: () => on.answer(d, pick) }, icon("sparkle"), pick.words) : null,
    others.length || d.later ? h("div", { class: "brief-answers" },
      others.map((a) => h("button", { class: `brief-answer outline${a.decline ? " decline" : ""}`, "data-answer": a.answer, disabled: busy, onclick: () => on.answer(d, a) }, a.words)),
      d.later && !d.urgent ? h("button", { class: "brief-answer outline", "data-later": d.id, disabled: busy, onclick: () => on.later(d) }, d.later) : null) : null,
    d.note ? h("p", { class: "brief-note" }, d.note) : null);
}

/** A case of what got done, as the iPad's `CaseRow`: its dot (closed green, waiting amber, else dim), name and words. */
const caseRow = (c) => h("li", { class: `brief-case ${c.state}` }, h("span", { class: "dot", "aria-hidden": "true" }),
  h("div", {}, c.name ? h("p", { class: "brief-case-name" }, c.name) : null, h("p", { class: "brief-case-words" }, c.words)));

export function briefView({ w, b, x, tafOf, on }) {
  const words = b.words;
  const chips = b.labels.length ? h("div", { class: "brief-chips", role: "group", id: "brief-labels" },
    [{ id: null, name: words.all || w("home.labels_all"), count: undefined, waiting: 0 }, ...b.labels].map((l) =>
      h("button", { class: "brief-chip", "aria-pressed": (x.label ?? null) === l.id ? "true" : "false", "data-label": l.id ?? "", onclick: () => on.label(l.id) },
        l.waiting ? h("span", { class: "dot", "aria-hidden": "true" }) : null, h("span", {}, l.name),
        l.count !== undefined ? h("span", { class: "brief-chip-count" }, String(l.count)) : null))) : null;
  const header = h("header", { class: "brief-header" },
    h("h1", { class: "display" }, words.title),
    words.when ? h("p", { class: "brief-when" }, icon("clock"), words.when) : null, chips);
  const open = b.decisions.filter((d) => !x.setAside.has(d.id));
  const left = [
    open.length ? h("p", { class: "eyebrow" }, words.decisions) : null,
    b.more ? h("p", { class: "soft brief-more" }, b.more.words) : null,
    ...open.map((d) => decisionCard({ w, d, words, taf: tafOf(d.ref.taf), busy: x.busy.has(d.id), on })),
    x.note ? h("p", { class: "no small", role: "alert", id: "brief-note" }, x.note) : null,
    b.coachWaiting ? h("button", { class: "panel brief-link", id: "brief-coach-waiting", onclick: () => on.needsYou() }, h("span", {}, b.coachWaiting.words), icon("chevron")) : null,
  ];
  const right = [
    b.done.length ? h("p", { class: "eyebrow" }, words.done) : null,
    b.done.length ? h("div", { class: "panel brief-done", id: "brief-done" }, b.done.map((g, i) => h("div", { class: "brief-group" },
      i ? h("hr", {}) : null, h("ul", {}, g.cases.map(caseRow)), g.value ? h("p", { class: "brief-value" }, g.value) : null))) : null,
    b.nextMove && !x.moveDismissed ? h("section", { class: "panel brief-next", id: "brief-next" },
      h("p", { class: "eyebrow brief-next-head" }, icon("sparkle"), words.nextMove),
      h("p", { class: "brief-next-words" }, b.nextMove.words),
      h("div", { class: "brief-answers" },
        // Start opens Coach with the move written in: offered only to somebody who may use Coach, so it never does nothing.
        x.mayCoach ? h("button", { class: "brief-answer outline amber", id: "brief-next-start", onclick: () => on.startMove(b.nextMove) }, b.nextMove.start) : null,
        h("button", { class: "brief-answer outline", id: "brief-next-dismiss", onclick: () => on.dismissMove() }, b.nextMove.dismiss))) : null,
    b.rest ? h("button", { class: "panel brief-link", id: "brief-rest", onclick: () => on.needsYou() }, h("span", {}, b.rest.words), icon("chevron")) : null,
  ];
  return h("main", { class: "brief" }, header,
    h("div", { class: "brief-columns" }, h("div", { class: "brief-col" }, left), h("div", { class: "brief-col" }, right)),
    b.credits ? h("p", { class: "brief-credits" }, b.credits) : null);
}
