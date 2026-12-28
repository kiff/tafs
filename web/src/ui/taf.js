// A taf's page (docs/web.md, "A taf's page"; tafs-macos docs/taf.md, TafView, TafActivityTab and TafCardTab): its avatar,
// name and state; who it's shared with, for whoever manages it; its tabs; and the tab chosen. Chat and Activity have the
// Cards beside them; Card is the wallet, what the front Card lets the taf do, how KIFF counts it, and what's pending on it.

import { tafAvatar, icon } from "./brand.js";
import { haltRow, haltSheet } from "./halt.js";
import { trialBar } from "./trial.js";
import { receiptSheet } from "./receipt.js";
import { h } from "./dom.js";
import { tafColorClass } from "./tafcolor.js";
import { workRows, shownLine, needsAttention, entryTone, promiseWords, PROMISE_CHOICES, runsLine } from "../activity.js";
import { BUILT_IN_PLACES, liveBuiltIns, TABS, tafHead, frontCard, stacked, shade, figure, eachFact, ruleSummary, outsideWords, pending, unitWords } from "../taf.js";


/**
 * The page. `tabs`: the tabs drawn, in the iPad's order; `tab`: the one chosen; `chat`: the chat's own element, for the
 * Chat tab; `cards`: the taf's Cards as read; `front`: the Card chosen to the front; `counting`: the Card whose "How this is
 * counted" is open; `share`: who it's shared with, for whoever manages it (undefined draws no line), and whether Share was
 * clicked; `act`: the Activity as read (`activityTab`); `receipt`: a call's sheet open from its Activity (`{r, ctx}`, the
 * Record's `receiptSheet`); `day(iso)` and `time(iso)`: a day and a time as the page writes them.
 */
export function tafPage({ w, taf, tabs = TABS, tab = "chat", chat, cards = [], front, issuedBy, manages = false, share, counting, act, setup, halt, trial, receipt, day, time, on = {} }) {
  const head = tafHead(taf);
  const parts = [
    h("header", { class: "taf-head" },
      tafAvatar(taf, 34),
      h("h1", { class: "taf-name" }, taf.name),
      head?.chip ? h("span", { class: `state-chip ${head.chip.tone}`, id: "taf-state" }, w(head.chip.key))
        : head?.line ? h("span", { class: "soft work-line", id: "taf-state" }, head.line) : null),
  ];
  if (manages && share) parts.push(shareLine(w, share, on));
  parts.push(h("div", { class: "taf-tabs", role: "tablist", "aria-label": taf.name },
    tabs.map((t) => h("button", { role: "tab", id: `tab-${t}`, "aria-selected": t === tab ? "true" : "false", "aria-controls": "taf-panel",
      tabindex: t === tab ? "0" : "-1", onclick: () => on.tab?.(t), onkeydown: (e) => arrows(e, tabs, tab, on) }, w(`taf.section.${t}`)))));
  const panel = tab === "card" ? cardTab({ w, taf, cards, front, issuedBy, manages, halt, day, on })
    : tab === "setup" ? setupTab({ w, taf, setup, time, day, manages, coach: setup?.mayUseCoach, on })
    : h("div", { class: "taf-chat-row" }, tab === "activity" ? activityTab({ w, taf, manages, act: act ?? {}, time, on })
      // An open trial puts its bar over its own chat; the live chat comes back once it ends.
      : trial ? h("div", { class: "trial-chat" }, trialBar({ w, trial: trial.open, name: taf.name, empty: trial.empty, day }), chat) : chat,
      cardColumn({ w, taf, cards, front, issuedBy, day, on }));
  parts.push(h("section", { id: "taf-panel", role: "tabpanel", "aria-labelledby": `tab-${tab}`, class: `taf-panel ${tab}` }, panel));
  if (counting) parts.push(countedSheet(w, counting, on));
  // Its halt's own sheet, over the page while it's open.
  if (halt?.open) parts.push(haltSheet({ w, time, all: false, name: taf.name, model: halt.model, on: on.haltSheet ?? {} }));
  // A call's sheet from its Activity, the Record's own, over the page while it's open.
  if (receipt) parts.push(receiptSheet(receipt.r, receipt.ctx));
  return h("main", { class: "taf-page" }, parts);
}

/** Left and right move between the tabs, Home and End to the first and last, as a tab list does. */
function arrows(e, tabs, tab, on) {
  const i = tabs.indexOf(tab);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  on.tab?.(tabs[(next + tabs.length) % tabs.length]);
}

/**
 * Who uses the taf, under its head (the Mac's `ShareLine`): Share, then the line. Sharing is an approval KIFF takes from a
 * key this browser hasn't, so Share says where it's done (`approval.device_can_not_approve_approve`) and sends nothing.
 */
