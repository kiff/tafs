// Home's Overview (docs/web.md, "Home"; tafs-macos docs/overview.md): the title and its line, tafs cloud's headline, what
// needs the person, and one row per taf with its Now. Read only in this milestone.

import { h } from "./dom.js";
import { nowLine, healthNow } from "../home.js";
import { appendParagraphs } from "../../../chrome/src/paragraphs.js";
import { direction } from "../../../chrome/src/direction.js";

const COLORS = 8;

export function homeView({ w, home, time, onRetry, onSignOut }) {
  const screen = direction(w.lang);
  const text = (tag, attrs, words) => {
    const el = h(tag, attrs);
    appendParagraphs(document, el, words, screen);
    return el;
  };
  const top = h("header", { class: "top" },
    h("div", {}, h("h1", {}, w("home.overview.title")), h("p", { class: "soft" }, w("home.overview.subtitle"))),
    h("button", { class: "quiet", onclick: onSignOut }, w("settings.sign_out")));
  if (!home) return h("main", {}, top, h("p", { class: "soft" }, w("common.loading")));
  if (home.unreadable) return h("main", {}, top, h("p", { role: "alert" }, w("home.couldnt_load_tafs")), h("button", { onclick: onRetry }, w("common.try_again")));
  const parts = [top];
  if (home.headline) parts.push(text("p", { class: "headline" }, home.headline));
  if (home.needsYou && home.needsYou.count > 0) parts.push(text("p", { class: "needs-you" }, home.needsYou.words));
  if (home.tafs.length === 0) {
    parts.push(h("p", { class: "soft" }, w("home.no_tafs")));
    return h("main", {}, parts);
  }
  const head = h("tr", {}, h("th", { scope: "col" }, w("home.overview.column_taf")), h("th", { scope: "col" }, w("home.overview.column_now")));
  const rows = home.tafs.map((t) => {
    const wrong = healthNow(t);
    return h("tr", { "data-taf": t.id },
      h("td", {}, h("span", { class: `swatch c${t.color % COLORS}`, "aria-hidden": "true" }), text("span", { class: "name" }, t.name), t.jobSummary ? text("div", { class: "soft small" }, t.jobSummary) : null),
      h("td", { class: t.attention ? "warn" : "" }, text("div", {}, wrong ?? nowLine(t, w, time))));
  });
  parts.push(h("table", { class: "overview" }, h("thead", {}, head), h("tbody", {}, rows)));
  return h("main", {}, parts);
}
