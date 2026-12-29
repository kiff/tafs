import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { triggerWords, type Trigger } from "../src/cloud/triggers.js";
import { everyWords, LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

/**
 * When a taf works is said on one card by two servers: tafs cloud on a computer, KIFF on the phone that says yes to it. KIFF says
 * it with tafs cloud's own sentences, taken apart (contracts/kiff-taf-hours.json, KIFF's own file byte for byte). Put together
 * again they're tafs cloud's words, in every language: a word changed here is red until KIFF's file says it too.
 */
interface Hours {
  daily: string; weekdays: string; weekly: string; monthly: string; once: string; at_setup: string;
  day: string[]; first?: string[]; every_day?: string[]; list: string[]; list_times?: string[]; times: string[];
  every: Record<string, string>; between: string; every_days: string; between_days: string;
  digits?: string; year_from?: number; date: string[]; date_year: string[];
}
const file = JSON.parse(readFileSync(new URL("../../contracts/kiff-taf-hours.json", import.meta.url), "utf8")) as Record<string, Hours>;
const theirs: Record<string, string> = { "zh-Hant": "zh", "sr-Latn": "sr" };
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const put = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);
const join = ([two, sep, last]: string[], xs: string[]) => xs.length < 2 ? xs[0] ?? "" : xs.length === 2 ? xs[0] + two! + xs[1] : xs.slice(0, -1).join(sep) + last! + xs.at(-1);
const say = (t: Partial<Trigger>, lang: (typeof LANGUAGES)[number], now = new Date("2026-06-01T00:00:00Z")) => triggerWords({ kind: "schedule", ...t }, lang, now);

describe("KIFF says a taf's hours in tafs cloud's words", () => {
  it("has each of tafs cloud's languages, and no other", () => {
    expect(Object.keys(file).sort()).toEqual(LANGUAGES.map((l) => theirs[l] ?? l).sort());
  });
  it.each([...LANGUAGES])("%s", (lang) => {
    const h = file[theirs[lang] ?? lang]!;
    const times = (ts: string[]) => join(h.list_times ?? h.list, ts);
    for (const at of ["00:05", "01:00", "09:00", "13:30", "23:45"]) {
      expect(put(h.daily, { t: at })).toBe(say({ form: "daily", at }, lang));
      expect(put(h.weekdays, { t: at })).toBe(say({ form: "weekdays", at }, lang));
      for (const d of [1, 2, 3, 17, 28]) expect(put(h.monthly, { d: String(d), t: at })).toBe(say({ form: "monthly", date: String(d), at }, lang));
    }
    for (const ts of [["09:00", "15:00"], ["01:00", "09:00", "15:00"]]) {
      expect(put(h.times[0]!, { times: ts.join(h.times[1]) })).toBe(say({ form: "times_a_day", times: ts }, lang));
      expect(put(h.weekdays, { t: times(ts) })).toBe(say({ form: "times_a_day", times: ts, days: DAYS.slice(1, 6) }, lang));
    }
    for (const [n, often] of Object.entries(h.every)) expect(often).toBe(everyWords(lang, Number(n)));
    const between = { from: "08:00", to: "18:00" }, every = h.every["120"]!;
    expect(put(h.between, { every, ...between })).toBe(say({ form: "every", every_minutes: 120, between }, lang));
    // Each day first and after another, three of them, and the week whole: every way a day or what joins them can be written.
    for (const on of [...DAYS.keys()].flatMap((d) => [[d], [d, (d + 1) % 7].sort()]).concat([[1, 3, 5], [0, 1, 2, 3, 4, 5, 6]])) {
      const days = on.map((i) => DAYS[i]!);
      const said = join(h.list, on.map((d, i) => (i ? h.day : h.first ?? h.day)[d]!)), inside = join(h.list, on.map((d) => (h.every_day ?? h.day)[d]!));
      expect(put(h.weekly, { days: said, t: "09:00" })).toBe(say({ form: "weekly", days, at: "09:00" }, lang));
      expect(put(h.every_days, { every, days: inside })).toBe(say({ form: "every", every_minutes: 120, days }, lang));
      expect(put(h.between_days, { every, days: inside, ...between })).toBe(say({ form: "every", every_minutes: 120, days, between }, lang));
    }
    const digits = (n: number) => String(n).replace(/\d/g, (d) => (h.digits ? [...h.digits][Number(d)]! : d));
    for (let m = 0; m < 12; m++) for (const [year, form] of [[2026, h.date], [2027, h.date_year]] as const) {
      const day = put(form[m]!, { d: digits(9), y: digits(year + (h.year_from ?? 0)) });
      expect(put(h.once, { day, t: "09:00" })).toBe(say({ form: "once", date: `${year}-${String(m + 1).padStart(2, "0")}-09T09:00` }, lang));
    }
    expect(put(h.at_setup, { on: "x" })).toBe(wordsIn(lang).dial_at_setup("x"));
  });
});
