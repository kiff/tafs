/**
 * The account's buying profile (docs/buying.md): who a taf's orders are in the name of, the email shops write to, where
 * orders are delivered, what invoices say, and where the shop's documents for each order go. One for the account, set in
 * Settings → Buying and asked once by Coach before the first taf that buys.
 *
 * The profile gives no taf anything. It's what Coach drafts a buying taf's Card from, and the Card the owner signs is
 * what holds: KIFF refuses a purchase delivered anywhere but the Card's `deliver_to`, and only the Card's grants decide
 * where a document may be filed. A change here is a new draft of each buying taf's Card, signed again; a taf can never
 * change it.
 *
 * It's personal data kept for the account's purchases: only who manages billing reads or changes it, it's kept under the
 * account's prefix (erased with the account), and nothing of it is logged.
 *
 * Also here, the lines tafs cloud builds after a purchase (§4.7 steps 2–5), never the model: what was sent to the shop,
 * where its document was filed, and the Record's closing line, with KIFF's amount written from minor units.
 */
import { TAX_ID_FREE_MAX, TAX_IDS, taxIdOf, taxIdShaped } from "./taxids.js";
import { HIDDEN } from "./brand.js";
import { addressOf, type CardAddress, isCheckoutPay } from "./rules.js";
import type { VendorPlace } from "./places.js";
import type { CoachStore } from "./coach.js";

/** Where the shop's documents for each order go: each is a grant on the buying taf's Card, except the taf's own Files. */
export type DocumentsPlace =
  | { kind: "files" }
  | { kind: "drive"; connection: string; folder: string }
  | { kind: "accounting"; connection: string }
  | { kind: "taf"; taf: string };

export const DOCUMENTS_KINDS = ["files", "drive", "accounting", "taf"] as const;

export interface BuyingProfile {
  /** Who orders are in the name of, and where the shop writes: the person, or on a company account, the company. */
  buyer: { name: string; email: string; phone?: string };
  /** Where orders may be delivered, 1 to DELIVER_TO_MAX: each becomes a Card's `deliver_to`. */
  deliver_to: CardAddress[];
  /** What invoices say. A company account's carries its VAT number; a personal account's is optional. */
  invoice?: { name: string; address: CardAddress; vat_number?: string };
  documents_to: DocumentsPlace;
}

export const DELIVER_TO_MAX = 5;
const NAME_MAX = 200;
const EMAIL_MAX = 254;

/** Why a profile is refused: a code every app words, and the field. */
export type BuyingCode =
  | "not_a_profile" | "buyer_name" | "buyer_email" | "buyer_phone" | "deliver_to" | "invoice" | "invoice_needed"
  | "vat_number" | "documents_to" | "documents_files_only" | "documents_taf";

export class BuyingRefusal extends Error {
  constructor(readonly code: BuyingCode, message: string) { super(message); }
}

/** One plain line: no control or invisible character (brand.ts's HIDDEN), as an address's fields are. */
const line = (x: unknown, max: number) => typeof x === "string" && x.trim() !== "" && [...x].length <= max && !HIDDEN.test(x);

/** One address, the same mailbox shape any mail system takes: one @, a dot in the domain, no spaces. */
export function isEmail(x: unknown): x is string {
  return typeof x === "string" && x.length <= EMAIL_MAX && !HIDDEN.test(x) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
}

/** A phone number as shops and carriers take it: `+`, then 8 to 15 digits (E.164). */
export function isPhone(x: unknown): x is string {
  return typeof x === "string" && /^\+[1-9][0-9]{7,14}$/.test(x);
}

/**
 * The profile a change asks for, checked whole: anything that isn't it is refused, never dropped, so what the person
 * saw is what's kept. `company`: the account is a company's, so its invoices carry the VAT number, and its documents
 * never go to Files alone (Files keeps them 30 days; invoices are kept for years by law). `tafs`: the account's live
 * tafs, for a taf named as the place.
 */
