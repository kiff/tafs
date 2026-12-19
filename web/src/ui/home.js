// The Overview (docs/web.md, "Home"; tafs-macos docs/overview.md), as the iPad's: the title and its line, tafs cloud's
// headline, NEEDS YOU (one row per held call, then the rest tafs cloud counts), the labels' chips, the four columns (the
// taf and who uses it, Now, Card, Last result), the tafs being set up. A row opens its taf's page; NEEDS YOU opens Needs
// you. The screens, Coach and Account are the sidebar's.

import { h } from "./dom.js";
import { overviewArt } from "./illustration.js";
import { tafColorClass } from "./tafcolor.js";
import { nowLine } from "../home.js";
import { cardLine, labelsOf, filtered, lastRanLine } from "../overview.js";
import { appendParagraphs } from "../../../chrome/src/paragraphs.js";
import { direction } from "../../../chrome/src/direction.js";


/**
 * `held`: the sidebar's held rows; `chosen`: the label chip chosen (undefined for All) and whether the chips are all
 * shown; `noTaf`: what the Overview draws with no taf; `lastResult(taf)`: its Last result once read; `usedBy(taf)`: who uses it, for whoever manages it, once read.
 */
export function homeView({ w, home, time, held = [], chosen = {}, lastResult = () => undefined, usedBy = () => undefined, noTaf, onRetry, onOpen, onNeedsYou, onLabel, onMoreLabels }) {
  const screen = direction(w.lang);
  const text = (tag, attrs, words) => {
    const el = h(tag, attrs);
    appendParagraphs(document, el, words, screen);
    return el;
  };
  // The iPad's header: the title in its rounded face, its line dimmed under it (`OverviewView`).
  const top = h("header", { class: "top" }, h("div", {}, h("h1", { class: "display" }, w("home.overview.title")), h("p", { class: "dim subtitle" }, w("home.overview.subtitle"))));
  if (!home) return h("main", {}, top, h("p", { class: "soft" }, w("common.loading")));
  if (home.unreadable) return h("main", {}, top, h("p", { role: "alert", class: "no" }, w("home.couldnt_load_tafs")), h("button", { onclick: onRetry }, w("common.try_again")));
  // Board 10 under the header, at an iPad's width only (app.css). The iPad's Overview draws no headline: that's
  // the iPhone's Home.
  const parts = [top, overviewArt()];

  // NEEDS YOU, when something waits: everything Needs you counts, not only the held calls. A row per held call ("Taf ·
  // what it asks", answer by), then tafs cloud's words for the rest, with a chevron. Every row opens Needs you.
  const count = home.needsYou?.count ?? 0;
  if (count > 0 || held.length) {
    const row = (attrs, title, end) => h("li", {}, h("button", { class: "needs-row", onclick: onNeedsYou, ...attrs },
      h("span", { class: "dot", "aria-hidden": "true" }), h("span", { class: "title" }, title), end));
    parts.push(h("section", { class: "needs", "aria-labelledby": "needs-eyebrow" },
      h("h2", { class: "eyebrow amber", id: "needs-eyebrow" }, w("needs_you.title")),
      h("ul", {},
        held.map((r) => row({ "data-needs-hold": r.id }, r.taf ? `${r.taf.name} · ${r.asks}` : r.asks,
          r.expiresAt && Number.isFinite(Date.parse(r.expiresAt)) ? h("span", { class: "soft small" }, w("needs_you.answer_by", { time: time(r.expiresAt) })) : null)),
        count > held.length && home.needsYou?.words ? row({ id: "needs-rest" }, home.needsYou.words, h("span", { class: "chev", "aria-hidden": "true" }, "›")) : null)));
  }

  // The labels' chips: All, two labels, then "+N", which shows the rest. The chosen one is pressed; pressed again, All.
  const labels = home.labels ?? [];
  if (labels.length) {
    const shown = chosen.expanded ? labels : labels.slice(0, 2);
    const chip = (attrs, words, count, waiting, pressed) => h("button", { class: "chip", "aria-pressed": pressed ? "true" : "false", ...attrs },
      waiting ? h("span", { class: "dot", "aria-hidden": "true" }) : null, h("span", {}, words), count !== undefined ? h("span", { class: "n" }, String(count)) : null);
    parts.push(h("div", { class: "chips", role: "group", "aria-label": w("home.labels_all") },
      chip({ id: "label-all", onclick: () => onLabel?.(undefined) }, home.labelsAll ?? w("home.labels_all"), undefined, false, !chosen.label),
      shown.map((l) => chip({ "data-label": l.id, onclick: () => onLabel?.(chosen.label === l.id ? undefined : l.id) }, l.name, l.count, l.waiting > 0, chosen.label === l.id)),
      labels.length > shown.length ? chip({ id: "label-more", onclick: onMoreLabels }, `+${labels.length - shown.length}`, undefined, false, false) : null));
  }

  if (home.tafs.length === 0) {
    // No taf: the jobs tafs cloud lists, or the first Home, or the empty line (ui/recipes.js); before they're read, the
    // app's own line, which says where shared tafs show.
    parts.push(noTaf ?? h("div", { class: "panel empty" }, h("p", { class: "strong" }, w("home.no_tafs")), h("p", { class: "soft" }, w("home.empty.shared"))));
  } else {
    const cols = ["home.overview.column_taf", "home.overview.column_now", "home.overview.column_card", "home.overview.column_last_result"];
    const head = h("tr", {}, cols.map((k) => h("th", { scope: "col" }, w(k))));
    const rows = filtered(home.tafs, chosen.label, labels).map((t) => {
      const open = () => onOpen?.(t);
      const tagged = labelsOf(t, labels);
      const used = usedBy(t);
      return h("tr", { "data-taf": t.id, tabindex: "0", class: "opens", onclick: open, onkeydown: (e) => { if (e.key === "Enter") open(); } },
        h("td", {}, h("div", { class: "taf-cell" },
          h("span", { class: `square ${tafColorClass(t.color)}`, "aria-hidden": "true" }, (t.name.trim()[0] ?? "").toUpperCase()),
          h("div", {}, text("div", { class: "name" }, t.name),
            used ? h("div", { class: "soft small used-by" }, used) : null,
            tagged.length ? h("div", { class: "tags" }, tagged.slice(0, 2).map((l) => h("span", { class: "tag" }, l.name)), tagged.length > 2 ? h("span", { class: "tag" }, `+${tagged.length - 2}`) : null) : null))),
        h("td", { class: t.attention ? "warn" : "" }, text("div", {}, nowLine(t, w, time))),
        h("td", {}, cardLine(t.cards[0], w) ?? "–"),
        h("td", { class: "soft" }, text("div", { class: "last-result" }, lastResult(t) ?? lastRanLine(t.lastRun, w, time))));
    });
    parts.push(h("table", { class: "overview" }, h("thead", {}, head), h("tbody", {}, rows)));
  }

  // The tafs being set up, as Home lists them apart: each by name, with where it stopped.
  if (home.settingUp?.length) {
    parts.push(h("ul", { class: "setting-up-list" }, home.settingUp.map((s) => h("li", { class: "panel setting-up", "data-setting-up": s.agent },
      h("span", { class: `square ${tafColorClass(s.color)}`, "aria-hidden": "true" }, (s.name.trim()[0] ?? "").toUpperCase()),
      h("div", {}, h("div", { class: "name" }, s.name), s.finishWords ? h("div", { class: "amber small" }, s.finishWords) : null)))));
  }
  if (home.tafs.length) parts.push(h("p", { class: "soft small" }, w("home.overview.each_line_opens")));
  return h("main", {}, parts);
}