function shareLine(w, share, on) {
  return h("div", { class: "share-line" },
    h("div", { class: "share-row" },
      h("button", { class: "quiet share-button", id: "taf-share", onclick: () => on.share?.() }, w("people.share.action")),
      h("span", { class: "soft", id: "taf-shared-with" }, share.line)),
    share.said ? h("p", { class: "soft", role: "status" }, w("approval.device_can_not_approve_approve")) : null);
}

/** The Cards beside the chat (the Mac's `cardColumn`): their heading, the wallet, and the way to the Card tab. None with no Card. */
function cardColumn({ w, taf, cards, front, issuedBy, day, on }) {
  if (!cards.length) return null;
  return h("aside", { class: "card-column", "aria-label": w.count("card.heading", cards.length) },
    h("p", { class: "eyebrow" }, w.count("card.heading", cards.length)),
    wallet({ w, taf, cards, front, issuedBy, day, on }),
    h("button", { class: "quiet all-of", id: "card-all-of", onclick: () => on.tab?.("card") }, w.count("card.all_of", cards.length)));
}

/**
 * The Cards as a wallet (the Mac's `CardStack`): the furthest back on top, each a band above the one in front and a shade
 * darker, so Cards of one colour read apart. A click brings one to the front.
 */
function wallet({ w, taf, cards, front, issuedBy, day, on }) {
  const order = stacked(cards, front);
  return h("div", { class: "wallet" }, order.map((card, i) => {
    const depth = order.length - 1 - i;
    const face = cardFace({ w, taf, card, issuedBy, day });
    const dark = shade(depth);
    // The shade's own layer, its opacity set through the page's style object: the page takes no style attribute.
    const veil = h("span", { class: "veil", "aria-hidden": "true" });
    veil.style.opacity = String(dark);
    const button = h("button", { class: "wallet-card", "data-card": card.id, "aria-label": w("taf.show_card", { title: card.title }),
      "aria-pressed": depth === 0 ? "true" : "false", onclick: () => on.front?.(card.id) }, face, veil);
    return button;
  }));
}

/** A Card's face (the Mac's `CardFace`): title, the figure, its first fact and tools, who issued it and until when. */
export function cardFace({ w, taf, card, issuedBy, day }) {
  const fig = figure(card, w);
  const fact = card.rules.length ? card.rules.map((r) => eachFact(r, w)).find(Boolean) : w("card.no_actions_short");
  const ends = !card.active ? [h("span", { class: "strong" }, w("card.ended"))]
    : card.expires ? [h("span", { class: "small" }, w("card.until")), h("span", { class: "strong" }, day(card.expires))]
    : [h("span", { class: "small" }, w("card.ends")), h("span", { class: "strong" }, w("card.no_end_date"))];
  return h("div", { class: `card-face ${tafColorClass(taf.color)}${card.active ? "" : " faded"}` },
    h("span", { class: "card-title mono" }, card.title),
    fig ? h("span", { class: "card-figure" }, fig.big) : null,
    fig ? h("span", { class: "card-figure-line" }, fig.line) : null,
    fact ? h("span", { class: "mono small" }, fact) : null,
    card.rules.length > 1 ? h("span", { class: "mono small" }, w.count("card.tools", card.rules.length)) : null,
    h("span", { class: "card-foot" },
      h("span", { class: "issued" }, h("span", { class: "small" }, w("card.issued_by")), h("span", { class: "strong" }, issuedBy)),
      h("span", { class: "ends" }, ends)));
}

/**
 * The Card tab (the Mac's `TafCardTab`): tafs cloud's words for its time zone, the wallet, what the front Card lets the taf
 * do (KIFF's own lines when it sent them for every Card, else each rule with its limits), its totals for each item, how KIFF
 * counts it, what's pending, and why its total has no currency.
 */