export function profileOf(body: unknown, company: boolean, tafs: ReadonlySet<string>): BuyingProfile {
  const refuse = (code: BuyingCode, what: string): never => { throw new BuyingRefusal(code, `the buying profile: ${what}`); };
  if (!body || typeof body !== "object" || Array.isArray(body)) refuse("not_a_profile", "send {buyer, deliver_to, invoice?, documents_to}");
  const b = body as Record<string, unknown>;
  const extra = Object.keys(b).find((k) => !["buyer", "deliver_to", "invoice", "documents_to"].includes(k));
  if (extra) refuse("not_a_profile", `${extra} isn't part of it`);

  const buyer = b.buyer as Record<string, unknown> | undefined;
  if (!buyer || typeof buyer !== "object" || Array.isArray(buyer) || Object.keys(buyer).some((k) => !["name", "email", "phone"].includes(k))) {
    refuse("not_a_profile", "buyer is {name, email, phone?}");
  }
  if (!line(buyer!.name, NAME_MAX)) refuse("buyer_name", `the buyer's name is one line of 1 to ${NAME_MAX} characters`);
  if (!isEmail(buyer!.email)) refuse("buyer_email", "the email shops write to is one address");
  if (buyer!.phone !== undefined && !isPhone(buyer!.phone)) refuse("buyer_phone", "a phone number starts with + and the country code");

  const to = b.deliver_to;
  if (!Array.isArray(to) || to.length === 0 || to.length > DELIVER_TO_MAX) refuse("deliver_to", `1 to ${DELIVER_TO_MAX} delivery addresses`);
  const addresses = (to as unknown[]).map((a) => addressOf(a) ?? refuse("deliver_to", "each address is line1, postal_code, city and a two-letter country, and name, line2 and region if given"));
  const seen = new Set(addresses.map((a) => JSON.stringify(Object.entries(a).sort())));
  if (seen.size !== addresses.length) refuse("deliver_to", "each address once");

  let invoice: BuyingProfile["invoice"];
  if (b.invoice !== undefined) {
    const i = b.invoice as Record<string, unknown>;
    if (!i || typeof i !== "object" || Array.isArray(i) || Object.keys(i).some((k) => !["name", "address", "vat_number"].includes(k))) {
      refuse("invoice", "invoice is {name, address, vat_number?}");
    }
    if (!line(i.name, NAME_MAX)) refuse("invoice", `the name on invoices is one line of 1 to ${NAME_MAX} characters`);
    const address = addressOf(i.address) ?? refuse("invoice", "the invoice address is line1, postal_code, city and a two-letter country");
    const vat = i.vat_number === undefined ? undefined : taxIdOf(i.vat_number, address.country);
    if (i.vat_number !== undefined && !vat) {
      const name = taxIdShaped(address.country);
      refuse("vat_number", name ? `the tax id doesn't match the ${address.country.toUpperCase()} ${name} shape on an invoice` : `the tax id is one line of 1 to ${TAX_ID_FREE_MAX} characters, as on the company's own invoices`);
    }
    invoice = { name: i.name as string, address, ...(vat ? { vat_number: vat } : {}) };
  }
  if (company && !invoice) refuse("invoice_needed", "a company's orders need what its invoices say: its legal name, its address, and its tax ID where its country gives one");
  // A country with no business tax id to ask for (contracts/tax-ids.json, `name: null`) asks a company for none.
  if (company && !invoice!.vat_number && TAX_IDS[invoice!.address.country.toUpperCase()]?.name !== null) {
    refuse("vat_number", "a company's invoices carry the tax ID its country gives it");
  }

  const d = b.documents_to as Record<string, unknown> | undefined;
  const kind = d && typeof d === "object" && !Array.isArray(d) ? d.kind : undefined;
  const fields: Record<string, string[]> = { files: [], drive: ["connection", "folder"], accounting: ["connection"], taf: ["taf"] };
  if (typeof kind !== "string" || !Object.hasOwn(fields, kind)) refuse("documents_to", `documents_to is one of ${DOCUMENTS_KINDS.join(", ")}`);
  const want = fields[kind as string]!;
  if (Object.keys(d!).some((k) => k !== "kind" && !want.includes(k)) || !want.every((k) => line(d![k], NAME_MAX))) {
    refuse("documents_to", `${kind as string} takes ${want.length ? want.join(" and ") : "nothing more"}`);
  }
  if (kind === "files" && company) refuse("documents_files_only", "a company's documents go where it keeps its accounts: a drive folder, an accounting app or another taf, never Files alone");
  if (kind === "taf" && !tafs.has(d!.taf as string)) refuse("documents_taf", "the taf that files them is one of the account's tafs");
  const documents = { kind, ...Object.fromEntries(want.map((k) => [k, d![k] as string])) } as DocumentsPlace;

  return {
    buyer: { name: buyer!.name as string, email: buyer!.email as string, ...(buyer!.phone !== undefined ? { phone: buyer!.phone as string } : {}) },
    deliver_to: addresses,
    ...(invoice ? { invoice } : {}),
    documents_to: documents,
  };
}

/** The profile as kept, with the version each change is drafted on. */
export interface KeptProfile { profile?: BuyingProfile; version: number; by?: string; at?: string }

/** Kept until changed, or the account is deleted (its prefix). */
const KEPT_MS = 100 * 365 * 24 * 3600_000;
export const buyingKey = (tenant: string) => `${tenant}#buying`;

export async function readProfile(store: CoachStore, tenant: string): Promise<KeptProfile> {
  const kept = await store.get(buyingKey(tenant)) as Partial<KeptProfile> | undefined;
  return {
    version: typeof kept?.version === "number" ? kept.version : 0,
    ...(kept?.profile ? { profile: kept.profile } : {}),
    ...(typeof kept?.by === "string" ? { by: kept.by } : {}),
    ...(typeof kept?.at === "string" ? { at: kept.at } : {}),
  };
}

