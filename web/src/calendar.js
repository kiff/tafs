// The Calendar (docs/web.md, "The Calendar"; the Mac's docs/calendar.md, `Agenda` and `Days`): the tafs' scheduled
// work still to come. tafs cloud works out every occurrence in the account's zone and gives each its day and minute
// there, so the web places it without converting a zone, and every app draws the same.

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
const isInt = (v) => Number.isInteger(v);

/** The views, Week first, as on the iPad. */
export const MODES = Object.freeze(["day", "week", "month"]);

/**
 * One occurrence, as the Mac's `Agenda.Event`: its taf, instant, day, time and minute are needed; its name, colour, kind,
 * words and count fall back as the Mac's do. Undefined when it doesn't read.
 */
export function readEvent(e) {
  if (!isObj(e) || !isStr(e.taf) || !isStr(e.at) || !isStr(e.day) || !isStr(e.time) || !isInt(e.minute)) return undefined;
  return {
    taf: e.taf, at: e.at, day: e.day, time: e.time, minute: e.minute,
    name: isStr(e.name) ? e.name : "",
    color: isInt(e.color) ? e.color : 0,
    kind: isStr(e.kind) ? e.kind : "schedule",
    words: isStr(e.words) ? e.words : "",
    count: Math.max(1, isInt(e.count) ? e.count : 1),
    id: `${e.taf}|${isStr(e.kind) ? e.kind : "schedule"}|${e.at}`,
  };
}

/**
 * A read, as the Mac's `Agenda.Page`: the list of events must be there (one event that doesn't read is left out, never
 * the read); an answer with no list is unreadable, never an empty week.
 */
export function readCalendarPage(a) {
  if (!isObj(a) || !Array.isArray(a.events)) return undefined;
  return {
    timeZone: isStr(a.time_zone) && a.time_zone ? a.time_zone : "UTC",
    events: a.events.map(readEvent).filter(Boolean),
    words: isStr(a.words) ? a.words : "",
    more: a.more === true,
    halted: a.halted === true,
  };
}

