/**
 * The dial's triggers (docs/api.md, "The knob"): the forms an owner sets, checked, and turned into the
 * schedules kiff/agents keeps, one per firing time it can say exactly. A form the scheduler can't say
 * exactly is refused with the nearest one in words, for Coach and the apps to offer before the owner
 * confirms. Nothing here reaches the scheduler: only a version made live does.
 */
import { sameCron } from "./cron.js";
import { placeOfZone } from "./zonetime.js";
import { everyWords, type Lang, lineLang, midLine, wordsIn } from "./words/index.js";

/**
 * The read a taf's schedule makes first (kiff/agents' `check`): one call of a connected app's read tool,
 * without the model, and a run only for the items past `cursor`. `items` is the dotted path to the list in
 * the result ("" when the result is the list), `id` names an item (`id` when absent), and `first` says what
 * the first check does: `new` (kiff/agents' default) only takes the cursor, `all` hands every item listed.
 * `grant` is the connection the read is on, tafs cloud's alone: kiff/agents never gets it (agents.ts writable).
 */
export interface Check {
  tool: string;
  arguments: Record<string, unknown>;
  items: string;
  cursor: string;
  id?: string;
  first?: "new" | "all";
  grant?: string;
}

/** A schedule as kiff/agents stores it. */
export interface PlannedSchedule {
  kind: "cron" | "once" | "monthly_last_day";
  cron?: string;
  at?: string;
  busy: "skip" | "latest";
  skip?: string[];
  /** Its lists, written as `listsField` writes them: one as `check`, several as `checks`. */
  check?: Check;
  checks?: Check[];
}

/** The most a check's arguments may take, in bytes of UTF-8 JSON. */
export const CHECK_ARGS_MAX = 2048;
const DOTTED = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;
const FIELD = /^[A-Za-z0-9_.-]{1,128}$/;
const GRANT = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * A check from a request (Coach's result, the dial), checked; an Error says what's wrong in words Coach can
 * act on. `tools`, when given, are the taf's tools: the read is one of them, named as the result's tools are.
 */
export function checkOf(v: unknown, tools?: readonly string[]): Check {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("check is the read that lists the taf's work: {tool, arguments, items, cursor, id?, first?}");
  const c = v as Record<string, unknown>;
  const tool = typeof c.tool === "string" ? c.tool.trim() : "";
  if (!tool || tool.length > 128) throw new Error("check.tool is the read tool that lists the taf's work, as the result's tools name it");
  if (tools && !tools.includes(tool)) throw new Error(`check.tool names ${tool}, which isn't among the taf's tools (${tools.join(", ") || "none named"}): name the read as the result's tools do`);
  const args = c.arguments === undefined ? {} : c.arguments;
  if (typeof args !== "object" || args === null || Array.isArray(args) || Object.getPrototypeOf(args) !== Object.prototype) throw new Error("check.arguments is an object: the read's arguments");
  if (Buffer.byteLength(JSON.stringify(args), "utf8") > CHECK_ARGS_MAX) throw new Error(`check.arguments is at most ${CHECK_ARGS_MAX} bytes as JSON`);
  if (typeof c.items !== "string" || (c.items !== "" && !DOTTED.test(c.items))) throw new Error("check.items is where the list is in the read's result, a dotted path such as data or result.items (\"\" when the result is the list)");
  const cursor = typeof c.cursor === "string" ? c.cursor.trim() : "";
  if (!FIELD.test(cursor)) throw new Error("check.cursor is the field of each item that only grows, such as created or an increasing id");
  const id = c.id === undefined || c.id === "" ? undefined : typeof c.id === "string" && FIELD.test(c.id.trim()) ? c.id.trim() : null;
  if (id === null) throw new Error("check.id is the field that names an item, such as id");
  if (c.first !== undefined && c.first !== "new" && c.first !== "all") throw new Error("check.first is new (the first check only takes the cursor) or all (it hands every item it lists)");
  const grant = c.grant === undefined || c.grant === "" ? undefined : typeof c.grant === "string" && GRANT.test(c.grant.trim()) ? c.grant.trim() : null;
  if (grant === null) throw new Error("check.grant is the connection the read is on, as tafs_state names it");
  return { tool, arguments: args as Record<string, unknown>, items: c.items, cursor, ...(id ? { id } : {}), ...(c.first ? { first: c.first as "new" | "all" } : {}), ...(grant ? { grant } : {}) };
}

/**
 * The most lists a taf's timetable reads at each firing: kiff/agents' MaxChecks. Each is a read, and a firing makes one run for
 * what's new in any of them, so a job that waits for an answer reads where it comes, beside the work it watches.
 */
export const MAX_CHECKS = 4;

/**
 * A taf's lists from a request (Coach's result, the dial): `checks`, 1 to MAX_CHECKS, each held as `checkOf` holds one, or
 * `check`, one list, as a list of one. Never both, and the same read twice is refused: it would hand the same items twice.
 */
export function checksOf(body: { check?: unknown; checks?: unknown }, tools?: readonly string[]): Check[] {
  if (body.check !== undefined && body.checks !== undefined) throw new Error("check is one list and checks is several: send checks alone");
  if (body.checks === undefined) return [checkOf(body.check, tools)];
  if (!Array.isArray(body.checks) || body.checks.length === 0) throw new Error(`checks is a list of 1 to ${MAX_CHECKS} reads, each the read that lists what brings the taf work: [{tool, arguments, items, cursor, id?, first?}]`);
  if (body.checks.length > MAX_CHECKS) throw new Error(`checks is at most ${MAX_CHECKS} reads`);
  const out = body.checks.map((c, i) => {
    try { return checkOf(c, tools); } catch (err) { throw new Error(`checks[${i}]: ${(err as Error).message}`); }
  });
  // The same list as kiff/agents counts it (Check.Reads): its tool, where the list is, its cursor and id, and its arguments.
  // The connection isn't among them: kiff/agents never gets it, so one read on two connections of an app is one list there.
  const seen = new Set<string>();
  for (const [i, c] of out.entries()) {
    const key = JSON.stringify([c.tool, c.items, c.cursor, c.id ?? "id", canonicalArgs(c.arguments)]);
    if (seen.has(key)) throw new Error(`checks[${i}] reads the same list as one before it: each read lists something else`);
    seen.add(key);
  }
  return out;
}

/** A read's arguments with their keys in order, so two that say the same compare the same. */
function canonicalArgs(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalArgs);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonicalArgs((v as Record<string, unknown>)[k])]));
  return v;
}