function cardTab({ w, taf, cards, front, issuedBy, manages, halt, day, on }) {
  const parts = [];
  if (taf.timeZoneWords) parts.push(h("p", { class: "soft" }, taf.timeZoneWords));
  if (taf.scheduleTimeZoneWords) parts.push(h("p", { class: "amber-text" }, taf.scheduleTimeZoneWords));
  const shown = frontCard(cards, front);
  if (shown) {
    parts.push(wallet({ w, taf, cards, front, issuedBy, day, on }));
    // A Card with no rules has no panel under it, never an empty one.
    if (shown.kiffLines.length) {
      // KIFF's own lines, as the iPad draws them on a KIFF account: no panel, each Card's block apart, at 14 in ink.
      parts.push(h("div", { class: "rules kiff-signed", id: "card-rules" },
        shown.kiffLines.map((group) => h("div", { class: "kiff-lines" }, group.map((l) => h("p", {}, l))))));
    } else if (shown.rules.length) {
      parts.push(h("div", { class: "panel rules", id: "card-rules" }, shown.rules.map((r) => {
        const outside = outsideWords(r, w), summary = ruleSummary(r, w);
        return h("div", { class: "rule" },
          h("div", {}, h("p", { class: "rule-label" }, r.label), outside ? h("p", { class: "soft small" }, outside) : null),
          summary ? h("p", { class: "mono rule-summary" }, summary) : null);
      })));
    }
    for (const line of shown.eachItem) parts.push(h("p", { class: "each-item" }, line));
    if (shown.counted.length) parts.push(h("button", { class: "panel-link", id: "card-counted", onclick: () => on.counted?.(shown.id) }, w("card.how_counted")));
    for (const line of pending(shown)) parts.push(h("p", { class: "soft" }, line));
    const unit = unitWords(shown);
    if (unit) {
      parts.push(h("div", { class: "unit-words" },
        h("p", { class: "soft" }, unit),
        manages && on.reconnect ? h("button", { class: "quiet amber-text", id: "card-reconnect", onclick: () => on.reconnect() }, w("connect.reconnect_in_coach")) : null));
    }
  }
  // For whoever manages a live taf (`halt` is given only then): halting it is a job of its own, and its row opens its sheet.
  if (halt) parts.push(haltRow({ w, halt: halt.model.halt, onOpen: () => on.openHalt?.() }));
  // Revoking a Card is signed, and the web can't approve, so where the iPad offers Revoke (a taf it manages, not revoked)
  // the web says where it's done, in the line every app shares for a view-only session (TafDetailView, as Android 104).
  if (manages && taf.state !== "revoked") parts.push(h("p", { class: "soft small", id: "card-revoke-elsewhere" }, w("taf.revoke_needs_approver")));
  return h("div", { class: "card-tab" }, parts);
}

/** Card › How this is counted (the Mac's `CountedView`): for each tool, KIFF's lines under its title. Escape or Done closes it. */
function countedSheet(w, card, on) {
  return h("div", { class: "sheet-backdrop" },
    h("div", { class: "sheet counted", role: "dialog", "aria-modal": "true", "aria-labelledby": "counted-title",
      onkeydown: (e) => { if (e.key === "Escape") on.closeCounted?.(); } },
      h("header", { class: "sheet-head" },
        h("h2", { id: "counted-title" }, w("card.how_counted")),
        h("button", { class: "quiet", id: "counted-done", onclick: () => on.closeCounted?.() }, w("common.done"))),
      card.counted.map((t) => h("section", { class: "counted-tool" },
        h("p", { class: "eyebrow" }, t.title),
        h("div", { class: "panel" }, t.lines.map((l) => h("p", {}, l)))))));
}

/**
 * The Activity tab (the Mac's `TafActivityTab`, in the iPad's order, `TafActivityList.parts`): what waits on the Card for
 * want of a unit; its work; its runs and the runs it kept; then tafs cloud's filters and its calls by day. `act` holds what
 * was read: `activity` and `activityFailure`, `work` and `workFailure`, `kept` and `keptFailure`, `runNow`, `sending` (the
 * runs Send again is on its way for) and `promiseBusy`. Every line is tafs cloud's, drawn as sent.
 */
function activityTab({ w, taf, manages, act, time, on }) {
  const parts = [];
  for (const x of act.activity?.exceptions ?? []) {
    parts.push(h("section", { class: "panel unit-exception" },
      h("p", { class: "strong" }, x.title), x.words ? h("p", {}, x.words) : null, x.history ? h("p", { class: "dim small" }, x.history) : null));
  }
  parts.push(workPanel({ w, taf, manages, act, on }));
  parts.push(runsPanel({ w, taf, act, time, on }));
  parts.push(keptPanel({ w, act, on }));
  parts.push(calls({ w, manages, act, on }));
  return h("div", { class: "activity" }, parts);
}

/**
 * Its work (the Mac's `TafWorkPanel`): "Its work", its line (left out when it's its health's first reason), its health (the
 * work's own once read, else Home's), its oldest waiting case, Answer within for whoever manages the taf, then its requests
 * and skipped firings, newest first. Shown once the work is read, or with a health Home read.
 */
