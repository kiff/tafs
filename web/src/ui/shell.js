// The signed-in page as the iPad's split view (ios HomeSplitView.swift) and the Mac's port of it (tafs-macos
// ShellView.swift): a sidebar that stays, and the screen chosen in it beside. The sidebar draws only what tafs cloud and
// KIFF sent (sidebar.js reads it); a row opens its screen, and the chosen one is marked for the eye and for a screen reader.

import { haltAllItem, haltSheet } from "./halt.js";
import { h } from "./dom.js";
import { mascot, tafMascot, icon } from "./brand.js";
import { nowLine, healthNow } from "../home.js";
import { SCREENS, heldRows, heldLine, STATUS_PAGE } from "../sidebar.js";


// The job's category colour bar: set through the element's style object, which the page's CSP (`style-src 'self'`) allows
// where a style attribute it would refuse; the colour is a `#RRGGBB` the reader checked, else the line's grey.
const bar = (color) => {
  const el = h("span", { class: "bar", "aria-hidden": "true" });
  if (color) el.style.backgroundColor = color;
  return el;
};

/** The page's two panes: the sidebar (a `nav`) and the screen beside it. */
export function shellLayout() {
  const aside = h("nav", { class: "sidebar", id: "sidebar" });
  const detail = h("div", { class: "detail", id: "detail" });
  // A sheet opened from the sidebar (Halt all's) is drawn here, over both, never under the screen chosen.
  const layer = h("div", { class: "layer", id: "layer" });
  return { element: h("div", { class: "shell" }, aside, detail, layer), aside, detail, layer };
}

/** What the sidebar opens over every screen: Halt all's sheet while it's open, else nothing. */
export function sidebarLayer({ w, time, side, on }) {
  return side.haltAll?.open ? [haltSheet({ w, time, all: true, model: side.haltAll, on: on.haltAllSheet ?? {} })] : [];
}

/**
 * The sidebar's contents. `side` is what was read (`home`, `holds`, `lists`, `gallery`, `plan`, `account`, `unreachable`,
 * `retrying`); `chosen` the screen open (`overview`, a `SCREENS` id, `account`, `coach`) or `{taf}` for a taf's page; `on`
 * the screens each row opens. A row whose screen this page doesn't open yet (no handler) isn't drawn.
 */