/**
 * A stored taf's or dial's lists: `checks`, or the one `check` a record from before kept, as a list of one; none, [].
 */
export function listsOf(v: { check?: Check; checks?: Check[] } | undefined): Check[] {
  return v?.checks?.length ? v.checks : v?.check ? [v.check] : [];
}

/**
 * Lists as they're written: one as `check`, as a taf, a dial and a schedule have always kept it, so a taf that reads one list
 * is written as it was; several as `checks`; none, neither. Both fields are set, the other one undefined, so a spread over a
 * record that had the other form leaves no stale one behind.
 */
export function listsField(lists: Check[]): { check: Check | undefined; checks: Check[] | undefined } {
  return lists.length === 1 ? { check: lists[0], checks: undefined } : { check: undefined, checks: lists.length ? lists : undefined };
}

/**
 * Every field a trigger takes (Trigger's own, as the server writes them and the apps send them back): a wake with any other
 * is refused, never written with the field dropped (the dial, dialVersion).
 */
export const TRIGGER_KEYS: ReadonlySet<string> = new Set(["kind", "form", "at", "days", "times", "every_minutes", "between", "date", "skip",
  "cron", "operation", "args", "items", "cursor", "grant", "event", "config", "subscription", "name"]);

/**
 * A stored wake in a trigger's own form: TRIGGER_KEYS only. A version stored before the dial refused other fields can carry
 * one (a check written inside a wake, Nov 2026); the knob hands its wakes back in this form, so what the apps send back is
 * always taken.
 */
export function triggerOnly<T extends object>(t: T): T {
  return Object.fromEntries(Object.entries(t).filter(([key]) => TRIGGER_KEYS.has(key))) as T;
}

