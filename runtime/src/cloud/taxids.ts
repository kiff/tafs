/**
 * A company's tax id as its invoices print it, by the invoice address's country, kept as data (vectors/tax-ids.json,
 * which every app reads; the tests hold this table to it). A listed country's id is checked for its shape, with its
 * spaces, dots, dashes and slashes taken out, whatever its case; any other country's is taken as typed, since the shop
 * and its tax office check it. Never a check digit: whether the id exists is the tax office's to say.
 */

/** Each listed country's id: its name there and its shape. */
export const TAX_IDS: Readonly<Record<string, { name: string; shape: RegExp }>> = {
  AT: { name: "VAT number", shape: /^ATU[0-9]{8}$/ },
  BE: { name: "VAT number", shape: /^BE[01][0-9]{9}$/ },
  BG: { name: "VAT number", shape: /^BG[0-9]{9,10}$/ },
  CY: { name: "VAT number", shape: /^CY[0-9]{8}[A-Z]$/ },
  CZ: { name: "VAT number", shape: /^CZ[0-9]{8,10}$/ },
  DE: { name: "VAT number", shape: /^DE[0-9]{9}$/ },
  DK: { name: "VAT number", shape: /^DK[0-9]{8}$/ },
  EE: { name: "VAT number", shape: /^EE[0-9]{9}$/ },
  ES: { name: "VAT number", shape: /^ES[A-Z0-9][0-9]{7}[A-Z0-9]$/ },
  FI: { name: "VAT number", shape: /^FI[0-9]{8}$/ },
  FR: { name: "VAT number", shape: /^FR[A-HJ-NP-Z0-9]{2}[0-9]{9}$/ },
  GR: { name: "VAT number", shape: /^EL[0-9]{9}$/ },
  HR: { name: "VAT number", shape: /^HR[0-9]{11}$/ },
  HU: { name: "VAT number", shape: /^HU[0-9]{8}$/ },
  IE: { name: "VAT number", shape: /^IE[0-9][0-9A-Z+*][0-9]{5}[A-W][A-I]?$/ },
  IT: { name: "VAT number", shape: /^IT[0-9]{11}$/ },
  LT: { name: "VAT number", shape: /^LT([0-9]{9}|[0-9]{12})$/ },
  LU: { name: "VAT number", shape: /^LU[0-9]{8}$/ },
  LV: { name: "VAT number", shape: /^LV[0-9]{11}$/ },
  MT: { name: "VAT number", shape: /^MT[0-9]{8}$/ },
  NL: { name: "VAT number", shape: /^NL[0-9]{9}B[0-9]{2}$/ },
  PL: { name: "VAT number", shape: /^PL[0-9]{10}$/ },
  PT: { name: "VAT number", shape: /^PT[0-9]{9}$/ },
  RO: { name: "VAT number", shape: /^RO[0-9]{2,10}$/ },
  SE: { name: "VAT number", shape: /^SE[0-9]{12}$/ },
  SI: { name: "VAT number", shape: /^SI[0-9]{8}$/ },
  SK: { name: "VAT number", shape: /^SK[0-9]{10}$/ },
  GB: { name: "VAT number", shape: /^(GB|XI)([0-9]{9}|[0-9]{12}|GD[0-9]{3}|HA[0-9]{3})$/ },
  CH: { name: "UID (VAT)", shape: /^CHE[0-9]{9}(MWST|TVA|IVA)?$/ },
  LI: { name: "VAT number", shape: /^(CHE[0-9]{9}(MWST|TVA|IVA)?|[0-9]{5})$/ },
  NO: { name: "Organisation number (MVA)", shape: /^(NO)?[0-9]{9}(MVA)?$/ },
};

/** The longest id a country not listed takes, in characters. */
export const TAX_ID_FREE_MAX = 40;

/**
 * The tax id as kept (as typed, trimmed), or undefined when it isn't one: a listed country's not in its shape, or
 * another's empty, longer than TAX_ID_FREE_MAX, or not one line of printable characters.
 */
export function taxIdOf(id: unknown, country: string): string | undefined {
  if (typeof id !== "string") return undefined;
  const kept = id.trim();
  if (!kept || [...kept].length > TAX_ID_FREE_MAX || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(kept)) return undefined;
  const listed = TAX_IDS[country.toUpperCase()];
  if (!listed) return kept;
  return listed.shape.test(kept.toUpperCase().replace(/[\s.\-/\u00a0\u202f]/g, "")) ? kept : undefined;
}
