import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { HEADER, NEVER_PASSED_ON, OUR_HOSTS, newTraceparent, goesTo, traced, installTrace } from "../src/trace.js";

const SHAPE = /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/;
const ROOT = new URL("..", import.meta.url).pathname;
const BEFORE = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

const OURS = [
  "https://planque.kiff.dev/v1/extension/steps/s1/look",
  "https://planque.kiff.dev/v1/extension/pairings/p1",
  "https://api.kiff.dev/v1/pair/claim",
  "https://cloud.tafs.kiff.dev/v1/me/chromes/choices",
  "https://CLOUD.tafs.kiff.dev/v1/tafs",
];

const NOT_OURS = [
  "https://storage.example/upload?sig=1",
  "https://shop.example/checkout",
  "https://api.github.com/repos/kiff/tafs/releases",
  "http://planque.kiff.dev/v1/extension/unpair",
  "https://planque.kiff.dev:8443/v1/extension/unpair",
  "https://someone@api.kiff.dev/v1/pair/claim",
  "https://x.planque.kiff.dev/v1/extension/unpair",
  "https://planque.kiff.dev.example.com/v1/extension/unpair",
  "https://evil.example/api.kiff.dev",
  "wss://relay.planque.kiff.dev",
  "chrome-extension://abc/_locales/en/messages.json",
  "not an address",
];

/** A fetch that answers itself, keeping what it was given. */
function seen() {
  const calls = [];
  const fetchFn = async (input, init) => {
    calls.push({ input, init });
    return new Response("{}", { status: 200 });
  };
  return { calls, fetchFn };
}

const sentHeaders = (call) => new Headers((call.init && call.init.headers) || (call.input instanceof Request ? call.input.headers : undefined));

test("a new one is the W3C shape, neither id all zeros, and never the same twice", () => {
  assert.equal(HEADER, "traceparent");
  assert.deepEqual([...NEVER_PASSED_ON], ["traceparent", "tracestate", "baggage"]);
  const made = new Set();
  const traces = new Set();
  for (let i = 0; i < 2000; i++) {
    const v = newTraceparent();
    assert.match(v, SHAPE);
    const [, trace, parent] = v.split("-");
    assert.notEqual(trace, "0".repeat(32));
    assert.notEqual(parent, "0".repeat(16));
    assert.ok(!made.has(v), "a header made twice");
    assert.ok(!traces.has(trace), "a trace id made twice");
    made.add(v);
    traces.add(trace);
  }
});

test("an id that comes out all zeros is drawn again", () => {
  let draws = 0;
  const v = newTraceparent((bytes) => bytes.fill(draws++ % 2 === 0 ? 0 : 0xab));
  assert.equal(v, `00-${"ab".repeat(16)}-${"ab".repeat(8)}-01`);
  assert.equal(draws, 4);
});

test("it is the lowercase hex of exactly the bytes drawn", () => {
  let next = 0;
  const v = newTraceparent((bytes) => {
    for (let i = 0; i < bytes.length; i++) bytes[i] = (0xf0 + next++) & 0xff;
  });
  assert.equal(v, "00-f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff-0001020304050607-01");
});

test("only planque, KIFF and tafs cloud over https get one", () => {
  assert.deepEqual([...OUR_HOSTS], ["planque.kiff.dev", "api.kiff.dev", "cloud.tafs.kiff.dev"]);
  for (const url of OURS) assert.ok(goesTo(url), url);
  for (const url of NOT_OURS) assert.ok(!goesTo(url), url);
  assert.ok(!goesTo(undefined));
});