/** A trigger from the dial or Coach's draft. */
export interface Trigger {
  kind: "schedule" | "app_check" | "door" | "vendor_event" | "before_event" | "app_event";
  form?: "daily" | "weekdays" | "weekly" | "monthly" | "monthly_last_day" | "times_a_day" | "every" | "once" | "cron";
  at?: string;
  days?: string[];
  times?: string[];
  every_minutes?: number;
  between?: { from: string; to: string };
  date?: string;
  skip?: string[];
  /** form cron: a timetable no other form says, as kiff/agents keeps it (wakeOf). */
  cron?: string;
  operation?: string;
  args?: Record<string, unknown>;
  items?: string;
  cursor?: string;
  /** app_event: the connection (planque's grant), the provider's event, the owner's filters, and planque's subscription. */
  grant?: string;
  event?: string;
  config?: Record<string, unknown>;
  subscription?: string;
  /** What the owner reads: "Slack · new message in #refunds". */
  name?: string;
}

/** A trigger the scheduler can't keep as written: why, and the nearest form, in words. */
export class TriggerError extends Error {
  constructor(message: string, readonly nearest?: string) {
    super(message);
  }
}

const DAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function time(s: string | undefined, what: string): { h: number; m: number } {
  const t = HHMM.exec(s ?? "");
  if (!t) throw new TriggerError(`${what} is a time of day, such as 09:00`);
  return { h: Number(t[1]), m: Number(t[2]) };
}

function days(ds: string[] | undefined): string {
  if (!ds?.length) throw new TriggerError("weekly needs at least one day");
  const n = [...new Set(ds.map((d) => {
    const v = DAY[d.toLowerCase().slice(0, 3) as keyof typeof DAY];
    if (v === undefined) throw new TriggerError(`${d} isn't a day of the week`);
    return v;
  }))].sort();
  return n.join(",");
}

/** Every N the scheduler keeps exactly, all day long: 15, 20 or 30 minutes, or hours that divide the day. */
const EXACT_EVERY = [15, 20, 30, 60, 120, 180, 240, 360, 480, 720];

/** The nearest every-N the scheduler says exactly. */
export function nearestEvery(n: number): number {
  // Halfway between two, minutes round down and hours round up, as people say them.
  return EXACT_EVERY.reduce((a, b) => {
    const da = Math.abs(a - n), db = Math.abs(b - n);
    return db < da || (db === da && n >= 60) ? b : a;
  });
}

function every(n: number | undefined): number {
  if (!n || !Number.isInteger(n) || n < 1) throw new TriggerError("every_minutes is how many minutes apart");
  // An hour step that doesn't divide the day fires unevenly across midnight (every 5 h: 20:00, then 00:00).
  const exact = EXACT_EVERY.includes(n);
  if (!exact) {
    const near = nearestEvery(n);
    throw new TriggerError(`every ${n} minutes can't be kept exactly`, near >= 60 ? `every ${near / 60} hour${near === 60 ? "" : "s"}` : `every ${near} minutes`);
  }
  return n;
}

