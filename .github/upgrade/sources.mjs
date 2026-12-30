// What a definition is made from, as the build says it, never a list somebody keeps: the files whose code reaches
// runtime/src/cloud/upgrade.ts's runUpgrade, which prepares each taf's record, builds its definition from it, and keeps a
// run to the accounts it names. That file always counts, and so does runtime/skills, since a definition names the versions
// that are there. handler.ts is only a type to it, so it doesn't.
//
// What a definition is made from besides its files is handed to the builder (the account's own record). So a built
// definition that reads anything else while it runs (the disk, the network, AWS, another setting of the server) isn't
// known by its files, and is refused by name.
//
//   node .github/upgrade/sources.mjs <a checkout's root>     one path a line, from the root; exit 1 with what it reads
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Where the build starts, and the builder alone for a commit from before upgrade.ts, as one file or in its parts. */
const UPGRADE = 'export { runUpgrade } from "./upgrade.js";';
const BUILDER = 'export { definitionOf } from "./definition-of.js";';
const PARTS = 'export { setupDefinition } from "./setupdef.js"; export { definition } from "./tafdef.js"; export { ownJob, jobById } from "../jobs.js"; export { factsOf, tafSkills } from "./taf-skills.js";';
/** The settings read: planque's and KIFF's addresses in a definition, which only the test server sets (infra/aws.sh). */
const SETTINGS = new Set(["PLANQUE_URL", "KIFF_API_URL", "KIFF_GATEWAY_URL"]);
/** Node's own modules that only compute. */
const COMPUTES = new Set(["node:crypto", "crypto"]);
/** Always asked about, whatever the build says. */
export const ALWAYS = ["runtime/skills", "runtime/src/cloud/upgrade.ts"];

/** What reaches outside a file by its name alone. The build puts a mark in place of each, so an alias is seen and a word in a text isn't. */
const REACHES = ["process", "globalThis", "global", "fetch", "WebSocket", "XMLHttpRequest", "EventSource"];
const MARK = "$reads_";

/** What the built code reads while it runs, by name: none is what a definition known by its files has. */
function readsOf(code, imports) {
  const out = new Set();
  for (const i of imports) if (!COMPUTES.has(i.path)) out.add(`${i.path} (${i.kind})`);
  for (const m of code.matchAll(/\$reads_(\w+)(?:\s*\.\s*env\b(?:\s*\.\s*([A-Za-z_$][\w$]*)|\s*\[\s*["'`]([^"'`$]+)["'`]\s*\])?)?/g)) {
    const setting = m[2] ?? m[3];
    if (m[1] !== "process") out.add(m[1]);
    else if (!setting) out.add("process, whole or by a computed name");
    else if (!SETTINGS.has(setting)) out.add(`process.env.${setting}`);
  }
  for (const m of code.matchAll(/(?<![\w$.])(require|eval|import|Function)\s*\(/g)) out.add(`${m[1]}()`);
  return [...out].sort();
}

/** A file that only passes on what another one exports has no bytes in the build, and still chooses which file is used. */
function passingOn(inputs, used, runtime) {
  const passes = Object.keys(inputs).filter((f) => !used.has(f) && /\.ts$/.test(f) && !f.includes("node_modules/")
    && /^\s*export\s*(\*|\{)[^;]*?\bfrom\s*["']/m.test(readFileSync(join(runtime, f), "utf8")));
  const out = new Set();
  for (let more = true; more;) {
    more = false;
    for (const f of passes) if (!out.has(f) && inputs[f].imports.some((i) => used.has(i.path) || out.has(i.path))) { out.add(f); more = true; }
  }
  return [...out];
}

/** `{files, reads}` of a checkout: the paths from its root, and what a definition reads besides them. */
export async function sourcesOf(root) {
  const runtime = join(resolve(root), "runtime");
  // esbuild from this checkout's runtime: the one that builds what's deployed.
  const here = fileURLToPath(new URL("../../runtime/package.json", import.meta.url));
  const { build } = createRequire(here)("esbuild");
  const has = (f) => existsSync(join(runtime, "src/cloud", f));
  const r = await build({
    stdin: { contents: has("upgrade.ts") ? UPGRADE : has("definition-of.ts") ? BUILDER : PARTS, resolveDir: join(runtime, "src/cloud"), loader: "ts" },
    absWorkingDir: runtime, bundle: true, platform: "node", target: "node22", format: "esm", external: ["@aws-sdk/*"],
    treeShaking: true, metafile: true, write: false, logLevel: "silent",
    define: Object.fromEntries(REACHES.map((n) => [n, `${MARK}${n}`])),
  });
  const [out] = Object.values(r.metafile.outputs);
  const used = Object.entries(out.inputs).filter(([f, v]) => v.bytesInOutput > 0 && f !== "<stdin>").map(([f]) => f);
  const files = [...used, ...passingOn(r.metafile.inputs, new Set(used), runtime)].filter((f) => !f.includes("node_modules/")).map((f) => normalize(`runtime/${f}`));
  // A package's code in a definition is what the lock file pins.
  if (used.some((f) => f.includes("node_modules/"))) files.push("runtime/package-lock.json");
  return { files: [...new Set([...files, ...ALWAYS])].sort(), reads: readsOf(r.outputFiles[0].text, out.imports) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, reads } = await sourcesOf(process.argv[2] ?? ".");
  if (reads.length) {
    console.error(`a definition reads what isn't in its files while it's built: ${reads.join(", ")}`);
    process.exit(1);
  }
  console.log(files.join("\n"));
}