function workPanel({ w, taf, manages, act, on }) {
  const work = act.work;
  const health = work?.health ?? taf.health;
  if (!work && !act.workFailure && !needsAttention(health)) return null;
  const said = shownLine(work, health);
  return h("section", { class: "panel work", id: "taf-work", "aria-labelledby": "taf-work-title" },
    h("p", { class: "eyebrow", id: "taf-work-title" }, w("taf.its_work")),
    said ? h("p", { class: "work-said" }, said) : null,
    // Each line of its health, amber when at risk and red when failing. Its fixes (Coach, Plan & usage) come with those screens.
    needsAttention(health) ? health.lines.map((l) => h("p", { class: `health-line ${health.level === "failing" ? "no" : "amber"}` }, l)) : null,
    work?.oldestWaiting ? h("p", { class: work.oldestWaiting.late ? "amber strong" : "soft", id: "work-oldest-waiting" }, work.oldestWaiting.words) : null,
    work && manages ? promiseRow({ w, hours: work.promiseHours, busy: act.promiseBusy, on }) : null,
    work ? rowsOf({ w, rows: workRows(work.requests, work.skipped), manages, sending: act.sending, on }) : null,
    act.workFailure ? h("p", { class: "no small", role: "alert" }, act.workFailure) : null);
}

/** Answer within (the iPad's `PromiseRow`): the promise as tafs cloud keeps it, or Not set, to change or clear. */
function promiseRow({ w, hours, busy, on }) {
  const choice = h("select", { id: "work-answer-within", disabled: busy ? "" : undefined,
    onchange: (e) => on.promise?.(e.target.value === "" ? null : Number(e.target.value)) },
    h("option", { value: "" }, w("work.answer_within_none")),
    PROMISE_CHOICES.map((n) => h("option", { value: String(n) }, promiseWords(n, w))));
  // The promise kept may be one the menu doesn't list: it's shown as it is.
  if (hours && !PROMISE_CHOICES.includes(hours)) choice.append(h("option", { value: String(hours) }, promiseWords(hours, w)));
  choice.value = hours ? String(hours) : "";
  return h("div", { class: "promise" },
    h("label", { class: "promise-row", for: "work-answer-within" }, h("span", {}, w("work.answer_within")), choice),
    h("p", { class: "dim small" }, w("work.answer_within_line")));
}

/**
 * Requests and skipped firings (the Mac's `TafWorkPanel.row`): a request's line, amber when it needs the person and red when
 * it failed; what it used; where its result went, amber when it can be sent again, with Send again for whoever manages the
 * taf. A skipped firing isn't a failure: nothing ran, so it's dim.
 */
function rowsOf({ w, rows, manages, sending, on, again = true }) {
  if (!rows.length) return null;
  return h("ul", { class: "work-rows" }, rows.map((row) => {
    if (row.skipped) return h("li", { class: "dim small skipped" }, row.skipped.words);
    const r = row.request;
    const tone = r.state === "needs_you" ? "amber" : r.state === "failed" ? "no" : "soft";
    const busy = sending?.has(r.id);
    return h("li", { class: "request", "data-run": r.id },
      h("p", { class: tone }, r.line),
      r.credits ? h("p", { class: "dim small" }, r.credits) : null,
      r.deliveries.flatMap((d) => [
        h("p", { class: `small ${d.sendAgain ? "amber" : "dim"}` }, d.line),
        again && d.sendAgain && manages ? h("button", { class: "quiet", "data-send": `${r.id} ${d.sendPlace}`, disabled: busy ? "" : undefined,
          onclick: () => on.sendAgain?.(r.id, d.sendPlace) }, w(busy ? "work.sending_again" : "work.send_again")) : null,
      ]));
  }));
}

/**
 * Its runs (the Mac's `RunsPanel`): one that works from its chat says so; any other says when it runs next, then Run now,
 * which acts within its Card and signs nothing. A run it didn't start shows tafs cloud's words; a refusal, why.
 */
function runsPanel({ w, taf, act, time, on }) {
  const run = act.runNow ?? {};
  return h("section", { class: "panel runs", id: "taf-runs", "aria-labelledby": "taf-runs-title" },
    h("p", { class: "eyebrow", id: "taf-runs-title" }, w("taf.runs")),
    h("p", { id: "taf-next-run" }, runsLine(taf, w, time)),
    taf.unscheduled ? null : h("button", { class: "quiet run-now", id: "run-now", disabled: run.busy ? "" : undefined, onclick: () => on.runNow?.() },
      w(run.busy ? "taf.starting_run" : "taf.run_now")),
    run.words ? h("p", { class: "soft small", role: "status" }, run.words) : null,
    run.why ? h("p", { class: "no small", role: "alert" }, run.why) : null);
}

/** The runs it kept (the Mac's `RetainedRuns`): tafs cloud's heading, each run's line, what it used and where its result went. */
function keptPanel({ w, act, on }) {
  const page = act.kept;
  if (!page && !act.keptFailure) return null;
  return h("section", { class: "panel kept", id: "taf-kept-runs" },
    page ? h("p", { class: "eyebrow" }, page.title) : null,
    page ? rowsOf({ w, rows: workRows(page.requests, page.skipped), again: false }) : null,
    act.keptFailure ? h("p", { class: "no small", role: "alert" }, act.keptFailure) : null,
    act.keptFailure ? h("button", { class: "quiet", id: "kept-runs-again", onclick: () => on.keptAgain?.() }, w("common.try_again")) : null);
}

