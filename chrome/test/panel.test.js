import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The side panel's page consent (docs/chrome.md, "Coach reads the page you're on"): giving it is a deliberate press, and
// withdrawing it is as easy as giving it.
const html = readFileSync(new URL("../sidepanel/index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../sidepanel/panel.css", import.meta.url), "utf8");

test("the consent screen opens with the focus on its heading, never on Allow, so no stray key gives consent", () => {
  const open = js.slice(js.indexOf("function openConsent("), js.indexOf("function closeConsent("));
  assert.ok(open.length > 0, "openConsent is there");
  assert.match(open, /\$\("pageConsentTitle"\)\.focus\(\)/);
  assert.doesNotMatch(open, /pageConsentAllow/, "Allow is never focused, pressed or selected when it opens");
  assert.match(html, /<h2 id="pageConsentTitle" tabindex="-1"/, "the heading can take the focus");
  // Allow does only what its press does: nothing allows on open, on a key or on a timer.
  assert.equal((js.match(/type: "page_allow"/g) || []).length, 1, "one place gives consent");
  assert.match(js, /async function allowPage\(\) \{\n  const r = await send\(\{ type: "page_allow" \}\)/, "allowPage sends it");
  // allowPage runs only from a press on an Allow: the consent's screen's, or the first run's step 2 (its heading focused too).
  assert.deepEqual([...js.matchAll(/^(.*)await allowPage\(\)/gm)].map((m) => m[1].trim()).sort(), ["", "if (!("]);
  assert.match(js, /\$\("pageConsentAllow"\)\.onclick = async \(\) => \{\n  if \(!\(await allowPage\(\)\)\)/);
  assert.match(js, /\$\("firstRunAllow"\)\.onclick = async \(\) => \{\n  await allowPage\(\);/);
});

test("withdrawing is one tap from the chat, beside what a send reads, and in Settings", () => {
  const reads = /<p id="coachReads"[^\n]*<\/p>/.exec(html);
  assert.ok(reads, "the line above Coach's box");
  assert.match(reads[0], /id="coachReadsStop"[^>]*data-m="page_consent_withdraw"/);
  assert.match(html, /<section id="settings"[\s\S]*id="pageConsentStop"[^>]*data-m="page_consent_withdraw"/);
  assert.match(js, /\$\("coachReadsStop"\)\.onclick = withdrawPage;/);
  assert.match(js, /\$\("pageConsentStop"\)\.onclick = withdrawPage;/);
  assert.match(js, /async function withdrawPage\(\) \{\n  await send\(\{ type: "page_withdraw" \}\)/);
});

test("the consent is a screen over the whole panel, a modal dialog, never a line inside Coach's chat", () => {
  assert.match(html, /<section id="pageConsent" class="sheet" role="dialog" aria-modal="true" aria-labelledby="pageConsentTitle" hidden>/);
  const coach = html.slice(html.indexOf('<section id="coach"'), html.indexOf('<section id="chats"'));
  assert.doesNotMatch(coach, /id="pageConsent"/, "not inside the chat");
});

test("the composers are the app's: Send inside the box on its right, named by its words, and Enter sends", () => {
  for (const id of ["coachForm", "tafForm"]) {
    const form = new RegExp(`<form id="${id}" class="composer"[^>]*>[\\s\\S]*?</form>`).exec(html);
    assert.ok(form, id);
    // The + on the left, then the words, then Send on the right, all inside the box (Chrome 0.2.10: files).
    assert.match(form[0], /<div class="box">\s*<button type="button" id="\w+Attach" class="attach" data-m-label="attach_files">\+<\/button>\s*<input type="file" id="\w+File" multiple hidden>\s*<textarea[^>]*>\s*<\/textarea>\s*<button type="submit" class="send" data-m-label="coach_send">/, `${id}: Send right after the words, inside the box`);
  }
  assert.match(js, /el\.setAttribute\("aria-label", t\(el\.dataset\.mLabel\)\)/, "the sign has a name");
  assert.match(js, /if \(e\.key !== "Enter" \|\| e\.shiftKey \|\| e\.isComposing \|\| e\.keyCode === 229\) return;/, "Shift+Enter and an input method's Enter don't send");
  assert.match(js, /form\.requestSubmit\(\);/, "Enter goes through the form's own submit, as the button does");
});

// The owner's 0.2.8 walk-through (E, F): "the chat input box should stay visible and stick at the bottom", Retour and the menu
// only after scrolling all the way up, and a second of nothing after Send.
test("the heads stay at the top, the composer at the bottom, and Coach's page line goes with the composer", () => {
  assert.match(css, /header \{\s*position: sticky;\s*top: 0;/, "the panel's head");
  assert.match(css, /\.viewhead \{\s*position: sticky;\s*top: var\(--headh\);/, "a view's own head, under it");
  assert.match(css, /\.dock,\s*#tafForm \{\s*position: sticky;\s*bottom: 0;/, "both composers");
  assert.match(html, /<div class="dock">\s*<div id="pageConsentOff" class="banner" hidden>[\s\S]*?<\/div>\s*<p id="coachReads"[\s\S]*?<form id="coachForm" class="composer">[\s\S]*?<\/form>\s*<\/div>/, "what a send reads stays beside the box");
  assert.match(html, /<section id="paired" data-view="tafView" hidden>/);
  assert.match(js, /\$\("paired"\)\.dataset\.view = name;/, "the pairing's lines only on the taf's view");
});

test("a message shows at once with the working line, stays until the chat has it, and its words come back on a failure", () => {
  for (const [send, box, pending] of [["sendCoach", "coachWords", "coachPending"], ["sendTaf", "tafWords", "tafPending"]]) {
    const at = js.indexOf("async function " + send + "(");
    const body = js.slice(at, js.indexOf("\n}", at));
    const shown = body.indexOf("showPending(");
    const sent = body.indexOf("await send(");
    assert.ok(shown > 0 && sent > shown, `${send}: shown before tafs cloud answers`);
    assert.ok(body.indexOf("workingLine(") > 0 && body.indexOf("workingLine(") < sent, `${send}: the working line too`);
    assert.match(body, new RegExp(`if \\(!\\$\\("${box}"\\)\\.value\\) \\$\\("${box}"\\)\\.value = words;`), `${send}: a failure gives the words back`);
    assert.match(js, new RegExp(`${pending} && [^\\n]*!stillPending\\(${pending}, r\\.thread\\.messages\\)`), `${pending}: kept until the chat has it`);
    assert.match(js, new RegExp(`${pending} = [^\\n]*\\{ \\.\\.\\.${pending}, id[^\\n]*\\} : null;`), `${pending}: matched by the id tafs cloud gave it`);
  }
  assert.doesNotMatch(js, /note\.textContent = t\("coach_working"\)/, "the working line is in the chat, not a note under it");
});

// Chrome 0.2.10: files on a message, as in the apps.
test("files are picked with Chrome's own file picker only, shown as chips until Send, and Send waits while one goes up", () => {
  for (const [form, tray, button, input] of [["coachForm", "coachFiles", "coachAttach", "coachFile"], ["tafForm", "tafFiles", "tafAttach", "tafFile"]]) {
    const f = new RegExp(`<form id="${form}" class="composer"[^>]*>[\\s\\S]*?</form>`).exec(html)[0];
    assert.match(f, new RegExp(`<ul id="${tray}" class="files" hidden></ul>\\s*<div class="box">`), `${form}: the chips above the box`);
    assert.match(f, new RegExp(`<input type="file" id="${input}" multiple hidden>`), `${form}: a file input, and only that`);
    assert.doesNotMatch(f, /capture=/, `${form}: no camera or page capture`);
    assert.match(js, new RegExp(`\\["${button}", "${input}",`), `${form}: the + opens it`);
  }
  // Nothing in the panel reads a page, a tab or the screen for a file, nor any microphone.
  assert.doesNotMatch(js, /getUserMedia|getDisplayMedia|captureVisibleTab|showDirectoryPicker|webkitSpeech|SpeechRecognition/);
  assert.match(js, /\$\(input\)\.accept = ACCEPT;/);
  // Send waits while a file goes up; a message may be words, files, or both; the files go by id with it.
  assert.match(js, /if \(again == null && uploading\(trayOf\(COACH_TRAY\)\)\) return;/);
  assert.match(js, /if \(!to \|\| uploading\(trayOf\(to\)\)\) return;/);
  assert.match(js, /type: "coach_send", words, alone, attachments: files,/);
  assert.match(js, /type: "taf_send", taf: to, words, attachments: files,/);
  // Each chip can be removed, by a button named for its file.
  assert.match(js, /remove\.setAttribute\("aria-label", t\("attach_remove", f\.name\)\);/);
  // A file declared on one taf never goes to another: each chat has its own tray, Coach's by itself.
  assert.match(js, /type: "attach", taf: target === COACH_TRAY \? null : target, file: f/);
});

// The owner's 0.2.10 walk-through: with a short chat the composer sat under the last message, mid-panel, not at the bottom.
test("the composer sits at the bottom even with a short chat: a full-height column, the composer pushed to its end", () => {
  assert.match(css, /body \{\s*min-height: 100vh;\s*display: flex;\s*flex-direction: column;/);
  assert.match(css, /#paired:not\(\[hidden\]\),\s*#tafView:not\(\[hidden\]\),\s*#coach:not\(\[hidden\]\) \{\s*flex: 1;/, "only the view on show, so [hidden] still hides the others");
  assert.match(css, /#tafForm,\s*#coach > \.dock \{\s*margin-top: auto;/);
  assert.match(html, /<div class="dock">/, "Coach's composer is in its dock");
});

// The owner's chrome://extensions after 0.2.12: "Unchecked runtime.lastError: Could not establish connection. Receiving end does
// not exist." from the side panel. A port whose connect found no worker ends in onDisconnect with that error set, unread.
test("the panel's port reads the connect's error and connects again; a press's message to a worker that isn't there is no unhandled error", () => {
  const open = js.slice(js.indexOf("function openHere("), js.indexOf("chrome.tabs.onActivated"));
  assert.match(open, /port\.onDisconnect\.addListener\(\(\) => \{\n\s*void chrome\.runtime\.lastError;[^\n]*\n\s*setTimeout\(openHere, 1000\);/, "the error is read where it lands, and the panel connects again");
  assert.match(open, /try \{\n\s*port\.postMessage\(\{ windowId: panelWindow \}\);\n\s*\} catch \{/, "a port already gone doesn't throw");
  // Every message whose answer nobody waits for goes through quietly(), which catches; none is a bare send().
  assert.match(js, /function quietly\(message\) \{\n\s*return send\(message\)\.catch\(\(\) => null\);/);
  assert.doesNotMatch(js, /=> send\(\{/, "no press sends without a catch");
  assert.doesNotMatch(js, /^send\(\{/m, "nor the panel's first message");
  for (const type of ["pause", "resume", "stop", "hand_answer", "go_to_run", "unpair", "state", "turn_over"]) {
    assert.ok(js.includes(`quietly({ type: "${type}"`), type);
  }
});

// Chrome 0.2.14: a taf works on the page you're on, and its chat says which page went with a message, as Coach's does.
test("a taf's chat shows the page that went with a message, and says when the page was on none of the taf's sites", () => {
  const read = js.slice(js.indexOf("async function readTaf("), js.indexOf("function scheduleTaf("));
  assert.match(read, /drawMessages\(list, r\.thread, /, "the same drawing as Coach's");
  assert.match(js, /words\(li, m\);\n\s*reading\(li, m\);\n\s*whyUnder\(li, m\);/);
  assert.match(js, /const why = sent && whyLine\(r\.notReading, r\.host\);\n\s*if \(why\) notRead\.set\(sent, why\);/);
  assert.match(js, /function reading\(li, m\) \{[\s\S]*?t\("aside_reading", m\.reading\)/);
  assert.equal((js.match(/\n\s*reading\(li, m\);/g) || []).length, 1, "drawn by one function, for Coach's chat and a taf's");
  assert.equal((js.match(/drawMessages\(list, r\.thread, /g) || []).length, 2, "Coach's chat and a taf's");
});

test("every step the runner records reads in words, and a step with none reads as work on the page, never its code", () => {
  const en = JSON.parse(readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));
  const protocol = readFileSync(new URL("../src/protocol.js", import.meta.url), "utf8");
  const ops = JSON.parse(protocol.match(/const OPS = new Set\((\[[^\]]*\])\)/)[1]);
  const words = js.slice(js.indexOf("const STEP_WORDS = {"), js.indexOf("};", js.indexOf("const STEP_WORDS = {")));
  // Every op planque can send, and the runner's own entries (a refused move, Pause, Resume and Stop).
  for (const op of [...ops, "navigate", "pause", "resume", "stop"]) assert.match(words, new RegExp("\\n  " + op + ": "), op + " has words");
  for (const key of words.matchAll(/"(step_[a-z_]+)"\)/g)) assert.ok(en[key[1]], key[1]);
  const line = js.slice(js.indexOf("function stepLine("), js.indexOf("let lastConnections"));
  assert.match(line, /: \(\) => t\("step_other"\)\)\(s\)/, "the fallback is words");
  assert.doesNotMatch(line, /=> s\.op/, "never the op's code");
});

test("a view act reads as the act it is: a choice, a tick or a click", () => {
  const src = js.slice(js.indexOf("const STEP_WORDS = {") + "const STEP_WORDS = ".length, js.indexOf("};", js.indexOf("const STEP_WORDS = {")) + 1);
  const words = new Function("t", "return (" + src + ");")((key) => key);
  assert.equal(words.view({ op: "view", kind: "select" }), "step_act_select");
  assert.equal(words.view({ op: "view", kind: "check" }), "step_act_check");
  assert.equal(words.view({ op: "view", kind: "click" }), "step_act_click");
  assert.equal(words.view({ op: "view" }), "step_act_click", "a view act whose kind wasn't recorded reads as a click");
  assert.equal(words.look({ op: "look" }), "step_look");
  assert.equal(words.find({ op: "find" }), "step_find");
});

test("a refused step reads in words: the code's own line when it has one, else the code as it is", () => {
  const fn = js.slice(js.indexOf("function stepRefusedWords("), js.indexOf("function stepLine("));
  assert.match(fn, /chrome\.i18n\.getMessage\("step_refused_" \+ code\)/);
  assert.match(fn, /\|\| t\("step_refused", code\)/);
  // Only a plain code names a key: anything else falls back to the code as it is.
  assert.match(fn, /\^\[a-z_\]\{1,40\}\$/);
  assert.match(js, /return s\.error \? words \+ " · " \+ stepRefusedWords\(code\) : words;/);
  // A site's refusal reads its reason's own line, only from the runner's kept reason.
  assert.match(js, /const code = s\.error === "site_refused" && s\.why \? "site_refused_" \+ s\.why : s\.error;/);
  // Every code with words of its own is one the runner can answer with.
  const en = JSON.parse(readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));
  const runner = readFileSync(new URL("../src/runner.js", import.meta.url), "utf8");
  const codes = Object.keys(en).filter((k) => k.startsWith("step_refused_")).map((k) => k.slice("step_refused_".length));
  assert.ok(codes.length >= 7);
  for (const code of codes) assert.ok(runner.includes(`"${code}"`), `${code} is a code the runner answers with`);
});

test("the panel's script parses, with no name declared twice at its top level", async () => {
  // A second function of the same name stopped the whole panel loading (0.2.18's first draft): `node --check` parses it as the
  // module it is, where a name declared twice is a SyntaxError.
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", fileURLToPath(new URL("../sidepanel/panel.js", import.meta.url))], { stdio: "pipe" }));
});

// Chrome 0.2.22, the owner's walk-through: a problem is always shown to the person, never nothing.
test("a message whose page didn't go says why under it, from the send's answer, with the consent's button when that's why", () => {
  const under = js.slice(js.indexOf("function whyUnder("), js.indexOf("/** The person's message as it was sent"));
  assert.match(under, /if \(m\.from !== "owner" \|\| m\.reading \|\| !m\.id \|\| !notRead\.has\(m\.id\)\) return;/, "only the person's own message, sent from here, whose page didn't go");
  assert.match(under, /line\.textContent = why\.host \? t\(why\.key, why\.host\) : t\(why\.key\);/, "as text");
  assert.match(under, /if \(why\.consent\) \{[\s\S]*?b\.textContent = t\("page_consent_turn_on"\);\n\s*b\.onclick = \(\) => openConsent\(\);/);
  // Coach's send says why too: its answer carries the host, as a taf's does.
  assert.match(js, /const why = id && whyLine\(r\.notReading, r\.host\);\n\s*if \(why\) notRead\.set\(id, why\);/);
});

test("the page consent's banner sits right above the box, in Coach's chat and a taf's alike, and opens the screen", () => {
  const dock = /<div class="dock">\s*<div id="pageConsentOff" class="banner" hidden>\s*<p data-m="page_consent_off"><\/p>\s*<p class="note" data-m="page_send_optional"><\/p>\s*<button type="button" id="pageConsentOpen" data-m="page_consent_turn_on"><\/button>\s*<\/div>\s*<p id="coachReads"/.exec(html);
  assert.ok(dock, "Coach's: first in the dock, above the line and the box");
  const taf = /<form id="tafForm" class="composer" hidden>\s*<div id="tafConsentOff" class="banner" hidden>\s*<p data-m="page_consent_off"><\/p>\s*<button type="button" id="tafConsentOpen" data-m="page_consent_turn_on"><\/button>\s*<\/div>\s*<ul id="tafFiles"/.exec(html);
  assert.ok(taf, "the taf's: in its composer, above the chips and the box");
  const coach = html.slice(html.indexOf('<section id="coach"'), html.indexOf('<div class="dock">'));
  assert.doesNotMatch(coach, /pageConsentOff/, "not at the top of Coach's chat any more");
  const reads = js.slice(js.indexOf("async function drawReads("), js.indexOf("// The page consent's own screen"));
  assert.match(reads, /const forTaf = current === "tafView" && tafId \? tafId : null;/);
  assert.match(reads, /type: "aside_status", tabId: activeTab, windowId: panelWindow, \.\.\.\(forTaf \? \{ taf: forTaf \} : \{\}\)/, "the taf's own sites are checked");
  assert.match(reads, /const ask = Boolean\(r\) && !consent && Boolean\(readsHost\) && !r\.why;/, "only while a page that could go is in front, and consent isn't given");
  assert.match(reads, /\$\("pageConsentOff"\)\.hidden = !ask;\n\s*\$\("tafConsentOff"\)\.hidden = !ask \|\| !forTaf;/);
  // Both banners carry consentWords's answer: optional while a run from the phone or a schedule is on show (coachchat.js).
  assert.match(reads, /const words = consentWords\(activeTab, \(lastState && lastState\.runs\) \|\| \[\], forTaf, tafs\);/);
  assert.match(reads, /\$\("pageConsentOff"\)\.querySelector\("p"\)\.textContent = t\(words\);/);
  // The taf's banner takes the taf's own line, with its name: a taf's chat never says the page goes to Coach.
  assert.match(reads, /\$\("tafConsentOff"\)\.querySelector\("p"\)\.textContent = t\(tafConsentWords\(words\), tafName\(\)\);/);
  assert.doesNotMatch(reads, /\$\("tafConsentOff"\)\.querySelector\("p"\)\.textContent = t\(words\)/, "never Coach's line in the taf's chat");
  // The screen comes up by itself on Coach's chat only; on a taf's, the banner is there instead.
  // Not once the first run has asked it, and never over the first run.
  assert.match(reads, /if \(current === "coach" && ask && !firstRunDone && \$\("firstRun"\)\.hidden && !askedOnce\(\)\) openConsent\(\);/);
  assert.match(js, /\$\("tafConsentOpen"\)\.onclick = \(\) => openConsent\(\);/);
  assert.match(js, /if \(name === "coach" \|\| name === "tafView"\) drawReads\(\);/, "drawn again when the taf's chat is shown");
  assert.match(js, /chrome\.tabs\.onUpdated\.addListener\(\(id, change\) => \{\n\s*if \(id === activeTab && change\.url\) drawReads\(\);/, "and when the tab in front moves");
});

test("a failed run shows tafs cloud's words as text, as the chat's last line, with Try again only when offered, pressed once", () => {
  const draw = js.slice(js.indexOf("function drawMessages("), js.indexOf("function whyUnder("));
  assert.match(draw, /if \(thread\.failed\) list\.append\(failedLine\(thread\.failed, thread\.messages, chat\.retry\)\);\n\}/, "the chat's last line");
  assert.match(draw, /drawn\(p, f\.words\);/, "its words, as text (setWords), never HTML");
  assert.doesNotMatch(draw, /innerHTML|f\.code ===|\.code\)/, "never by its code");
  assert.match(draw, /const again = retryOf\(f, messages\);/);
  assert.match(draw, /const label = f\.retryLabel \|\| chrome\.i18n\.getMessage\("turn_failed_retry"\);/, "tafs cloud's label, else the extension's; with neither, no button");
  assert.match(draw, /b\.onclick = \(\) => \{\n\s*if \(retried\.has\(key\)\) return;\n\s*retried\.add\(key\);\n\s*b\.disabled = true;\n\s*b\.remove\(\);\n\s*retry\(again\);/, "once: gone at the first press");
  assert.match(draw, /if \(again && label && !retried\.has\(key\)\)/, "and not back on the next draw");
  // Try again sends the words as a new message (a fresh clientID), with no file, and leaves the box alone.
  assert.match(js, /drawMessages\(list, r\.thread, \{\n\s*retry: \(again\) => sendTaf\(id, again, \[\]\),/);
  assert.match(js, /drawMessages\(list, r\.thread, \{\n\s*retry: \(again\) => sendCoach\(false, again\),/);
  assert.match(js, /if \(again == null\) \$\("coachWords"\)\.value = "";/);
  const taf = js.slice(js.indexOf("async function sendTaf("), js.indexOf("\n}", js.indexOf("async function sendTaf(")));
  assert.doesNotMatch(taf, /\$\("tafWords"\)\.value = "";/, "the box is cleared by the form, never by Try again");
  assert.match(taf, /clientID: crypto\.randomUUID\(\)/);
});

test("a failed turn ends the working line, and a message that never reached the chat in 2 minutes is said", () => {
  for (const [w, pending, lapsedVar, key] of [["working", "coachPending", "coachLapsed", "coach_error"], ["tafWorking", "tafPending", "tafLapsed", "taf_error"]]) {
    assert.match(js, new RegExp(`${w} = !!r\\.thread\\.working && !turnFailed\\(r\\.thread\\);`), w);
    assert.match(js, new RegExp(`if \\(lapsed\\(${pending}, r\\.thread\\.messages\\)\\) ${lapsedVar} = `), lapsedVar);
    assert.match(js, new RegExp(`note\\.textContent = t\\("${key}"`), key);
  }
});

// Chrome 0.2.24: the chat is one thing, drawn by the same rules as on the phones (docs/chat.md, docs/parity.md).
test("each message has its time under it and a header where a day starts, in the panel's language", () => {
  const draw = js.slice(js.indexOf("function drawMessages("), js.indexOf("function dayHeader("));
  assert.match(draw, /if \(startsDay\(shown, i\)\) list\.append\(dayHeader\(m\.at\)\);/);
  assert.match(draw, /words\(li, m\);\n\s*reading\(li, m\);\n\s*whyUnder\(li, m\);\n\s*under\(li, m, chat\);/);
  assert.match(js, /const LANG = chrome\.i18n\.getUILanguage\(\);/);
  assert.match(js, /dayLabel\(at, \{ lang: LANG, today: t\("chat_today"\), yesterday: t\("chat_yesterday"\) \}\)/);
  assert.match(js, /const when = timeLabel\(m\.at, LANG\);/);
});

test("Copy writes the words from the press itself, with no permission asked for, and says when it couldn't", () => {
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.permissions, ["storage", "alarms", "scripting", "sidePanel", "tabs", "tabGroups", "webNavigation", "declarativeNetRequest", "webRequest"], "no clipboard or notifications permission, nothing new");
  const copy = js.slice(js.indexOf("function copyButton("), js.indexOf("function workFold("));
  assert.match(copy, /b\.onclick = async \(\) => \{\n\s*try \{\n\s*await navigator\.clipboard\.writeText\(text\);/, "inside the click");
  assert.match(copy, /b\.textContent = t\("chat_copy_selected"\);/, "a refusal is said, the words selected");
  assert.doesNotMatch(js, /execCommand|clipboardWrite|clipboard\.read/);
});

test("Report goes with the chat's session, always, from a screen over the panel; opening ⋯ sends nothing", () => {
  assert.match(html, /<section id="report" class="sheet" role="dialog" aria-modal="true" aria-labelledby="reportTitle" hidden>/);
  for (const reason of ["offensive", "harmful", "wrong", "other"]) assert.match(html, new RegExp(`<input type="radio" name="reason" value="${reason}"> <span data-m="report_reason_${reason}"></span>`));
  const under = js.slice(js.indexOf("function under("), js.indexOf("// A Send again on its way"));
  assert.match(under, /const session = m\.session \|\| chat\.session;\n\s*if \(canReport\(m, session\)\) \{/);
  assert.match(under, /report\.onclick = \(\) => openReport\(\{ taf: chat\.taf, message: m\.id, session \}\);/);
  const submit = js.slice(js.indexOf('$("reportForm").onsubmit'), js.indexOf("/**", js.indexOf('$("reportForm").onsubmit')));
  assert.match(submit, /const body = answer && reportBody\(\$\("reportForm"\)\.elements\.reason\.value, \$\("reportNote"\)\.value, answer\.session\);\n\s*if \(!body \|\| reportSending\) return;/, "never without a session, never twice at once");
  assert.match(submit, /send\(\{ type: "report", taf: answer\.taf, message: answer\.message, \.\.\.body \}\)/);
  const more = js.slice(js.indexOf("function moreMenu("), js.indexOf("function copyButton("));
  assert.doesNotMatch(more, /send\(/, "opening the menu sends nothing");
  // The worker reports for a taf of this Chrome only, and gives back how it went, tafs cloud's words included.
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  const report = sw.slice(sw.indexOf("    report: async () => {"), sw.indexOf("    aside_status:"));
  assert.match(report, /if \(m\.taf\) await onlyHere\(m\.taf\);/);
  assert.match(report, /\.report\(m\.taf \|\| null, String\(m\.message \|\| ""\), \{ reason: m\.reason, note: m\.note, session: m\.session \}\)/);
  assert.match(report, /return \{ failed: \{ status: \(e && e\.status\) \|\| 0, \.\.\.\(e && e\.words \? \{ words: e\.words \} : \{\}\) \} \};/);
});

test("the person's own message: Send again and Edit and send only in a chat begun here, Send again pressed once", () => {
  const under = js.slice(js.indexOf("function under("), js.indexOf("// A Send again on its way"));
  assert.match(under, /const can = ownerActions\(m, chat\.began\);/);
  assert.match(under, /again\.onclick = \(\) => \{\n\s*if \(again\.disabled \|\| resending\) return;\n\s*again\.disabled = true;\n\s*resending = true;/, "once, and not while the first is on its way");
  // Coach's chat: as the worker knows it (it began it, by a send from here); a taf's chat in the panel is always one begun here.
  assert.match(js, /began: r\.thread\.began === true,/);
  assert.match(js, /again: \(again\) => sendCoach\(false, again\),\n\s*edit: \(text\) => editIn\(\$\("coachWords"\), text\),/);
  assert.match(js, /again: \(again\) => sendTaf\(id, again, \[\]\),\n\s*edit: \(text\) => id === tafId && editIn\(\$\("tafWords"\), text\),\n\s*began: true,/);
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  assert.match(sw, /if \(sent && typeof sent\.session === "string"\) await rememberBegan\(sent\.session\)\.catch\(\(\) => \{\}\);/, "a send tafs cloud took names a chat begun here");
  assert.match(sw, /began: session \? \(await coachBegan\(\)\)\.includes\(session\) : true/);
  assert.match(sw, /await indexedStore\.set\(COACH_BEGAN, withBegan\(await coachBegan\(\), session\)\);/, "kept with the pairing, wiped with it");
});

test("a run's work is folded into one line over its answer, and its card gives way once tafs cloud says the turn is over", () => {
  assert.match(js, /if \(m\.from === "taf" && m\.work\) li\.append\(workFold\(m\)\);/);
  const fold = js.slice(js.indexOf("function workFold("), js.indexOf("function editIn("));
  assert.match(fold, /const line = workLine\(m\.work, LANG, t\);/);
  assert.match(fold, /b\.setAttribute\("aria-expanded", String\(open\)\);/);
  assert.doesNotMatch(fold, /\.tool\b/, "a step is never named by its tool");
  assert.match(js, /const runs = \(here \? \[here, \.\.\.live\.filter\(\(r\) => r !== here\)\] : live\)\.filter\(\(r\) => cardShown\(r, overRuns\)\);/);
  assert.match(js, /overRuns\.set\(run, steps\.length\);/);
});

test("the tafs are read again once the KIFF session is claimed, not only when the connections change", () => {
  // The worker claims the session after the phone pairs this Chrome; until then a read answers `no_session`, and the claim
  // lands as a state with the same connections. The panel reads again on that state, so the taf's chat shows.
  assert.match(js, /tafsNoSession = r\.error === "no_session";/);
  assert.match(js, /if \(state\.paired && \(connections !== lastConnections \|\| tafsNoSession\)\) \{\n    lastConnections = connections;\n    loadTafs\(\);/);
});

test("the panel and the page's bar read in their words' language and direction, and their layout is start and end, never left and right", () => {
  assert.match(js, /const WORDS = wordsLanguage\(chrome\.i18n\.getMessage\);/);
  assert.match(js, /document\.documentElement\.lang = WORDS;/);
  assert.match(js, /document\.documentElement\.dir = direction\(document\.documentElement\.lang\);/);
  const bar = readFileSync(new URL("../src/bar.js", import.meta.url), "utf8");
  assert.match(bar, /pill\.lang = chrome\.i18n\.getMessage\("catalog_lang"\) \|\| "en";/);
  assert.doesNotMatch(js + bar, /@@bidi_dir|@@ui_locale/, "Chrome's interface language isn't the words' when the extension doesn't ship it");
  // A side of the box (padding, margin, border, text-align, float) is named by its start or end. A centred thing may still
  // sit at left: 50%.
  const sided = /\b(?:padding|margin|border)-(?:left|right)\b|\btext-align:\s*(?:left|right)\b|\bfloat:\s*(?:left|right)\b/;
  assert.doesNotMatch(css, sided);
  assert.doesNotMatch(bar, sided);
  assert.doesNotMatch(bar, /(?:padding|margin):\s*[\w.-]+ [\w.-]+ [\w.-]+ [\w.-]+[;}"]/, "no four-sided padding, whose sides are physical");
});

test("words from outside the catalog are drawn by the one right-to-left rule: a taf's name, a site, a step, a file", () => {
  // paragraphs.js's setWords, through `drawn`: on a right-to-left screen a Latin-only name keeps its "!" at the end and still
  // sits on the screen's side. Plant: a taf's name set as plain text again.
  for (const sink of ["tafName()", "run.site", "run.hand.words", "card.host", "w.name", "f.name", "f.words", "r.why", "stepLine(s)"]) {
    assert.doesNotMatch(js, new RegExp(`textContent = ${sink.replace(/[.()]/g, "\\$&")};`), sink);
    assert.match(js, new RegExp(`drawn\\([^\\n]*, ${sink.replace(/[.()]/g, "\\$&")}`), sink);
  }
  assert.match(js, /o\.dir = paragraphDir\(x\.name, document\.documentElement\.dir\);/, "a taf's name in the picker reads by the rule too");
});
