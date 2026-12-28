// Account › Brand, read only, as the iPad's `TafsCloud.Brand` (ios/Tafs/KIFF/TafsCloud+Brand.swift) reads `GET /v1/brand`
// (docs/api.md): the account's last signed brand kit, in tafs cloud's words. A kit is drawn only when it's exactly the one
// signed: its `kit_sha256` rebuilds as SHA-256 of `signed_form`'s JCS form, what's drawn is exactly `signed_form`, each
// link's host is its signed URL's own, and no line holds a character `visible` would change. Anything else is unread,
// never drawn as "no kit" nor as the kit the mail uses. Changing and signing a kit are a phone's, with Face ID: never here.

import { keysOnce, sortedJSON } from "./coachstart.js";

/** The page slots of a kit with named links (shape 2), then every slot, in tafs cloud's order (`Brand.Slots.order`). */
export const PAGE_KEYS = Object.freeze(["website", "privacy", "terms", "support"]);
export const SLOT_ORDER = Object.freeze([...PAGE_KEYS, "support_email", "other"]);

const str = (v) => (typeof v === "string" ? v : undefined);
const int = (v) => (Number.isInteger(v) ? v : undefined);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : undefined);
const stringMap = (v) => Object.fromEntries(Object.entries(obj(v) ?? {}).filter(([, x]) => typeof x === "string"));

/** A line as the iPad draws a KIFF line (`KIFFMapping.visible`): no direction character, and any other control character,
 *  or a Unicode line or paragraph separator, a space. A kit whose line this changes is unread. */
