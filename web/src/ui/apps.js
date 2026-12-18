// Connect apps, as the macOS 12 app draws it, with every button opening Coach (docs/web.md, "Connect apps").

import { h } from "./dom.js";
import { statusOf, buttonKey } from "../apps.js";

export function appsView({ w, page, note, loading, query, onBack, onSearch, onMore, onAsk, onRetry }) {
  const parts = [
    h("header", { class: "top" }, h("button", { class: "quiet", id: "back", onclick: onBack }, w("common.back")), h("h1", {}, w("connect.apps.title")),
      h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); onSearch(e.target.elements.q.value); } },
        h("input", { name: "q", id: "apps-search", type: "search", value: query, placeholder: w("connect.apps.search"), "aria-label": w("connect.apps.search") }))),
    // Why apps connect through Coach, over the rows while not searching, as the other apps say it.
    query ? null : h("p", { class: "soft", id: "why-coach" }, w("connect.apps.why_through_coach")),
  ].filter(Boolean);
  if (note) parts.push(h("p", { role: "alert" }, note), h("button", { onclick: onRetry }, w("common.try_again")));
  if (!page) {
    if (loading) parts.push(h("p", { class: "soft" }, w("common.loading")));
    return h("main", { class: "settings apps" }, parts);
  }
  const rowOf = (r) => {
    const st = statusOf(r);
    const usage = r.yours ? (r.usage !== undefined ? r.usage : r.usedBy.length ? w("connect.apps.used_by", { tafs: r.usedBy.join(", ") }) : "") : "";
    return h("div", { class: "row app", "data-app": r.key },
      h("div", {}, h("strong", {}, r.title),
        st ? h("div", { class: "status " + st.tone }, st.key ? w(st.key) : st.text) : null,
        usage ? h("div", { class: "soft usage" }, usage) : null),
      r.asksCoach ? h("button", { class: "quiet ask", onclick: () => onAsk(r) }, w(buttonKey(r))) : null);
  };
  if (!page.yours.length && !page.discover.length) parts.push(h("p", { class: "soft" }, w("connect.apps.none")));
  if (page.yours.length) parts.push(h("section", { class: "group" }, h("h2", {}, w("connect.apps.yours")), h("div", { class: "panel" }, page.yours.map(rowOf))));
  if (page.discover.length) parts.push(h("section", { class: "group" }, h("h2", {}, w("connect.apps.discover")), h("div", { class: "panel" }, page.discover.map(rowOf))));
  if (page.next) parts.push(h("button", { class: "quiet", id: "apps-more", disabled: loading, onclick: onMore }, w("connect.apps.more")));
  // Only when Coach can connect an app that isn't listed, as on the Mac.
  if (page.byKey) parts.push(h("p", {}, h("button", { class: "quiet amber", id: "not-listed", onclick: () => onAsk(null) }, w("connect.apps.not_listed"))),
    h("p", { class: "soft" }, w("connect.apps.not_listed_why")));
  return h("main", { class: "settings apps" }, parts);
}