/** A day's events, by their time of day, then name. */
export function eventsOn(page, day) {
  return page.events.filter((e) => e.day === day).sort((a, b) => a.minute - b.minute || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** A day's events in one hour of its grid, stacked in that hour's cell, as the iPad does. */
export const eventsIn = (page, day, hour) => eventsOn(page, day).filter((e) => Math.floor(e.minute / 60) === hour);

/** The colours of the tafs with work on a day, at most three, for the month card's dots. */
export function marks(page, day) {
  const seen = new Set(), colors = [];
  for (const e of eventsOn(page, day)) {
    if (seen.has(e.taf)) continue;
    seen.add(e.taf);
    colors.push(e.color);
    if (colors.length === 3) break;
  }
  return colors;
}

/** How many firings a day holds, a folded dense schedule counting each. */
export const countOn = (page, day) => page.events.filter((e) => e.day === day).reduce((n, e) => n + e.count, 0);

/** Whether tafs cloud's line goes under the top line: when it halted, or cut the read at its most (`more`). */
export const saysWhy = (page) => (page.halted || page.more) && page.words.trim() !== "";

// Dates as tafs cloud writes them, YYYY-MM-DD, with no zone: a day is a day (`Days`).

const pad = (n, w = 2) => String(n).padStart(w, "0");
const string = (d) => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** A day as a UTC date, or undefined for one that isn't a date (2026-02-30 is refused, never rolled over). */
export function dateOf(day) {
  if (!isStr(day) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const [y, m, d] = day.split("-").map(Number);
  const made = new Date(Date.UTC(y, m - 1, d));
  made.setUTCFullYear(y);
  return string(made) === day ? made : undefined;
}

/** `count` days on from `day` (back when negative). */
export function addDays(n, day) {
  const d = dateOf(day);
  if (!d) return undefined;
  d.setUTCDate(d.getUTCDate() + n);
  return string(d);
}

/** The seven days of the week `day` is in, Monday first. */
export function weekOf(day) {
  const d = dateOf(day);
  if (!d) return [];
  const fromMonday = (d.getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(i - fromMonday, day));
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The day's parts, and the shared keys' names for its weekday and month. */
export function partsOf(day) {
  const d = dateOf(day);
  if (!d) return undefined;
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekdayKey: WEEKDAYS[d.getUTCDay()], monthKey: MONTHS[d.getUTCMonth()] };
}

/** The six weeks a month's card shows, Monday first: 42 days around the month `day` is in. */
export function monthGrid(day) {
  const p = partsOf(day);
  if (!p) return [];
  const start = weekOf(`${pad(p.year, 4)}-${pad(p.month)}-01`)[0];
  return Array.from({ length: 42 }, (_, i) => addDays(i, start));
}

/** The days of the month `day` is in, the 1st to the last. */
export function monthDays(day) {
  const p = partsOf(day);
  return p ? monthGrid(day).filter((d) => partsOf(d).month === p.month) : [];
}

/**
 * The same day a month or more before or after, the last of its month when that month is shorter (31 January and one
 * month is 28 February), as the iPad's month arrows go.
 */
export function addMonths(n, day) {
  const p = partsOf(day);
  if (!p) return undefined;
  const index = p.year * 12 + (p.month - 1) + n;
  const year = Math.floor(index / 12), month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(p.day, last))}`;
}

/** What one read asks for: the six weeks of the month card around `day`, so moving within them reads nothing. */
export function rangeOf(day) {
  const grid = monthGrid(day);
  return grid.length ? { from: grid[0], to: grid.at(-1) } : undefined;
}

/** tafs cloud's calendar for `from` to `to`, inclusive. */
export const calendarPath = (from, to) => `/v1/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

/** The hours a day's grid shows: 08:00 to 18:00, wider when an event falls outside. */
export function hoursCovering(minutes) {
  const first = Math.max(0, Math.min(8, Math.floor((minutes.length ? Math.min(...minutes) : 480) / 60)));
  const last = Math.min(23, Math.max(18, Math.floor((minutes.length ? Math.max(...minutes) : 1080) / 60)));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Today's date in a zone tafs cloud named, else in the browser's own. */
export function todayIn(zone, now = new Date()) {
  const make = (timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  try { return make(zone); } catch { return make(undefined); }
}

/** The days a view draws: the day, its week, or its month. */
export function daysShown(mode, day) {
  if (mode === "day") return [day];
  if (mode === "week") return weekOf(day);
  return monthDays(day);
}

/** Where an arrow goes: a day, a week or a month on (back when `n` is negative), as the view is. */
export function step(mode, day, n) {
  if (mode === "day") return addDays(n, day);
  if (mode === "week") return addDays(7 * n, day);
  return addMonths(n, day);
}

/**
 * The title over the days drawn, as the Mac's `CalendarTitle`: "Wednesday 16 December 2026" in Day, "9 – 15 November
 * 2026" in Week (across two months or years too), and the month's own title in Month. A month named mid-date is its
 * `month_name` form; only the Month view's title uses `month_title`.
 */
export function titleOf(mode, day, w) {
  if (mode === "month") {
    const p = partsOf(day);
    return p ? w("calendar.title.month", { month: w(`calendar.month_title.${p.monthKey}`), year: String(p.year) }) : "";
  }
  const shown = daysShown(mode, day);
  const first = partsOf(shown[0]), last = partsOf(shown.at(-1));
  if (!first || !last) return "";
  const month = (k) => w(`calendar.month_name.${k}`);
  if (mode === "day") {
    return w("calendar.title.day", { weekday: w(`calendar.weekday.${first.weekdayKey}`), day: String(first.day), month: month(first.monthKey), year: String(first.year) });
  }
  const values = {
    from_day: String(first.day), to_day: String(last.day), from_month: month(first.monthKey), to_month: month(last.monthKey),
    month: month(last.monthKey), from_year: String(first.year), to_year: String(last.year), year: String(last.year),
  };
  if (first.year !== last.year) return w("calendar.title.week_across_years", values);
  if (first.month !== last.month) return w("calendar.title.week_across_months", values);
  return w("calendar.title.week", values);
}

/** A day's heading in the agenda ("Wed 16 December"). */
export function dayHeadingOf(day, w) {
  const p = partsOf(day);
  return p ? w("calendar.day_heading", { weekday: w(`calendar.weekday.${p.weekdayKey}`), day: String(p.day), month: w(`calendar.month_name.${p.monthKey}`) }) : day;
}

/** A day as a medium date in a language ("Nov 15, 2026"), for the date pill: read in UTC, since a day has no zone. */
export function mediumDate(day, lang) {
  const d = dateOf(day);
  return d ? new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(d) : day;
}

/** The app's line when the days shown hold nothing, as the iPad's. */
export const NOTHING = Object.freeze({ day: "calendar.nothing_on_day", week: "calendar.nothing_this_week", month: "calendar.nothing_these_days" });

/** The listed taf an event opens (Home's by tafs cloud's id), or none for a taf this person no longer lists. */
export const tafOf = (event, tafs) => tafs.find((t) => t.id === event.taf);
