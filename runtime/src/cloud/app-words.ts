import { readFile } from "node:fs/promises";
import languages from "../../../app/strings/languages.json" with { type: "json" };

/**
 * The apps' served words (GET /v1/app/words?lang=): the lines of app/strings for one language, from the tafs commit this
 * runtime runs, so a merged words fix reaches every app at the next deploy with no build. The packs are built with the
 * bundle (scripts/app-words.mjs, into dist-lambda/app-words), and held keys (app/strings/held.json) are never in one.
 * Each app checks every line against its own before it shows it (vectors/served-words.json), so a pack can fix a word
 * and never add a line. Words aren't private: no sign-in is read.
 */
export interface WordsPack {
  lang: string;
  version: string;
  lines: Record<string, unknown>;
}

/** The languages a pack is served for, as the apps ship them (app/strings/languages.json). */
export const WORDS_LANGUAGES: readonly string[] = [...languages.shipped];

const BY_LOWER = new Map(WORDS_LANGUAGES.map((l) => [l.toLowerCase(), l]));

/**
 * A `lang` the apps ship, as languages.json writes it (`pt-br` is `pt-BR`), or undefined: anything else (empty, a path,
 * a long value) is refused before any file is read.
 */
export function wordsLanguage(raw: string | null | undefined): string | undefined {
  if (!raw || raw.length > 16) return undefined;
  return BY_LOWER.get(raw.toLowerCase());
}

/** Where the bundle keeps its packs: dist-lambda/app-words, beside index.mjs. */
const PACKS = new URL("./app-words/", import.meta.url);
const read = new Map<string, Promise<WordsPack | undefined>>();

/** A language's pack from the bundle, read once per instance; undefined when the bundle has none. */
export function bundledPack(lang: string): Promise<WordsPack | undefined> {
  let p = read.get(lang);
  if (!p) {
    p = readFile(new URL(`${lang}.json`, PACKS), "utf8").then((t) => JSON.parse(t) as WordsPack, () => undefined);
    read.set(lang, p);
  }
  return p;
}

/** A pack's entity tag: its version, quoted. */
export function wordsTag(pack: WordsPack): string {
  return `"${pack.version}"`;
}

/** Whether an If-None-Match names this tag: `*`, or the tag in its list, weak or strong. */
export function tagMatches(ifNoneMatch: string | undefined, tag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(",").some((t) => {
    const v = t.trim();
    return v === "*" || v.replace(/^W\//, "") === tag;
  });
}
