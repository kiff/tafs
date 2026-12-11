#!/usr/bin/env node
// Builds the served words packs (GET /v1/app/words): one file per shipped language, from app/strings, as the apps'
// generator reads it (app/strings/generate.py `load` and `load_lines`): a language's features together by key, and a
// regional variant (languages.json `variants`) as its base's lines with its own on top. The keys app/strings/held.json
// holds are left out. Each pack is {lang, version, lines}, its version the sha256 of {lang, lines} as written; and
// index.json gives every pack's version, and one version over them all for the deploy's record. `npm run bundle` runs
// it into dist-lambda/app-words, so a pack always comes from the tafs commit the runtime runs:
//   node scripts/app-words.mjs <app/strings> <out>
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const readJSON = (path) => JSON.parse(readFileSync(path, "utf8"));

/** A language's own lines, by key: its folder's feature files, or its one file before the split. */
export function linesOf(strings, lang) {
  const folder = join(strings, lang);
  const files = existsSync(folder) && statSync(folder).isDirectory()
    ? readdirSync(folder).filter((n) => n.endsWith(".json")).sort().map((n) => join(folder, n))
    : [join(strings, `${lang}.json`)].filter((p) => existsSync(p));
  const lines = {};
  for (const file of files) {
    for (const [key, line] of Object.entries(readJSON(file))) {
      if (key in lines) throw new Error(`${key} is in two files of ${lang}`);
      lines[key] = line;
    }
  }
  return lines;
}

/** Whether held.json holds a key: by its feature, a prefix, or by name. */
export function isHeld(key, held) {
  return held.files.includes(key.split(".")[0]) || held.prefixes.some((p) => key.startsWith(p)) || held.keys.includes(key);
}

/** The languages a pack is served for: languages.json's shipped ones. */
export function servedLanguages(strings) {
  return [...readJSON(join(strings, "languages.json")).shipped];
}

/** One language's pack: its lines (a variant's over its base's), sorted by key, held keys left out. */
export function packOf(strings, lang) {
  const languages = readJSON(join(strings, "languages.json"));
  const held = readJSON(join(strings, "held.json"));
  const base = languages.variants?.[lang];
  const all = base ? { ...linesOf(strings, base), ...linesOf(strings, lang) } : linesOf(strings, lang);
  if (Object.keys(all).length === 0) throw new Error(`${lang} has no lines`);
  const lines = Object.fromEntries(Object.keys(all).sort().filter((k) => !isHeld(k, held)).map((k) => [k, all[k]]));
  const version = createHash("sha256").update(JSON.stringify({ lang, lines })).digest("hex");
  return { lang, version, lines };
}

/** Writes every served language's pack into `out`, and index.json with their versions. */
export function writePacks(strings, out) {
  mkdirSync(out, { recursive: true });
  const versions = {};
  for (const lang of servedLanguages(strings)) {
    const pack = packOf(strings, lang);
    writeFileSync(join(out, `${lang}.json`), JSON.stringify(pack));
    versions[lang] = pack.version;
  }
  const version = createHash("sha256").update(JSON.stringify(versions)).digest("hex");
  writeFileSync(join(out, "index.json"), JSON.stringify({ version, languages: versions }));
  return { version, languages: versions };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [strings, out] = process.argv.slice(2);
  if (!strings || !out) throw new Error("usage: node scripts/app-words.mjs <app/strings> <out>");
  const { version, languages } = writePacks(strings, out);
  console.log(`served words: ${Object.keys(languages).length} languages, version ${version}`);
}
