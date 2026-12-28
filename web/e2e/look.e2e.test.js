// The iPad's look where only the eye would catch it: Coach's chat sits on Coach mode's own wash (Theme.coachWash), light
// and dark, with its messages, not only while it loads.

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

for (const [scheme, wash] of [["light", "rgb(238, 243, 255)"], ["dark", "rgb(26, 32, 51)"]]) {
  test(`Coach's chat, with its messages, is on Coach's wash (${scheme})`, async () => {
    const ctx = await browser.newContext({ locale: "en-US", colorScheme: scheme });
    const p = await ctx.newPage();
    await p.goto(`${fake.url}/web/?fake`);
    await p.check("#consent");
    await p.click("#continue");
    await p.click("#approve");
    await p.click("#lets-go");
    await p.click("#onboarding-skip");
    await p.waitForSelector("tr[data-taf]");
    if (await p.locator("#consent-not-now").count()) await p.click("#consent-not-now");
    await p.click("#side-coach");
    await p.waitForSelector("main.coach-chat .msg");
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("detail")).backgroundColor), wash);
    await ctx.close();
  });
}

test("Account's Theme, as the iPad's: Dark turns a light system's page dark, and a reload keeps it; System gives it back", async () => {
  const ctx = await browser.newContext({ locale: "en-US", colorScheme: "light" });
  const p = await ctx.newPage();
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  if (await p.locator("#consent-not-now").count()) await p.click("#consent-not-now");
  const ground = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(await ground(), "rgb(251, 247, 238)");
  await p.click("#side-account");
  await p.click('[data-theme-choice="dark"]');
  assert.equal(await ground(), "rgb(20, 19, 17)");
  assert.equal(await p.getAttribute('[data-theme-choice="dark"]', "aria-selected"), "true");
  await p.reload();
  await p.waitForSelector("#sidebar");
  assert.equal(await ground(), "rgb(20, 19, 17)", "kept in this browser");
  await p.click("#side-account");
  await p.click('[data-theme-choice="system"]');
  assert.equal(await ground(), "rgb(251, 247, 238)");
  await ctx.close();
});
