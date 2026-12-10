import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstRunDue, firstRunSteps, chosenWords } from "../src/firstrun.js";

// The panel's first run (docs/chrome.md, "The first run"): once per pairing, up to three steps, then never by itself again.
const html = readFileSync(new URL("../sidepanel/index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));

test("it comes up by itself only while paired and not yet done on this pairing", () => {
  assert.equal(firstRunDue(true, null), true);
  assert.equal(firstRunDue(true, { at: 1 }), false);
  assert.equal(firstRunDue(false, null), false, "never over the pairing screen");
  assert.equal(firstRunDue(false, { at: 1 }), false);
});

test("three steps, the page step left out once the page is allowed; ready says what was chosen in Settings' words", () => {
  assert.deepEqual(firstRunSteps(false), ["how", "page", "ready"]);
  assert.deepEqual(firstRunSteps(true), ["how", "ready"]);
  assert.equal(chosenWords(true), "settings_reads_on");
  assert.equal(chosenWords(false), "page_consent_off");
});

test("done is kept with the pairing in its own store, so an unpair wipes it, and only when paired", () => {
  assert.match(sw, /const FIRST_RUN = "first_run";/);
  const asked = sw.slice(sw.indexOf("    first_run: async () => {"), sw.indexOf("    aside_site:"));
  assert.match(asked, /await load\(\);\n\s*return \{ due: firstRunDue\(!!kept\.pairing, await indexedStore\.get\(FIRST_RUN\)/, "read after the pairing is loaded");
  assert.match(asked, /first_run_done: async \(\) => \{\n\s*await load\(\);\n\s*if \(kept\.pairing\) await indexedStore\.set\(FIRST_RUN, \{ at: Date\.now\(\) \}\);/);
  // The pairing's store is the one an unpair wipes (sw.js `wipe`).
  assert.match(sw, /async function wipe\(\) \{[\s\S]*?await indexedStore\.wipe\(\);/);
  assert.doesNotMatch(js, /localStorage|storage\.local/, "the panel keeps nothing of it itself");
});

test("a screen over the whole panel, a modal dialog, whose heading takes the focus on every step, never a button", () => {
  assert.match(html, /<section id="firstRun" class="sheet" role="dialog" aria-modal="true" aria-labelledby="firstRunTitle" hidden>/);
  assert.match(html, /<h2 id="firstRunTitle" tabindex="-1"><\/h2>/);
  const show = js.slice(js.indexOf("async function showFirstRunStep("), js.indexOf("function firstRunNext("));
  assert.ok(show.length > 0);
  assert.match(show, /\$\("firstRunTitle"\)\.focus\(\);\n\}/, "the heading, last");
  assert.doesNotMatch(show, /firstRun(Allow|Next|Done|Coach|Setup)"\)\.focus/);
  assert.match(show, /t\("onboard_step", String\(at \+ 1\), String\(firstRunOrder\.length\)\)/, "Step n of the steps shown");
});

test("its words are the catalog's: tafs#3044's new ones and the page question's own, every one in English", () => {
  const sheet = html.slice(html.indexOf('<section id="firstRun"'), html.indexOf('<section id="report"'));
  const keys = [...sheet.matchAll(/data-m="([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(keys, ["paired_body", "onboard_run_tabs", "onboard_reopen", "onboard_next", "onboard_skip", "page_consent_what", "page_consent_when", "page_consent_never", "onboard_runs_dont_need", "page_consent_change", "page_consent_allow", "page_consent_not_now", "onboard_whats_next", "coach_empty_title", "setup_taf", "onboard_done"]);
  for (const k of [...keys, "onboard_step", "onboard_how_title", "onboard_ready_title", "page_consent_title", "settings_reads_on", "page_consent_off", "page_send_optional"]) assert.ok(en[k], k);
});

test("Skip, Done and either next step close it for good; Settings opens it again; Escape is Skip", () => {
  assert.match(js, /\$\("firstRunSkip"\)\.onclick = \(\) => closeFirstRun\(\);/);
  assert.match(js, /\$\("firstRunDone"\)\.onclick = \(\) => closeFirstRun\(\);/);
  assert.match(js, /for \(const id of \["firstRunCoach", "firstRunSetup"\]\) \{\n\s*\$\(id\)\.onclick = \(\) => \{\n\s*closeFirstRun\(false\);\n\s*newCoachChat\(\);/);
  const close = js.slice(js.indexOf("function closeFirstRun("), js.indexOf("function newCoachChat("));
  assert.match(close, /firstRunDone = true;\n\s*send\(\{ type: "first_run_done" \}\)/);
  assert.match(html, /<section id="settings"[\s\S]*<button type="button" id="firstRunAgain" class="quiet" data-m="onboard_how_title"><\/button>\s*<button type="button" id="unpair"/);
  assert.match(js, /\$\("firstRunAgain"\)\.onclick = \(\) => openFirstRun\(\);/);
  assert.match(js, /if \(!\$\("firstRun"\)\.hidden\) return closeFirstRun\(\);/);
});

test("asked once per pairing the panel sees; an unpair hides it and asks the next pairing afresh", () => {
  const draw = js.slice(js.indexOf("function draw(state) {"), js.indexOf('chrome.runtime.onMessage.addListener((m) => {'));
  assert.match(draw, /if \(!state\.paired\) \{[\s\S]*?firstRunAsked = false;\n\s*firstRunDone = false;\n\s*\$\("firstRun"\)\.hidden = true;\n\s*return;\n\s*\}\n\s*qrPairing\.stop\(\);\n\s*askFirstRun\(\);/);
  const ask = js.slice(js.indexOf("async function askFirstRun("), js.indexOf("async function pageAllowed("));
  assert.match(ask, /if \(firstRunAsked\) return;\n\s*firstRunAsked = true;/);
  assert.match(ask, /firstRunDone = !r\.due;\n\s*if \(r\.due\) openFirstRun\(\);/);
});

test("home with no taf yet keeps the two next steps under its line, and Coach's page banner says it's optional", () => {
  assert.match(html, /<p id="noTaf" class="note" data-m="no_taf_here" hidden><\/p>[\s\S]*?<div id="noTafNext" class="next" hidden>\s*<button type="button" id="noTafCoach" class="quiet" data-m="coach_empty_title"><\/button>\s*<button type="button" id="noTafSetup" class="quiet" data-m="setup_taf"><\/button>/);
  assert.match(js, /\$\("noTafNext"\)\.hidden = \$\("noTaf"\)\.hidden;/);
  assert.match(js, /for \(const id of \["noTafCoach", "noTafSetup"\]\) \$\(id\)\.onclick = newCoachChat;/);
  assert.match(js, /function newCoachChat\(\) \{\n\s*showView\("coach"\);\n\s*startFresh\(\);\n\}/, "a new conversation, as ⋮'s Set up");
  assert.match(js, /\$\("menuSetup"\)\.onclick = \(\) => newCoachChat\(\);/);
});
