import { createHash } from "node:crypto";
import { hasLongLinkRun } from "../linkruns.js";
import { en, type Words } from "../words/en.js";

/**
 * A door reply's content check: what an outside writer must never be told, read before a reply goes on its own.
 * A paired sender is trusted to give the taf work, not to read the owner's setup: a reply that links a document,
 * carries a file or folder id, names an app behind the taf, or names another person who writes to it is held for
 * the owner instead. It reads only the reply's text; it never changes it.
 */

/** The apps a taf works through, as a reply might name them: never said to an outside writer. */
const APP_NAMES = [
  "google drive", "google sheets", "google docs", "gmail", "outlook", "onedrive", "sharepoint", "dropbox", "notion", "airtable",
  "slack", "hubspot", "salesforce", "pipedrive", "quickbooks", "xero", "qonto", "stripe", "shopify", "trello", "asana", "monday.com",
];

/**
 * Links to a document or a folder, wherever they're hosted. A SharePoint site's own name before "sharepoint.com" needn't
 * be read: "sharepoint" starts a word after its dot too, and reading it would scan a long run once per word in it.
 */
const DOC_LINK = /\bhttps?:\/\/(?:docs|drive|sheets)\.google\.com\/|\bsharepoint\.com\/|\bonedrive\.live\.com\/|\bdropbox\.com\/(?:s|scl|home)\/|\bnotion\.so\/|\bairtable\.com\/(?:app|shr)/i;

