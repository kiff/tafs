// The accessibility pass, end to end against the fake, ahead of the VoiceOver check on the published page: on every
// screen, each control a person can reach has a name a screen reader reads, the page has one main landmark and a
// heading, no element is pulled ahead of the reading order (`tabindex` above 0), every dialog is named, and the page's
// language is set.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve, defaultHolds } from "../fake/server.mjs";

let browser, fake;
before(async () => {
  fake = await serve(0);
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

/** What a screen reader would miss on the page now: each finding names the element. */
async function findings(p) {
  return p.evaluate(() => {
    const out = [];
    const name = (el) => {
      const label = el.getAttribute("aria-label") || (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
      const own = el.labels?.length ? [...el.labels].map((l) => l.textContent).join(" ") : "";
      return (label || own || el.textContent || el.getAttribute("title") || el.getAttribute("placeholder") || el.value || "").trim();
    };
    const shown = (el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed";
    for (const el of document.querySelectorAll("button, a[href], input, select, textarea, [role=button], [tabindex]")) {
      if (!shown(el) || el.type === "hidden") continue;
      if (!name(el)) out.push(`no name: <${el.tagName.toLowerCase()} id="${el.id}" class="${el.className}">`);
      if (Number(el.getAttribute("tabindex")) > 0) out.push(`tabindex above 0: ${el.tagName} ${el.id}`);
    }
    for (const el of document.querySelectorAll("[role=dialog], [role=alertdialog]")) if (!name(el)) out.push(`unnamed dialog ${el.className}`);
    for (const el of document.querySelectorAll("svg")) if (shown(el) && !el.getAttribute("aria-label") && !el.querySelector("title") && el.getAttribute("aria-hidden") !== "true" && el.getAttribute("role") !== "presentation") out.push("svg with no name");
    if (document.querySelectorAll("main").length !== 1) out.push(`${document.querySelectorAll("main").length} main landmarks`);
    if (!document.querySelector("h1, h2")) out.push("no heading");
    if (!document.documentElement.lang) out.push("no page language");
    return out;
  });
}

test("every screen: each control named, one main landmark, a heading, no tabindex above 0, dialogs named", async () => {
  fake.state.holds = defaultHolds();
  fake.state.aiConsent = "given";
  const ctx = await browser.newContext({ locale: "en-US" });
  const p = await ctx.newPage();
  const seen = {};
  const check = async (screen) => { seen[screen] = await findings(p); };
  await p.goto(`${fake.url}/web/?fake`);
  await p.waitForSelector("#continue");
  await check("welcome");
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.waitForSelector("#lets-go");
  await check("connected");
  await p.click("#lets-go");
  await p.waitForSelector("#onboarding-next");
  await check("How tafs works' cards");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  await check("home");
  await p.click("tr[data-taf]");
  await p.waitForSelector("#message");
  await check("a taf's chat");
  await p.click("#tab-card");
  await p.waitForSelector("#card-rules");
  await check("a taf's Card");
  await p.click("#side-coach");
  await p.waitForSelector("#message");
  await check("Coach's chat");
  await p.click("#side-overview");
  await p.waitForSelector("#side-needsYou");
  await p.click("#side-needsYou");
  await p.waitForSelector("[data-hold]");
  await check("Needs you");
  await p.locator("[data-hold=exc_refund_1] button.refuse").click();
  await p.waitForSelector("#refuse-confirm");
  await check("Refuse asked first");
  await p.click("#refuse-cancel");
  await p.click("#pair");
  await p.waitForSelector("#check-code");
  await check("Add this computer");
  await ctx.close();
  const missed = Object.entries(seen).filter(([, f]) => f.length);
  assert.deepEqual(missed, [], JSON.stringify(Object.fromEntries(missed), null, 1));
});
