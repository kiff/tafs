import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { sourcesOf } from "./sources.mjs";

const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
/** A checkout of just these files, by their paths under runtime/src/cloud. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "sources-"));
  made.push(root);
  for (const [path, text] of Object.entries(files)) {
    const at = join(root, "runtime/src/cloud", path);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, text);
  }
  return root;
}
const says = (text) => ({ "definition-of.ts": `import { tail } from "./tail.js";\nexport const definitionOf = (r: { id: string }) => r.id + tail(r.id);`, "tail.ts": text });

test("a file nobody listed counts once its code reaches a definition, and one that doesn't reach it never does", async () => {
  const root = tree({ ...says('import { door } from "./doors/new.js";\nimport { unused } from "./other.js";\nexport const tail = (id: string) => id + door;'),
    "doors/new.ts": 'export const door = "a new door";', "other.ts": 'export const unused = "a button";' });
  assert.deepEqual(await sourcesOf(root), { reads: [], files: ["runtime/skills", "runtime/src/cloud/definition-of.ts", "runtime/src/cloud/doors/new.ts", "runtime/src/cloud/tail.ts", "runtime/src/cloud/upgrade.ts"] });
});
test("runtime/skills and upgrade.ts count whatever the build says, at a commit from before upgrade.ts too", async () => {
  const parts = { "setupdef.ts": "export const setupDefinition = 1;", "tafdef.ts": "export const definition = 1;", "../jobs.ts": "export const ownJob = 1, jobById = 1;", "taf-skills.ts": "export const factsOf = 1, tafSkills = 1;" };
  for (const before of [{ "definition-of.ts": "export const definitionOf = () => 1;" }, parts]) {
    const { files } = await sourcesOf(tree(before));
    assert.ok(files.includes("runtime/skills") && files.includes("runtime/src/cloud/upgrade.ts"), files.join(" "));
  }
});
test("what prepares a record counts, wherever upgrade.ts keeps it, and a file it only takes types from doesn't", async () => {
  const { files, reads } = await sourcesOf(tree({ ...says("export const tail = (id: string) => id;"), "handler.ts": 'import { readFileSync } from "node:fs";\nexport interface Deps { id: string }\nexport const x = readFileSync("x");',
    "upgrade.ts": 'import { definitionOf } from "./definition-of.js";\nimport type { Deps } from "./handler.js";\nimport { named } from "./record.js";\nexport const runUpgrade = (d: Deps) => definitionOf(named(d));',
    "record.ts": "export const named = (d: { id: string }) => ({ id: d.id + 1 });" }));
  assert.deepEqual(files, ["runtime/skills", "runtime/src/cloud/definition-of.ts", "runtime/src/cloud/record.ts", "runtime/src/cloud/tail.ts", "runtime/src/cloud/upgrade.ts"]);
  assert.deepEqual(reads, []);
});
test("a file that only passes on another's export counts, since it chooses which file is used", async () => {
  const { files } = await sourcesOf(tree({ ...says('import { a } from "./index.js";\nexport const tail = (id: string) => id + a;'),
    "index.ts": 'export { a } from "./a.js";\nexport * from "./words.js";', "a.ts": 'export const a = "a";', "words.ts": 'export const w = "w";' }));
  assert.ok(files.includes("runtime/src/cloud/index.ts"));
  assert.ok(!files.includes("runtime/src/cloud/words.ts"));
});
test("a definition that reads the disk, the network, AWS or a setting nobody named is told by name", async () => {
  for (const [text, reads] of [
    ['import { readFileSync } from "node:fs";\nexport const tail = (id: string) => readFileSync(id, "utf8");', ["node:fs (import-statement)"]],
    ['import { S3Client } from "@aws-sdk/client-s3";\nexport const tail = (id: string) => id + new S3Client({});', ["@aws-sdk/client-s3 (import-statement)"]],
    ["export const tail = (id: string) => fetch(id);", ["fetch"]],
    ["const get = fetch;\nexport const tail = (id: string) => get(id);", ["fetch"]],
    ["export const tail = (id: string) => (globalThis as any).fetch(id);", ["globalThis"]],
    ["export const tail = (id: string) => id + process.env.SOMETHING;", ["process.env.SOMETHING"]],
    ['export const tail = (id: string) => id + process.env["SOMETHING"];', ["process.env.SOMETHING"]],
    ["export const tail = (id: string) => id + process.env[id];", ["process, whole or by a computed name"]],
    ["const { env } = process;\nexport const tail = (id: string) => id + env.SOMETHING;", ["process, whole or by a computed name"]],
    ["export const tail = (id: string) => import(id);", ["import()"]],
  ]) assert.deepEqual((await sourcesOf(tree(says(text)))).reads, reads, text);
});
test("the one setting named, a hash, and the same words in a text are no reads", async () => {
  const text = 'import { createHash } from "node:crypto";\nexport const tail = (id: string) => createHash("sha256").update(id).digest("hex") + process.env.PLANQUE_URL + "fetch it, then process.";';
  assert.deepEqual((await sourcesOf(tree(says(text)))).reads, []);
});
test("this checkout's definitions read nothing but their files", async () => {
  const { files, reads } = await sourcesOf(fileURLToPath(new URL("../..", import.meta.url)));
  assert.deepEqual(reads, []);
  for (const f of ["runtime/src/cloud/upgrade.ts", "runtime/src/cloud/definition-of.ts", "runtime/src/cloud/coach.ts", "runtime/src/jobs.ts"]) assert.ok(files.includes(f), f);
  assert.ok(!files.includes("runtime/src/cloud/handler.ts"), "handler.ts changes with every pull request");
  assert.ok(!files.some((f) => /words\/(de|en|fr)\.ts$/.test(f)), "a button's words aren't a definition's");
});
test("a pull request whose definition reads what isn't in its files goes red in the runtime's own tests", () => {
  const job = /^ {2}test:$[\s\S]*?(?=^ {2}[a-z-]+:$)/m.exec(readFileSync(new URL("../workflows/runtime.yml", import.meta.url), "utf8"))[0];
  const step = job.indexOf("      - run: node .github/upgrade/sources.mjs .\n        working-directory: ${{ github.workspace }}\n");
  assert.ok(step > job.indexOf("- run: npm ci\n") && job.includes("- run: npm ci\n"));
  const run = (root) => spawnSync(process.execPath, [fileURLToPath(new URL("sources.mjs", import.meta.url)), root], { encoding: "utf8" });
  assert.equal(run(tree(says("export const tail = (id: string) => id;"))).status, 0);
  const red = run(tree(says("export const tail = (id: string) => id + process.env.SOMETHING;")));
  assert.equal(red.status, 1);
  assert.match(red.stderr, /process\.env\.SOMETHING/);
});
