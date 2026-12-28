// The Calendar's screen, as the Mac's `CalendarView` (docs/web.md, "The Calendar"): the month's card on the left; on the
// right the Today pill, the arrows, the range's title and the date, tafs cloud's line, Day / Week / Month, then the days;
// the agenda under both. Every word is a Strings key's or tafs cloud's; the web works out no time of its own.

import { h } from "./dom.js";
import { tafColorClass } from "./tafcolor.js";
import { icon } from "./brand.js";
import {
  MODES, NOTHING, countOn, dayHeadingOf, daysShown, eventsIn, eventsOn, hoursCovering, marks, mediumDate, monthGrid,
  partsOf, saysWhy, titleOf, weekOf,
} from "../calendar.js";

const dot = (color, cls = "cal-dot") => h("span", { class: `${cls} ${tafColorClass(color)}`, "aria-hidden": "true" });

/** What a screen reader says for a chip: "Rae, at 09:00", or "Rae, 108 times from 09:00". */
const slotLabel = (e, w) => (e.count > 1 ? w.count("calendar.slot_times", e.count, { name: e.name, first: e.time }) : w("calendar.slot_at", { name: e.name, first: e.time }));

/**
 * One event on the grid, as the iPad's chip: its taf's dot and name on its colour, "09:00 · Name" in Day, "×n" for a
 * repeat kept whole beside the name. A listed taf's chip opens it.
 */
function chip(e, { w, mode, on, listed }) {
  const parts = [dot(e.color), h("span", { class: "cal-name" }, mode === "day" ? `${e.time} · ${e.name}` : e.name),
    e.count > 1 ? h("span", { class: "cal-times" }, w.count("calendar.times", e.count)) : null];
  const attrs = { class: `cal-chip t${tafColorClass(e.color).slice(1)}`, "data-event": e.id, "aria-label": slotLabel(e, w), title: e.words || undefined };
  return listed(e) ? h("button", { ...attrs, type: "button", onclick: () => on.openTaf(e) }, parts) : h("span", attrs, parts);
}

/** The month's card: six weeks under the weekday names, Monday first, each day's dots; large in the Month view, with counts. */
function monthCard({ w, page, selected, today, on, large, lang }) {
  const grid = monthGrid(selected);
  const month = partsOf(selected)?.month;
  const names = weekOf(grid[0]).map((d) => h("span", { class: "cal-weekday", "aria-hidden": "true" }, w(`calendar.weekday.${partsOf(d).weekdayKey}`)));
  const cells = grid.map((d) => {
    const p = partsOf(d), n = page ? countOn(page, d) : 0;
    const label = n ? w.count("calendar.day_scheduled", n, { day: mediumDate(d, lang) }) : mediumDate(d, lang);
    return h("button", {
      class: ["cal-cell", p.month !== month ? "out" : "", d === selected ? "chosen" : "", d === today ? "today" : ""].filter(Boolean).join(" "),
      type: "button", "data-day": d, "aria-label": label, "aria-current": d === selected ? "date" : undefined, onclick: () => on.go(d),
    },
    h("span", { class: "cal-num" }, String(p.day)),
    h("span", { class: "cal-marks" }, (page ? marks(page, d) : []).map((c) => dot(c, "cal-mark"))),
    large && n ? h("span", { class: "cal-count", "aria-hidden": "true" }, String(n)) : null);
  });
  const arrows = large ? null : h("div", { class: "cal-card-head" },
    // As the iPad's navigator: the month's name, then its two chevrons at the end.
    h("strong", { class: "cal-card-title" }, titleOf("month", selected, w)),
    h("button", { class: "quiet cal-arrow", type: "button", id: "cal-card-previous", "aria-label": w("calendar.previous_month"), onclick: () => on.month(-1) }, icon("back")),
    h("button", { class: "quiet cal-arrow", type: "button", id: "cal-card-next", "aria-label": w("calendar.next_month"), onclick: () => on.month(1) }, icon("chevron")));
  return h("div", { class: large ? "cal-month large" : "cal-month", id: large ? "cal-month-view" : "cal-card" }, arrows,
    h("div", { class: "cal-grid" }, names, cells));
}

/** Day and Week: the days' columns over an hour grid, 08:00 to 18:00 (wider when an event falls outside), events stacked. */
function timeGrid({ w, page, days, mode, today, on, listed, lang }) {
  const minutes = days.flatMap((d) => eventsOn(page, d).map((e) => e.minute));
  const rows = hoursCovering(minutes).map((hour) => [
    h("span", { class: "cal-hour" }, `${String(hour).padStart(2, "0")}:00`),
    days.map((d) => h("div", { class: "cal-slot", "data-day": d, "data-hour": String(hour) }, eventsIn(page, d, hour).map((e) => chip(e, { w, mode, on, listed })))),
  ]);
  const heads = days.map((d) => {
    const p = partsOf(d);
    return h("div", { class: d === today ? "cal-col-head today" : "cal-col-head", "data-day": d, title: mediumDate(d, lang) },
      h("span", {}, w(`calendar.weekday.${p.weekdayKey}`)), h("strong", {}, String(p.day)));
  });
  return h("div", { class: `cal-times-grid days-${days.length}`, id: "cal-days" }, h("span", {}), heads, rows.flat(2));
}

