#!/usr/bin/env node
// Loads the Lambda bundle (dist-lambda/index.mjs) as Lambda would, after `npm run bundle`: the tests run the
// TypeScript, and a bundle that can't load answers 502 to every route. Then it draws one logo with the bundled
// worker and WebAssembly, so a bundle missing either fails here and not on the first logo. Runs in CI before
// main deploys.
// Lambda's runtime provides the `awslambda` global for response streaming; it's stood in for here.
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

globalThis.awslambda = { streamifyResponse: (handler) => handler, HttpResponseStream: { from: (stream) => stream } };
const dist = new URL("../dist-lambda/", import.meta.url);
// The language libraries are read as a copy starts, before its first call (src/cloud/words/told.ts): their line is there once
// the bundle has loaded, and with no line somebody's message would find no library.
const said = [], log = console.log;
console.log = (...line) => { said.push(line.join(" ")); };
const bundle = await import(new URL("index.mjs", dist));
console.log = log;
const library = said.find((line) => line.includes('"language_library"'));
if (!library) throw new Error("the bundle started without its language libraries");
for (const name of ["handler", "stream"]) {
  if (typeof bundle[name] !== "function") throw new Error(`the bundle has no ${name} function`);
}
const module = await WebAssembly.compile(readFileSync(new URL("index_bg.wasm", dist)));
const png = await new Promise((resolve, reject) => {
  const worker = new Worker(new URL("logo-worker.mjs", dist), { workerData: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>`, px: 96, module } });
  const timer = setTimeout(() => { void worker.terminate(); reject(new Error("the bundled worker took too long")); }, 10_000);
  worker.once("message", (m) => { clearTimeout(timer); void worker.terminate(); m.png ? resolve(m.png) : reject(new Error(`the bundled worker failed: ${m.error}`)); });
  worker.once("error", (err) => { clearTimeout(timer); reject(err); });
});
if (png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) throw new Error("the bundled worker drew no PNG");
// The served words: a pack for every shipped language, as GET /v1/app/words reads them (src/cloud/app-words.ts).
const shipped = JSON.parse(readFileSync(new URL("../../app/strings/languages.json", import.meta.url), "utf8")).shipped;
const index = JSON.parse(readFileSync(new URL("app-words/index.json", dist), "utf8"));
for (const lang of shipped) {
  const pack = JSON.parse(readFileSync(new URL(`app-words/${lang}.json`, dist), "utf8"));
  if (pack.lang !== lang || pack.version !== index.languages[lang] || Object.keys(pack.lines).length === 0) throw new Error(`the bundle's ${lang} words pack is wrong`);
}
console.log(`the bundle loads, with handler and stream, its worker draws a logo (${png.length} bytes), it holds ${shipped.length} words packs, and it started with its language libraries: ${library}`);
