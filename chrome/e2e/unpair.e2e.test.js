// End to end: the side panel's Unpair follows the shared sign-out flow (contracts/flows/sign-out.json, docs/chrome.md "Unpair").
// The KIFF session ends first, with its own bearer, and KIFF's answer decides: only a 2xx or a 401 ends it, and only then is
// planque told and this Chrome wiped. Any other answer, or none, keeps the pairing and the session, sends planque nothing, and
// the panel says why in the app's words. The fake KIFF (planque.mjs `FakeCloud`) answers each logout as the test sets.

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

const state = () => h.inPanel("chrome.storage.session.get('state').then((x) => x.state || null)");
const unpairsToPlanque = () => h.planque.requests.filter((r) => r === "POST /v1/extension/unpair").length;

/** Unpair pressed in the panel, its confirm answered yes. */
async function pressUnpair() {
  await h.inPanel(`(() => { window.confirm = () => true; document.getElementById("unpair").click(); return true; })()`);
}

/** The panel's line for an Unpair that didn't go through, with `why` (a catalog key) as the reason. */
const notDone = (why) =>
  h.inPanel(`chrome.i18n.getMessage("unpair_not_done", [chrome.i18n.getMessage("unpair_what"), chrome.i18n.getMessage(${JSON.stringify(why)})])`);

for (const [answer, why] of [[503, "kiff_error_down"], [403, "kiff_error_not_allowed"], ["drop", "kiff_error_offline"]]) {
  test(`KIFF answering the logout with ${answer}: still paired, with its session, planque not told, and the panel says why`, { skip }, async () => {
    const bearer = "Bearer " + h.cloud.token;
    const asked = h.cloud.logouts.length;
    const told = unpairsToPlanque();
    h.cloud.logoutAnswer = answer;
    const said = await notDone(why);
    await h.inPanel(`(() => { document.getElementById("unpairNote").textContent = ""; return true; })()`);
    await pressUnpair();
    await until(() => h.inPanel(`(() => { const n = document.getElementById("unpairNote"); return !n.hidden && n.textContent === ${JSON.stringify(said)}; })()`), "the panel's line", 15_000);
    // KIFF was asked with the session's own bearer: the session asked about is the one kept. (A connection dropped with no
    // answer can be sent again by Chrome's network stack itself, so the count isn't one there.)
    const sent = h.cloud.logouts.slice(asked);
    assert.ok(sent.length >= 1 && sent.every((b) => b === bearer), JSON.stringify(sent));
    if (answer !== "drop") assert.equal(sent.length, 1);
    assert.equal(unpairsToPlanque(), told, "planque is told only once KIFF ended the session");
    const s = await state();
    assert.equal(s.paired, true, "still paired");
    assert.equal(await h.inPanel("document.getElementById('pair').hidden"), true, "the panel doesn't ask for a code");
  });
}

test("KIFF answering the logout with 204: planque is told, and this Chrome is wiped and asks for a code", { skip }, async () => {
  // The bearer of the session kept through the tests above: it's still this one.
  const bearer = "Bearer " + h.cloud.token;
  const asked = h.cloud.logouts.length;
  const told = unpairsToPlanque();
  h.cloud.logoutAnswer = 204;
  await pressUnpair();
  await until(async () => (await state())?.paired === false, "the extension to say it's unpaired", 15_000);
  assert.equal(h.cloud.logouts[asked], bearer, "the kept session is the one ended");
  assert.equal(unpairsToPlanque(), told + 1, "planque is told once");
  await until(() => h.inPanel("document.getElementById('pair').hidden === false"), "the panel's code field");
  assert.equal(await h.inPanel("document.getElementById('unpairNote').hidden"), true, "no line: it went through");
});

test("KIFF answering the logout with 401 (the session had already ended): wiped too", { skip }, async () => {
  h.planque.newCode();
  h.cloud.claimed = false;
  await pairNow(h);
  await until(() => h.cloud.claimed, "the KIFF device's claim", 15_000);
  const told = unpairsToPlanque();
  h.cloud.logoutAnswer = 401;
  await pressUnpair();
  await until(async () => (await state())?.paired === false, "the extension to say it's unpaired", 15_000);
  assert.equal(unpairsToPlanque(), told + 1, "planque is told once");
});
