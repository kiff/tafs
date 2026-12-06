import { baseLanguage, type Lang } from "./words/index.js";
import { TOOL_NAMES } from "./tool-names.js";

/** KIFF's name for a managed app's tool: "connector_", 32 hex digits, then the grant's four letters ("_ab12"). */
const CONNECTOR = /^(connector_[0-9a-f]{32})(?:_[a-z0-9]{1,4})?$/;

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

/** A taf's tool titles, as KIFF gives them by action, with each managed app's tool named for the person in their language. */
export function servedTitles(titles: ReadonlyMap<string, string>, lang: Lang = "en"): Map<string, string> {
  const out = new Map<string, string>();
  for (const [action, title] of titles) out.set(action, servedToolName(action, lang) ?? title);
  return out;
}
