/**
 * Money as the platform's locale data writes it (ICU, CLDR), never a list kept here: every ISO 4217 code, every
 * currency sign (Unicode Sc), each currency's symbol and narrow symbol (Kč, zł, kr, Ft, lei, KM, R$…), and its name, one
 * and many ("euro", "euros", "US dollars", and "dollars" from it). A shared symbol ($, ¥, kr) is money all the same:
 * of a currency not known, never taken for one. Built once, on first use.
 */

let marks: { before: RegExp; after: RegExp; touching: string; anyCaseBefore: RegExp; anyCaseAfter: RegExp } | undefined;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** s as a pattern that matches it in any case, without the "i" flag (which would also make "TRY" match "try"). */
export function caseless(s: string): string {
  return [...s].map((c) => {
    const lo = c.toLowerCase(), up = c.toUpperCase();
    return lo !== up && [...lo].length === 1 && [...up].length === 1 ? `[${escape(lo)}${escape(up)}]` : escape(c);
  }).join("");
}

function build(): NonNullable<typeof marks> {
  // Codes and symbols as written (TRY is Turkish lira, "try" is a word; KM is a mark, "km" a distance); names in any case.
  const exact = new Set<string>(), names = new Set<string>();
  const partOf = (code: string, display: "symbol" | "narrowSymbol" | "name", n: number) =>
    new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: display }).formatToParts(n)
      .find((p) => p.type === "currency")?.value.trim();
  for (const code of Intl.supportedValuesOf("currency")) {
    exact.add(code);
    // ISO 4217 keeps X codes for what no one country issues. One the locale data gives no symbol of its own (XAU, XDR,
    // XTS) is a metal, a unit of account or a test code: its code stays, its words ("gold", "rights", "units") don't.
    const noSymbol = code.startsWith("X") && partOf(code, "symbol", 1) === code;
    for (const [display, n] of [["symbol", 1], ["narrowSymbol", 1], ["name", 1], ["name", 2]] as const) {
      if (noSymbol && display === "name") continue;
      const part = partOf(code, display, n);
      if (!part) continue;
      if (display !== "name") { exact.add(part); continue; }
      names.add(part.toLowerCase());
      // A name's last word stands for it too: "2000 dollars", "50 pounds".
      names.add(part.split(/\s+/).at(-1)!.toLowerCase());
    }
  }
  // Longest first, so "US dollars" is matched before "US".
  // A space inside one ("F CFA" holds a narrow no-break space) is any space, as a person writes it.
  const spaced = (w: string, as: (part: string) => string) => w.split(/[\s\u00a0\u202f]+/).map(as).join("[\\s\\u00a0\\u202f]+");
  const altOf = (codes: (w: string) => string) => [...[...exact].map((w) => [w, spaced(w, codes)]), ...[...names].map((w) => [w, spaced(w, caseless)])]
    .filter(([w]) => w).sort((a, b) => b[0]!.length - a[0]!.length).map(([, re]) => re).join("|");
  // A mark of letters is a word of its own ("EUR" in "EURO5" is not money); a sign is money wherever it stands.
  const markOf = (alt: string) => `(?:\\p{Sc}|(?<![\\p{L}\\p{N}])(?:${alt})(?![\\p{L}]))`;
  const mark = markOf(altOf(escape));
  // The same marks with codes and symbols in any case: "eur" may be the euro or a word, so a figure beside it is both.
  const anyCase = markOf(altOf(caseless));
  return {
    before: new RegExp(`${mark}[\\s\\u00a0\\u202f]?$`, "u"),
    after: new RegExp(`^[\\s\\u00a0\\u202f]?${mark}`, "u"),
    // An address's words never stand beside a mark in any case ("eur 12" keeps the 12 from being the street's number).
    touching: anyCase,
    anyCaseBefore: new RegExp(`${anyCase}[\\s\\u00a0\\u202f]?$`, "u"),
    anyCaseAfter: new RegExp(`^[\\s\\u00a0\\u202f]?${anyCase}`, "u"),
  };
}

function data(): NonNullable<typeof marks> {
  return (marks ??= build());
}

/**
 * What a number between before and after is: `money` (a code or a symbol as the locale data writes it), `maybe-money` (one
 * written in another case, "3 eur", "try 5") or `plain`. A `maybe-money` figure reads both ways, so a check fails closed.
 */
export type MoneyMark = "money" | "maybe-money" | "plain";

export function moneyAround(before: string, after: string): MoneyMark {
  const d = data();
  if (d.before.test(before) || d.after.test(after)) return "money";
  return d.anyCaseBefore.test(before) || d.anyCaseAfter.test(after) ? "maybe-money" : "plain";
}

/** money's mark in any case as a regular-expression source (flag "u", never "i"), for a pattern that must not stand beside one. */
export function moneyMark(): string {
  return data().touching;
}
