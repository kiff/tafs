// Home's Overview (docs/web.md, "Home"; tafs-macos docs/overview.md): the title and its line, tafs cloud's headline, what
// needs the person, and one row per taf with its Now; a row opens its taf's chat, and Ask Coach opens Coach's.

import { h } from "./dom.js";
import { nowLine, healthNow } from "../home.js";
import { appendParagraphs } from "../../../chrome/src/paragraphs.js";
import { direction } from "../../../chrome/src/direction.js";

const COLORS = 8;

export function homeView({ w, home, time, onRetry, onAccount, onOpen, onCoach, onNeedsYou }) {
  const screen = direction(w.lang);
  const text = (tag, attrs, words) => {
    const el = h(tag, attrs);
    appendParagraphs(document, el, words, screen);
    return el;
  };
  const top = h("header", { class: "top" },
    h("div", {}, h("h1", {}, w("home.overview.title")), h("p", { class: "soft" }, w("home.overview.subtitle"))),
    h("div", { class: "actions" },
      onNeedsYou ? h("button", { class: "quiet", id: "needs-you", onclick: onNeedsYou }, w("needs_you.title")) : null,
      onCoach ? h("button", { id: "ask-coach", onclick: onCoach }, w("coach.ask")) : null,
      onAccount ? h("button", { class: "quiet", id: "account", onclick: onAccount }, w("settings.title")) : null));
  if (!home) return h("main", {}, top, h("p", { class: "soft" }, w("common.loading")));
  if (home.unreadable) return h("main", {}, top, h("p", { role: "alert" }, w("home.couldnt_load_tafs")), h("button", { onclick: onRetry }, w("common.try_again")));
  const parts = [top];
  if (home.headline) parts.push(text("p", { class: "headline" }, home.headline));
  if (home.needsYou && home.needsYou.count > 0) {
    const line = text("p", { class: "needs-you opens", tabindex: "0", onclick: onNeedsYou, onkeydown: (e) => { if (e.key === "Enter") onNeedsYou?.(); } }, home.needsYou.words);
    parts.push(line);
  }
  if (home.tafs.length === 0) {
    parts.push(h("p", { class: "soft" }, w("home.no_tafs")));
    return h("main", {}, parts);
  }
  const head = h("tr", {}, h("th", { scope: "col" }, w("home.overview.column_taf")), h("th", { scope: "col" }, w("home.overview.column_now")));
  const rows = home.tafs.map((t) => {
    const wrong = healthNow(t);
    const open = () => onOpen?.(t);
    return h("tr", { "data-taf": t.id, tabindex: "0", class: "opens", onclick: open, onkeydown: (e) => { if (e.key === "Enter") open(); } },
      h("td", {}, h("span", { class: `swatch c${t.color % COLORS}`, "aria-hidden": "true" }), text("span", { class: "name" }, t.name), t.jobSummary ? text("div", { class: "soft small" }, t.jobSummary) : null),
      h("td", { class: t.attention ? "warn" : "" }, text("div", {}, wrong ?? nowLine(t, w, time))));
  });
  parts.push(h("table", { class: "overview" }, h("thead", {}, head), h("tbody", {}, rows)));
  parts.push(h("p", { class: "soft small" }, w("home.overview.each_line_opens")));
  return h("main", {}, parts);
}
