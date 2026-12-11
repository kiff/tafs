// End to end: Global Privacy Control in a run's own tabs (docs/chrome.md, "Asking sites not to sell or share"). With this Chrome's
// own answered yes to `ask_no_sale` at tafs cloud (the fake's GET /v1/me/chromes/choices, vectors/chrome-choices.json's shape),
// read once as the run starts, every request of the run's tab carries `Sec-GPC: 1`, which the fixture server's log shows, and the
// page's own `navigator.globalPrivacyControl` reads true. A tab of the person's own on the same site carries neither, and with no
// yes (unanswered, or no answer at all) the run's tab carries neither either.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, until, tabAt } from "./harness.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (skip) return;
  h = await start({ cloud: true });
  await until(() => h.cloud.claimed, "the KIFF device's claim", 15_000);
});

after(async () => {
  if (h) await h.close();
});

/** tafs cloud's answer for this Chrome: its own entry, to the words this build knows, answered or not. */
function choices({ answered = true, ask = true } = {}) {
  const at = "2026-12-08T16:00:00.000Z";
  return {
    chromes: [{ chrome_id: h.planque.chromeId, name: "e2e", answered, ...(answered ? { answered_at: at } : {}), version: "2", changed_at: answered ? at : null, choices: { ask_no_sale: ask, go_on_after_you: false } }],
    words: {},
  };
}

/** A run opened on shop.test's `/controls?case=<name>`: the server's log of that page's requests, and the page in its tab. */
async function runAt(name) {
  const url = h.sites.url("shop.test", "/controls?case=" + name);
  const r = await h.planque.sendStep({ op: "open", run: newRun(name), url });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const asked = h.sites.agents.filter((x) => x.hit === "shop.test /controls?case=" + name);
  assert.ok(asked.length >= 1, "the run's page was asked for");
  return { asked, tab: await until(() => tabAt(h, url), "the run's tab") };
}

const readsGpc = (page) => page.evaluate(() => navigator.globalPrivacyControl === true);

test("with this Chrome's yes, the run's tab sends Sec-GPC: 1 and its page reads globalPrivacyControl; the person's own tab does neither", { skip }, async () => {
  h.cloud.chromeChoices = choices();
  const { asked, tab } = await runAt("gpc-yes");
  for (const x of asked) assert.equal(x.gpc, "1", "every request of the run's page");
  assert.ok(asked.every((x) => /KIFF-User\/1/.test(x.ua)), "beside the agent's User-Agent");
  await until(() => readsGpc(tab).catch(() => false), "the page's navigator.globalPrivacyControl", 5000);
  assert.ok(h.cloud.requests.includes("GET " + "cloud.tafs.kiff.dev" + " /v1/me/chromes/choices"), "read at tafs cloud");
  // The same site in a tab of the person's own, while the run lives: neither.
  const own = await h.context.newPage();
  try {
    await own.goto(h.sites.url("shop.test", "/controls?case=gpc-own-tab"));
    const mine = h.sites.agents.filter((x) => x.hit === "shop.test /controls?case=gpc-own-tab");
    assert.ok(mine.length >= 1 && mine.every((x) => x.gpc === null), "no Sec-GPC from the person's tab");
    assert.equal(await readsGpc(own), false, "no globalPrivacyControl in the person's tab");
  } finally {
    await own.close();
  }
});

test("with no yes, unanswered or unread, the run's tab sends no Sec-GPC and its page doesn't read globalPrivacyControl", { skip }, async () => {
  for (const [name, answer] of [["gpc-unanswered", choices({ answered: false })], ["gpc-no", choices({ ask: false })], ["gpc-unread", null]]) {
    h.cloud.chromeChoices = answer;
    const { asked, tab } = await runAt(name);
    assert.ok(asked.every((x) => x.gpc === null), name + ": no Sec-GPC");
    assert.equal(await readsGpc(tab), false, name + ": no globalPrivacyControl");
  }
});
