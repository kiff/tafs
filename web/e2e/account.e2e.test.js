// Account › KIFF account, end to end against the fake: the account's name, id, who is signed in and its zone from KIFF's
// own fields; Download my data started with the person's own proof alone, read while preparing, and saved from the
// one-minute link of a fresh read; an admin's whole-account export left to the phone or computer; Delete account saying where
// it's done and sending nothing; Legal's links.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "../fake/server.mjs";

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

function fresh(over = {}) {
  Object.assign(fake.state, { sent: [], meCapabilities: undefined, dataExport: { status: "none" }, dataExportOff: false, dataExportReads: 1, dataExportFail: undefined }, over);
}

async function kiffAccount() {
  const ctx = await browser.newContext({ locale: "en-GB", timezoneId: "Europe/Paris", acceptDownloads: true });
  const p = await ctx.newPage();
  const problems = [], calls = [];
  p.on("pageerror", (e) => problems.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("#side-account");
  p.on("request", (r) => { if (/\/fake\/(cloud|kiff|planque)\//.test(r.url())) calls.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await p.click("#side-account");
  await p.waitForSelector("#consent-given");
  assert.match(await p.textContent("#kiff-account"), /KIFF account\s*Fake Shop/);
  await p.click("#kiff-account");
  await p.waitForSelector("main.account-page");
  // The page draws at once and fills in KIFF's /v1/me when it answers: wait for the account's name before reading it.
  await p.waitForFunction(() => /Fake Shop/.test(document.querySelector("#account-name")?.textContent ?? ""));
  return { ctx, p, problems, calls };
}

const real = (problems) => problems.filter((x) => !/^Failed to load resource/.test(x));

test("the KIFF account page: name, id, who is signed in, the zone; Download my data starts with the own proof alone and saves from a fresh link", async () => {
  fresh();
  const { ctx, p, problems, calls } = await kiffAccount();
  assert.equal(await p.textContent("h1"), "KIFF account");
  assert.match(await p.textContent("#account-name"), /KIFF account\s*Fake Shop/);
  assert.match(await p.textContent("#account-id"), /Account id\s*fake-shop/);
  assert.match(await p.textContent("#signed-in-as"), /you@example\.com/);
  assert.match(await p.textContent("#account-zone"), /Time zone\s*Europe\/Paris/);
  assert.match(await p.textContent("main"), /Download my data.*Your chats and notes/s);
  await p.click("#download-my-data");
  await p.waitForSelector("#download-preparing");
  const start = fake.state.sent.find((x) => x.route === "data-export/start");
  assert.deepEqual(start, { route: "data-export/start", keys: ["planque_signatures"], proofs: ["mine"], mine: true }, "the own proof, checked as planque checks it, and nothing else");
  assert.match(await p.textContent("main"), /You can leave this screen/);
  // Read again while it prepares, until ready.
  await p.waitForSelector("#download-ready", { timeout: 15_000 });
  assert.equal(await p.textContent("#download-ready"), "Ready · 48.2 MB");
  // Save reads again for a fresh link, then downloads from it alone.
  await p.route("https://downloads.example/**", (r) => r.fulfill({ status: 200, headers: { "content-type": "application/zip", "content-disposition": "attachment" }, body: "PK" }));
  const reads = fake.state.sent.filter((x) => x.route === "data-export/read").length;
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#download-save")]);
  assert.equal(download.url(), "https://downloads.example/exp_1");
  assert.equal(fake.state.sent.filter((x) => x.route === "data-export/read").length, reads + 1, "one fresh read at the click");
  assert.ok(calls.every((c) => /^GET /.test(c) || c === "POST /fake/cloud/v1/me/data-export"), calls.join("\n"));
  assert.ok(!calls.some((c) => /planque/.test(c)), "the proof goes to tafs cloud, which forwards it; the page calls planque for nothing");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("an admin's download is the whole account's: no Start here, the phone-or-Mac line, and nothing sent", async () => {
  fresh({ meCapabilities: ["account.export", "account.delete", "cards.manage"] });
  const { ctx, p, problems } = await kiffAccount();
  await p.waitForSelector("#download-elsewhere");
  assert.equal(await p.$("#download-my-data"), null);
  assert.equal(fake.state.sent.filter((x) => x.route === "data-export/start").length, 0);
  // A whole-account zip started on the phone is saved here once ready.
  fake.state.dataExport = { status: "ready", at: "2026-12-19T15:00:00.000Z", size: 12, url: "https://downloads.example/exp_1" };
  await p.click("#back");
  await p.click("#kiff-account");
  await p.waitForSelector("#download-save");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});

test("Delete account says where it's done and sends nothing; a session that may not delete has no row; off, no Download my data", async () => {
  fresh({ dataExportOff: true });
  const { ctx, p, problems, calls } = await kiffAccount();
  const before = calls.length;
  await p.click("#delete-account");
  assert.match(await p.textContent("#delete-elsewhere"), /This computer doesn't delete accounts/);
  assert.deepEqual(calls.slice(before).filter((c) => !/^GET /.test(c)), [], "nothing sent");
  assert.equal(await p.$("#download-my-data"), null);
  await ctx.close();
  fresh({ meCapabilities: ["cards.manage"] });
  const second = await kiffAccount();
  await second.p.waitForSelector("#download-my-data");
  assert.equal(await second.p.$("#delete-account"), null);
  assert.deepEqual(real([...problems, ...second.problems]), []);
  await second.ctx.close();
});

test("a refused start says why under the row; Legal's links open tafs's own pages", async () => {
  fresh({ dataExportFail: 403 });
  const { ctx, p, problems } = await kiffAccount();
  await p.click("#download-my-data");
  await p.waitForSelector("#download-why");
  assert.equal(await p.textContent("#download-why"), "Your role on this account doesn't allow this.");
  await p.click("#back");
  assert.equal(await p.getAttribute("#legal-terms", "href"), "https://kiff.dev/tafs/terms");
  assert.equal(await p.getAttribute("#legal-privacy", "href"), "https://kiff.dev/tafs/privacy");
  assert.equal(await p.getAttribute("#legal-terms", "rel"), "noopener noreferrer");
  assert.deepEqual(real(problems), []);
  await ctx.close();
});