/** The agenda: the days shown that hold work, each under its heading, each event on a panel; tafs cloud's line for none. */
function agenda({ w, page, days, today, on, listed }) {
  const held = days.filter((d) => eventsOn(page, d).length);
  return h("section", { class: "cal-agenda", id: "cal-agenda" },
    h("h2", {}, w("calendar.agenda")),
    held.length
      ? held.map((d) => h("div", { class: "cal-agenda-day", "data-day": d },
        h("h3", { class: d === today ? "amber" : "" }, dayHeadingOf(d, w)),
        eventsOn(page, d).map((e) => {
          const body = [h("span", { class: "cal-time" }, e.time), dot(e.color), h("span", { class: "cal-agenda-text" }, h("strong", {}, e.name), e.words ? h("span", { class: "soft" }, e.words) : null)];
          return listed(e)
            ? h("button", { class: "panel cal-event", type: "button", "data-event": e.id, onclick: () => on.openTaf(e) }, body)
            : h("div", { class: "panel cal-event", "data-event": e.id }, body);
        })))
      : h("p", { class: "soft", id: "cal-agenda-none" }, page.words.trim() || w(NOTHING.week)));
}

/**
 * The Calendar. `m` is the model: `{mode, selected, today, page, state, why}`; `on` has `go`, `month`, `step`, `today`,
 * `mode`, `retry` and `openTaf`. `listed(e)` says whether an event's taf is one this person lists.
 */
export function calendarView({ w, m, on, listed, lang }) {
  const { mode, selected, today, page } = m;
  const days = daysShown(mode, selected);
  const prev = { day: "calendar.previous_day", week: "calendar.previous_week", month: "calendar.previous_month" }[mode];
  const next = { day: "calendar.next_day", week: "calendar.next_week", month: "calendar.next_month" }[mode];
  const head = h("div", { class: "cal-head" },
    // Quiet while today is shown.
    h("button", { class: days.includes(today) ? "quiet cal-today shown" : "quiet cal-today", type: "button", id: "cal-today", onclick: on.today }, w("calendar.today")),
    h("button", { class: "quiet cal-arrow", type: "button", id: "cal-previous", "aria-label": w(prev), onclick: () => on.step(-1) }, icon("back")),
    h("button", { class: "quiet cal-arrow", type: "button", id: "cal-next", "aria-label": w(next), onclick: () => on.step(1) }, icon("chevron")),
    h("h2", { class: "cal-title", id: "cal-title" }, titleOf(mode, selected, w)),
    // The day shown, as the iPad's date pill, in the browser's own picker, which chooses another.
    h("label", { class: "cal-date", title: mediumDate(selected, lang) },
      h("input", { type: "date", id: "cal-date", value: selected, "aria-label": w("calendar.choose_date"), onchange: (e) => { if (e.target.value) on.go(e.target.value); } })));
  // Day / Week / Month as the iPad's segmented control (its thumb on the one shown), at most 320 wide.
  const modes = h("div", { class: "seg cal-modes", role: "group", "aria-label": w("calendar.view_picker"), id: "cal-modes" },
    MODES.map((x) => h("button", { type: "button", "data-mode": x, "aria-pressed": x === mode ? "true" : "false", onclick: () => on.mode(x) }, w(`calendar.mode.${x}`))));
  let body;
  if (m.state === "unread") {
    body = [h("div", { role: "alert", id: "cal-unread" }, h("p", { class: "no" }, h("strong", {}, w("home.couldnt_load_from_kiff"))), h("p", { class: "soft" }, m.why)),
      h("button", { type: "button", id: "cal-retry", onclick: on.retry }, w("common.try_again"))];
  } else if (!page) {
    body = [h("p", { class: "soft", id: "cal-reading" }, w("calendar.reading"))];
  } else {
    const empty = days.every((d) => !eventsOn(page, d).length);
    body = [
      // tafs cloud's line for the range ("3 to come"), in red when the account is halted and nothing runs.
      page.words.trim() ? h("p", { class: saysWhy(page) && page.halted ? "no cal-line" : "soft cal-line", id: "cal-line" }, page.words) : null,
      mode === "month" ? monthCard({ w, page, selected, today, on, large: true, lang }) : timeGrid({ w, page, days, mode, today, on, listed, lang }),
      empty ? h("p", { class: "soft cal-none", id: "cal-none" }, w(NOTHING[mode])) : null,
    ];
  }
  return h("main", { class: "calendar wide" },
    // Its title in the bar, inline and centred, as the iPad's `.navigationBarTitleDisplayMode(.inline)`.
    h("header", { class: "top chat-bar" }, h("h1", { class: "chat-title" }, w("calendar.heading"))),
    h("div", { class: "cal-wide" },
      monthCard({ w, page, selected, today, on, large: false, lang }),
      h("div", { class: "cal-main" }, head, modes, body)),
    page && m.state !== "unread" ? agenda({ w, page, days, today, on, listed }) : null);
}