/** The trigger's schedules, or why it can't be kept. Doors and vendor events aren't schedules: none. */
export function schedulesOf(t: Trigger, busy: "skip" | "latest" = "skip"): PlannedSchedule[] {
  const base = { busy, ...(t.skip?.length ? { skip: t.skip } : {}) };
  if (t.kind === "door" || t.kind === "vendor_event") return [];
  if (t.kind === "app_event") {
    // Any connected app's event: planque subscribes it on the owner's signed approval; nothing is scheduled.
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(t.grant ?? "") || !/^[A-Za-z0-9_.-]{1,128}$/.test(t.event ?? "")) throw new TriggerError("an app's event names its connection (grant) and the event, as the connection lists it");
    if (!t.name?.trim()) throw new TriggerError("an app's event has the name the owner picked it by");
    if (t.config !== undefined && (typeof t.config !== "object" || Array.isArray(t.config) || JSON.stringify(t.config).length > 2048)) throw new TriggerError("an app's event's filters are a small object");
    return [];
  }
  if (t.kind === "before_event") throw new TriggerError("before a calendar event isn't available yet");
  if (t.kind === "app_check") {
    if (!t.operation || !t.cursor) throw new TriggerError("an app check names its read and the field it compares");
    const n = every(t.every_minutes);
    return [{ kind: "cron", cron: n < 60 ? `*/${n} * * * *` : `0 */${n / 60} * * *`, ...base,
      check: { tool: t.operation, arguments: t.args ?? {}, items: t.items ?? "", cursor: t.cursor } }];
  }
  switch (t.form) {
    case "daily": { const { h, m } = time(t.at, "at"); return [{ kind: "cron", cron: `${m} ${h} * * *`, ...base }]; }
    case "weekdays": { const { h, m } = time(t.at, "at"); return [{ kind: "cron", cron: `${m} ${h} * * 1-5`, ...base }]; }
    case "weekly": { const { h, m } = time(t.at, "at"); return [{ kind: "cron", cron: `${m} ${h} * * ${days(t.days)}`, ...base }]; }
    case "monthly": {
      const { h, m } = time(t.at, "at");
      const d = Number(/^\d{1,2}$/.test(t.date ?? "") ? t.date : NaN);
      if (!(d >= 1 && d <= 28)) throw new TriggerError("a monthly day is 1 to 28", d > 28 ? "the last day of the month" : undefined);
      return [{ kind: "cron", cron: `${m} ${h} ${d} * *`, ...base }];
    }
    case "monthly_last_day": { const { h, m } = time(t.at, "at"); return [{ kind: "monthly_last_day", cron: `${m} ${h} * * *`, ...base }]; }
    case "times_a_day": {
      if (!t.times?.length || t.times.length > 12) throw new TriggerError("several times a day is 1 to 12 times");
      // One schedule per distinct minute, its hours together: 09:00 and 15:00 is one cron.
      const byMinute = new Map<number, number[]>();
      for (const s of t.times) {
        const { h, m } = time(s, "each time");
        byMinute.set(m, [...(byMinute.get(m) ?? []), h]);
      }
      const dow = t.days?.length ? days(t.days) : "*";
      return [...byMinute].sort(([a], [b]) => a - b).map(([m, hs]) => ({ kind: "cron" as const, cron: `${m} ${[...new Set(hs)].sort((a, b) => a - b).join(",")} * * ${dow}`, ...base }));
    }
    case "every": {
      const n = every(t.every_minutes);
      const dow = t.days?.length ? days(t.days) : "*";
      if (!t.between) return [{ kind: "cron", cron: n < 60 ? `*/${n} * * * ${dow}` : `0 */${n / 60} * * ${dow}`, ...base }];
      const from = time(t.between.from, "from"), to = time(t.between.to, "to");
      if (from.m !== 0 || to.m !== 0) throw new TriggerError("a window starts and ends on the hour", `from ${String(from.h).padStart(2, "0")}:00 to ${String(to.m ? to.h + 1 : to.h).padStart(2, "0")}:00`);
      if (to.h <= from.h) throw new TriggerError("a window ends after it starts");
      if (n >= 60) return [{ kind: "cron", cron: `0 ${from.h}-${to.h - 1}/${n / 60} * * ${dow}`, ...base }];
      return [{ kind: "cron", cron: `*/${n} ${from.h}-${to.h - 1} * * ${dow}`, ...base }];
    }
    case "once": {
      if (!t.date || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t.date)) throw new TriggerError("once is a date and time, such as 2026-11-05T09:00");
      return [{ kind: "once", at: t.date, ...base }];
    }
    case "cron": {
      if (typeof t.cron !== "string" || !/^[0-9*,\/-]+( [0-9A-Za-z*,\/-]+){4}$/.test(t.cron)) throw new TriggerError("cron is five fields, such as 0 18 * * 5");
      return [{ kind: "cron", cron: t.cron, ...base }];
    }
  }
  throw new TriggerError("form is daily, weekdays, weekly, monthly, monthly_last_day, times_a_day, every or once");
}

/**
 * A dial's schedules: each trigger's, with the taf's lists on every `schedule` one. kiff/agents keeps each
 * list's cursor per schedule, so two schedules of a checked taf would hand its work twice: a checked taf
 * keeps one timetable, which reads all its lists, and more is refused with the nearest one, never merged silently.
 */