/**
 * Its calls (the Mac's `TafActivityTab` list): tafs cloud's filters as pills, then its calls by day, each a plain row: its
 * title, detail, time and amount; a not-done call's next step in tafs cloud's words (Reconnect opens Connect apps for
 * whoever manages the taf); the next page when the list's end shows; and tafs cloud's end under the last page.
 */
function calls({ w, manages, act, on }) {
  const a = act.activity;
  if (!a) {
    return act.activityFailure ? h("section", { class: "calls", id: "taf-calls" },
      h("p", { class: "no strong", role: "alert" }, w("home.couldnt_load_from_kiff")),
      h("p", { class: "soft small" }, act.activityFailure),
      h("button", { class: "quiet", id: "activity-again", onclick: () => on.activityAgain?.() }, w("common.try_again"))) : null;
  }
  return h("section", { class: "calls", id: "taf-calls" },
    a.filters.length ? h("div", { class: "filters", role: "group" }, a.filters.map((f) =>
      h("button", { class: `pill${f.id === a.filter ? " on" : ""}`, "data-filter": f.id, "aria-pressed": f.id === a.filter ? "true" : "false",
        onclick: () => on.filter?.(f.id) }, f.title))) : null,
    a.groups.map((g) => h("section", { class: "day" },
      g.title ? h("h3", { class: "day-title" }, g.title) : null,
      h("ul", { class: "call-rows" }, g.entries.map((e) => callRow({ w, e, manages, on }))))),
    a.nextCursor ? h("p", { class: "soft small", id: "activity-more", "aria-busy": "true" }, "…") : null,
    a.endWords && !a.nextCursor ? h("p", { class: "dim small end-words" }, a.endWords) : null,
    act.activityFailure ? h("p", { class: "no small", role: "alert" }, act.activityFailure) : null);
}

/**
 * One call (the iPad's `SourceActivityRow`): its dot, title, detail, time and amount, as sent; and its next step. A call
 * KIFF names the taf of opens its sheet, receipt or not, as on the iPad: the row is then a button, the next step under it.
 */
function callRow({ w, e, manages, on }) {
  const next = e.next;
  const step = !next ? null
    : next.kind === "reconnect" && manages && on.connectApps ? h("button", { class: "quiet next-step", onclick: () => on.connectApps() }, next.words)
    : h("p", { class: "soft small next-step" }, next.words);
  const dot = () => h("span", { class: `dot ${entryTone(e.kind)}`, "aria-hidden": "true" });
  const words = () => [h("p", { class: "call-title" }, e.title), e.detail ? h("p", { class: "soft small" }, e.detail) : null];
  const when = () => h("div", { class: "call-when" },
    e.time ? h("p", { class: "dim small" }, e.time) : null,
    e.amountText ? h("p", { class: "small" }, e.amountText) : null);
  if (e.sheet && on.openReceipt) {
    return h("li", { class: "call-row opens", "data-call": e.id },
      h("button", { class: "call-open", type: "button", "data-call": e.id, title: w("record.shows_receipt"), onclick: () => on.openReceipt(e) },
        dot(), h("div", { class: "call-main" }, words()), when()),
      step ? h("div", { class: "call-step" }, step) : null);
  }
  return h("li", { class: "call-row", "data-call": e.id }, dot(), h("div", { class: "call-main" }, words(), step), when());
}

/**
 * The Setup tab, as the iPad's in KIFF mode (`TafDetailView.setup`): the job, in a panel under its eyebrow, then what it
 * remembers (`MemorySummaryPanel`): how many notes, and the latest in two lines. Until each is read, a line says so; one that
 * couldn't be read says why, with Try again.
 */
