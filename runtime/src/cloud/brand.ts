/**
 * The brand kit (docs/api.md, "The account"): one per account, how every mail its tafs send looks and
 * is signed. Each field is data, never markup: plain text with a length cap, `#rrggbb` colours, https links on the
 * account's own domain or a store page, and a logo re-encoded here. A kit takes effect only once the owner signs it
 * with the approval key (the handler's `brandRoute`), and the signature covers `kit_sha256`: the SHA-256 of the kit's
 * JCS form (RFC 8785), which every app recomputes from what it drew before it asks for the signature.
 */
import { createHash } from "node:crypto";
import { domainToUnicode } from "node:url";

/** The kit's limits, sent to the apps as data so each checks before it uploads or saves. */
export const BRAND = {
  name_chars: 40,
  signature_chars: 120,
  line_chars: 200,
  links_max: 4,
  label_chars: 30,
  logo: { types: ["image/png", "image/jpeg"], max_bytes: 1024 * 1024, max_px: 512, source_max_px: 4096, drawn_max_bytes: 300 * 1024 },
} as const;

/** Store pages a kit may link to on any account: an app's listing, by host and path. */
export const STORE_PAGES: ReadonlyArray<{ host: string; path: RegExp }> = [
  { host: "play.google.com", path: /^\/store\/apps\/details$/ },
  { host: "apps.apple.com", path: /^\/[a-z]{2}(-[a-z]{2})?\/app\// },
];

/** The smaller sizes a logo drawn too heavy at BRAND.logo.max_px is drawn again at, in turn, before it's refused. */
export const LOGO_DRAWN_STEPS_PX = [384, 256] as const;

export interface KitLink { label: string; url: string }

/** Shape 2's link slots, in the order mail draws them and the signature prompt names their hosts. */
export const URL_SLOTS = ["website", "privacy", "terms", "support"] as const;
/** The slots a store page may fill: an app's own listing is a website, never a policy or a support page. */
const STORE_SLOTS: readonly string[] = ["website", "other"];

/**
 * Shape 2's links: named slots, each optional and absent when empty. `support_email` is an address on the domain of one of
 * the account's email doors, drawn as text and a `mailto:`; `other` is the one link the owner names.
 */
export interface KitSlots {
  website?: string;
  privacy?: string;
  terms?: string;
  support?: string;
  support_email?: string;
  other?: KitLink;
}

/** A kit's links: shape 1's list (every kit signed before shape 2, and the builds that send it), or shape 2's slots. */
export type KitLinks = KitLink[] | KitSlots;

/** A kit's shape: 1 for a list of links, 2 for named slots. The server never turns one into the other. */
export function kitShape(f: Pick<KitFields, "links">): 1 | 2 {
  return Array.isArray(f.links) ? 1 : 2;
}

/** What the owner sets and signs. Every member is in the signed form (`kitForm`). */
export interface KitFields {
  name: string;
  signature: string;
  company: { legal_name: string; registry: string; address: string; vat: string };
  /** One short line per language the owner wrote it in, by language code. */
  footer: Record<string, string>;
  colours: { accent: string; ink: string };
  links: KitLinks;
  /** The re-encoded logo's SHA-256, or "" for none. */
  logo_sha256: string;
}

/** A signed kit, as kept. */
export interface Kit extends KitFields {
  version: number;
  kit_sha256: string;
  signed: { at: string; by: string };
}

/** Why a kit can't be kept: a code and its arguments, worded in each language by the handler. */
export type KitRefusal =
  | { code: "field_missing"; field: string }
  | { code: "too_long"; field: string; max: number }
  | { code: "hidden_characters"; field: string }
  | { code: "colour"; field: string }
  | { code: "contrast" }
  | { code: "too_many_links"; max: number }
  | { code: "link"; url: string }
  | { code: "link_host"; host: string }
  | { code: "footer_language"; lang: string }
  | { code: "slot"; slot: string }
  | { code: "support_email" }
  | { code: "label_host" }
  | { code: "label_slot" };

/**
 * A character the owner can't see on the screen they sign from: C0 and C1 controls, line and paragraph separators,
 * the controls that reorder a span of text (direction embeddings, overrides and isolates), and invisible ones: a soft
 * hyphen, the combining grapheme joiner, the Hangul fillers, the Mongolian vowel separator, a zero-width space, a word
 * joiner, the Khmer invisible vowels (U+17B4, U+17B5), the Mongolian variation selectors (U+180B-U+180F), the braille
 * blank (U+2800), and the invisible operators, variation selectors, the BOM, the interlinear annotation marks, and the tag
 * characters (an invisible way to write words a model reads), and the single direction marks (U+200E, U+200F,
 * U+061C): the apps take every direction character out before they draw a line, so a field holding one would be drawn
 * as other text than it's signed as, and the apps never sign it. So is every other format character Unicode 15.1 names
 * (the Arabic number signs, the deprecated shaping controls U+206A to U+206F, the Egyptian, shorthand and musical
 * format controls). A field holding one is refused, so what is drawn, kept and signed is the same. The joiners some
 * scripts need (U+200C, U+200D) stay: they draw nothing and move nothing. The set is vectors/buying-profile.json's
 * `hidden`, code point for code point, which KIFF's purchase rule refuses too.
 */
export const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u115f-\u1160\u17b4-\u17b5\u180b-\u180f\u200b\u200e-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb\u{110bd}\u{110cd}\u{13430}-\u{1343f}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}]/u;