/** A long run of id characters, as a file, folder or sheet id is ("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"). */
const FILE_ID = /(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{25,}(?![A-Za-z0-9_-])/;
const FILE_IDS = new RegExp(FILE_ID.source, "g");

/** How many of a writer's own ids are kept beside their message's reply (`givenIDs`): a message with more is cut. */
const GIVEN_IDS = 20;

/** An id as it's kept beside a reply: its digest, never the id itself. */
const idDigest = (id: string) => createHash("sha256").update(`door-given-id|${id}`).digest("base64url").slice(0, 32);

/**
 * The ids a writer's own message carried (a charge, an order, a ticket by its long id), kept as digests beside the reply
 * it's owed: quoting one back tells them only what they sent, so it's no concern (S7 on the desk test account, 16 Dec: a
 * true refund reply naming the writer's own charge id was held as carrying a file id). At most GIVEN_IDS, the first.
 */
export function givenIDs(text: string): string[] {
  return [...new Set([...text.matchAll(FILE_IDS)].map((m) => idDigest(m[0])))].slice(0, GIVEN_IDS);
}

export interface GuardContext {
  /** The writer the reply goes to: the one address it may name. */
  to: string;
  /** Everyone else paired with the taf's doors. */
  others: string[];
  /**
   * The sites a reply may name, by host (each with its subdomains): set for a reply to a sender who isn't paired, where
   * a stranger's mail could steer the taf into naming another site. Any other host the reply names (a link, a bare
   * domain, an address) is a concern. Unset: no host is checked.
   */
  allowHosts?: readonly string[];
  /** The ids the writer's own message carried, as `givenIDs` keeps them: quoting one back is no concern. */
  given?: readonly string[];
}

/** Why a reply can't go on its own: a code, worded in each language by `concernWords`. */
export type Concern = { code: "doc_link" | "file_id" | "other_sender" | "record" | "owner_line" } | { code: "names"; apps: string[] } | { code: "off_list_link"; host: string }
  // A post the run kept and didn't send, its text as doors.ts withheldConcerns cleans it: plain, one line, every host
  // inactive, cut. Shown to the owner, never sendable: a Send sends the reply's own text.
  | { code: "record_post"; text: string };

/** Why a reply can't go on its own, or none: each a reason for the owner, never sent to the writer. */
export function concernsOf(text: string, ctx: GuardContext): Concern[] {
  const out: Concern[] = [];
  const lower = text.toLowerCase();
  if (DOC_LINK.test(text)) out.push({ code: "doc_link" });
  // Any id but one the writer sent themselves.
  const given = new Set(ctx.given ?? []);
  if ([...text.matchAll(FILE_IDS)].some((m) => !given.has(idDigest(m[0])))) out.push({ code: "file_id" });
  const named = APP_NAMES.filter((a) => new RegExp(`(?<![a-z])${a.replace(/[.]/g, "\\.")}(?![a-z])`, "i").test(lower));
  if (named.length) out.push({ code: "names", apps: named });
  const to = ctx.to.toLowerCase();
  const others = ctx.others.map((o) => o.toLowerCase()).filter((o) => o && o !== to && lower.includes(o));
  if (others.length) out.push({ code: "other_sender" });
  if (ctx.allowHosts) {
    // Fails closed: a text that can't be read for its hosts is held, never sent.
    let off: string | undefined;
    try {
      off = hostsIn(text, to).find((h) => !ctx.allowHosts!.some((a) => h === a || h.endsWith(`.${a}`)));
    } catch {
      off = "?";
    }
    if (off) out.push({ code: "off_list_link", host: off });
  }
  return out;
}

/**
 * Every host a text names, lowercase, in order, once each: a link's (any scheme, past any userinfo, its target whatever
 * its text says), an address's, and a bare domain's (a word, dots, and a letters-only ending). The writer's own address
 * isn't counted. The text is NFKC-normalized first (a fullwidth dot is a dot), and the usual ways of writing a link
 * that isn't one (`hxxp`, `[.]`, `(.)`, a dot with spaces on both sides) are undone, so they're checked too. A word
 * with a dot and any letter outside ASCII (a Cyrillic "і" in a host, a punycode look-alike's display) is a host that
 * never matches an allowed one, so it's held.
 */
export function hostsIn(text: string, writer = ""): string[] {
  // Each run of spaces is one space (its first), so the undoing below reads each space once; a host ends at any space.
  const lower = text.normalize("NFKC").toLowerCase().replace(/(\s)\s+/g, "$1")
    .replace(/\bhxxp(s?):\/\//g, "http$1://")
    .replace(/\s*(?:\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\))\s*/g, ".")
    .replace(/(?<=[a-z0-9])\s+\.\s+(?=[a-z0-9])/g, ".");
  // A run too long to read in time (linkruns.ts) can't be read for its hosts: "?", never allowed.
  if (hasLongLinkRun(lower)) return ["?"];
  const own = writer.toLowerCase();
  const out: string[] = [];
  const add = (h: string) => { const host = h.replace(/^\.+|\.+$/g, ""); if (host && !out.includes(host)) out.push(host); };
  // A link's host is everything after its userinfo up to the path, its port dropped; one that can't be read (an IP
  // literal in brackets, nothing at all) is "?", never allowed.
  // Only an http(s) link is read for its host: any other scheme's (javascript://, ftp://, a made-up one) is "?".
  for (const m of lower.matchAll(/([a-z][a-z0-9+.-]*):\/\/(?:[^@\s/?#]*@)?([^\s/?#)(<>"']*)/g)) {
    const host = m[2]!.replace(/:\d*$/, "");
    add(/^https?$/.test(m[1]!) && /^[a-z0-9.-]+$/.test(host) && host.replace(/\./g, "") ? host : "?");
  }
  for (const m of lower.matchAll(/[a-z0-9._%+-]+@([^\s@<>()"',;:/?#]+\.[^\s@<>()"',;:/?#]+)/g)) if (m[0].replace(/\.+$/, "") !== own) add(m[1]!);
  // Not an address's local part ("john.doe@acme.example"): skipped only when a whole address follows, so "evil.com@",
  // "evil.com@x" or "evil.com@@acme.example" is still a host; the address's domain is read with the address.
  // A host followed by anything a host can't end with ("%": "acme.example%2eevil%2eexample" decodes into another
  // host where a link is opened; a backslash; any other sign) can't be read.
  for (const m of lower.matchAll(/(?<![@a-z0-9.-])((?:[a-z0-9-]+\.)+[a-z]{2,})\b(?![a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b)/g)) {
    add(hostEnds(lower, m.index! + m[0].length) ? m[1]! : "?");
  }
  // A host-like word with anything outside ASCII, read before normalizing (a fullwidth dot, a Cyrillic letter, a
  // look-alike): never one of the allowed hosts, whatever it looks like. Its last label has a letter, so a price
  // ("€12.50") isn't one.
  for (const raw of text.toLowerCase().split(/[\s<>()"',;]+/)) {
    const word = raw.replace(/[.!?:。．]+$/, "");
    if (/[^\x00-\x7f]/.test(word) && /[.\u3002\uff0e\uff61][^.\u3002\uff0e\uff61\s\d]*[^\d.\s\u3002\uff0e\uff61][^.\s]*$/.test(word)) add(word);
  }
  return out;
}

/**
 * Whether a host that ends at `at` in `text` ends there for a link opener too: the text ends, or a space, a path, query,
 * fragment or port sign, or a sentence's punctuation or closing quote follows. Anything else ("%", a backslash, "&",
 * "=", a letter outside ASCII) may run on into the host, so the host can't be read.
 */
export function hostEnds(text: string, at: number): boolean {
  return at >= text.length || /[\s/?#:.,;!)\]}>"'*<(\u201d\u2019\u00bb]/.test(text[at]!);
}

/** A concern in a language's words. The apps' names are product names, never translated. */
export function concernWords(w: Pick<Words, "door_concern_doc_link" | "door_concern_file_id" | "door_concern_names" | "door_concern_other_sender" | "door_concern_off_list_link" | "door_concern_record" | "door_concern_record_post" | "door_concern_owner_line">, c: Concern): string {
  switch (c.code) {
    case "doc_link": return w.door_concern_doc_link;
    case "file_id": return w.door_concern_file_id;
    case "names": return w.door_concern_names(c.apps.join(", "));
    case "other_sender": return w.door_concern_other_sender;
    case "off_list_link": return w.door_concern_off_list_link(c.host);
    case "record": return w.door_concern_record;
    case "owner_line": return w.door_concern_owner_line;
    case "record_post": return w.door_concern_record_post(c.text);
  }
}

/** Why a reply can't go on its own, in English: what a held reply keeps as `concerns`, for apps from before its codes. */
export function replyConcerns(text: string, ctx: GuardContext): string[] {
  return concernsOf(text, ctx).map((c) => concernWords(en, c));
}
