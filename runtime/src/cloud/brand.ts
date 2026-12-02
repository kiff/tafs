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

/** What the owner sets and signs. Every member is in the signed form (`kitForm`). */
export interface KitFields {
  name: string;
  signature: string;
  company: { legal_name: string; registry: string; address: string; vat: string };
  /** One short line per language the owner wrote it in, by language code. */
  footer: Record<string, string>;
  colours: { accent: string; ink: string };
  links: KitLink[];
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
  | { code: "footer_language"; lang: string };

/**
 * A character the owner can't see on the screen they sign from: C0 and C1 controls, line and paragraph separators,
 * the controls that reorder a span of text (direction embeddings, overrides and isolates), and invisible ones: a soft
 * hyphen, the combining grapheme joiner, the Hangul fillers, the Mongolian vowel separator, a zero-width space, a word
 * joiner and the invisible operators, variation selectors, the BOM, the interlinear annotation marks, and the tag
 * characters (an invisible way to write words a model reads), and the single direction marks (U+200E, U+200F,
 * U+061C): the apps take every direction character out before they draw a line, so a field holding one would be drawn
 * as other text than it's signed as, and the apps never sign it. A field holding one is refused, so what is drawn, kept
 * and signed is the same. The joiners some scripts need (U+200C, U+200D) stay: they draw nothing and move nothing.
 */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e007f}]/u;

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
export function linkAllowed(url: string, own: readonly string[]): KitRefusal | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { code: "link", url };
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || url.length > 2000) return { code: "link", url };
  const host = u.hostname;
  if (own.some((h) => host === h || host.endsWith(`.${h}`))) return undefined;
  if (STORE_PAGES.some((s) => s.host === host && s.path.test(u.pathname))) return undefined;
  return { code: "link_host", host };
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * A kit's fields from a request, checked, or why not. `own`: the account's own hosts (the owner's mail domain, as the
 * reply check's), which a link may name; none on a shared mail host. `langs`: the language codes a footer may be in.
 */
export function kitFieldsOf(body: Record<string, unknown>, own: readonly string[], langs: readonly string[]): { fields: KitFields } | { refused: KitRefusal } {
  const company = (typeof body.company === "object" && body.company !== null ? body.company : {}) as Record<string, unknown>;
  const colours = (typeof body.colours === "object" && body.colours !== null ? body.colours : {}) as Record<string, unknown>;
  const footerIn = (typeof body.footer === "object" && body.footer !== null && !Array.isArray(body.footer) ? body.footer : {}) as Record<string, unknown>;
  const fields: KitFields = {
    name: str(body.name),
    signature: str(body.signature),
    company: { legal_name: str(company.legal_name), registry: str(company.registry), address: str(company.address), vat: str(company.vat) },
    footer: Object.fromEntries(Object.entries(footerIn).map(([k, v]) => [k, str(v)]).filter(([, v]) => v !== "")),
    colours: { accent: str(colours.accent).toLowerCase(), ink: str(colours.ink).toLowerCase() },
    links: Array.isArray(body.links) ? body.links.map((l) => ({ label: str((l as Record<string, unknown>)?.label), url: str((l as Record<string, unknown>)?.url) })) : [],
    logo_sha256: str(body.logo_sha256).toLowerCase(),
  };
  // A sender name can't carry an address or break the From line.
  fields.name = fields.name.replace(/[<>"@]/g, "").trim();
  const texts: Array<[string, string, number]> = [
    ["name", fields.name, BRAND.name_chars], ["signature", fields.signature, BRAND.signature_chars],
    ["company.legal_name", fields.company.legal_name, BRAND.line_chars], ["company.registry", fields.company.registry, BRAND.line_chars],
    ["company.address", fields.company.address, BRAND.line_chars], ["company.vat", fields.company.vat, BRAND.line_chars],
    ...Object.entries(fields.footer).map(([lang, v]) => [`footer.${lang}`, v, BRAND.line_chars] as [string, string, number]),
    ...fields.links.map((l, i) => [`links.${i}.label`, l.label, BRAND.label_chars] as [string, string, number]),
  ];
  if (!fields.name) return { refused: { code: "field_missing", field: "name" } };
  for (const [field, v, max] of texts) {
    if (HIDDEN.test(v)) return { refused: { code: "hidden_characters", field } };
    if ([...v].length > max) return { refused: { code: "too_long", field, max } };
  }
  for (const lang of Object.keys(fields.footer)) if (!langs.includes(lang)) return { refused: { code: "footer_language", lang } };
  for (const field of ["accent", "ink"] as const) if (!COLOUR.test(fields.colours[field])) return { refused: { code: "colour", field: `colours.${field}` } };
  if (contrast(fields.colours.accent, fields.colours.ink) < 4.5) return { refused: { code: "contrast" } };
  if (fields.links.length > BRAND.links_max) return { refused: { code: "too_many_links", max: BRAND.links_max } };
  for (const [i, l] of fields.links.entries()) {
    if (!l.label) return { refused: { code: "field_missing", field: `links.${i}.label` } };
    if (HIDDEN.test(l.url)) return { refused: { code: "hidden_characters", field: `links.${i}.url` } };
    const bad = linkAllowed(l.url, own);
    if (bad) return { refused: bad };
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

/** The signed form: exactly the kit's fields, nothing the server adds. */
export function kitForm(f: KitFields): KitFields {
  return { name: f.name, signature: f.signature, company: { ...f.company }, footer: { ...f.footer }, colours: { ...f.colours },
    links: f.links.map((l) => ({ label: l.label, url: l.url })), logo_sha256: f.logo_sha256 };
}

/** What the owner signs: the SHA-256 (hex) of the kit's JCS form. */
export function kitSHA256(f: KitFields): string {
  return createHash("sha256").update(jcs(kitForm(f)), "utf8").digest("hex");
}

/** The kit's hosts the signature prompt names, ASCII, once each, in the links' order. */
export function kitHosts(f: Pick<KitFields, "links">): string[] {
  return [...new Set(f.links.map((l) => hostsOf(l.url).host_ascii))];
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