/** A colour as the kit keeps it: `#rrggbb`, lower case. */
const COLOUR = /^#[0-9a-f]{6}$/;

/** WCAG's relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG's contrast ratio between two colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** A link's host, in its ASCII (punycode) form and as people read it: the apps show both when they differ. */
export function hostsOf(url: string): { host_ascii: string; host: string } {
  const ascii = new URL(url).hostname;
  return { host_ascii: ascii, host: domainToUnicode(ascii) || ascii };
}

/**
 * Whether a kit may link to this URL: https, no credentials and no port, on one of the account's own hosts (its domain
 * or a subdomain, label by label) or a store page.
 */
export function linkAllowed(url: string, own: readonly string[], store = true): KitRefusal | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { code: "link", url };
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || url.length > 2000) return { code: "link", url };
  const host = u.hostname;
  if (own.some((h) => host === h || host.endsWith(`.${h}`))) return undefined;
  if (store && STORE_PAGES.some((s) => s.host === host && s.path.test(u.pathname))) return undefined;
  return { code: "link_host", host };
}

/** An address as the kit keeps it: one local part and a domain, the domain lower case; undefined when it isn't one. */
function emailOf(v: string): { address: string; domain: string } | undefined {
  // The local part as mail will link it (mail.ts's mailto): letters, digits and . _ + - only, so a kit is never signed with a
  // support address mail would then draw as text.
  const m = /^([A-Za-z0-9._+-]{1,64})@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/i.exec(v);
  return m ? { address: `${m[1]}@${m[2]!.toLowerCase()}`, domain: m[2]!.toLowerCase() } : undefined;
}

/**
 * A label that reads as a web address, an address or a host: "kiff.dev" over a link to another site. It's read after NFKC
 * (`labelReadsAsHost`), and any of the dots a host can be drawn with counts as a dot: the full stop, the ideographic and
 * halfwidth ideographic full stops, the one dot leader, the small and the fullwidth full stops.
 */
const DOT = "[.\u3002\uff61\u2024\ufe52\uff0e]";
const LABEL_HOST = new RegExp(`:\\/\\/|@|\uff20|www${DOT}|(?:^|\\s)[\\p{L}\\p{N}-]+(?:${DOT}[\\p{L}\\p{N}-]+)*${DOT}[\\p{L}]{2,}(?:\\/|\\s|$)`, "iu");

