// End to end: the panel's first run (docs/chrome.md, "The first run"), in the real side panel paired with the fake planque and
// tafs cloud. Right after pairing, a walkthrough over the panel: how tafs works here, the page in front, then ready. Each step's
// heading takes the focus, never a button. Done closes it for good on this pairing, a new panel doesn't show it again, Settings
// opens it again, and with the page already allowed its page step is left out. An unpair wipes it, so a new pairing shows it.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, until, pairNow } from "./harness.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (!skip) {
    h = await start({ cloud: true });
    await until(() => h.cloud.claimed, "the KIFF device's claim", 15_000);
  }
});

after(async () => {
  if (h) await h.close();
});

/** The text of the panel's element `selector`, or null when it isn't there or is hidden. */
function shown(selector) {
  return h.inPanel(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el && !el.closest("[hidden]") ? el.textContent : null; })()`);
}

const press = (id) => h.inPanel(`(document.getElementById(${JSON.stringify(id)}).click(), true)`);
const focused = () => h.inPanel("document.activeElement && document.activeElement.id");
const words = (key, ...subs) => h.inPanel(`chrome.i18n.getMessage(${JSON.stringify(key)}, ${JSON.stringify(subs)})`);

/** The step on show: its counter, heading and which of the three parts is drawn, once the heading has the focus. */
async function step(n, total, title) {
  await until(async () => (await shown("#firstRunStep")) === (await words("onboard_step", String(n), String(total))), `step ${n} of ${total}`);
  assert.equal(await shown("#firstRunTitle"), await words(title));
  await until(async () => (await focused()) === "firstRunTitle", `step ${n}'s heading focused`);
}

test("right after pairing: step 1, then the page question, then ready with what was chosen; Done closes it for good", { skip }, async () => {
  await until(async () => (await shown("#firstRun")) !== null, "the first run over the panel");
  await step(1, 3, "onboard_how_title");
  assert.equal(await shown("#firstRunHow li:nth-child(2)"), await words("onboard_run_tabs"));
  assert.equal(await shown("#firstRunHow li:nth-child(3)"), await words("onboard_reopen"));
  await press("firstRunNext");
  await step(2, 3, "page_consent_title");
  assert.equal(await shown("#firstRunPage li:nth-child(4)"), await words("onboard_runs_dont_need"));
  await press("firstRunNotNow");
  await step(3, 3, "onboard_ready_title");
  assert.equal(await shown("#firstRunChosen"), await words("page_consent_off"), "Not now reads as off, in Settings' words");
  assert.equal(await shown("#firstRunCoach"), await words("coach_empty_title"));
  assert.equal(await shown("#firstRunSetup"), await words("setup_taf"));
  await press("firstRunDone");
  await until(async () => (await shown("#firstRun")) === null, "closed");
  // Kept with the pairing: a new panel doesn't show it again.
  await h.inPanel("(location.reload(), true)").catch(() => {});
  await until(() => h.inPanel("typeof document.getElementById('firstRunNext')?.onclick === 'function'"), "the panel again");
  await until(async () => (await shown("#paired")) !== null, "the paired panel");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(await shown("#firstRun"), null, "not shown again on this pairing");
});

test("Settings opens it again; with the page allowed in step 2, ready says so, and the page step is then left out", { skip }, async () => {
  await press("menuSettings");
  await until(async () => (await shown("#firstRunAgain")) !== null, "Settings' row");
  assert.equal(await shown("#firstRunAgain"), await words("onboard_how_title"));
  await press("firstRunAgain");
  await step(1, 3, "onboard_how_title");
  await press("firstRunNext");
  await step(2, 3, "page_consent_title");
  await press("firstRunAllow");
  await step(3, 3, "onboard_ready_title");
  assert.equal(await shown("#firstRunChosen"), await words("settings_reads_on"), "Allow reads as on once it holds");
  await press("firstRunDone");
  await until(async () => (await shown("#firstRun")) === null, "closed");
  await press("firstRunAgain");
  await step(1, 2, "onboard_how_title");
  await press("firstRunNext");
  await step(2, 2, "onboard_ready_title");
  await press("firstRunDone");
  await press("pageConsentStop");
});

test("an unpair wipes it: the next pairing shows it again", { skip }, async () => {
  h.cloud.logoutAnswer = 401;
  await h.inPanel(`(() => { window.confirm = () => true; document.getElementById("unpair").click(); return true; })()`);
  await until(async () => (await h.inPanel("chrome.storage.session.get('state').then((x) => x.state || null)"))?.paired === false, "unpaired", 15_000);
  assert.equal(await shown("#firstRun"), null, "not over the pairing screen");
  h.planque.newCode();
  h.cloud.claimed = false;
  await pairNow(h);
  await until(async () => (await shown("#firstRun")) !== null, "the first run again", 15_000);
  await step(1, 3, "onboard_how_title");
  await press("firstRunSkip");
  await until(async () => (await shown("#firstRun")) === null, "Skip closes it");
});