export function plannedOf(wakes: Trigger[], busy: "skip" | "latest" = "skip", checks: Check[] = []): PlannedSchedule[] {
  const planned = wakes.flatMap((t) => schedulesOf(t, busy).map((p) => (checks.length && t.kind === "schedule" ? { ...p, ...listsField(checks) } : p)));
  if (checks.length && planned.length > 1) {
    throw new TriggerError("a taf that checks its work first keeps one timetable, since two would hand it the same work twice",
      oneTimetable(wakes.filter((t) => t.kind === "schedule" || t.kind === "app_check")));
  }
  return planned;
}

/** The nearest single timetable to several: times of day on the same days, all on the first one's minute; else the first alone. */
function oneTimetable(timed: Trigger[]): string {
  const sameDays = (t: Trigger) => (t.form === "times_a_day" ? (t.days ?? []).join(",") : "");
  const fixed = timed.every((t) => t.kind === "schedule" && (t.form === "daily" || t.form === "times_a_day") && sameDays(t) === sameDays(timed[0]!));
  const times = fixed ? timed.flatMap((t) => (t.form === "daily" ? [t.at ?? ""] : t.times ?? [])).filter((x) => HHMM.test(x)) : [];
  if (times.length) {
    const minute = times[0]!.slice(3);
    const one = [...new Set(times.map((x) => `${x.slice(0, 2)}:${minute}`))].sort();
    const list = one.length > 1 ? `${one.slice(0, -1).join(", ")} and ${one.at(-1)}` : one[0]!;
    const days = timed[0]!.form === "times_a_day" ? timed[0]!.days ?? [] : [];
    return `one list of times on the same minute: ${days.length ? `at ${list} on ${days.join(", ")}` : `every day at ${list}`}`;
  }
  const first = timed[0];
  return first ? `one of them alone, such as ${triggerWords(first, "en").replace(/^\p{Lu}/u, (c) => c.toLowerCase())}` : "one timetable";
}

/** A wall-clock time in zone ("2026-11-05T09:00") as an instant, RFC 3339 in UTC. */
export function instantIn(local: string, zone: string): string {
  const [d, t] = local.split("T") as [string, string];
  const [y, mo, da] = d.split("-").map(Number) as [number, number, number];
  const [h, mi] = t.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  // The zone's offset at that moment, read from how it writes the guess.
  const offset = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) - at;
  };
  const first = guess - offset(guess);
  return new Date(guess - offset(first)).toISOString().replace(/\.000Z$/, "Z");
}

/** The language a taf's hours are said in, with their days, their month and their zone's name: a language has every word of them, or none. */
export const hoursLang = (lang: Lang): Lang => lineLang(lang, "dial_on_schedule");

const WORKDAYS = ["mon", "tue", "wed", "thu", "fri"];

/**
 * An app event's filters, said whole, as its subscription holds them (`config`, the same values an install's signed body
 * must equal, install-event.ts): each `key: value`, in the body's own order, a list's values joined. The app's own names and
 * values, said as found, never a word list of ours, and never cut, so the person reads every filter their yes signs.
 * Empty where nothing narrows it.
 */
export function filtersWords(config: Record<string, unknown> | undefined): string {
  const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  const said = (v: unknown): string => Array.isArray(v) ? v.map(said).join(", ")
    : typeof v === "string" ? clean(v) : v && typeof v === "object" ? clean(JSON.stringify(v)) : String(v);
  return Object.entries(config ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => `${clean(k)}: ${said(v)}`).join("; ");
}