export function setupTab({ w, taf, setup, time, day, manages = false, coach = false, on }) {
  if (setup?.page === "starts") return startsWhen({ w, setup, on, when: time && day ? (iso) => `${day(iso)}, ${time(iso)}` : undefined });
  if (setup?.page === "results") return resultsGoTo({ w, setup, on });
  const loading = h("p", { class: "soft" }, w("common.loading"));
  const failed = (why) => h("div", { class: "panel failed" }, h("p", { class: "soft" }, why),
    h("button", { class: "panel-link", id: "setup-again", onclick: () => on.setupAgain?.() }, w("common.try_again")));
  const job = setup?.job !== undefined
    ? h("div", { class: "panel setup-job", id: "setup-job" }, h("p", { class: "eyebrow" }, w("setup.job")), h("p", { class: "job" }, setup.job),
      // Improve in Coach, as the iPad's, for whoever manages the taf and may use Coach: a new Coach chat on it.
      manages && coach ? h("button", { class: "setup-improve", id: "setup-improve", onclick: () => on.improve?.() }, w("setup.improve_in_coach")) : null)
    : setup?.jobFailure ? failed(setup.jobFailure) : loading;
  const m = setup?.view?.memory;
  const memory = setup?.allNotes ? notesPanel({ w, setup, time, on }) : m
    ? h("div", { class: "panel setup-memory", id: "setup-memory" }, h("p", { class: "eyebrow" }, w("taf.memory.title")),
      h("p", { class: "memory-title" }, m.title), m.latest ? h("p", { class: "soft memory-latest" }, m.latest) : null,
      h("button", { class: "panel-link", id: "memory-see-all", onclick: () => on.seeAllNotes?.() }, w("taf.memory.see_all")))
    : setup?.viewFailure ? failed(setup.viewFailure) : loading.cloneNode(true);
  // Starts when, as the iPad's PanelLink: its clock, its title in amber, the caret that says it opens.
  const starts = h("button", { class: "setup-link", id: "setup-starts", onclick: () => on.startsWhen?.() },
    icon("clock"), h("span", {}, w("setup.starts_when")), icon("chevron"));
  const results = h("button", { class: "setup-link", id: "setup-results", onclick: () => on.resultsGoTo?.() },
    icon("plane"), h("span", {}, w("setup.results_go_to")), icon("chevron"));
  return h("div", { class: "setup-tab" }, job, starts, setup?.view ? connectedRing({ w, taf, view: setup.view, on }) : null, results, memory,
    setup?.forgetting ? forgetConfirm({ w, note: setup.forgetting, on }) : null);
}

/**
 * Every note it remembers, as the iPad's `MemoryPanel`: each note at 15 in ink, its name and time under it at 12, Forget at
 * its end (14 semibold, soft), then the line saying what notes do. A Forget that failed says why under them.
 */
function notesPanel({ w, setup, time, on }) {
  const notes = setup.notes;
  return h("div", { class: "panel setup-notes", id: "setup-notes" }, h("p", { class: "eyebrow" }, w("taf.memory.title")),
    notes === undefined
      ? (setup.notesFailure ? h("p", { class: "no small", role: "alert" }, w("taf.memory.not_loaded", { why: setup.notesFailure })) : h("p", { class: "soft" }, w("common.loading")))
      : notes.length === 0 ? h("p", { class: "soft" }, w("taf.memory.empty"))
      : h("ul", { class: "notes" }, notes.map((n) => h("li", { class: "note", "data-note": n.id },
        h("div", {}, h("p", { class: "note-content" }, n.content), h("p", { class: "soft note-meta" }, `${n.title} · ${time(n.at)}`)),
        h("button", { class: "forget", "data-forget": n.id, "aria-label": w("taf.memory.forget_label", { note: n.content }),
          onclick: () => on.forgetAsk?.(n) }, w("taf.memory.forget"))))),
    setup.forgetFailure ? h("p", { class: "no small", role: "alert", id: "forget-failed" }, setup.forgetFailure) : null,
    notes !== undefined ? h("p", { class: "soft explains" }, w("taf.memory.explains")) : null);
}

/** Forget's question, as the iPad's confirmation: the note quoted, that it can't be undone, Cancel in focus, then Forget. */
function forgetConfirm({ w, note, on }) {
  return h("div", { class: "consent-screen", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "forget-title", "aria-describedby": "forget-body",
    onkeydown: (e) => { if (e.key === "Escape") on.forgetCancel?.(); } },
    h("h2", { id: "forget-title" }, w("taf.memory.forget_title")),
    h("p", { id: "forget-body", class: "forget-body" }, w("taf.memory.forget_body", { note: note.content })),
    h("div", { class: "actions" },
      h("button", { class: "quiet", id: "forget-no", onclick: () => on.forgetCancel?.() }, w("common.cancel")),
      h("button", { class: "refuse", id: "forget-yes", onclick: () => on.forgetConfirm?.() }, w("taf.memory.forget"))));
}

/**
 * Starts when, as the iPad's `StartsWhenView`, read only: its schedule (each in tafs cloud's words, or "No schedule starts it."
 * / "When you tell it, in its chat.", its next run with its time zone, and what it does when still working, shown as the
 * iPad's segmented choice, not changeable here), then its app events. Changing what starts it is the approving device's.
 */
