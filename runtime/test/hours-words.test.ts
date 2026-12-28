import { describe, expect, it } from "vitest";
import { PARTIAL_LANGUAGES, writtenIn } from "../src/cloud/words/index.js";
import { en, type Words } from "../src/cloud/words/en.js";

// A taf's hours as its page and the line above its Card say them (triggers.ts, knob.ts): the lines that say when, and the
// ones built around them. A partial language reads English where it has no line of its own, so one that has some of these
// and not the rest says a taf's hours half in each ("Κάθε μέρα στις 09:00, next 09:00 · checks for new work first").
const HOURS: (keyof Words)[] = [
  "dial_on_schedule", "dial_every_minutes", "dial_every_hours", "dial_every_between", "dial_daily", "dial_weekdays_at",
  "dial_days_at", "dial_weekly_at", "dial_monthly_at", "dial_last_day_at", "dial_times_a_day", "dial_every_on", "dial_once_on",
  "dial_next", "dial_paused_after", "dial_checks_first", "dial_checks",
];

describe("a taf's hours", () => {
  it.each([...PARTIAL_LANGUAGES])("%s has every line of them, or none", (lang) => {
    const own = writtenIn(lang) as Record<string, unknown>;
    const has = HOURS.filter((k) => own[k] !== undefined);
    expect(has.length === 0 ? [] : HOURS.filter((k) => own[k] === undefined)).toEqual([]);
  });

  it.each(["el", "hi", "sr-Latn"] as const)("in %s, a day is the language's own and nothing of the line is English", (lang) => {
    const w = writtenIn(lang) as Words;
    const lines = [w.dial_weekly_at(["mon", "fri"], "09:00"), w.dial_days_at([1, 5], "09:00"), w.dial_daily("09:00") + w.dial_next("09:00"),
      w.dial_checks("list_messages", w.dial_every_minutes(15))];
    for (const line of lines) expect(line).not.toMatch(/\b(Monday|Friday|next|every|Every|Checks|at)\b/);
  });

  // The dial around them (knob.ts): its rings, labels and the lines a tap reads. A language with any of it has all of it,
  // so a taf's page isn't half in English either.
  const DIAL = (Object.keys(en) as (keyof Words)[]).filter((k) => k.startsWith("dial_"));

  it.each([...PARTIAL_LANGUAGES])("%s has every line of the dial, or none", (lang) => {
    const own = writtenIn(lang) as Record<string, unknown>;
    const has = DIAL.filter((k) => own[k] !== undefined);
    expect(has.length === 0 ? [] : DIAL.filter((k) => own[k] === undefined)).toEqual([]);
  });

  it.each(["el", "hi", "tk"] as const)("in %s, the dial's labels hold no English word", (lang) => {
    const w = writtenIn(lang) as Words;
    const lines = [w.dial_schedule, w.dial_weekly, w.dial_every_min(15), w.dial_day_short(1), w.dial_if_busy, w.dial_busy_latest,
      w.dial_turn_stop(w.dial_place_you_words), w.dial_need_you(2, "other"), w.dial_checks_again("09:00", "new mail"), w.dial_step(2)];
    for (const line of lines) expect(line).not.toMatch(/\b(Schedule|Weekly|Every|Mon|If busy|Runs|Turn|need|Checks|Step)\b/);
  });
});
