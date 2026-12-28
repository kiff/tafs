// The Record's screen, as the Mac's `RecordView` (docs/web.md, "The Record"): its title, the search box with tafs
// cloud's hint, then either the list (chips, then every call by day, reads folded under All) or, while a search is
// shown, what it found as tafs cloud sent it. Every word is a Strings key's or tafs cloud's.

import { tafColorClass } from "./tafcolor.js";
import { h } from "./dom.js";
import { EXPORT_DAYS, FILTERS, days, dayHeading, dayTitle, keeping, only, opensSheet, pageIsEmpty, shown, tone } from "../record.js";
import { isWaiting, line, spentWords } from "../recordlines.js";
// ISO 4217's digits, tafs's one table: what a day's spent sum takes as money (never the browser's list).
import currencies from "../../../vectors/currency-digits.json" with { type: "json" };
import { receiptSheet } from "./receipt.js";


/**
 * One call, as the iPad's `RecordRow`: its status dot; its taf's dot and "Taf · what it did · amount", its time; then what
 * it acted on, who decided and what became of it, or "no longer waiting"; and "KIFF receipt" where KIFF says it signed one.
 * Every line but one done in tafs opens its sheet, receipt or not.
 */
function row(e, { w, tafs, held, on }) {
  const taf = tafs.find((t) => t.id === e.taf.id);
  const head = [e.taf.name, e.title, e.amountText].filter((x) => x).join(" · ");
  const text = h("div", { class: "record-text" },
    h("div", { class: "record-head" },
      h("span", { class: taf ? `tafdot ${tafColorClass(taf.color)}` : "tafdot none", "aria-hidden": "true" }),
      h("strong", {}, head),
      h("span", { class: "time" }, e.time)),
    h("div", { class: "soft record-line" }, line(e, w, isWaiting(e, held))),
    e.receipt?.status === "signed" ? h("div", { class: "ok kiff-receipt" }, w("receipt.kiff_receipt")) : null);
  const dot = h("span", { class: `kind-dot ${tone(e.kind)}`, "aria-hidden": "true" });
  return opensSheet(e)
    ? h("button", { class: "panel record-row opens", type: "button", "data-entry": e.id, "data-kind": e.kind, title: w("record.shows_receipt"), onclick: () => on.openReceipt(e) }, dot, text)
    : h("div", { class: "panel record-row", "data-entry": e.id, "data-kind": e.kind }, dot, text);
}

/**
 * One call found by a search, or one step of a case, as the Mac's `RecordStepRow`: its taf's name, then the call as its
 * taf's Activity draws it (title over words, its time over its amount) with its next step in tafs cloud's words; a taf
 * the person doesn't list shows the call boxed, without its next step. In a search, what it's about opens its case.
 */
function stepRow(e, { w, tafs, on, opensCase }) {
  const listed = tafs.some((t) => t.id === e.taf.id);
  const face = h("div", { class: "step-face" },
    h("div", { class: "step-text" }, h("strong", {}, e.title), h("div", { class: "soft" }, e.detail)),
    h("div", { class: "step-side" }, h("div", { class: "time" }, e.time), e.amountText ? h("strong", {}, e.amountText) : null));
  // A call KIFF's call names the taf of opens its sheet, receipt or not, as the iPad's `SourceActivityRow`.
  const opened = e.hasActor
    ? h("button", { class: "step-open", type: "button", title: w("record.shows_receipt"), onclick: () => on.openReceipt(e) }, face)
    : face;
  const body = listed
    ? [opened, e.next ? h("p", { class: "soft next" }, e.next.words) : null]
    : [h("div", { class: "panel overseen" }, h("strong", {}, e.title), h("div", { class: "soft" }, e.detail),
      e.amountText ? h("div", {}, e.amountText) : null, h("div", { class: "time" }, e.time))];
  return h("div", { class: "record-step", "data-entry": e.id, "data-kind": e.kind },
    h("p", { class: "step-taf" }, e.taf.name.toLocaleUpperCase()),
    body,
    opensCase && e.about ? h("button", { class: "quiet about", type: "button", "data-about": e.about, onclick: () => on.openCase(e.about) }, `${e.about} ›`) : null);
}

/**
 * One case, as the Mac's case sheet: what it's about, Done, the step that didn't go through first in red, why it
 * couldn't be read, then every step oldest first. The Record never sends anything again itself.
 */
export function caseSheet({ w, tafs, c, on }) {
  const steps = c.read?.steps ?? [];
  return h("div", { class: "sheet-backdrop" },
    h("div", { class: "sheet record-case", role: "dialog", "aria-modal": "true", "aria-labelledby": "case-title",
      onkeydown: (e) => { if (e.key === "Escape") on.closeCase(); } },
      h("header", { class: "sheet-head" },
        h("h2", { id: "case-title" }, c.about),
        h("button", { class: "quiet", type: "button", id: "case-done", onclick: on.closeCase }, w("common.done"))),
      c.read?.failed?.words?.trim() ? h("p", { class: "no strong", id: "case-failed" }, c.read.failed.words) : null,
      c.error ? h("p", { class: "no", role: "alert", id: "case-error" }, c.error) : null,
      !steps.length && !c.error ? h("p", { class: "soft", id: "case-loading" }, w("common.loading")) : null,
      h("div", { class: "case-steps" }, steps.map((e) => stepRow(e, { w, tafs, on, opensCase: false })))));
}

