import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  assert.deepEqual(await sourcesOf(root), { reads: [], files: ["runtime/skills", "runtime/src/cloud/definition-of.ts", "runtime/src/cloud/doors/new.ts", "runtime/src/cloud/tail.ts"] });
});
test("runtime/skills counts whatever the build says", async () => {
  assert.ok((await sourcesOf(tree({ "definition-of.ts": "export const definitionOf = () => 1;" }))).files.includes("runtime/skills"));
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
  for (const f of ["runtime/src/cloud/definition-of.ts", "runtime/src/cloud/coach.ts", "runtime/src/jobs.ts"]) assert.ok(files.includes(f), f);
  assert.ok(!files.some((f) => /words\/(de|en|fr)\.ts$/.test(f)), "a button's words aren't a definition's");
});