/**
 * Keeps a change drafted on `version`, in one conditional write on that version: undefined, and nothing changed, when
 * the profile changed since, so the person reads it again. A write that fails changes nothing either, so the next
 * change on the same version goes through.
 */
export async function keepProfile(store: CoachStore, tenant: string, version: number, profile: BuyingProfile, by: string, now: Date): Promise<KeptProfile | undefined> {
  const kept: KeptProfile = { profile, version: version + 1, by, at: now.toISOString() };
  return (await store.putAt(buyingKey(tenant), kept, new Date(now.getTime() + KEPT_MS), version)) ? kept : undefined;
}

// What was sent, filed and closed (§4.7 steps 2–5): built by tafs cloud from what happened, never from the model's words.

/** What a shop may be sent of the profile, in the order every line lists them. */
export const SENT_FIELDS = ["name", "email", "phone", "delivery_address", "invoice_details"] as const;
export type SentField = (typeof SENT_FIELDS)[number];

const SENT_WORDS: Record<SentField, string> = {
  name: "name", email: "email", phone: "phone", delivery_address: "delivery address", invoice_details: "invoice details",
};

/** "Sent to {shop}: name, email, delivery address." Which fields went, never their values; each once, in one order. */
export function sentLine(shop: string, fields: readonly string[]): string | undefined {
  const went = SENT_FIELDS.filter((f) => fields.includes(f));
  return went.length ? `Sent to ${shop}: ${went.map((f) => SENT_WORDS[f]).join(", ")}.` : undefined;
}

/**
 * ISO 4217 list one's currencies by their minor digits: none, two, three and four (vectors/currency-digits.json's
 * `digits`, code for code). A code ISO lists with no digits (metals, the SDR, testing codes), or one not on the list, has
 * none of these, so no amount is written in it at a guessed exponent.
 */
const EXPONENT_2 = new Set([
  "AED", "AFN", "ALL", "AMD", "AOA", "ARS", "AUD", "AWG", "AZN", "BAM", "BBD", "BDT", "BMD", "BND", "BOB", "BOV",
  "BRL", "BSD", "BTN", "BWP", "BYN", "BZD", "CAD", "CDF", "CHE", "CHF", "CHW", "CNY", "COP", "COU", "CRC", "CUP",
  "CVE", "CZK", "DKK", "DOP", "DZD", "EGP", "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD",
  "GTQ", "GYD", "HKD", "HNL", "HTG", "HUF", "IDR", "ILS", "INR", "IRR", "JMD", "KES", "KGS", "KHR", "KPW", "KYD",
  "KZT", "LAK", "LBP", "LKR", "LRD", "LSL", "MAD", "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRU", "MUR", "MVR",
  "MWK", "MXN", "MXV", "MYR", "MZN", "NAD", "NGN", "NIO", "NOK", "NPR", "NZD", "PAB", "PEN", "PGK", "PHP", "PKR",
  "PLN", "QAR", "RON", "RSD", "RUB", "SAR", "SBD", "SCR", "SDG", "SEK", "SGD", "SHP", "SLE", "SOS", "SRD", "SSP",
  "STN", "SVC", "SYP", "SZL", "THB", "TJS", "TMT", "TOP", "TRY", "TTD", "TWD", "TZS", "UAH", "USD", "USN", "UYU",
  "UZS", "VED", "VES", "WST", "XAD", "XCD", "XCG", "YER", "ZAR", "ZMW", "ZWG",
]);
const EXPONENT_0 = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF"]);
const EXPONENT_3 = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
const EXPONENT_4 = new Set(["CLF", "UYW"]);

/** A currency's minor digits, in either case (a payment company writes "eur"); null for a code with none or not on the list. */
export function exponentOf(currency: string): number | null {
  const c = currency.toUpperCase();
  return EXPONENT_2.has(c) ? 2 : EXPONENT_0.has(c) ? 0 : EXPONENT_3.has(c) ? 3 : EXPONENT_4.has(c) ? 4 : null;
}

/**
 * KIFF's amount in minor units, written in its currency's exponent with the code after it: "12.50 EUR", "1500 JPY".
 * A currency with no digits on ISO's list is refused, as a malformed amount is, never written at a guessed exponent.
 */
export function moneyOf(minor: number, currency: string): string {
  const e = /^[A-Za-z]{3}$/.test(currency) ? exponentOf(currency) : null;
  if (!Number.isSafeInteger(minor) || minor < 0 || e === null) throw new RangeError("an amount is whole minor units in a currency with ISO 4217 digits");
  const s = String(minor).padStart(e + 1, "0");
  return `${e ? `${s.slice(0, -e)}.${s.slice(-e)}` : s} ${currency.toUpperCase()}`;
}

