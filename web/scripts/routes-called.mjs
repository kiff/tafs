// The other half of the web's route list (contracts/web-cloud-routes.json): every route on it, with each of its methods, is
// called by the web somewhere in its end-to-end tests. The fake writes what was called to the folder named by
// TAFS_WEB_ROUTES_LOG, one file per test process; run after them, this fails on a listed route or method nobody calls, so the
// list holds what the web calls and no more (a call off the list already failed its test, in the fake).
//
//   TAFS_WEB_ROUTES_LOG=<dir> node --test e2e/*.e2e.test.js && node scripts/routes-called.mjs <dir>

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The listed routes and methods no test called: `METHOD /path`, in the list's order. */
export function neverCalled(routes, calledLines) {
  const called = new Set(calledLines.map((l) => l.trim()).filter(Boolean));
  return routes.flatMap((r) => r.methods.map((m) => `${m} ${r.path}`)).filter((k) => !called.has(k));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: node scripts/routes-called.mjs <the folder TAFS_WEB_ROUTES_LOG named>");
    process.exit(2);
  }
  const lines = readdirSync(dir).filter((f) => f.endsWith(".txt")).flatMap((f) => readFileSync(path.join(dir, f), "utf8").split("\n"));
  const { routes } = JSON.parse(readFileSync(path.join(ROOT, "contracts", "web-cloud-routes.json"), "utf8"));
  const missing = neverCalled(routes, lines);
  if (missing.length) {
    console.error(`On contracts/web-cloud-routes.json but called by no end-to-end test (take it off the list, or test the page that calls it):\n  ${missing.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`all ${routes.length} routes of contracts/web-cloud-routes.json, every method, called by the web's end-to-end tests`);
}