/** A sub-page of Setup: Back to Setup, its title, and until its knob is read, a line (or why it couldn't be, with Try again). */
function subPage({ w, setup, on, title, cls, reading }) {
  const back = h("button", { class: "setup-back", id: "setup-back", onclick: () => on.setupBack?.() }, icon("back"), h("span", {}, w("taf.section.setup")));
  const head = h("h2", { class: "setup-title" }, w(title));
  const waiting = setup.knob ? null : h("div", { class: `setup-tab ${cls}` }, back, head, setup.knobFailure
    ? h("div", { class: "panel failed" }, h("p", { class: "soft" }, setup.knobFailure),
      h("button", { class: "panel-link", id: "starts-again", onclick: () => on.startsAgain?.() }, w("common.try_again")))
    : h("p", { class: "dim" }, w(reading)));
  return { back, head, waiting };
}

function startsWhen({ w, setup, on, when }) {
  const { back, head, waiting } = subPage({ w, setup, on, title: "setup.starts_when", cls: "starts-when", reading: "setup.reading_starts" });
  if (waiting) return waiting;
  const k = setup.knob, row = setup.row;
  const schedule = h("div", { class: "panel", id: "starts-schedule" }, h("p", { class: "eyebrow" }, w("setup.schedule")),
    k.schedules.length ? k.schedules.map((s) => h("p", { class: "start-words" }, s.words))
      : h("p", { class: "soft start-none" }, w(row?.worksFromChat ? "setup.no_start" : "setup.no_schedule")),
    row?.nextRunWords && !row.paused && !setup.attention ? h("p", { class: "dim next-run" }, `${row.nextRunWords} · ${row.timeZone ?? "UTC"}`) : null,
    k.schedules.length ? h("div", { class: "if-busy" }, h("p", { class: "soft" }, w("setup.if_busy")),
      h("div", { class: "seg", role: "radiogroup", "aria-label": w("setup.if_still_working") },
        [["skip", "setup.skip_it"], ["latest", "setup.run_after"]].map(([v, key]) => h("button", { role: "radio", disabled: true,
          "aria-checked": (k.busy ?? "skip") === v ? "true" : "false", "data-busy": v }, w(key))))) : null);
  const events = k.events.length ? h("div", { class: "panel", id: "starts-events" }, h("p", { class: "eyebrow" }, w("setup.app_events")),
    k.events.map((e) => h("div", { class: "start-event" }, h("p", { class: "start-words" }, e.label),
      e.words && e.words !== e.label ? h("p", { class: "soft event-words" }, e.words) : null))) : null;
  // Follow-ups it set itself, as the iPad's: each in its words (15) and when it's due (12, dim); removing one is the
  // approving device's, so no Remove here. A taf's doors aren't read on the web (the reviewed set), so they're not here.
  const follow = k.followUps.length ? h("div", { class: "panel", id: "starts-follow-ups" }, h("p", { class: "eyebrow" }, w("setup.follow_ups")),
    k.followUps.map((f) => h("div", { class: "follow-up" }, h("p", { class: "follow-words" }, f.words),
      f.at && when ? h("p", { class: "dim follow-at" }, when(f.at)) : null))) : null;
  return h("div", { class: "setup-tab starts-when" }, back, head, schedule, events, follow);
}

/** A place as the iPad's `placeRow`: its title at 15 semibold, its line at 13, its switch (shown, not changeable here). */
function placeRow(title, line, isOn, place) {
  return h("div", { class: "place-row", "data-place": place },
    h("div", {}, h("p", { class: "place-title" }, title), line ? h("p", { class: "soft place-line" }, line) : null),
    h("span", { class: "switch", role: "switch", "aria-checked": isOn ? "true" : "false", "aria-disabled": "true", "aria-label": title }));
}

/**
 * Results go to, as the iPad's `ResultsGoToView`, read only: tafs' own three places (Reply to the sender, Alert our phones,
 * Email me) as the live taf has them, then the places in connected apps from its knob. Changing them is the approving
 * device's, so the switches show where results go and don't move.
 */
function resultsGoTo({ w, setup, on }) {
  const { back, head, waiting } = subPage({ w, setup, on, title: "setup.results_go_to", cls: "results-go-to", reading: "setup.reading_results" });
  if (waiting) return waiting;
  const live = new Set(liveBuiltIns(setup.row, setup.knob));
  const words = { door_reply: ["setup.place.reply_title", "setup.place.reply_words"], app: ["setup.place.app_title", "setup.place.app_words"] };
  const builtIns = BUILT_IN_PLACES.map((p) => p === "owner_email"
    ? placeRow(w("setup.place.email_title"), setup.email ? w("setup.place.email_words", { email: setup.email }) : w("setup.place.email_words_yours"), live.has(p), p)
    : placeRow(w(words[p][0]), w(words[p][1]), live.has(p), p));
  const actions = setup.knob.results.filter((r) => !BUILT_IN_PLACES.includes(r.place));
  return h("div", { class: "setup-tab results-go-to" }, back, head,
    h("p", { class: "dim at-least-one" }, w("setup.at_least_one")),
    h("div", { class: "panel", id: "results-tafs" }, h("p", { class: "eyebrow" }, w("setup.from_tafs")), builtIns),
    h("div", { class: "panel", id: "results-apps" }, h("p", { class: "eyebrow" }, w("setup.in_apps")),
      actions.map((r) => placeRow(r.label, r.words, r.on, r.place))));
}

