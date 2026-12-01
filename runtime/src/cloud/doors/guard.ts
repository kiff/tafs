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

/** Links to a document or a folder, wherever they're hosted. */
const DOC_LINK = /\bhttps?:\/\/(?:docs|drive|sheets)\.google\.com\/|\b(?:[a-z0-9-]+\.)?sharepoint\.com\/|\bonedrive\.live\.com\/|\bdropbox\.com\/(?:s|scl|home)\/|\bnotion\.so\/|\bairtable\.com\/(?:app|shr)/i;

/** A long run of id characters, as a file, folder or sheet id is ("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"). */
const FILE_ID = /(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{25,}(?![A-Za-z0-9_-])/;

export interface GuardContext {
  /** The writer the reply goes to: the one address it may name. */
  to: string;
  /** Everyone else paired with the taf's doors. */
  others: string[];
}

/** Why a reply can't go on its own: a code, worded in each language by `concernWords`. */
export type Concern = { code: "doc_link" | "file_id" | "other_sender" } | { code: "names"; apps: string[] };

/** Why a reply can't go on its own, or none: each a reason for the owner, never sent to the writer. */
export function concernsOf(text: string, ctx: GuardContext): Concern[] {
  const out: Concern[] = [];
  const lower = text.toLowerCase();
  if (DOC_LINK.test(text)) out.push({ code: "doc_link" });
  if (FILE_ID.test(text)) out.push({ code: "file_id" });
  const named = APP_NAMES.filter((a) => new RegExp(`(?<![a-z])${a.replace(/[.]/g, "\\.")}(?![a-z])`, "i").test(lower));
  if (named.length) out.push({ code: "names", apps: named });
  const to = ctx.to.toLowerCase();
  const others = ctx.others.map((o) => o.toLowerCase()).filter((o) => o && o !== to && lower.includes(o));
  if (others.length) out.push({ code: "other_sender" });
  return out;
}

/** A concern in a language's words. The apps' names are product names, never translated. */
export function concernWords(w: Pick<Words, "door_concern_doc_link" | "door_concern_file_id" | "door_concern_names" | "door_concern_other_sender">, c: Concern): string {
  switch (c.code) {
    case "doc_link": return w.door_concern_doc_link;
    case "file_id": return w.door_concern_file_id;
    case "names": return w.door_concern_names(c.apps.join(", "));
    case "other_sender": return w.door_concern_other_sender;
  }
}

/** Why a reply can't go on its own, in English: what a held reply keeps as `concerns`, for apps from before its codes. */
export function replyConcerns(text: string, ctx: GuardContext): string[] {
  return concernsOf(text, ctx).map((c) => concernWords(en, c));
}
