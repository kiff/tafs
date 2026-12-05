/**
 * A moment as it reads in a zone, with that zone's offset written in: "2026-12-05T17:01:00+01:00". Coach reads times
 * this way, so it never has to know a zone's offset on a given day (summer time included) to say the hour.
 */

/** The zone's offset from UTC at `d`, as "+01:00" (or "+00:00" for UTC). */
export function offsetIn(d: Date, zone: string): string {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(d)
    .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  return m ? `${m[1]}${m[2]}:${m[3]}` : "+00:00";
}

/** `d` in `zone`, to the second, with the zone's offset at that moment. */
export function isoIn(d: Date, zone: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offsetIn(d, zone)}`;
}