/**
 * Its connected apps, as the iPad's `ConnectedToolsRing`: the taf's own tile in the middle, each app on a ring round it at
 * equal angles from the top, joined by a dashed line, its name (13 semibold) and tafs cloud's action words (11) on a panel 78
 * wide, green while it's running; then its workflow, its title and summary, opening to its steps. When tafs cloud couldn't
 * read them, its words and Try again.
 */
/** The tafs whose workflow the person opened on this page. */
const workflowsOpen = new Set();

function connectedRing({ w, taf, view, on }) {
  const head = h("p", { class: "eyebrow" }, w("connect.connected_tools"));
  if (view.connectionsError) {
    return h("div", { class: "panel ring-panel", id: "setup-ring" }, head, h("p", { class: "no small" }, view.connectionsError),
      h("button", { class: "panel-link", id: "ring-again", onclick: () => on.setupAgain?.() }, w("common.try_again")));
  }
  const apps = view.connections, n = Math.max(apps.length, 1);
  const ring = h("div", { class: "ring", role: "list" });
  const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  lines.setAttribute("class", "ring-lines");
  lines.setAttribute("aria-hidden", "true");
  ring.append(lines);
  // Its geometry follows its box, as the iPad's GeometryReader: drawn again once it's on the page and at each resize.
  const place = () => {
    const width = ring.clientWidth || 600, height = 280, cx = width / 2, cy = height / 2, r = Math.min(width, height) / 2 - 36;
    lines.setAttribute("viewBox", `0 0 ${width} ${height}`);
    lines.replaceChildren();
    apps.forEach((a, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n, x = cx + Math.cos(angle) * r, y = cy + Math.sin(angle) * r;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      for (const [k, v] of Object.entries({ x1: cx, y1: cy, x2: x, y2: y, class: "ring-line" })) line.setAttribute(k, String(v));
      lines.append(line);
      // A running app's arc, as the iPad's (a tenth of the ring, 3 wide, green, from its angle on).
      if (a.running) {
        const end = angle + 0.2 * Math.PI, arc = document.createElementNS("http://www.w3.org/2000/svg", "path");
        arc.setAttribute("d", `M ${cx + Math.cos(angle) * r} ${cy + Math.sin(angle) * r} A ${r} ${r} 0 0 1 ${cx + Math.cos(end) * r} ${cy + Math.sin(end) * r}`);
        arc.setAttribute("class", "ring-running");
        lines.append(arc);
      }
      const node = ring.querySelector(`[data-app="${CSS.escape(a.id)}"]`);
      if (node) Object.assign(node.style, { left: `${x}px`, top: `${y}px` });
    });
  };
  for (const a of apps) {
    ring.append(h("div", { class: `ring-app${a.running ? " running" : ""}`, role: "listitem", "data-app": a.id },
      h("span", { class: "ring-name" }, a.name), h("span", { class: "ring-words" }, a.actionWords)));
  }
  const centre = tafAvatar(taf, 54);
  centre.classList.add("ring-centre");
  centre.setAttribute("title", w("taf.job_label", { taf: taf.name }));
  ring.append(centre);
  requestAnimationFrame(place);
  new ResizeObserver(place).observe(ring);
  const wf = view.workflow;
  // Opened, it stays open while the page is drawn again (its 30-second read), until the person closes it: by the taf.
  const workflow = h("details", { class: "workflow", id: "setup-workflow", open: workflowsOpen.has(taf?.id),
    ontoggle: (e) => { if (e.currentTarget.open) workflowsOpen.add(taf?.id); else workflowsOpen.delete(taf?.id); } },
    h("summary", {}, h("span", { class: "wf-title" }, wf.title || w("taf.workflow.title")), wf.summary ? h("span", { class: "soft wf-summary" }, wf.summary) : null),
    // Each step with its number, green on the step that's running, as the iPad's.
    h("ol", { class: "wf-steps" }, wf.steps.map((s, i) => h("li", { class: s.running ? "running" : "" },
      h("span", { class: "wf-num", "aria-hidden": "true" }, String(s.number ?? i + 1)),
      h("div", {}, h("p", { class: "wf-label" }, s.label),
        s.words ? h("p", { class: "soft wf-words" }, s.words) : null, s.app ? h("p", { class: "wf-app" }, s.app) : null)))));
  return h("div", { class: "panel ring-panel", id: "setup-ring" }, head, apps.length ? ring : null, workflow);
}
