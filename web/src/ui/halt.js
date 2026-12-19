// Halt (docs/web.md, "Halt"; tafs-macos `Sources/App/taf/HaltView.swift`, the iPad's `HaltRow` and `HaltScreen`): the row
// that opens a halt with where it stands, and the halt's own sheet: where it stands, who holds it, and Halt now. Resuming
// is signed, so the sheet says where to resume instead. Every word is a Strings key or tafs cloud's own.

import { icon } from "./brand.js";
import { h } from "./dom.js";
import { headlineKey, explanation } from "../halt.js";

/** The hand: the apps' raised hand, filled once halted or halting, as the iPad's `hand.raised` and `hand.raised.fill`. */
const hand = (state) => {
  const el = icon("hand");
  el.classList.add("hand");
  if (state !== "running") el.classList.add("held");
  return el;
};

/**
 * A taf's Halt row on its Card tab, for whoever manages it on a live taf (the Mac's `HaltRow`): "Halt", then "Stop it until
 * you resume" while it runs, else where it stands in red. The whole row opens the sheet.
 */
export function haltRow({ w, halt, onOpen }) {
  const state = halt?.state ?? "running";
  return h("button", { class: "panel halt-row", id: "taf-halt", onclick: onOpen },
    hand(state),
    h("span", { class: "lines" },
      h("span", { class: "title" }, w("taf.halt.title")),
      h("span", { class: state === "running" ? "line dim" : "line no" }, state === "running" ? w("halt.row_running") : w(headlineKey(state)))),
    h("span", { class: "chevron", "aria-hidden": "true" }));
}

/** The sidebar's Halt all (the Mac's `HaltAllItem`): the hand, "Halt all", and where it stands in red unless every taf runs. */
export function haltAllItem({ w, halt, onOpen }) {
  const state = halt?.state ?? "running";
  return h("button", { class: "item halt-all", id: "side-halt-all", onclick: onOpen },
    hand(state),
    h("span", { class: "lines" },
      h("span", { class: "title" }, w("taf.halt.title_all")),
      state === "running" ? null : h("span", { class: "line no" }, w(headlineKey(state)))));
}

/**
 * A halt's own sheet (the Mac's `HaltView`), a taf's (`name`) or every taf's: its title with Halt all's ⓘ when tafs cloud
 * sends it, where it stands and what halting does, who holds it once it isn't running, then Halt now; while halting, the
 * wait and Halt again; once halted, where to resume, since resuming is signed. `model`: `{halt, busy, notHalted, info}`.
 */
export function haltSheet({ w, time, all, name, model, on }) {
  const halt = model.halt ?? { state: "running" };
  const close = () => on.close?.();
  const parts = [];
  parts.push(h("header", { class: "sheet-head" },
    h("h2", { id: "halt-title" }, w(all ? "taf.halt.title_all" : "taf.halt.title")),
    halt.sheet ? h("button", { class: "quiet info", id: "halt-info", "aria-expanded": model.info ? "true" : "false", "aria-label": halt.sheet.title, onclick: () => on.info?.() }, "ⓘ") : null,
    h("button", { class: "quiet", id: "halt-done", onclick: close }, w("common.done"))));
  // Halt all's sheet, in tafs cloud's words, under the title while it's open.
  if (halt.sheet && model.info) {
    parts.push(h("section", { class: "panel halt-info", id: "halt-info-sheet" },
      h("p", { class: "strong" }, halt.sheet.title),
      halt.sheet.sections.map((s) => h("div", {}, h("p", { class: "eyebrow" }, s.heading), h("p", {}, s.text)))));
  }
  parts.push(h("section", { class: "panel" },
    h("p", { class: `eyebrow ${halt.state === "running" ? "dim" : "no"}` }, name ?? w("taf.halt.all_tafs")),
    h("p", { class: "halt-headline", id: "halt-state" }, w(headlineKey(halt.state))),
    h("p", { class: "soft" }, explanation(halt, all, w, time))));
  if (halt.state !== "running") {
    const part = (key, held, id) => h("li", { class: "halt-part", "data-part": id },
      h("span", { class: held ? "tick ok" : "tick", "aria-hidden": "true" }),
      h("span", {}, w(key)),
      h("span", { class: "dim" }, w(held ? "taf.halt.part_held" : "taf.halt.part_waiting")));
    parts.push(h("section", { class: "panel" },
      h("p", { class: "eyebrow" }, w("taf.halt.who_holds")),
      h("ul", { class: "halt-parts" },
        part("taf.halt.no_run_starts", halt.runtime, "runtime"),
        part("taf.halt.kiff_refuses", halt.kiff, "kiff"),
        part("taf.halt.connection_sends_nothing", halt.planque, "planque")),
      halt.account && !all ? h("p", { class: "dim small" }, w("taf.halt.halted_with_all")) : null));
  }
  if (halt.state === "running") {
    parts.push(h("button", { class: "outline no", id: "halt-now", disabled: model.busy || undefined, onclick: () => on.halt?.() },
      model.busy ? w("taf.halt.halting") : w(all ? "halt.all_now" : "halt.now")));
  } else if (halt.state === "halting") {
    parts.push(h("p", { class: "dim", role: "status" }, w("taf.halt.halting_wait")));
    // Halt again: a part that didn't take it the first time is asked again.
    parts.push(h("button", { class: "outline no", id: "halt-again", disabled: model.busy || undefined, onclick: () => on.halt?.() }, w("halt.again")));
  } else if (!(halt.account && !all)) {
    // Resuming gives authority back, so it's signed: the web never signs it, and says where it's approved.
    parts.push(h("p", { class: "dim small", id: "halt-resume-where" }, w("approval.device_can_not_approve_approve")));
    // What runs first once it's resumed, in tafs cloud's words, as the iPad draws it under Resume.
    if (halt.heldLine) parts.push(h("p", { class: "dim small", id: "halt-held-line" }, halt.heldLine));
  }
  if (model.notHalted) parts.push(h("p", { class: "no", role: "alert" }, model.notHalted));
  return h("div", { class: "sheet-backdrop" },
    h("div", { class: "sheet halt", role: "dialog", "aria-modal": "true", "aria-labelledby": "halt-title",
      onkeydown: (e) => { if (e.key === "Escape") close(); } }, parts));
}
