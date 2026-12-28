// tafs on the web's package (docs/web.md, "Hosting"): the files tafs.kiff.dev serves, and nothing else. The page is laid
// out at the site's root: index.html, app.css and src/, with the Chrome extension's modules it imports in place
// (chrome/src/, only those reached) and the shared words (app/strings/, the shipped languages and the web's files only).
// The page's `../../chrome/src/…` and `../../app/strings` resolve there from /src/, as they do in the repository from
// /web/src/. Every import and every word file the page can load is checked to be in the package; one missing fails it.
//
//   node web/scripts/package.mjs [out]   (default: web/dist)

import { readFile, writeFile, mkdir, rm, access } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FILES } from "../src/words.js";
import { ASSET_FILES } from "../src/ui/brand.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SITE = "https://tafs.kiff.dev/";
const IMPORT = /\bimport\s*(?:[^"'`;]*?\sfrom\s*)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;

/** Every module the page reaches from `web/src/app.js`, as repository paths. */
async function modules() {
  const seen = new Set();
  const walk = async (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const text = await readFile(join(ROOT, path), "utf8");
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2];
      if (!spec.startsWith(".")) throw new Error(`${path}: a bare import (${spec}) can't be served`);
      const next = relative(ROOT, fileURLToPath(new URL(spec, pathToFileURL(join(ROOT, path)))));
      // Only the repository's own files: an import that climbs out of it is refused, so nothing is read or written outside.
      if (next.startsWith("..") || next.split(/[\\/]/).includes("..")) throw new Error(`${path}: ${spec} is outside the repository`);
      await walk(next);
    }
  };
  await walk("web/src/app.js");
  return [...seen].sort();
}

/** Where a repository file is served: web/ at the site's root, everything else at its own path. */
export const servedAt = (path) => (path.startsWith("web/") ? path.slice(4) : path);

/** The package's files: `[{from, to}]`, repository path to served path. */
export async function files() {
  const languages = JSON.parse(await readFile(join(ROOT, "app/strings/languages.json"), "utf8"));
  // Every shipped language's file that exists: a language may leave a file out (a variant over its base), and the page
  // then reads English and the base under it (`loadTable`).
  const exists = (p) => access(join(ROOT, p)).then(() => true, () => false);
  const all = languages.shipped.flatMap((lang) => FILES.map((f) => `app/strings/${lang}/${f}.json`));
  const words = ["app/strings/languages.json", ...(await Promise.all(all.map(async (p) => ((await exists(p)) ? p : null)))).filter(Boolean)];
  const list = ["web/index.html", "web/app.css", ...ASSET_FILES.map((f) => `web/assets/${f}`), ...(await modules()), ...words];
  return list.map((from) => ({ from, to: servedAt(from) }));
}

/**
 * The served paths a page can ask for, from what it imports and loads, each checked against the package. `list` is
 * `files()`'s pairs: each served file is read from the repository path it's written from.
 */
export async function check(list) {
  const served = list.map((f) => f.to);
  const from = new Map(list.map((f) => [f.to, f.from]));
  const have = new Set(served);
  const missing = [];
  const need = (url) => {
    const path = decodeURIComponent(new URL(url).pathname.slice(1));
    if (!have.has(path)) missing.push(path);
  };
  const html = await readFile(join(ROOT, "web/index.html"), "utf8");
  for (const m of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) need(new URL(m[1], SITE).href);
  for (const path of served.filter((p) => p.endsWith(".js"))) {
    const text = await readFile(join(ROOT, from.get(path)), "utf8");
    for (const m of text.matchAll(IMPORT)) need(new URL(m[1] ?? m[2], SITE + path).href);
  }
  // The words, as app.js finds them: `new URL("../../app/strings", import.meta.url)` from /src/app.js.
  const strings = new URL("../../app/strings/", SITE + "src/app.js").href;
  need(strings + "languages.json");
  // The images the page draws (ui/brand.js), as it asks for them: `new URL("../../assets/…", import.meta.url)` from /src/ui/.
  for (const f of ASSET_FILES) need(new URL(`../../assets/${f}`, SITE + "src/ui/brand.js").href);
  // English is every line's source: the page refuses to start without each of its files.
  for (const f of FILES) need(`${strings}en/${f}.json`);
  return missing;
}

/**
 * Where the package goes: `out`'s one real path, or null when it may not hold the package. It's emptied first, so it
 * must be a folder of its own: never the repository, a folder that holds it, or one of the repository's folders other
 * than web/dist. A `..` in `out` is refused: through a link, the system climbs from where the link points, not from
 * where its name sits, so the folder checked and the folder emptied could differ. Reads nothing and writes nothing.
 */
export function outputPath(out) {
  if (String(out).split(/[\\/]/).includes("..")) return null;
  // Where it really is: a link is followed (as far as the path exists), so a link into the repository is the repository.
  const root = real(ROOT);
  const target = real(resolve(out));
  const holdsRepo = within(target, root);
  const inRepo = within(root, target);
  return !holdsRepo && (!inRepo || target === join(root, "web", "dist")) ? target : null;
}

/** Whether `out` may hold the package (`outputPath`). */
export const outputOK = (out) => outputPath(out) !== null;

/** A path with its links followed: the nearest part that exists, made real, and the rest as written. */
function real(path) {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(real(parent), relative(parent, path));
  }
}

/** Whether `path` is `dir` or inside it, by whole path segments (a folder named "..cache" is inside, not out). */
function within(dir, path) {
  const rel = relative(dir, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
}

/** Writes the package to `out`, after checking it. Returns the served paths. */
export async function pack(out) {
  const list = await files();
  const missing = await check(list);
  if (missing.length) throw new Error(`the package misses: ${missing.join(", ")}`);
  // The one real path the check read is the one emptied and written.
  const dest = outputPath(out);
  if (dest === null) throw new Error(`${out}: the package goes into a folder of its own, or web/dist, named without ..`);
  await rm(dest, { recursive: true, force: true });
  for (const { from, to } of list) {
    // Every write stays inside the package.
    if (!within(dest, join(dest, to))) throw new Error(`${to} is outside the package`);
    await mkdir(dirname(join(dest, to)), { recursive: true });
    await writeFile(join(dest, to), await readFile(join(ROOT, from)));
  }
  return list.map((f) => f.to);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2] ?? join(ROOT, "web/dist");
  const served = await pack(out);
  console.log(`${served.length} files → ${out}`);
}
