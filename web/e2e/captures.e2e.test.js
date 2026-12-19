// The web's side of each module's comparison with the iPad: every main screen at the iPad's capture size (a 13-inch iPad
// in portrait, 1032 × 1376 at 2×, as ios.yml's screenshots), light and
// dark, against the local fake, saved where TAFS_WEB_CAPTURES points (the Web workflow uploads them). Nothing is asserted
// about the look here: the captures go beside the iPad's, for the owner's eye. A screen that doesn't open fails the test.

import { test, before, after } from "node:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "../fake/server.mjs";

const out = process.env.TAFS_WEB_CAPTURES;
let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

async function signedIn(colorScheme) {
  const ctx = await browser.newContext({ locale: "en-US", colorScheme, viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(`${fake.url}/web/?fake`);
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p };
}

for (const scheme of ["light", "dark"]) {
  test(`the main screens, ${scheme}: Overview, Needs you, a taf, Coach, Account`, { skip: !out }, async () => {
    mkdirSync(out, { recursive: true });
    const { ctx, p } = await signedIn(scheme);
    const shot = (name) => p.screenshot({ path: join(out, `web-${name}-${scheme}.png`) });
    // Close what's new, if it's over Home, so the Overview itself is captured.
    if (await p.locator("#consent-not-now").count()) await p.click("#consent-not-now");
    await shot("overview");
    await p.click("#side-needsYou");
    await p.waitForSelector(".needs-you-screen");
    await shot("needs-you");
    await p.click("#side-overview");
    await p.waitForSelector("tr[data-taf]");
    await p.click("tr[data-taf]");
    await p.waitForSelector(".taf-tabs, [role='tablist']");
    await shot("taf");
    await p.click("#side-coach");
    await p.waitForSelector(".chat-title");
    await shot("coach");
    await p.click("#side-account");
    await p.waitForTimeout(300);
    await shot("account");
    await ctx.close();
  });
}
