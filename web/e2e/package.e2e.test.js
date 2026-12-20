// The package, end to end: what tafs.kiff.dev would serve, at a site's root, signs in and draws Home. The stand-in KIFF
// and tafs cloud stay the local fake's, reached on the same origin under /fake/ as the page's `?fake` hosts expect.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { chromium } from "playwright";
import { serve } from "../fake/server.mjs";
import { pack, check, files } from "../scripts/package.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
let browser, fake, site, out, served;

before(async () => {
  out = await mkdtemp(join(tmpdir(), "tafs-web-"));
  served = await pack(out);
  fake = await serve(0);
  site = await new Promise((resolve) => {
    const s = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://x");
      // The stand-in services, forwarded as they are.
      if (url.pathname.startsWith("/fake/")) {
        const body = await new Promise((r) => { const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => r(Buffer.concat(parts))); });
        const headers = { ...req.headers };
        delete headers.host;
        const got = await fetch(fake.url + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body, redirect: "manual" });
        const location = got.headers.get("location");
        res.writeHead(got.status, { "content-type": got.headers.get("content-type") ?? "text/plain", ...(location ? { location } : {}) });
        return res.end(Buffer.from(await got.arrayBuffer()));
      }
      // The package alone: nothing outside it is served.
      const path = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
      if (!served.includes(path)) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" });
      res.end(await readFile(join(out, path)));
    });
    s.listen(0, "127.0.0.1", () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  site?.s.close();
  fake?.server.close();
  if (out) await rm(out, { recursive: true, force: true });
});

test("the package, served at a site's root, signs in and draws Home, with no file missing", async () => {
  const ctx = await browser.newContext({ locale: "fr-FR" });
  const p = await ctx.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("response", (r) => { if (r.status() === 404 && !r.url().includes("/fake/")) problems.push("404 " + r.url()); });
  await p.goto(`${site.url}/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  assert.equal(await p.evaluate(() => document.documentElement.lang), "fr", "the words load from the package");
  assert.deepEqual(problems, []);
  await ctx.close();
});

test("the package holds the page, its imports and the words, and nothing from tests or the fake", () => {
  assert.ok(served.includes("index.html") && served.includes("src/app.js") && served.includes("chrome/src/kiff.js"));
  assert.ok(served.includes("app/strings/en/common.json"));
  assert.ok(!served.some((p) => /(^|\/)(test|e2e|fake|scripts)\//.test(p) || p.includes("manifest.json") || p.startsWith("chrome/src/background")));
});

test("the check finds a file the package leaves out, reading each served file from where it's written from", async () => {
  const list = await files();
  assert.deepEqual(await check(list), []);
  const without = list.filter((f) => f.to !== "chrome/src/sites.js");
  assert.deepEqual(await check(without), ["chrome/src/sites.js"]);
});