test("each request to our hosts carries a fresh one once, follows no redirect, and keeps what it was given", async () => {
  const { calls, fetchFn } = seen();
  const f = traced(fetchFn);
  const sent = new Set();
  for (const url of OURS)
    for (let i = 0; i < 3; i++) {
      await f(url, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer t" }, body: "{}", credentials: "omit" });
      const call = calls.at(-1);
      const h = sentHeaders(call);
      const v = h.get(HEADER);
      assert.match(v, SHAPE, url);
      assert.ok(!sent.has(v), `${url}: the same trace twice`);
      sent.add(v);
      assert.equal(h.get("content-type"), "application/json");
      assert.equal(h.get("authorization"), "Bearer t");
      assert.equal(call.init.method, "POST");
      assert.equal(call.init.body, "{}");
      assert.equal(call.init.credentials, "omit");
      assert.equal(call.init.redirect, "error");
      // Never in the address.
      assert.ok(!String(call.input).includes(v.split("-")[1]));
    }
  // A request that asked not to follow a redirect keeps that.
  await f(OURS[0], { redirect: "manual" });
  assert.equal(calls.at(-1).init.redirect, "manual");
  // A Request object carries one too, with its own headers kept.
  await f(new Request(OURS[2], { method: "POST", headers: { accept: "application/json" }, body: "{}" }));
  const r = calls.at(-1).input;
  assert.ok(r instanceof Request);
  assert.match(r.headers.get(HEADER), SHAPE);
  assert.equal(r.headers.get("accept"), "application/json");
  assert.equal(r.redirect, "error");
});

test("one set before, and any tracestate or baggage, never goes anywhere", async () => {
  const { calls, fetchFn } = seen();
  const f = traced(fetchFn);
  for (const url of [...OURS, ...NOT_OURS]) {
    await f(url, { headers: { traceparent: BEFORE, tracestate: "vendor=abc", baggage: "user=someone", accept: "*/*" } });
    const h = sentHeaders(calls.at(-1));
    assert.notEqual(h.get(HEADER), BEFORE, url);
    assert.equal(h.get("tracestate"), null, url);
    assert.equal(h.get("baggage"), null, url);
    assert.equal(h.get("accept"), "*/*", url);
    if (goesTo(url)) assert.match(h.get(HEADER), SHAPE);
    else assert.equal(h.get(HEADER), null, url);
  }
});

test("any other request goes exactly as it was given", async () => {
  const { calls, fetchFn } = seen();
  const f = traced(fetchFn);
  for (const url of NOT_OURS) {
    const init = { method: "PUT", headers: { "x-amz-acl": "private" }, body: "b" };
    await f(url, init);
    const call = calls.at(-1);
    assert.equal(call.input, url);
    assert.equal(call.init, init, `${url}: the same init, untouched`);
    assert.equal(call.init.redirect, undefined);
  }
});

test("it goes on the global fetch once, however often it's installed", async () => {
  const { calls, fetchFn } = seen();
  const scope = { fetch: fetchFn };
  const first = installTrace(scope);
  assert.equal(installTrace(scope), first);
  await scope.fetch(OURS[0]);
  assert.equal(calls.length, 1);
  assert.match(sentHeaders(calls[0]).get(HEADER), SHAPE);
});

function files(dir, ext) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path, ext));
    else if (path.endsWith(ext)) out.push(path);
  }
  return out;
}

test("the service worker and the side panel, the extension's only pages, install it before anything they do", () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  assert.equal(manifest.background.service_worker, "src/sw.js");
  assert.equal(manifest.side_panel.default_path, "sidepanel/index.html");
  // A new page (a popup, an options page, an offscreen document) fails here until it installs the trace too.
  const pages = files(ROOT, ".html").map((p) => relative(ROOT, p)).filter((p) => !/^(e2e|test|store|node_modules)\//.test(p));
  assert.deepEqual(pages, ["sidepanel/index.html"]);
  for (const file of ["src/sw.js", "sidepanel/panel.js"]) {
    const code = readFileSync(join(ROOT, file), "utf8");
    const at = code.indexOf("\ninstallTrace();\n");
    assert.ok(at > 0, `${file}: installTrace() at the top level`);
    const body = code.slice(code.lastIndexOf("\nimport ", at));
    const firstUse = body.search(/\bfetch\(|\bnew (Shots|Looks|Coach)\(|openServed\(/);
    assert.ok(firstUse > body.indexOf("installTrace();"), `${file}: installed before any request is made`);
  }
});

test("only trace.js makes or names the trace headers", () => {
  const found = [];
  for (const dir of ["src", "sidepanel"])
    for (const path of files(join(ROOT, dir), ".js")) {
      if (path.endsWith("/trace.js")) continue;
      const code = readFileSync(path, "utf8");
      if (/["'`](traceparent|tracestate|baggage)["'`]|newTraceparent|NEVER_PASSED_ON/i.test(code)) found.push(relative(ROOT, path));
    }
  assert.deepEqual(found, []);
});