/** "All tafs", a chip for each taf with its colour, then the filters, as on the iPad. */
function chips({ w, tafs, taf, filter, on }) {
  const chip = (title, chosen, onclick, attrs = {}, dot) =>
    h("button", { class: "chip", type: "button", "aria-pressed": chosen ? "true" : "false", onclick, ...attrs }, dot, title);
  return [
    h("div", { class: "chips", id: "record-tafs" },
      chip(w("record.all_tafs"), !taf, () => on.taf(undefined), { "data-taf": "" }),
      tafs.map((t) => chip(t.name, taf === t.id, () => on.taf(t.id), { "data-taf": t.id }, h("span", { class: `tafdot ${tafColorClass(t.color)}`, "aria-hidden": "true" })))),
    h("div", { class: "chips", id: "record-filters" },
      FILTERS.map((f) => chip(w(f.key), filter === f.id, () => on.filter(f.id), { "data-filter": f.id }))),
  ];
}

/** One day: its heading, its calls, then its reads folded into one line that shows them (Hide folds them again). */
function dayView(day, { w, tafs, lang, timeZone, now, openReads, held, on }) {
  const open = openReads.has(day.day);
  return h("section", { class: "record-day", "data-day": day.day },
    h("h2", { class: "day-title" }, dayHeading(dayTitle(day.day, { now, timeZone, lang, w }), spentWords([...day.entries, ...day.reads], currencies.digits, w), lang)),
    [...day.entries, ...(open ? day.reads : [])].map((e) => row(e, { w, tafs, held, on })),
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
  for (const day of days(groups, { timeZone: ctx.timeZone, foldingReads: m.filter === "all" })) parts.push(dayView(day, { ...ctx, openReads: m.openReads, held: m.held }));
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
        g.entries.map((e) => stepRow(e, { w, tafs: ctx.tafs, on: ctx.on, opensCase: true }))));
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
 * Export receipts, as the iPad's `ExportReceiptsRow`, for someone who sees every taf's Record: the button opens the day
 * ranges; one picked reads the export and saves its two files. While it's read, the button says so and takes no click;
 * then how many calls have no receipt yet, or why nothing was exported.
 */
function exportRow(x, { w, on }) {
  return h("div", { class: "export-receipts", id: "export-receipts" },
    h("button", { class: "quiet export", type: "button", id: "export-open", "aria-expanded": x.open && !x.preparing ? "true" : "false", disabled: x.preparing, onclick: on.exportOpen },
      w(x.preparing ? "record.export_preparing" : "record.export_receipts")),
    x.open && !x.preparing
      ? h("div", { class: "chips", id: "export-days" },
        EXPORT_DAYS.map((n) => h("button", { class: "outline", type: "button", "data-days": String(n), onclick: () => on.exportDays(n) }, w.count("record.export_last_days", n))))
      : null,
    x.missing > 0 ? h("p", { class: "soft", id: "export-missing" }, w.count("record.export_missing", x.missing)) : null,
    x.why ? h("p", { class: "no", role: "alert", id: "export-why" }, w("record.export_not_exported", { why: x.why })) : null);
}

/**
 * The Record. `m` is the model: `{state, why, groups, cursor, endWords, noneWords, hint, filter, taf, openReads, search,
 * found, case, held, receipt, export}`; `on` has `typed`, `exportOpen`, `exportDays`, `submitted`, `taf`, `filter`, `reads`, `retry`, `more`, `openCase`,
 * `closeCase`, `openReceipt` and the receipt sheet's (`closeReceipt`, `loadReceipt`, `copyReceipt`, `report`, `openTaf`).
 */
export function recordView({ w, m, tafs, lang, timeZone, now, on, device, fmt }) {
  const ctx = { w, tafs, lang, timeZone, now, on };
  const box = h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); on.submitted(); } },
    h("input", { id: "record-search", type: "search", value: m.search, placeholder: m.hint || w("record.search_hint"), "aria-label": m.hint || w("record.search_hint"), oninput: (e) => on.typed(e.target.value) }));
  return h("main", { class: "record wide" },
    h("header", { class: "top" }, h("h1", { class: "display s34" }, w("record.title"))),
    h("p", { class: "soft lead" }, w("record.lead")),
    box,
    // Export receipts for whoever sees every taf's Record, as on the iPad, under the search box.
    m.export ? exportRow(m.export, { w, on }) : null,
    m.found ? results(m.found, ctx) : list(m, ctx),
    m.case ? caseSheet({ w, tafs, c: m.case, on }) : null,
    // A line's receipt, from the list, a search or a case's step: over the case's sheet when one is open.
    m.receipt ? receiptSheet(m.receipt, { w, lang, device, tafs, now, fmt, on }) : null);
}
