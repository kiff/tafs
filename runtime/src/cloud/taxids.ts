/**
 * A company's tax id as its invoices print it, by the invoice address's country: contracts/tax-ids.json, the one table
 * tafs cloud, KIFF and the apps read (the tests hold this copy to it, country for country, and run its examples). A
 * country with a pattern takes an id that fits it whole, once trimmed, its full-width forms and Arabic-Indic digits read as ASCII,
 * its spaces (no-break and thin ones too), dots, dashes (the Unicode hyphens, en dash and minus too) and slashes left out
 * and its letters upper-cased as in English. A country with no pattern, or not listed, takes the id as typed, since the
 * shop and its tax office check it. Never a check digit: whether the id exists is the tax office's to say.
 */

import { HIDDEN } from "./brand.js";

/** Each listed country's id: its name there (null: no business tax id to ask for) and its pattern (null: no shape). */
export const TAX_IDS: Readonly<Record<string, { name: string | null; pattern: string | null }>> = {
  AT: { name: "VAT", pattern: "ATU[0-9]{8}" },
  BE: { name: "VAT", pattern: "BE[01][0-9]{9}" },
  BG: { name: "VAT", pattern: "BG[0-9]{9,10}" },
  HR: { name: "VAT", pattern: "HR[0-9]{11}" },
  CY: { name: "VAT", pattern: "CY[0-9]{8}[A-Z]" },
  CZ: { name: "VAT", pattern: "CZ[0-9]{8,10}" },
  DK: { name: "VAT", pattern: "DK[0-9]{8}" },
  EE: { name: "VAT", pattern: "EE[0-9]{9}" },
  FI: { name: "VAT", pattern: "FI[0-9]{8}" },
  FR: { name: "VAT", pattern: "FR[0-9A-HJ-NP-Z]{2}[0-9]{9}" },
  DE: { name: "VAT", pattern: "DE[0-9]{9}" },
  GR: { name: "VAT", pattern: "EL[0-9]{9}" },
  HU: { name: "VAT", pattern: "HU[0-9]{8}" },
  IS: { name: "VSK", pattern: "([0-9]{5,6}|[0-9]{10})" },
  IE: { name: "VAT", pattern: "IE([0-9]{7}[A-W][A-IW]?|[0-9][A-Z+*][0-9]{5}[A-W])" },
  IT: { name: "VAT", pattern: "IT[0-9]{11}" },
  LV: { name: "VAT", pattern: "LV[0-9]{11}" },
  LT: { name: "VAT", pattern: "LT([0-9]{9}|[0-9]{12})" },
  LU: { name: "VAT", pattern: "LU[0-9]{8}" },
  MT: { name: "VAT", pattern: "MT[0-9]{8}" },
  NL: { name: "VAT", pattern: "NL[0-9]{9}B[0-9]{2}" },
  NO: { name: "MVA", pattern: "(NO)?[0-9]{9}(MVA)?" },
  PL: { name: "VAT", pattern: "PL[0-9]{10}" },
  PT: { name: "VAT", pattern: "PT[0-9]{9}" },
  RO: { name: "VAT", pattern: "RO[0-9]{2,10}" },
  SK: { name: "VAT", pattern: "SK[0-9]{10}" },
  SI: { name: "VAT", pattern: "SI[0-9]{8}" },
  ES: { name: "VAT", pattern: "ES[A-Z0-9][0-9]{7}[A-Z0-9]" },
  SE: { name: "VAT", pattern: "SE[0-9]{10}01" },
  CH: { name: "UID", pattern: "CHE[0-9]{9}(MWST|TVA|IVA)?" },
  GB: { name: "VAT", pattern: "(GB|XI)([0-9]{9}|[0-9]{12})" },
  KR: { name: "business registration number", pattern: "[0-9]{10}" },
  US: { name: "EIN", pattern: "[0-9]{9}" },
  CA: { name: "BN", pattern: "[0-9]{9}(RT[0-9]{4})?" },
  AU: { name: "ABN", pattern: "[0-9]{11}" },
  NZ: { name: "GST number", pattern: "[0-9]{8,9}" },
  SG: { name: "GST registration number", pattern: null },
  IN: { name: "GSTIN", pattern: "[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]" },
  ZA: { name: "VAT number", pattern: "[0-9]{10}" },
  MY: { name: "tax ID", pattern: null },
  MX: { name: "RFC", pattern: "[A-Z&\u00d1]{3,4}[0-9]{6}[A-Z0-9]{3}" },
  AR: { name: "CUIT", pattern: "[0-9]{11}" },
  CL: { name: "RUT", pattern: "[0-9]{7,8}[0-9K]" },
  PE: { name: "RUC", pattern: "[0-9]{11}" },
  PA: { name: "RUC", pattern: null },
  BR: { name: "CNPJ", pattern: "[0-9A-Z]{12}[0-9]{2}" },
  JP: { name: "qualified invoice registration number", pattern: "T[0-9]{13}" },
  CO: { name: "NIT", pattern: null },
  BO: { name: "NIT", pattern: null },
  DO: { name: "RNC", pattern: "([0-9]{9}|[0-9]{11})" },
  SV: { name: "NIT", pattern: null },
  GT: { name: "NIT", pattern: null },
  HN: { name: "RTN", pattern: "[0-9]{14}" },
  NI: { name: "RUC", pattern: "[A-Z][0-9]{13}" },
  PY: { name: "RUC", pattern: null },
  GW: { name: "tax ID", pattern: null },
  MZ: { name: "NUIT", pattern: "[0-9]{9}" },
  ST: { name: "tax ID", pattern: null },
  CM: { name: "tax ID", pattern: null },
  CG: { name: "tax ID", pattern: null },
  MG: { name: "tax ID", pattern: null },
  SC: { name: "tax ID", pattern: null },
  MU: { name: "tax ID", pattern: null },
  VU: { name: "tax ID", pattern: null },
  SR: { name: "tax ID", pattern: null },
  AG: { name: "tax ID", pattern: null },
  BS: { name: "tax ID", pattern: null },
  BB: { name: "tax ID", pattern: null },
  BZ: { name: "tax ID", pattern: null },
  DM: { name: "tax ID", pattern: null },
  SZ: { name: "tax ID", pattern: null },
  FJ: { name: "tax ID", pattern: null },
  GM: { name: "tax ID", pattern: null },
  GD: { name: "tax ID", pattern: null },
  GY: { name: "tax ID", pattern: null },
  LR: { name: "tax ID", pattern: null },
  FM: { name: "tax ID", pattern: null },
  NA: { name: "tax ID", pattern: null },
  PK: { name: "NTN", pattern: null },
  PW: { name: "tax ID", pattern: null },
  PG: { name: "tax ID", pattern: null },
  KN: { name: "tax ID", pattern: null },
  LC: { name: "tax ID", pattern: null },
  VC: { name: "tax ID", pattern: null },
  SL: { name: "tax ID", pattern: null },
  SB: { name: "tax ID", pattern: null },
  TO: { name: "tax ID", pattern: null },
  TT: { name: "tax ID", pattern: null },
  BM: { name: null, pattern: null },
  KY: { name: null, pattern: null },
  VG: { name: null, pattern: null },
  AI: { name: "tax ID", pattern: null },
  MS: { name: "tax ID", pattern: null },
  TC: { name: null, pattern: null },
  AE: { name: "TRN", pattern: "[0-9]{15}" },
  QA: { name: "tax ID", pattern: null },
  KW: { name: null, pattern: null },
  BH: { name: "VAT number", pattern: "[0-9]{15}" },
  OM: { name: "VATIN", pattern: "OM[0-9]{10}" },
  JO: { name: "tax ID", pattern: null },
  IQ: { name: "tax ID", pattern: null },
  IL: { name: "VAT number", pattern: "[0-9]{9}" },
  TW: { name: "UBN", pattern: "[0-9]{8}" },
  TJ: { name: "tax ID", pattern: null },
  BA: { name: "PDV / JIB", pattern: "[0-9]{12,13}" },
  MN: { name: "tax ID", pattern: null },
  LK: { name: "VAT number", pattern: "[0-9]{9}7000" },
  NP: { name: "PAN", pattern: "[0-9]{9}" },
  BT: { name: "TPN", pattern: null },
  MV: { name: "tax ID", pattern: null },
  BN: { name: null, pattern: null },
  KH: { name: "tax ID", pattern: null },
  LA: { name: "tax ID", pattern: null },
};

