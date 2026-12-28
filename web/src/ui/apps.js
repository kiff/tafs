// Connect apps, as the iPad's `ConnectAppsView` (docs/web.md, "Connect apps"): the title at 34 with the search field
// beside it, why apps connect through Coach on a card, Yours as a table (App, How it connects, Whose, Status) and Discover
// under it, each app's name at 16 semibold with what the entry is under it. Every button opens Coach: the web has no Connect
// button of its own.

import { h } from "./dom.js";
import { icon } from "./brand.js";
import { statusOf, buttonKey } from "../apps.js";

export function appsView({ w, page, note, loading, query, hasTafs = true, onSearch, onMore, onAsk, onRetry }) {
  const parts = [
    h("header", { class: "apps-head" }, h("h1", { class: "display" }, w("connect.apps.title")),
      h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); onSearch(e.target.elements.q.value); } },
        h("input", { name: "q", id: "apps-search", type: "search", value: query, placeholder: w("connect.apps.search"), "aria-label": w("connect.apps.search") }))),
    // Why apps connect through Coach, on its card over the rows while not searching, as the iPad's.
    query ? null : h("p", { class: "panel apps-why", id: "why-coach" }, w("connect.apps.why_through_coach")),
  ].filter(Boolean);
  if (note) parts.push(h("p", { role: "alert" }, note), h("button", { onclick: onRetry }, w("common.try_again")));
  if (!page) {
    if (loading) parts.push(h("p", { class: "soft" }, w("common.loading")));
    return h("main", { class: "apps wide" }, parts);
  }
  // A row: the app's name and what it is, how it connects, whose it is, where it stands (with who uses it), and its end:
  // the tick for a connected app, else Coach's button; an app set up first says tafs cloud's line and has no button.
  const rowOf = (r) => {
    const st = statusOf(r);
    const usage = r.yours ? (r.usage !== undefined ? r.usage : r.usedBy.length ? w("connect.apps.used_by", { tafs: r.usedBy.join(", ") }) : "") : "";
    const connected = r.yours && st?.tone === "ok";
    return h("div", { class: "row app", "data-app": r.key },
      h("div", { class: "app-name" }, h("strong", {}, r.title), r.subtitle ? h("span", { class: "soft" }, r.subtitle) : null),
      h("span", { class: "app-how soft" }, r.setupLine ? "" : w(r.takesKey ? "connect.how.key" : "connect.how.sign_in")),
      h("span", { class: "app-whose soft" }, r.whose ?? ""),
      h("div", { class: "app-status" },
        st ? h("span", { class: "status " + st.tone }, st.key ? w(st.key) : st.text) : null,
        usage ? h("span", { class: "usage" }, usage) : null),
      h("div", { class: "app-end" },
        connected ? h("span", { class: "ok", "aria-hidden": "true" }, icon("tick")) : null,
        r.asksCoach ? h("button", { class: "ask", onclick: () => onAsk(r) }, w(buttonKey(r))) : null));
  };
  const head = h("div", { class: "row apps-columns", "aria-hidden": "true" },
    ["column_app", "column_how", "column_whose", "column_status"].map((k) => h("span", {}, w(`connect.apps.${k}`))), h("span", {}));
  if (!page.yours.length && !page.discover.length) parts.push(h("p", { class: "soft" }, w("connect.apps.none")));
  if (page.yours.length) parts.push(h("section", { class: "group" }, h("h2", {}, w("connect.apps.yours")), h("div", { class: "panel apps-table" }, head, page.yours.map(rowOf))));
  if (page.discover.length) {
    parts.push(h("section", { class: "group" }, h("h2", {}, w("connect.apps.discover")), h("div", { class: "panel apps-table" },
      // Over Discover only, where connecting needs a taf and there's none yet, as the iPad's `saysMakeATaf`.
      hasTafs ? null : h("p", { class: "apps-make-one soft", id: "apps-make-one" }, w("connect.apps_connect_taf_make_one")),
      page.discover.map(rowOf))));
  }
  if (page.next) parts.push(h("button", { class: "quiet", id: "apps-more", disabled: loading, onclick: onMore }, w("connect.apps.more")));
  // Only when Coach can connect an app that isn't listed, as the iPad's: its own card, the button in amber.
  if (page.byKey) parts.push(h("div", { class: "panel apps-not-listed" }, h("button", { class: "quiet amber", id: "not-listed", onclick: () => onAsk(null) }, w("connect.apps.not_listed"))),
    h("p", { class: "soft" }, w("connect.apps.not_listed_why")));
  return h("main", { class: "apps wide" }, parts);
}
