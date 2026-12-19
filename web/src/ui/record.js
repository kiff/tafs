// The Record's screen, as the Mac's `RecordView` (docs/web.md, "The Record"): its title, the search box with tafs
// cloud's hint, then either the list (chips, then every call by day, reads folded under All) or, while a search is
// shown, what it found as tafs cloud sent it. Every word is a Strings key's or tafs cloud's.

import { h } from "./dom.js";
import { FILTERS, days, dayHeading, dayTitle, keeping, only, pageIsEmpty, shown, tone } from "../record.js";

const COLORS = 8;

/** One call, as the iPad's `RecordRow`: its status dot; its taf's dot and "Taf · what it did · amount", its time; its line. */
function row(e, tafs) {
  const taf = tafs.find((t) => t.id === e.taf.id);
  const head = [e.taf.name, e.title, e.amountText].filter((x) => x).join(" · ");
  return h("div", { class: "panel record-row", "data-entry": e.id, "data-kind": e.kind },
    h("span", { class: `kind-dot ${tone(e.kind)}`, "aria-hidden": "true" }),
    h("div", { class: "record-text" },
      h("div", { class: "record-head" },
        h("span", { class: taf ? `tafdot c${taf.color % COLORS}` : "tafdot none", "aria-hidden": "true" }),
        h("strong", {}, head),
        h("span", { class: "time" }, e.time)),
      h("div", { class: "soft record-line" }, e.detail)));
}

/** "All tafs", a chip for each taf with its colour, then the filters, as on the iPad. */
function chips({ w, tafs, taf, filter, on }) {
  const chip = (title, chosen, onclick, attrs = {}, dot) =>
    h("button", { class: "chip", type: "button", "aria-pressed": chosen ? "true" : "false", onclick, ...attrs }, dot, title);
  return [
    h("div", { class: "chips", id: "record-tafs" },
      chip(w("record.all_tafs"), !taf, () => on.taf(undefined), { "data-taf": "" }),
      tafs.map((t) => chip(t.name, taf === t.id, () => on.taf(t.id), { "data-taf": t.id }, h("span", { class: `tafdot c${t.color % COLORS}`, "aria-hidden": "true" })))),
    h("div", { class: "chips", id: "record-filters" },
      FILTERS.map((f) => chip(w(f.key), filter === f.id, () => on.filter(f.id), { "data-filter": f.id }))),
  ];
}

/** One day: its heading, its calls, then its reads folded into one line that shows them (Hide folds them again). */
function dayView(day, { w, tafs, lang, timeZone, now, openReads, on }) {
  const open = openReads.has(day.day);
  return h("section", { class: "record-day", "data-day": day.day },
    h("h2", { class: "day-title" }, dayHeading(dayTitle(day.day, { now, timeZone, lang, w }), undefined, lang)),
    [...day.entries, ...(open ? day.reads : [])].map((e) => row(e, tafs)),
    day.reads.length
      ? h("button", { class: "quiet reads", type: "button", "aria-expanded": open ? "true" : "false", onclick: () => on.reads(day.day) },
        `· ${w.count("record.reads", day.reads.length)} · ${w(open ? "record.hide" : "record.show")}`)
      : null);
}

/** Every call by day, as before a search: the chips, then the calls they keep. */
function list(m, ctx) {
  const { w } = ctx;
  const parts = chips({ w, tafs: ctx.tafs, taf: m.taf, filter: m.filter, on: ctx.on });
  if (m.state === "loading") return [...parts, h("p", { class: "soft", id: "record-loading" }, w("common.loading"))];
  if (m.state === "unread") {
    return [...parts, h("div", { role: "alert", id: "record-unread" },
      h("p", { class: "no" }, h("strong", {}, w("home.couldnt_load_from_kiff"))), h("p", { class: "soft" }, m.why)),
    h("button", { type: "button", id: "record-retry", onclick: ctx.on.retry }, w("common.try_again"))];
  }
  const groups = only(m.taf, keeping(m.filter, m.groups));
  if (!groups.length) parts.push(h("p", { class: "soft", id: "record-none" }, m.noneWords ?? w("common.nothing_yet")));
  for (const day of days(groups, { timeZone: ctx.timeZone, foldingReads: m.filter === "all" })) parts.push(dayView(day, { ...ctx, openReads: m.openReads }));
  // The next page loads once its end comes into view; the end's words, once there's none.
  if (m.cursor) parts.push(h("p", { class: "soft", id: "record-continue" }, w("common.loading")));
  else if (m.endWords && groups.length) parts.push(h("p", { class: "soft", id: "record-end" }, m.endWords));
  return parts;
}

/** What a search found, as the iPad's `RecordResults`: each page's groups as sent, never narrowed by the list's chips. */
function results(found, ctx) {
  const { w } = ctx;
  const parts = [];
  for (const page of found.pages) {
    for (const g of shown(page)) {
      parts.push(h("section", { class: "record-group", "data-group": g.id },
        g.title ? h("h2", { class: "group-title" }, g.title) : null,
        g.entries.map((e) => row(e, ctx.tafs))));
    }
  }
  const none = found.pages.at(-1)?.noneWords;
  if (found.pages.length && found.pages.every(pageIsEmpty) && none) parts.push(h("p", { class: "soft", id: "record-none" }, none));
  if (found.error) parts.push(h("p", { class: "no", role: "alert", id: "record-search-error" }, found.error));
  const last = found.pages.at(-1);
  if (found.loading) parts.push(h("p", { class: "soft", id: "record-loading" }, w("common.loading")));
  else if (last?.nextCursor) parts.push(h("button", { class: "outline", type: "button", id: "record-more", onclick: ctx.on.more }, w("common.more")));
  else if (last?.endWords) parts.push(h("p", { class: "dim", id: "record-end" }, last.endWords));
  return parts;
}

/**
 * The Record. `m` is the model: `{state, why, groups, cursor, endWords, noneWords, hint, filter, taf, openReads, search,
 * found}`; `on` has `typed`, `submitted`, `taf`, `filter`, `reads`, `retry` and `more`.
 */
export function recordView({ w, m, tafs, lang, timeZone, now, on }) {
  const ctx = { w, tafs, lang, timeZone, now, on };
  const box = h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); on.submitted(); } },
    h("input", { id: "record-search", type: "search", value: m.search, placeholder: m.hint || w("record.search_hint"), "aria-label": m.hint || w("record.search_hint"), oninput: (e) => on.typed(e.target.value) }));
  return h("main", { class: "record" },
    h("header", { class: "top" }, h("h1", {}, w("record.title"))),
    h("p", { class: "soft lead" }, w("record.lead")),
    box,
    m.found ? results(m.found, ctx) : list(m, ctx));
}