export function sidebarView({ w, time, side, chosen, on }) {
  const isChosen = (id) => chosen === id;
  const current = (yes) => (yes ? "page" : undefined);
  const eyebrow = (text, cls = "") => h("h2", { class: `eyebrow ${cls}`.trim() }, text);
  const parts = [];

  // The app's own mark at the top: it opens the Overview, as on the iPad.
  parts.push(h("button", { class: "mark", id: "side-overview", "aria-label": w("home.overview.title"), "aria-current": current(isChosen("overview")), onclick: on.overview },
    mascot(34), h("span", { class: "name" }, w("app.name"))));

  // The screens, in the iPad's order; Needs you with tafs cloud's count at the row's end.
  const count = side.home?.needsYou?.count ?? 0;
  const screens = SCREENS.filter((s) => on.screen?.[s.id]).map((s) => h("li", {},
    h("button", { class: "item", id: `side-${s.id}`, "aria-current": current(isChosen(s.id)), onclick: on.screen[s.id] },
      // Needs you's row reads "Your brief" (tafs cloud's word) once a brief has been served, as the iPad's sidebar.
      icon(s.icon), h("span", { class: "title" }, s.id === "needsYou" && side.briefTab ? side.briefTab : w(s.key)),
      s.id === "needsYou" && count > 0 ? h("span", { class: "count", "aria-label": w.count("needs_you.count", count) }, new Intl.NumberFormat(w.lang).format(count)) : null)));
  parts.push(h("ul", { class: "screens" }, screens));
  // Halt all, where the iPad shows it (`haltAllShown`): its sheet opens over the screen chosen (`sidebarLayer`).
  if (on.haltAll && side.haltAll) parts.push(haltAllItem({ w, halt: side.haltAll.halt, onOpen: on.haltAll }));

  const list = [];
  // The calls held for the person, under Needs you's eyebrow in amber: each opens its taf's page, else Needs you.
  const rows = heldRows(side.holds ?? [], side.home?.tafs ?? []);
  if (rows.length) {
    list.push(eyebrow(w("needs_you.title"), "amber"));
    list.push(h("ul", { class: "held" }, rows.map((r) => {
      const line = heldLine(r, w, time);
      return h("li", {}, h("button", { class: "row held-row", "data-side-hold": r.id, onclick: () => (r.taf ? on.taf?.(r.taf) : on.screen?.needsYou?.()) },
        h("span", { class: "dot", "aria-hidden": "true" }),
        h("span", { class: "lines" }, h("span", { class: "title" }, r.title), line ? h("span", { class: "line soft" }, line) : null)));
    })));
  }

  // Theirs, then the ones shared with them; someone with only shared tafs sees just those. A taf being set up is among
  // their own, by name, with its line for where it stopped.
  const tafs = side.home?.tafs ?? [];
  const own = side.lists?.own ?? [], shared = side.lists?.shared ?? [], settingUp = side.home?.settingUp ?? [];
  const tafRow = (t) => {
    const wrong = healthNow(t);
    const line = wrong
      ? h("span", { class: `line ${t.healthLevel === "failing" ? "no" : "amber"}` }, wrong)
      : t.finishWords ? h("span", { class: "line amber" }, t.finishWords) : h("span", { class: "line soft" }, nowLine(t, w, time));
    return h("li", {}, h("button", { class: "row taf-row", "data-side-taf": t.id, "aria-current": current(chosen?.taf === t.id), onclick: () => on.taf?.(t) },
      tafMascot(t, 34),
      h("span", { class: "lines" }, h("span", { class: "title" }, t.name), line)));
  };
  if (own.length || settingUp.length || side.home?.tafs?.length === 0) {
    list.push(eyebrow(w("home.your_tafs")));
    if (tafs.length === 0 && side.noTafsLine) list.push(h("p", { class: "soft small" }, side.noTafsLine));
    list.push(h("ul", { class: "tafs", id: "side-own" }, own.map(tafRow), settingUp.map((s) => h("li", {},
      h("div", { class: "row setting-up", "data-side-setting-up": s.agent },
        tafMascot(s, 34),
        h("span", { class: "lines" }, h("span", { class: "title" }, s.name), s.finishWords ? h("span", { class: "line amber" }, s.finishWords) : null))))));
  }
  if (shared.length) {
    list.push(eyebrow(w("home.shared_you")));
    list.push(h("ul", { class: "tafs", id: "side-shared" }, shared.map(tafRow)));
  }

  // The jobs: Explore once tafs cloud sends its words; the strip, under a list with tafs, with See all when there's more.
  const g = side.gallery;
  if (g && on.explore) {
    if (g.explore) list.push(h("button", { class: "item explore", id: "side-explore", onclick: on.explore }, g.explore));
    if (tafs.length && g.strip.length) {
      list.push(eyebrow(g.stripTitle));
      list.push(h("ul", { class: "strip" }, g.strip.map((r) => h("li", {},
        h("button", { class: "row job", "data-side-recipe": r.id, onclick: () => on.recipe?.(r.id) },
          bar(r.color), h("span", { class: "title" }, r.lead))))));
      if (g.seeAll) list.push(h("button", { class: "item see-all", id: "side-see-all", onclick: on.explore }, g.seeAll));
    }
  }
  parts.push(h("div", { class: "list" }, list));

  // The foot: + New; KIFF out of reach, then the plan, each only when it says something; Coach; Account.
  const foot = [h("button", { class: "foot-button new", id: "side-new", onclick: on.newTaf }, h("span", { "aria-hidden": "true" }, "+ "), w("home.start_new_taf"))];
  if (side.unreachable) {
    foot.push(h("p", { class: "unreachable small", role: "status" }, h("span", { class: "dot", "aria-hidden": "true" }),
      side.retrying ? w("home.status_retrying", { words: side.unreachable }) : side.unreachable, " ",
      h("a", { href: STATUS_PAGE, target: "_blank", rel: "noopener noreferrer" }, w("home.status"))));
  }
  if (side.plan && on.screen?.usage) {
    foot.push(h("button", { class: `plan-line ${side.plan.tone === "waiting" ? "no" : "amber"}`, id: "side-plan", title: w("home.opens_plan", { title: w("usage.title") }), onclick: on.screen.usage },
      h("span", { class: "line" }, side.plan.line), h("span", { class: "title" }, w("usage.title"))));
  }
  foot.push(h("button", { class: "foot-button coach", id: "side-coach", "aria-current": current(isChosen("coach")), onclick: on.coach }, icon("sparkle"), w("coach.title")));
  foot.push(h("button", { class: "account", id: "side-account", "aria-current": current(isChosen("account")), onclick: on.account },
    icon("person"), h("span", { class: "lines" }, h("span", { class: "title" }, w("settings.title")), side.account ? h("span", { class: "line" }, side.account) : null)));
  parts.push(h("div", { class: "foot" }, foot));
  return parts;
}
