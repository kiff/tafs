import { test } from "node:test";
import assert from "node:assert/strict";
import { hostsFor, HOSTS, RETURN } from "../src/config.js";
import { sessionWatch } from "../src/session.js";
import { escaped, refusalWords } from "../src/cloud.js";
import { browserName } from "../src/names.js";
import { memoryStore } from "../../chrome/src/store.js";
import { site, legal } from "../src/ui/legal.js";

const loc = (href) => { const u = new URL(href); return { hostname: u.hostname, origin: u.origin, pathname: u.pathname, search: u.search }; };

test("the hosts are KIFF's, tafs cloud's and planque's; only this machine with ?fake points at the fake", () => {
  assert.deepEqual(hostsFor(loc("https://tafs.kiff.dev/")), { ...HOSTS, back: RETURN, pairing: true });
  assert.deepEqual(hostsFor(loc("https://tafs.kiff.dev/?fake")), { ...HOSTS, back: RETURN, pairing: true }, "no page off this machine can move the hosts");
  assert.equal(hostsFor(loc("https://tafs.kiff.dev/")).pairing, true, "Add this computer is offered: KIFF takes a web pairing since cloud#833");
  assert.deepEqual(hostsFor(loc("http://127.0.0.1:8787/web/?fake")), { kiff: "http://127.0.0.1:8787/fake/kiff", cloud: "http://127.0.0.1:8787/fake/cloud", planque: "http://127.0.0.1:8787/fake/planque", back: "http://127.0.0.1:8787/web/?fake", pairing: true,
    receiptSigner: "0x2c7536e3605d9c16a7a3d7b1898e529396a65c23" });
  // Off the fake, no receipt signer but KIFF's: the hosts carry none.
  assert.equal(hostsFor(loc("https://tafs.kiff.dev/?fake")).receiptSigner, undefined);
  assert.equal(HOSTS.planque, "https://planque.kiff.dev", "planque's own base, as every app signs it");
  assert.deepEqual(hostsFor(loc("http://localhost:8787/web/")).kiff, HOSTS.kiff);
});

test("the session's watch: the first 401 for the session in use ends it, once", async () => {
  let ended = 0;
  const store = memoryStore();
  const watch = sessionWatch({ store, onEnded: () => ended++ });
  await watch.keep({ token: "a", tenant: "t" });
  assert.equal(await watch.read(200, "a"), false);
  assert.equal(await watch.read(403, "a"), false, "only a 401 ends it");
  assert.equal(await watch.read(401, "old"), false, "a refusal of a session since replaced changes nothing");
  assert.equal(await watch.read(401, "a"), true);
  assert.equal(await watch.read(401, "a"), false);
  assert.equal(ended, 1);
  assert.equal(await store.get("session"), undefined);
});

test("an id in a path is escaped as every app escapes it", () => {
  assert.equal(escaped("taf-1"), "taf-1");
  assert.equal(escaped("me@acme"), "me@acme");
  assert.equal(escaped("a/b"), "a%2Fb");
  // A step up is never an id: `..` would take a taf's halt to every taf's, and escaped dots are read as dots too.
  assert.equal(new URL("https://x.test/v1/tafs/%2E%2E/halt").pathname, "/v1/halt");
  for (const bad of ["", ".", "..", undefined, 3]) assert.throws(() => escaped(bad), RangeError, String(bad));
  assert.equal(escaped("..."), "...");
  assert.equal(escaped("a..b"), "a..b");
});

test("a refusal's words: tafs cloud's, else its error, else the app's line with the status", () => {
  const w = (k, v) => `${k}:${v.status}`;
  assert.equal(refusalWords(409, { words: "W", error: "e" }, w), "W");
  assert.equal(refusalWords(409, { error: "e" }, w), "e");
  assert.equal(refusalWords(409, null, w), "error.cloud_answered:409");
});

test("this browser names itself by its browser and system", () => {
  assert.equal(browserName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"), "Chrome · macOS");
  assert.equal(browserName("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"), "Chrome · Android");
  assert.equal(browserName("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"), "Firefox · Windows");
  assert.equal(browserName(""), "Browser");
});

test("the legal pages, in the page's language where kiff.dev has one", () => {
  assert.equal(legal.tafsTerms("fr"), "https://kiff.dev/fr/tafs/terms");
  assert.equal(legal.kiffPrivacy("pt-BR"), "https://kiff.dev/pt-br/privacy");
  assert.equal(legal.kiffTerms("en"), "https://kiff.dev/terms");
  assert.equal(site("zh-Hant"), "zh");
});

test("every path the web builds escapes its ids one way: no encodeURIComponent but in a query's value", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const dir = new URL("../src/", import.meta.url);
  const files = [...(await readdir(dir)).map((f) => f), ...(await readdir(new URL("ui/", dir))).map((f) => `ui/${f}`)].filter((f) => f.endsWith(".js"));
  const loose = [];
  for (const f of files) {
    const text = await readFile(new URL(f, dir), "utf8");
    for (const m of text.matchAll(/encodeURIComponent\(/g)) {
      // A query's value (`?name=${…}`, `&name=${…}`) may be; a path's segment never is.
      if (!/[?&][a-z_]+=\$\{$/.test(text.slice(Math.max(0, m.index - 20), m.index))) loose.push(`${f}:${text.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(loose, []);
});