export const visible = (text) =>
  text.replace(/[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/gu, "").replace(/[\p{Cc}\u2028\u2029]/gu, " ");

/** An `https` URL's host, lower case, as the iPad's `httpsHost`; none for another scheme, no host, a URL that doesn't
 *  parse, or one written with anything but ASCII, so the web never reads a host the iPad wouldn't. */
export function httpsHost(url) {
  if (typeof url !== "string" || !/^[\x21-\x7e]+$/.test(url) || !url.startsWith("https://")) return undefined;
  try { new URL(url); } catch { return undefined; }
  // The host as written: the authority after any user part, before any port. A bracketed (IPv6) host is never one here.
  const authority = url.slice("https://".length).split(/[/?#]/, 1)[0];
  const host = authority.slice(authority.lastIndexOf("@") + 1).replace(/:\d*$/, "");
  return host && !host.startsWith("[") ? host.toLowerCase() : undefined;
}

/** An email address's domain, lower case, ASCII only (`emailDomain`): what follows its one `@`; none for anything else. */
export function emailDomain(address) {
  const parts = typeof address === "string" ? address.split("@") : [];
  if (parts.length !== 2 || !parts[0] || !parts[1] || !/^[\x21-\x7e]+$/.test(parts[1])) return undefined;
  return parts[1].toLowerCase();
}

/** A JSON value with a string JCS refuses: a lone surrogate, which no JSON a phone signs can hold. */
function holdsLoneSurrogate(v) {
  if (typeof v === "string") return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v);
  if (Array.isArray(v)) return v.some(holdsLoneSurrogate);
  if (v && typeof v === "object") return Object.entries(v).some(([k, x]) => holdsLoneSurrogate(k) || holdsLoneSurrogate(x));
  return false;
}

/** SHA-256 of a value's JCS form (RFC 8785), lowercase hex, as `Brand.sha256`; none for a value JCS refuses. */
export async function sha256JCS(value) {
  if (holdsLoneSurrogate(value)) return undefined;
  const bytes = new TextEncoder().encode(sortedJSON(value));
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A kit as signed, or undefined when it's missing a part it needs or is in a form this app doesn't know (`Brand.kit`). */
function kitOf(v) {
  const c = obj(v?.company);
  const name = str(v?.name), signature = str(v?.signature), accent = str(v?.colours?.accent), ink = str(v?.colours?.ink);
  const company = c && { legalName: str(c.legal_name), registry: str(c.registry), address: str(c.address), vat: str(c.vat) };
  const signedForm = obj(v?.signed_form), sha = str(v?.kit_sha256);
  if ([name, signature, accent, ink, signedForm, sha].includes(undefined) || !company || Object.values(company).includes(undefined)) return undefined;
  const footer = {};
  if (v.footer !== undefined) {
    const f = obj(v.footer);
    if (!f) return undefined;
    for (const [lang, line] of Object.entries(f)) {
      if (typeof line !== "string") return undefined;
      footer[lang] = line;
    }
  }
  const shape = v.shape === undefined ? 1 : int(v.shape);
  if (shape !== 1 && shape !== 2) return undefined;
  const links = [];
  let slots;
  if (shape === 1) {
    if (v.links !== undefined && !Array.isArray(v.links)) return undefined;
    for (const l of v.links ?? []) {
      const label = str(l?.label), url = str(l?.url), hostASCII = str(l?.host_ascii);
      if ([label, url, hostASCII].includes(undefined)) return undefined;
      links.push({ label, url, hostASCII });
    }
  } else {
    const named = v.links === undefined ? {} : obj(v.links);
    if (!named || !Object.keys(named).every((k) => SLOT_ORDER.includes(k))) return undefined;
    slots = { pages: {} };
    for (const [key, slot] of Object.entries(named)) {
      const hostASCII = str(slot?.host_ascii);
      if (hostASCII === undefined) return undefined;
      if (key === "support_email") {
        const address = str(slot.address);
        if (address === undefined) return undefined;
        slots.supportEmail = { address, hostASCII };
      } else if (key === "other") {
        const label = str(slot.label), url = str(slot.url);
        if (label === undefined || url === undefined) return undefined;
        slots.other = { label, url, hostASCII };
      } else {
        const url = str(slot.url);
        if (url === undefined) return undefined;
        slots.pages[key] = { url, hostASCII };
      }
    }
  }
  let logo;
  if (v.logo !== undefined && v.logo !== null) {
    const s = str(v.logo?.sha256);
    if (s === undefined) return undefined;
    logo = { sha256: s, width: int(v.logo.width), height: int(v.logo.height) };
  }
  return { shape, version: int(v.version), name, signature, company, footer, accent, ink, links, slots, logo, signedForm,
    kitSHA256: sha, signedAt: str(v.signed?.at), signedWords: str(v.signed?.words) };
}

/** What the screen draws, as the form it would sign (`Kit.drawnForm`): every member, and nothing more. */
export function drawnForm(kit) {
  const s = kit.slots ?? { pages: {} };
  const named = {};
  for (const [key, page] of Object.entries(s.pages)) named[key] = page.url;
  if (s.supportEmail) named.support_email = s.supportEmail.address;
  if (s.other) named.other = { label: s.other.label, url: s.other.url };
  const c = kit.company;
  return {
    name: kit.name,
    signature: kit.signature,
    company: { legal_name: c.legalName, registry: c.registry, address: c.address, vat: c.vat },
    footer: { ...kit.footer },
    colours: { accent: kit.accent, ink: kit.ink },
    links: kit.shape === 2 ? named : kit.links.map((l) => ({ label: l.label, url: l.url })),
    logo_sha256: kit.logo?.sha256 ?? "",
  };
}

/** Every link's host is its signed URL's own (shape 1), or every slot's its signed value's (shape 2): `hostsSigned`. */
export function hostsSigned(kit) {
  const own = (url, ascii) => { const h = httpsHost(url); return h !== undefined && h === ascii.toLowerCase(); };
  if (!kit.links.every((l) => own(l.url, l.hostASCII))) return false;
  const s = kit.slots;
  if (!s) return true;
  if (!Object.values(s.pages).every((p) => own(p.url, p.hostASCII))) return false;
  if (s.supportEmail) { const d = emailDomain(s.supportEmail.address); if (d === undefined || d !== s.supportEmail.hostASCII.toLowerCase()) return false; }
  return !s.other || own(s.other.url, s.other.hostASCII);
}

/** Every line the screen draws, hosts included (`drawnLines`). */
function drawnLines(kit) {
  const c = kit.company;
  const lines = [kit.name, kit.signature, c.legalName, c.registry, c.address, c.vat, kit.accent, kit.ink, ...Object.keys(kit.footer), ...Object.values(kit.footer)];
  for (const l of kit.links) lines.push(l.label, l.url, l.hostASCII);
  const s = kit.slots;
  if (s) {
    for (const p of Object.values(s.pages)) lines.push(p.url, p.hostASCII);
    if (s.supportEmail) lines.push(s.supportEmail.address, s.supportEmail.hostASCII);
    if (s.other) lines.push(s.other.label, s.other.url, s.other.hostASCII);
  }
  return lines;
}

/** Readable as the kit the mail uses (`Kit.readable`): its hash rebuilds, what's drawn is exactly what was hashed, each
 *  host is its signed value's own, and no line holds a character `visible` would change. */
export async function readable(kit) {
  if ((await sha256JCS(kit.signedForm)) !== kit.kitSHA256) return false;
  if (holdsLoneSurrogate(drawnForm(kit)) || sortedJSON(drawnForm(kit)) !== sortedJSON(kit.signedForm)) return false;
  return hostsSigned(kit) && drawnLines(kit).every((line) => visible(line) === line);
}

function wordsOf(v) {
  const o = obj(v) ?? {};
  return {
    title: str(o.title), none: str(o.none), unread: str(o.unread), reshape: str(o.reshape),
    fields: stringMap(o.fields), help: stringMap(o.help), actions: stringMap(o.actions), slots: stringMap(o.slots),
    whereLines: stringMap(o.where), whereSlots: stringMap(o.where?.slots),
  };
}

/**
 * `GET /v1/brand`'s answer, from its text (`Brand.read`): `{kit, kitUnread, words}`. A text that isn't one JSON object
 * naming each key once is no read (undefined), as the iPad's JCS parse refuses it. A kit that can't be read here is
 * `kitUnread`, and never drawn.
 */
export async function readBrand(text) {
  if (typeof text !== "string" || !keysOnce(text)) return undefined;
  let answer;
  try { answer = JSON.parse(text); } catch { return undefined; }
  if (!obj(answer)) return undefined;
  let kit, kitUnread = false;
  if (answer.kit !== undefined && answer.kit !== null) {
    kit = kitOf(answer.kit);
    kitUnread = !kit || !(await readable(kit));
    if (kitUnread) kit = undefined;
  }
  return { kit, kitUnread, words: wordsOf(answer.words) };
}

/** A kit with named links, as the read screen lists them (`BrandView.slotRows`), in tafs cloud's order: a page by its
 *  slot's name and its host in ASCII; the support email by its address; the other link by its signed label and its host. */
export function slotRows(kit, words) {
  const s = kit.slots;
  if (!s) return [];
  return SLOT_ORDER.flatMap((key) => {
    if (key === "support_email") return s.supportEmail ? [{ name: words.slots[key] ?? "", value: s.supportEmail.address }] : [];
    if (key === "other") return s.other ? [{ name: s.other.label, value: s.other.hostASCII }] : [];
    return s.pages[key] ? [{ name: words.slots[key] ?? "", value: s.pages[key].hostASCII }] : [];
  });
}

/** The logo's path on tafs cloud, from the signed hash alone (`BrandView.logoPath`): 64 lowercase hex digits, else none.
 *  The `url` tafs cloud sends beside it isn't signed, so it's never read. */
export const logoPath = (sha256) => (typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256) ? `/v1/brand/logo/${sha256}` : undefined);

/** The logo's bytes as a `data:` URL the page may draw (its CSP takes `img-src data:`), only when they hash to the signed
 *  `logo_sha256` (`BrandView.logoMatches`): never another picture. */
export async function logoDataURL(bytes, sha256) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || typeof sha256 !== "string") return undefined;
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== sha256.toLowerCase()) return undefined;
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

/** A colour drawn only from its six hex digits (`BrandView`'s colour row): `#rrggbb`, else nothing. */
export const hexColour = (v) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : undefined);
