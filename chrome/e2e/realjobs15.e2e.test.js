// Real jobs, batch 15: the side panel while a taf works (docs/chrome.md, "The side panel"). The panel's list of tafs is read when
// it's shown and when this Chrome's connections change; a run can start before the list has its taf (tafs cloud didn't have the
// taf's agent yet when the list was read). The panel then said "No taf works in this Chrome yet" above the card of a taf at
// work. Now that line never shows while a run works, and a run whose taf the list doesn't have reads the list again, once.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { playwright, start, newRun, until } from "./harness.mjs";

const skip = !playwright;
let h;

before(async () => {
  if (skip) return;
  h = await start({ cloud: true });
  h.sites.serve("shop.test", (req, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><title>Shop</title><h1>Shop</h1>"));
  // tafs cloud doesn't know the connection's agent yet: the panel's list, read again on the connections' change, is empty.
  h.cloud.agent = "agt_not_yet";
  await h.planque.sendConnections([{ ...(await h.planque.connection()), name: "Chrome test" }]);
  await until(() => h.inPanel(`!document.getElementById("noTaf").hidden`), "the panel's no-taf line, with no taf listed");
});

after(async () => {
  if (h) await h.close();
});

const noTafShown = () => h.inPanel(`!document.getElementById("noTaf").hidden || !document.getElementById("noTafNext").hidden`);
const cards = () => h.inPanel(`document.querySelectorAll("#runs article.run").length`);

async function open(run) {
  const r = await h.planque.sendStep({ op: "open", run, url: h.sites.url("shop.test", "/") });
  assert.equal(r.ok, true, JSON.stringify(r.error));
}

test("while a taf works, the panel never says no taf works here, even before its list has the taf", { skip }, async () => {
  const run = newRun("panel-working-unlisted");
  await open(run);
  await until(async () => (await cards()) === 1, "the run's card");
  assert.equal(await noTafShown(), false, "the no-taf line above a taf at work");
  h.planque.stopRun(run);
  await until(async () => (await cards()) === 0, "no live run");
  await until(noTafShown, "the no-taf line back once nothing works and nothing is listed");
});

test("a run whose taf the panel's list doesn't have reads the list again: the taf is listed and offered", { skip }, async () => {
  // tafs cloud has the agent now; the connections don't change, so only the run's own re-read can find it.
  h.cloud.agent = h.planque.agent;
  const run = newRun("panel-working-reread");
  await open(run);
  await until(async () => (await cards()) === 1, "the run's card");
  await until(() => h.inPanel(`[...document.getElementById("tafPick").options].some((o) => o.textContent === ${JSON.stringify(h.cloud.taf)})`), "the taf in the panel's list");
  assert.equal(await noTafShown(), false);
  h.planque.stopRun(run);
  await until(async () => (await cards()) === 0, "no live run");
  assert.equal(await noTafShown(), false, "the taf is listed now");
});
