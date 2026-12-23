import { describe, expect, it } from "vitest";
import { tafPurpose } from "../src/cloud/taf-purpose.js";
import { hasHour, placedWords, type Trigger } from "../src/cloud/triggers.js";
import { placeOfZone } from "../src/cloud/zonetime.js";
import { jobById } from "../src/jobs.js";
import { limitsADay } from "../src/cloud/rules.js";
import { wordsIn } from "../src/cloud/words/index.js";

const LANGS = ["ar", "bg", "cs", "de", "en", "es", "et", "fr", "he", "hr", "hu", "id", "it", "ja", "ko", "lt", "lv", "nl", "pl", "pt", "ro", "sk", "sl", "th", "tr", "ur", "vi", "zh-Hant"] as const;

describe("an hour is said with its place", () => {
  it("names a zone as people do, winter and summer alike, in their language; UTC and one it can't name by its own name", () => {
    expect(["en", "fr", "nl", "ja"].map((l) => placeOfZone("Europe/Paris", l))).toEqual(["Central European Time", "heure d\u2019Europe centrale", "Midden-Europese tijd", "\u4e2d\u592e\u30e8\u30fc\u30ed\u30c3\u30d1\u6642\u9593"]);
    expect(placeOfZone("America/New_York", "en")).toBe("Eastern Time");
    expect(placeOfZone("UTC", "fr")).toBe("UTC");
    // One with no name in their language is said by its offset, never by its identifier.
    expect(placeOfZone("Etc/GMT+5", "en")).toBe("GMT-5");
    for (const l of LANGS) for (const z of ["America/Argentina/Buenos_Aires", "Asia/Kolkata", "Africa/Casablanca"]) expect(placeOfZone(z, l), `${l} ${z}`).not.toMatch(/[A-Za-z]\/|_/);
    expect(placeOfZone("Not/AZone", "en")).toBe("Not/AZone");
  });
  it("is said only of a trigger that names an hour", () => {
    const daily: Trigger = { kind: "schedule", form: "daily", at: "20:00" }, often: Trigger = { kind: "schedule", form: "every", every_minutes: 30 };
    expect(placedWords(daily, "Europe/Paris")).toBe("Every day at 20:00 \u00b7 Central European Time");
    expect(placedWords(daily, undefined)).toBe("Every day at 20:00");
    expect(placedWords(often, "Europe/Paris")).toBe("Every 30 minutes");
    expect(hasHour({ ...often, between: { from: "09:00", to: "18:00" } })).toBe(true);
    expect(hasHour({ kind: "door" })).toBe(false);
  });
});

describe("the day a Card limits is said with its place", () => {
  it("in every language, whole within what an app draws, with the longest place we know", () => {
    for (const l of LANGS) {
      const said = wordsIn(l).card_day(placeOfZone("America/St_Pierre", l));
      expect(said, l).toContain(placeOfZone("America/St_Pierre", l));
      expect(said.length, l).toBeLessThanOrEqual(160);
      if (l !== "en") expect(said, l).not.toBe(wordsIn("en").card_day(placeOfZone("America/St_Pierre", l)));
    }
  });
  it("only for a day's figure of the owner's: not KIFF's own ceiling, a 0 that asks each time, or another window", () => {
    const card = (...aggregates: unknown[]) => [{ aggregates }];
    const day = { quantity: "sum(amount)", limit: 5000, window: "calendar_day" };
    expect(limitsADay(card(day))).toBe(true);
    expect(limitsADay([...card(), ...card({ quantity: "count", limit: 10, window: "calendar_day" })])).toBe(true);
    expect(limitsADay(card({ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }))).toBe(false);
    expect(limitsADay(card({ quantity: "count", limit: 0, window: "calendar_day" }))).toBe(false);
    expect(limitsADay(card({ ...day, window: "rolling_7d" }))).toBe(false);
    expect(limitsADay([null, {}, { aggregates: null }, { aggregates: [null] }])).toBe(false);
  });
});

describe("a taf's own job", () => {
  it("uses its saved description or notes rather than a different starter job", () => {
    const job = jobById("refunds");
    expect(tafPurpose({ name: "Example", summary: "Saves subscriptions", ownerNotes: "Read subscriptions first" }, job)).toBe("Saves subscriptions");
    expect(tafPurpose({ name: "Example", ownerNotes: "Read subscriptions first" }, job)).toBe("Read subscriptions first");
    expect(tafPurpose({ name: "Example" }, job)).toBe("Ask Coach to describe this taf's job");
    expect(tafPurpose({ name: "Refunds" }, job)).toBe(job.summary);
  });
});
