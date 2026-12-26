/**
 * A moment as it reads in a zone, with that zone's offset written in: "2026-12-05T17:01:00+01:00". Coach reads times
 * this way, so it never has to know a zone's offset on a given day (summer time included) to say the hour.
 */
import { type Lang, lineLang, wordsIn } from "./words/index.js";

/** The zone's offset from UTC at `d`, as "+01:00" (or "+00:00" for UTC). */
export function offsetIn(d: Date, zone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(d)
    .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  return m ? `${m[1]}${m[2]}:${m[3]}` : "+00:00";
}

/**
 * A zone as people name it, winter and summer alike, in their language: "Central European Time", "heure d\u2019Europe centrale".
 * The platform's own words (CLDR), so every language has them; UTC, and a zone it can't name, by its own name.
 */
export function placeOfZone(zone: string, lang: string): string {
  if (zone === "UTC") return "UTC";
  try {
    // As the zone is now: Paris had no summer time in 1970.
    const named = (as: "longGeneric" | "shortOffset") => new Intl.DateTimeFormat(lang, { timeZone: zone, timeZoneName: as }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value;
    const name = named("longGeneric");
    // One with no name in their language is said by its offset ("GMT-3"), which reads in every one: never by its identifier.
    return name && !/\p{Nd}/u.test(name) ? name : named("shortOffset") ?? zone;
  } catch { return zone; }
}

/** Where a day on a Card starts, in the person's language. */
export const cardDayLine = (zone: string, lang: Lang): string => wordsIn(lang).card_day(placeOfZone(zone, lineLang(lang, "card_day")));

/** `d` in `zone`, to the second, with the zone's offset at that moment. */
export function isoIn(d: Date, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offsetIn(d, zone)}`;
}
