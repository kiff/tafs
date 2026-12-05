/**
 * Money as the platform's locale data writes it (ICU, CLDR), never a list kept here: every ISO 4217 code, every
 * currency sign (Unicode Sc), each currency's symbol and narrow symbol (Kč, zł, kr, Ft, lei, KM, R$…), and its name, one
 * and many ("euro", "euros", "US dollars", and "dollars" from it). A shared symbol ($, ¥, kr) is money all the same:
 * of a currency not known, never taken for one. Built once, on first use.
 */

let marks: { before: RegExp; after: RegExp; touching: string } | undefined;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function build(): NonNullable<typeof marks> {
  const words = new Set<string>();
  for (const code of Intl.supportedValuesOf("currency")) {
    words.add(code);
    for (const [display, n] of [["symbol", 1], ["narrowSymbol", 1], ["name", 1], ["name", 2]] as const) {
      const part = new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: display }).formatToParts(n)
        .find((p) => p.type === "currency")?.value.trim();
      if (!part) continue;
      words.add(part);
      // A name's last word stands for it too: "2000 dollars", "50 pounds".
      if (display === "name") words.add(part.split(/\s+/).at(-1)!);
    }
  }
  // Longest first, so "US dollars" is matched before "US".
  const alt = [...words].filter(Boolean).sort((a, b) => b.length - a.length).map(escape).join("|");
  // A mark of letters is a word of its own ("eur" in "Europe" is not money); a sign is money wherever it stands.
  const mark = `(?:\\p{Sc}|(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}]))`;
  return {
    before: new RegExp(`${mark}[\\s\\u00a0\\u202f]?$`, "iu"),
    after: new RegExp(`^[\\s\\u00a0\\u202f]?${mark}`, "iu"),
    touching: mark,
  };
}

function data(): NonNullable<typeof marks> {
  return (marks ??= build());
}

/** Whether text ends with money's mark, as a number written after it would carry ("€", "EUR ", "Kč"). */
export function moneyBefore(text: string): boolean {
  return data().before.test(text);
}

/** Whether text starts with money's mark, as a number written before it would carry (" €", " euros", "zł"). */
export function moneyAfter(text: string): boolean {
  return data().after.test(text);
}

/** money's mark as a regular-expression source (flags "iu"), for a pattern that must not stand beside one. */
export function moneyMark(): string {
  return data().touching;
}