/** Whether a label reads as a host or an address, as people see it: NFKC first, so a look-alike dot or letter is read as itself. */
export function labelReadsAsHost(label: string): boolean {
  return LABEL_HOST.test(label) || LABEL_HOST.test(label.normalize("NFKC"));
}

/** Shape 2's slots from a request, checked: `slotNames` are every slot's name in every language, which `other` may not take. */
function slotsOf(raw: Record<string, unknown>, own: readonly string[], slotNames: readonly string[]): { slots: KitSlots } | { refused: KitRefusal } {
  const slots: KitSlots = {};
  for (const slot of URL_SLOTS) {
    const url = str(raw[slot]);
    if (!url) continue;
    if (HIDDEN.test(url)) return { refused: { code: "hidden_characters", field: `links.${slot}` } };
    if (linkAllowed(url, own, STORE_SLOTS.includes(slot))) return { refused: { code: "slot", slot } };
    slots[slot] = url;
  }
  const email = str(raw.support_email);
  if (email) {
    if (HIDDEN.test(email)) return { refused: { code: "hidden_characters", field: "links.support_email" } };
    const e = emailOf(email);
    // Only an address on the domain of one of the account's email doors: never another domain, typed in.
    if (!e || !own.includes(e.domain)) return { refused: { code: "support_email" } };
    slots.support_email = e.address;
  }
  const o = (typeof raw.other === "object" && raw.other !== null ? raw.other : {}) as Record<string, unknown>;
  const label = str(o.label), url = str(o.url);
  if (label || url) {
    if (!label) return { refused: { code: "field_missing", field: "links.other.label" } };
    if (!url) return { refused: { code: "field_missing", field: "links.other.url" } };
    if (HIDDEN.test(label)) return { refused: { code: "hidden_characters", field: "links.other.label" } };
    if ([...label].length > BRAND.label_chars) return { refused: { code: "too_long", field: "links.other.label", max: BRAND.label_chars } };
    if (labelReadsAsHost(label)) return { refused: { code: "label_host" } };
    const folded = label.normalize("NFKC").toLocaleLowerCase();
    if (slotNames.some((n) => n.normalize("NFKC").toLocaleLowerCase() === folded)) return { refused: { code: "label_slot" } };
    if (HIDDEN.test(url)) return { refused: { code: "hidden_characters", field: "links.other.url" } };
    if (linkAllowed(url, own, true)) return { refused: { code: "slot", slot: "other" } };
    slots.other = { label, url };
  }
  return { slots };
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * A kit's fields from a request, checked, or why not. `own`: the account's own hosts (the owner's mail domain, as the
 * reply check's), which a link may name; none on a shared mail host. `langs`: the language codes a footer may be in.
 * `links` as a list is shape 1, kept as shape 1 (the builds that send it drew a list); as an object it's shape 2's slots,
 * whose `other` may not take any slot's name (`slotNames`, every language's).
 */
export function kitFieldsOf(body: Record<string, unknown>, own: readonly string[], langs: readonly string[], slotNames: readonly string[] = []): { fields: KitFields } | { refused: KitRefusal } {
  const company = (typeof body.company === "object" && body.company !== null ? body.company : {}) as Record<string, unknown>;
  const colours = (typeof body.colours === "object" && body.colours !== null ? body.colours : {}) as Record<string, unknown>;
  const footerIn = (typeof body.footer === "object" && body.footer !== null && !Array.isArray(body.footer) ? body.footer : {}) as Record<string, unknown>;
  const fields: KitFields = {
    name: str(body.name),
    signature: str(body.signature),
    company: { legal_name: str(company.legal_name), registry: str(company.registry), address: str(company.address), vat: str(company.vat) },
    footer: Object.fromEntries(Object.entries(footerIn).map(([k, v]) => [k, str(v)]).filter(([, v]) => v !== "")),
    colours: { accent: str(colours.accent).toLowerCase(), ink: str(colours.ink).toLowerCase() },
    links: Array.isArray(body.links) ? body.links.map((l) => ({ label: str((l as Record<string, unknown>)?.label), url: str((l as Record<string, unknown>)?.url) }))
      : typeof body.links === "object" && body.links !== null ? {} : [],
    logo_sha256: str(body.logo_sha256).toLowerCase(),
  };
  // A sender name can't carry an address or break the From line.
  fields.name = fields.name.replace(/[<>"@]/g, "").trim();
  const texts: Array<[string, string, number]> = [
    ["name", fields.name, BRAND.name_chars], ["signature", fields.signature, BRAND.signature_chars],
    ["company.legal_name", fields.company.legal_name, BRAND.line_chars], ["company.registry", fields.company.registry, BRAND.line_chars],
    ["company.address", fields.company.address, BRAND.line_chars], ["company.vat", fields.company.vat, BRAND.line_chars],
    ...Object.entries(fields.footer).map(([lang, v]) => [`footer.${lang}`, v, BRAND.line_chars] as [string, string, number]),
    ...(Array.isArray(fields.links) ? fields.links.map((l, i) => [`links.${i}.label`, l.label, BRAND.label_chars] as [string, string, number]) : []),
  ];
  if (!fields.name) return { refused: { code: "field_missing", field: "name" } };
  for (const [field, v, max] of texts) {
    if (HIDDEN.test(v)) return { refused: { code: "hidden_characters", field } };
    if ([...v].length > max) return { refused: { code: "too_long", field, max } };
  }
  for (const lang of Object.keys(fields.footer)) if (!langs.includes(lang)) return { refused: { code: "footer_language", lang } };
  for (const field of ["accent", "ink"] as const) if (!COLOUR.test(fields.colours[field])) return { refused: { code: "colour", field: `colours.${field}` } };
  if (contrast(fields.colours.accent, fields.colours.ink) < 4.5) return { refused: { code: "contrast" } };
  if (Array.isArray(fields.links)) {
    if (fields.links.length > BRAND.links_max) return { refused: { code: "too_many_links", max: BRAND.links_max } };
    for (const [i, l] of fields.links.entries()) {
      if (!l.label) return { refused: { code: "field_missing", field: `links.${i}.label` } };
      if (HIDDEN.test(l.url)) return { refused: { code: "hidden_characters", field: `links.${i}.url` } };
      const bad = linkAllowed(l.url, own);
      if (bad) return { refused: bad };
    }
  } else {
    const out = slotsOf(body.links as Record<string, unknown>, own, slotNames);
    if ("refused" in out) return out;
    fields.links = out.slots;
  }
  if (fields.logo_sha256 && !/^[0-9a-f]{64}$/.test(fields.logo_sha256)) return { refused: { code: "field_missing", field: "logo_sha256" } };
  return { fields };
}

/**
 * JCS (RFC 8785) of a value made of objects, arrays and strings only, as a kit is: object members sorted by their
 * UTF-16 code units, no whitespace, strings as ECMAScript's JSON.stringify writes them (which RFC 8785 adopts).
 */
export function jcs(v: unknown): string {
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(jcs).join(",")}]`;
  if (typeof v === "object" && v !== null) {
    const keys = Object.keys(v).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${jcs((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  throw new Error("a kit holds only objects, arrays and strings");
}

/** A copy of a kit's links in its own shape: shape 2's present slots only. */
function linksForm(links: KitLinks): KitLinks {
  if (Array.isArray(links)) return links.map((l) => ({ label: l.label, url: l.url }));
  const out: KitSlots = {};
  for (const slot of URL_SLOTS) if (links[slot]) out[slot] = links[slot];
  if (links.support_email) out.support_email = links.support_email;
  if (links.other) out.other = { label: links.other.label, url: links.other.url };
  return out;
}

/** The signed form: exactly the kit's fields, nothing the server adds. */
export function kitForm(f: KitFields): KitFields {
  return { name: f.name, signature: f.signature, company: { ...f.company }, footer: { ...f.footer }, colours: { ...f.colours },
    links: linksForm(f.links), logo_sha256: f.logo_sha256 };
}

/**
 * A kit's links as mail draws them, in order: `label` is shape 1's own, or a shape 2 slot's id (the mail words it in its
 * language), `href` what it opens (https, or `mailto:` for the support email alone), `text` what it shows when not a label.
 */
export function kitLinksDrawn(links: KitLinks): Array<{ slot?: string; label?: string; href: string; text?: string }> {
  if (Array.isArray(links)) return links.map((l) => ({ label: l.label, href: l.url }));
  const out: Array<{ slot?: string; label?: string; href: string; text?: string }> = [];
  for (const slot of URL_SLOTS) if (links[slot]) out.push({ slot, href: links[slot]! });
  if (links.support_email) out.push({ slot: "support_email", href: `mailto:${links.support_email}`, text: links.support_email });
  if (links.other) out.push({ label: links.other.label, href: links.other.url });
  return out;
}

/** What the owner signs: the SHA-256 (hex) of the kit's JCS form. */
export function kitSHA256(f: KitFields): string {
  return createHash("sha256").update(jcs(kitForm(f)), "utf8").digest("hex");
}

/**
 * The kit's hosts the signature prompt names, ASCII, once each, in the links' order: shape 2's slots in order, the support
 * email's domain in its place.
 */
export function kitHosts(f: Pick<KitFields, "links">): string[] {
  if (Array.isArray(f.links)) return [...new Set(f.links.map((l) => hostsOf(l.url).host_ascii))];
  const hosts: string[] = [];
  for (const slot of URL_SLOTS) if (f.links[slot]) hosts.push(hostsOf(f.links[slot]!).host_ascii);
  if (f.links.support_email) hosts.push(new URL(`https://${f.links.support_email.split("@")[1]!}`).hostname);
  if (f.links.other) hosts.push(hostsOf(f.links.other.url).host_ascii);
  return [...new Set(hosts)];
}

/** A JPEG's width and height from its frame header, or undefined. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | undefined {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return undefined;
    const marker = b[i + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    // A start-of-frame marker (not DHT C4, JPG C8 or DAC CC) carries the height and width.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: (b[i + 5]! << 8) | b[i + 6]!, w: (b[i + 7]! << 8) | b[i + 8]! };
    }
    i += 2 + len;
  }
  return undefined;
}

/** A PNG's width and height from its header, or undefined. */
export function pngSize(b: Uint8Array): { w: number; h: number } | undefined {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v) || String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!) !== "IHDR") return undefined;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: view.getUint32(16), h: view.getUint32(20) };
}

/** An uploaded logo's type by its bytes, never by what the request says it is. */
export function logoType(b: Uint8Array): "image/png" | "image/jpeg" | undefined {
  if (pngSize(b)) return "image/png";
  if (jpegSize(b)) return "image/jpeg";
  return undefined;
}

/** The size a logo is drawn at: its own, fitted inside max_px a side. */
export function fitted(size: { w: number; h: number }, max: number = BRAND.logo.max_px): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(size.w, size.h));
  return { w: Math.max(1, Math.round(size.w * scale)), h: Math.max(1, Math.round(size.h * scale)) };
}

/** The store's keys for an account's kit. */
export const brandKeys = {
  kit: (tenant: string) => `${tenant}#brand#kit`,
  version: (tenant: string, n: number) => `${tenant}#brand#v#${n}`,
  logo: (tenant: string, sha: string) => `${tenant}#brand#logo#${sha}`,
};

/** How long a kit and its logos are kept: as long as the account, so far longer than any read. */
export const KEPT_MS = 20 * 365 * 24 * 3600_000;