/** The words for what a version's rings change, one line each, for the owner to confirm: in the person's language. */
export function triggerWords(t: Trigger, persons: Lang = "en", now: Date = new Date()): string {
  const lang = t.kind === "schedule" || t.kind === "app_check" ? hoursLang(persons) : persons;
  const w = wordsIn(lang);
  switch (t.kind) {
    case "door": return w.dial_wakes_door;
    case "vendor_event": return w.dial_wakes_vendor;
    case "app_check": return w.dial_checks(t.operation ?? "", midLine(everyWords(lang, t.every_minutes ?? 0)));
    case "before_event": return w.dial_wakes_before;
    case "app_event": {
      const named = w.dial_wakes_on((t.name ?? t.event ?? w.dial_an_app_event).replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 100));
      const filters = filtersWords(t.config);
      return filters ? `${named} \u00b7 ${filters}` : named;
    }
  }
  switch (t.form) {
    case "daily": return w.dial_daily(t.at ?? "");
    case "weekdays": return w.dial_weekdays_at(t.at ?? "");
    case "weekly": return w.dial_weekly_at(t.days ?? [], t.at ?? "");
    case "monthly": return w.dial_monthly_at(t.date ?? "", t.at ?? "");
    case "monthly_last_day": return w.dial_last_day_at(t.at ?? "");
    case "times_a_day": {
      const days = t.days ?? [], times = t.times ?? [];
      if (!days.length) return w.dial_times_a_day(times);
      const said = new Intl.ListFormat(lang, { type: "conjunction" }).format(times);
      return days.length === WORKDAYS.length && WORKDAYS.every((d) => days.includes(d)) ? w.dial_weekdays_at(said) : w.dial_weekly_at(days, said);
    }
    case "every": return w.dial_every_on(everyWords(lang, t.every_minutes ?? 0), t.between, t.days ?? []);
    case "once": {
      const [day = "", time = ""] = (t.date ?? "").split("T");
      return w.dial_once_on(dayWords(day, lang, now), time);
    }
  }
  return w.dial_on_schedule;
}

/** A day as people write it in their language, with its year when it isn't this one: "26 December", "26. Dezember 2027". */
function dayWords(day: string, lang: Lang, now: Date): string {
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return day;
  const year = at.getUTCFullYear() === now.getUTCFullYear() ? {} : { year: "numeric" as const };
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { timeZone: "UTC", day: "numeric", month: "long", ...year }).format(at);
}

/** How long before its time a one-time schedule has to be set for it to be sure to fire. */
const ONCE_LEAD_MS = 60_000;

/** Whether a one-time schedule's moment can still come: one that's past, or about to be, would never fire and nobody would hear of it. */
export const stillToCome = (at: string, now: Date): boolean => Date.parse(at) - now.getTime() >= ONCE_LEAD_MS;

/** Whether a one-time schedule's day is behind it: kiff/agents turns it off by itself after its firing, and nobody paused it. */
export const onceOver = (s: { kind?: string; at?: string }, now: Date): boolean => s.kind === "once" && !(Date.parse(s.at ?? "") > now.getTime());

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Whether a trigger names an hour, so where it's said matters: "every 2 hours" doesn't. */
export const hasHour = (t: Trigger): boolean => t.kind === "schedule" && !!(t.at || t.times?.length || t.between || t.date);

/** A trigger's words with where its hour is said, when it names one: "Every day at 20:00 \u00b7 Central European Time". */
export function placedWords(t: Trigger, zone: string | undefined, lang: Lang = "en", now?: Date): string {
  const words = triggerWords(t, lang, now);
  return zone && hasHour(t) ? `${words} \u00b7 ${placeOfZone(zone, hoursLang(lang))}` : words;
}

/**
 * The dial's form for a schedule kiff/agents keeps, exactly as PUT takes it, so an app can change
 * one stop and send the rest back as they are. A schedule the dial didn't set has none.
 */