/** What the table leaves out of an id before it matches the pattern. */
export const TAX_ID_SEPARATORS = " \u00a0\u202f\u2009.-\u2010\u2011\u2012\u2013\u2212/";

/**
 * A character as the table reads it: a full-width form (U+FF01 to U+FF5E) as its ASCII character, the ideographic space
 * as a space, an Arabic-Indic digit (U+0660 to U+0669, U+06F0 to U+06F9) as 0 to 9; any other as it is. Only for the
 * match: the id is kept as typed.
 */
export function taxIdChar(ch: string): string {
  const c = ch.codePointAt(0)!;
  if (c >= 0xff01 && c <= 0xff5e) return String.fromCodePoint(c - 0xfee0);
  if (c === 0x3000) return " ";
  if (c >= 0x0660 && c <= 0x0669) return String.fromCodePoint(c - 0x0660 + 0x30);
  if (c >= 0x06f0 && c <= 0x06f9) return String.fromCodePoint(c - 0x06f0 + 0x30);
  return ch;
}

/** The longest id a country without a pattern takes, in characters. */
export const TAX_ID_FREE_MAX = 40;

const SHAPES = new Map(
  Object.entries(TAX_IDS).flatMap(([c, t]) => (t.pattern === null ? [] : [[c, new RegExp(`^(?:${t.pattern})$`, "u")] as const])),
);

/** The id as the table matches it: read as ASCII where it can be, its separators left out, its letters upper-cased as in English. */
function bare(id: string): string {
  return [...id]
    .map(taxIdChar)
    .filter((ch) => !TAX_ID_SEPARATORS.includes(ch))
    .join("")
    .toLocaleUpperCase("en");
}

/** The country's id name, when the table gives it a pattern; undefined when an id there is taken as typed. */
export function taxIdShaped(country: string): string | undefined {
  const c = country.toUpperCase();
  return SHAPES.has(c) ? (TAX_IDS[c]?.name ?? undefined) : undefined;
}

/**
 * The tax id as kept (as typed, trimmed), or undefined when it isn't one: holding a character HIDDEN names (checked
 * before the trim, a byte-order mark included), empty, longer than TAX_ID_FREE_MAX, not one line of printable characters,
 * or, in a country with a pattern, not fitting it.
 */
export function taxIdOf(id: unknown, country: string): string | undefined {
  if (typeof id !== "string") return undefined;
  // What draws nothing or can't be seen (HIDDEN, as every other buying field) is refused before the trim, so an id never
  // prints blank (U+3164 or U+2800 alone) and a byte-order mark pasted at either end is refused, not trimmed away.
  if (HIDDEN.test(id)) return undefined;
  const kept = id.trim();
  if (!kept || [...kept].length > TAX_ID_FREE_MAX || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(kept)) return undefined;
  const shape = SHAPES.get(country.toUpperCase());
  if (!shape) return kept;
  return shape.test(bare(kept)) ? kept : undefined;
}
