import { baseLanguage, type Lang } from "./words/index.js";
import { TOOL_NAMES } from "./tool-names.js";

/**
 * KIFF's name for a managed app's tool: "connector_" and 32 hex digits, then, where planque named it for its grant,
 * "_", up to four lowercase letters or digits of the grant's id, and a number when that name was taken already
 * ("_ab9x", "_ab9x2"). The 32 digits are the key.
 */
const CONNECTOR = /^(connector_[0-9a-f]{32})(?:_[a-z0-9]{0,4}[0-9]{0,20})?$/;

/**
 * A managed app's tool named for a person, by KIFF's name for it (its action): the person's own name for it in their
 * language (or its base language), else in English, else the catalog's English. Undefined for a tool the tool names
 * file doesn't have: the caller keeps the title KIFF gave it, and never shows the code.
 */
export function servedToolName(action: string, lang: Lang = "en"): string | undefined {
  const m = CONNECTOR.exec(action);
  const names = m ? TOOL_NAMES[m[1]!] : undefined;
  if (!names) return undefined;
  return names[lang] ?? names[baseLanguage(lang)] ?? names.en ?? names.catalog;
}

/** A name as its letters and digits read: "list_charges_kytn" and "List charges kytn" are one. */
const folded = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * A taf's tool titles, as KIFF gives them by action, with each managed app's tool named for the person in their language.
 * A tool its app never titled has a title made of its name, code and all ("List charges kytn"). That's no title here,
 * as KIFF's Card takes it for none: a step then goes unnamed, and a card says it another way, never by the name.
 */
export function servedTitles(titles: ReadonlyMap<string, string>, lang: Lang = "en"): Map<string, string> {
  const out = new Map<string, string>();
  for (const [action, title] of titles) {
    const name = servedToolName(action, lang) ?? (folded(title) === folded(action) ? undefined : title);
    if (name) out.set(action, name);
  }
  return out;
}