/** The shop's own document for the order: its invoice when it gives one, else the order confirmation (never "Receipt"). */
export type ShopDocument = "invoice" | "order_confirmation";

const DOCUMENT_WORDS: Record<ShopDocument, string> = { invoice: "Invoice", order_confirmation: "Order confirmation" };

export interface Closing {
  /** (a) the purchase card paid, as KIFF recorded it; (b) the person paid in their own browser. */
  mode: "a" | "b";
  what: string;
  shop: string;
  /**
   * (a): the purchase card's amount as KIFF recorded it, and whether it's captured. (b): the figure the shop's order email gave, if
   * any. Never the checkout's total or the model's words.
   */
  amount?: { minor: number; currency: string; captured?: boolean };
  /** The document filed and where, by its place's name; none when nothing was filed. */
  filed?: { document: ShopDocument; place: string };
  /** The return window's end, as found on the shop's terms (YYYY-MM-DD); none when none was found. */
  return_by?: string;
}

/**
 * The Record's closing line for a purchase (§4.7 step 5):
 * (a) "{what} from {shop}, {amount}[, not yet charged]. {Document} filed in {place}. Return window until {date}, under {shop}'s terms."
 * (b) "{what} from {shop}, {amount} per {shop}'s order email. …", the amount the shop's claim, worded as one, or none.
 * The date is drawn in the line's language ("17 Dec 2026" in English), never as stored.
 */
export function closeLine(c: Closing): string {
  let money = "";
  // An amount in a currency with no digits is left out, as an amount the shop's email didn't give is.
  if (c.amount && exponentOf(c.amount.currency) !== null) {
    const m = moneyOf(c.amount.minor, c.amount.currency);
    money = c.mode === "a" ? `, ${m}${c.amount.captured ? "" : ", not yet charged"}` : `, ${m} per ${c.shop}'s order email`;
  }
  const parts = [`${c.what} from ${c.shop}${money}.`];
  if (c.filed) parts.push(`${DOCUMENT_WORDS[c.filed.document]} filed in ${c.filed.place}.`);
  const until = c.return_by ? dateLine(c.return_by) : undefined;
  if (until) parts.push(`Return window until ${until}, under ${c.shop}'s terms.`);
  return parts.join(" ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A stored day (YYYY-MM-DD) as English draws it, "17 Dec 2026"; none for anything that isn't a real day. */
function dateLine(day: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return undefined;
  return `${d} ${MONTHS[mo - 1]} ${y}`;
}

/** A document the place didn't take is kept in the taf's Files, said every time with the 30 days. */
export function keptInFilesLine(place: string): string {
  return `Kept in Files for 30 days, because ${place} didn't take it. Choose where the shop's documents go.`;
}

/**
 * Why a buying taf's version may not go live (`receipt_place_unsigned`), or undefined. A taf buys when its Cards grant a
 * checkout pay. The shop's documents go only where its Cards let it file: the profile's place must be one of the
 * version's places, so the owner signed it with the version.
 * - Files: the taf's own, nothing to grant, never a company's alone.
 * - A drive folder or an accounting app: an action place of that connection whose action is granted on the taf's
 *   Cards, other than the pay. A Card's grant names an action, not a connection, so the action must also be one of
 *   that connection's own tools, as planque lists them for it (`connectionTools`): planque keeps a tool's plain name
 *   until another connection holds it, so a name alone can't say whose it is (`drive_upload_file` could end in a
 *   connection's four letters, and two connections can share them).
 * - Another taf: a taf place for that taf, which files under its own Card.
 * No profile kept names no place: a person's taf goes live, and the run keeps what it files in Files and says so; a
 * company's is refused (`files`), since its documents would go to Files alone.
 */
export function documentsPlaceUnsigned(profile: BuyingProfile | undefined, company: boolean, places: readonly VendorPlace[], cardActions: readonly string[], connectionTools: readonly string[] = []): DocumentsPlace["kind"] | undefined {
  const fold = (a: string) => a.trim().toLowerCase();
  if (!cardActions.some((a) => isCheckoutPay({ tool: a }))) return undefined;
  if (!profile) return company ? "files" : undefined;
  const d = profile.documents_to;
  if (d.kind === "files") return company ? "files" : undefined;
  if (d.kind === "taf") return places.some((p) => p.place === "taf" && p.taf === d.taf) ? undefined : "taf";
  const granted = new Set(cardActions.map(fold));
  const own = new Set(connectionTools.map(fold));
  const signed = places.some((p) => p.place === "action" && p.grant === d.connection && own.has(fold(p.action))
    && granted.has(fold(p.action)) && !isCheckoutPay({ tool: p.action }));
  return signed ? undefined : d.kind;
}