export function triggerOf(s: { cron?: string; kind?: string; at?: string; skip?: string[] }, zone = "UTC"): Trigger | undefined {
  const skip = s.skip?.length ? { skip: s.skip } : {};
  const hhmm = (h: string, m: string) => `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
  if (s.kind === "once") {
    if (!s.at) return undefined;
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(s.at)).map((x) => [x.type, x.value]));
    return { kind: "schedule", form: "once", date: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`, ...skip };
  }
  const f = (s.cron ?? "").trim().split(/\s+/);
  if (f.length !== 5) return undefined;
  const [min, hour, dom, mon, dow] = f as [string, string, string, string, string];
  if (mon !== "*") return undefined;
  const plain = (x: string) => /^\d{1,2}$/.test(x);
  const dayList = (x: string) => (x === "*" ? [] : x === "1-5" ? undefined : /^[0-6](,[0-6])*$/.test(x) ? x.split(",").map((d) => DAY_NAMES[Number(d)]!) : undefined);
  if (s.kind === "monthly_last_day") return plain(min) && plain(hour) ? { kind: "schedule", form: "monthly_last_day", at: hhmm(hour, min), ...skip } : undefined;
  if (dom !== "*") {
    return plain(min) && plain(hour) && plain(dom) && dow === "*" ? { kind: "schedule", form: "monthly", at: hhmm(hour, min), date: String(Number(dom)), ...skip } : undefined;
  }
  const days = dayList(dow);
  const onDays = days?.length ? { days } : {};
  const everyMin = /^\*\/(\d+)$/.exec(min);
  const everyHour = /^\*\/(\d+)$/.exec(hour);
  const window = /^(\d{1,2})-(\d{1,2})(?:\/(\d+))?$/.exec(hour);
  if (days !== undefined || dow === "1-5") {
    const on = dow === "1-5" ? { days: [...WORKDAYS] } : onDays;
    if (everyMin && hour === "*") return { kind: "schedule", form: "every", every_minutes: Number(everyMin[1]), ...on, ...skip };
    if (min === "0" && everyHour) return { kind: "schedule", form: "every", every_minutes: Number(everyHour[1]) * 60, ...on, ...skip };
    // On the hour, every hour: the commonest hour of a taf that wakes at most hourly, said as every hour and never "On a schedule".
    if (min === "0" && hour === "*") return { kind: "schedule", form: "every", every_minutes: 60, ...on, ...skip };
    const between = window ? { from: hhmm(window[1]!, "0"), to: hhmm(String(Number(window[2]) + 1), "0") } : undefined;
    if (everyMin && window && !window[3]) return { kind: "schedule", form: "every", every_minutes: Number(everyMin[1]), between, ...on, ...skip };
    if (min === "0" && window) return { kind: "schedule", form: "every", every_minutes: Number(window[3] ?? 1) * 60, between, ...on, ...skip };
  }
  if (!plain(min) || !/^\d{1,2}(,\d{1,2})*$/.test(hour)) return undefined;
  const hours = hour.split(",");
  if (hours.length > 1) {
    return days === undefined && dow !== "1-5" ? undefined
      : { kind: "schedule", form: "times_a_day", times: hours.map((h) => hhmm(h, min)), ...(dow === "1-5" ? { days: [...WORKDAYS] } : onDays), ...skip };
  }
  const at = hhmm(hour, min);
  if (dow === "*") return { kind: "schedule", form: "daily", at, ...skip };
  if (dow === "1-5") return { kind: "schedule", form: "weekdays", at, ...skip };
  return days ? { kind: "schedule", form: "weekly", at, days, ...skip } : undefined;
}

/**
 * A schedule as a wake that fires at that schedule's very times: the dial's own form where one says them exactly, however its
 * cron is written (sameCron), else its cron as it is. A firing the owner skipped is that day's, and no part of the timetable.
 */
export function wakeOf(s: { cron?: string; kind?: string; at?: string }, zone = "UTC"): Trigger {
  const cron = (s.cron ?? "").trim(); // one date has none
  const said = triggerOf({ cron, ...(s.kind ? { kind: s.kind } : {}), ...(s.at ? { at: s.at } : {}) }, zone);
  try {
    const [p, ...more] = said ? schedulesOf(said) : [];
    if (p && !more.length && p.kind === (s.kind || "cron") && (p.kind === "once" || sameCron(p.cron ?? "", cron))) return said!;
  } catch { /* a form the dial doesn't plan: its cron, as it is */ }
  return { kind: "schedule", form: "cron", cron: cron.split(/\s+/).join(" ") };
}

/** The same app event: one connection, one event, the same filters (planque subscribes exactly these). */
export function sameAppEvent(a: Trigger, b: Trigger): boolean {
  return a.kind === "app_event" && b.kind === "app_event" && a.grant === b.grant && a.event === b.event
    && canonical(a.config ?? {}) === canonical(b.config ?? {});
}

/** JSON with every object's keys sorted: the same filters written in another order are the same filters. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
