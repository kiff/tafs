import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Coach, steeringOf } from "../src/coach.js";
import { steerRun, afterSteer, steerRefusal, settled } from "../src/steer.js";
import { setWords } from "../src/paragraphs.js";

const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });

test("while its taf works, words alone go to the run at work; files, or no run named, go as a new message", () => {
  assert.equal(steerRun({ working: "s1", run: "run_2", files: [] }), "run_2");
  assert.equal(steerRun({ working: "s1", run: "run_2", files: ["att_" + "0".repeat(32)] }), null);
  assert.equal(steerRun({ working: null, run: "run_2", files: [] }), null);
  assert.equal(steerRun({ working: "s1", run: null, files: [] }), null);
  assert.equal(steerRun({ working: "s1", run: "", files: [] }), null);
  // While the taf's question waits, a typed message is its answer, sent as a message.
  assert.equal(steerRun({ working: "s1", run: "run_2", files: [], question: { id: "c1" } }), null);
});

test("a write goes once to …/steer with hold: true, the run, the words and the message id, and nothing else", async () => {
  const calls = [];
  const c = new Coach({ token: "tok", fetch: async (url, init) => (calls.push([init.method, url, JSON.parse(init.body)]), reply({ held: { text: "only Friday", at: "x" } }, 202)) });
  const r = await c.steerTaf("taf-a", "run_2", "  only Friday  ", "m1");
  assert.deepEqual(r.held.text, "only Friday");
  assert.deepEqual(calls, [["POST", c.base + "/v1/tafs/taf-a/steer", { run: "run_2", text: "only Friday", hold: true, client_message_id: "m1" }]]);
  await assert.rejects(c.steerTaf("taf-a", "", "x", "m2"), { code: "empty" });
  await assert.rejects(c.steerTaf("taf-a", "run_2", "   ", "m3"), { code: "empty" });
  assert.equal(calls.length, 1);
});

test("a full hold keeps tafs cloud's words and code; an older tafs cloud's 409 has no code", async () => {
  const words = "Up to 10 messages, 2,000 characters in all, can wait for the taf. Send this once it's done.";
  const full = new Coach({ token: "t", fetch: async () => reply({ error: words, code: "held_full", held: { text: "a", at: "x" } }, 409) });
  await assert.rejects(full.steerTaf("taf-a", "run_2", "b", "m1"), (e) => e.status === 409 && e.code === "held_full" && e.message === words);
  const old = new Coach({ token: "t", fetch: async () => reply({ error: "the run has ended: send it as a new message" }, 409) });
  await assert.rejects(old.steerTaf("taf-a", "run_2", "b", "m1"), (e) => e.status === 409 && e.code === undefined);
});

test("what the panel does with each answer: done, a full hold, an older tafs cloud's refusal, or a failure", () => {
  assert.equal(afterSteer({ sent: { run: "run_3", session: "s1" } }), "done");
  assert.equal(afterSteer({ held: { text: "a", at: "x" } }), "done");
  assert.equal(afterSteer({ error: "held_full", status: 409, words: "Up to 10 messages…" }), "full");
  assert.equal(afterSteer({ error: "failed", status: 409, words: "the run has ended" }), "send");
  assert.equal(afterSteer({ error: "failed", status: 500 }), "failed");
  assert.equal(afterSteer({ error: "failed" }), "failed");
  assert.equal(afterSteer({ error: "not_here", status: 409 }), "failed");
});

test("the thread names the run at work and what was written to it: unread lines and the held message, words only", async () => {
  const c = new Coach({
    token: "t",
    fetch: async () => reply({ messages: [], working: { session: "s1", run: "run_2" }, steering: { run: "run_2", status: "RUNNING", untaken: [{ text: " only Friday ", at: "x" }, { text: "", at: "y" }, {}], held: { text: "and in blue", at: "z" } } }),
  });
  const t = await c.tafThread("taf-a");
  assert.equal(t.run, "run_2");
  assert.deepEqual(t.steering, { untaken: ["only Friday"], held: "and in blue" });
  assert.deepEqual(steeringOf(null), { untaken: [], held: null });
  assert.deepEqual(steeringOf({ untaken: "x", held: { text: "  " } }), { untaken: [], held: null });
  const idle = new Coach({ token: "t", fetch: async () => reply({ messages: [], working: null, steering: null }) });
  assert.equal((await idle.tafThread("taf-a")).run, null);
});

test("the panel writes to the run at work before any new message, and draws both lines in the shared words", () => {
  const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  const send = js.slice(js.indexOf("async function sendTaf("), js.indexOf("async function steerTaf("));
  assert.ok(send.indexOf("steerRun({ working: tafWorking, run: tafRun, files, question: tafQuestion })") < send.indexOf('type: "taf_send"'));
  assert.match(js, /type: "taf_steer", taf: to, run, words, clientID: crypto\.randomUUID\(\)/);
  assert.match(js, /t\("steer_reads_next", tafName\(\)\)/);
  assert.match(js, /t\("steer_held"\)/);
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  const steer = sw.slice(sw.indexOf("taf_steer:"), sw.indexOf("taf_send:"));
  assert.match(steer, /await onlyHere\(m\.taf\)/);
  assert.doesNotMatch(steer, /pageForSend|asideRead/);
  const en = JSON.parse(readFileSync(new URL("../_locales/en/messages.json", import.meta.url), "utf8"));
  assert.equal(en.steer_reads_next.message, "$TAF$ reads this at its next step");
  assert.equal(en.steer_held.message, "Waits until it's done, then goes as your next message");
});

test("the worker's refusal keeps its status, so an older tafs cloud's 409 still goes as a new message", async () => {
  const old = new Coach({ token: "t", fetch: async () => reply({ error: "the run has ended: send it as a new message" }, 409) });
  const refused = await old.steerTaf("taf-a", "run_2", "b", "m1").catch(steerRefusal);
  assert.deepEqual(refused, { error: "failed", status: 409, words: "the run has ended: send it as a new message" });
  assert.equal(afterSteer(refused), "send");
  const full = new Coach({ token: "t", fetch: async () => reply({ error: "Up to 10 messages…", code: "held_full" }, 409) });
  assert.equal(afterSteer(await full.steerTaf("taf-a", "run_2", "b", "m1").catch(steerRefusal)), "full");
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  assert.match(sw.slice(sw.indexOf("taf_steer:"), sw.indexOf("taf_send:")), /\.steerTaf\(m\.taf, m\.run, m\.words, m\.clientID\)\.catch\(steerRefusal\)/);
});

test("a write that settled the message is the only send: done, full and failed settle it; only an older 409 sends again", () => {
  assert.equal(settled("done"), true);
  assert.equal(settled("full"), true);
  assert.equal(settled("failed"), true);
  assert.equal(settled("send"), false);
  // The panel's write answers with settled(next) alone, and sendTaf goes on to a new message only when that's false.
  const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  const steer = js.slice(js.indexOf("async function steerTaf("), js.indexOf("function drawSteering("));
  assert.deepEqual(steer.match(/return [^;]*;/g), ["return false;", "return settled(next);"]);
  assert.match(steer, /if \(!settled\(next\)\) return false;/);
  const send = js.slice(js.indexOf("async function sendTaf("), js.indexOf("async function steerTaf("));
  assert.match(send, /if \(run && \(await steerTaf\(to, run, words\)\)\) return;/);
});

test("a refused write puts the person's words back in the box, with tafs cloud's words for a full hold", () => {
  const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  const steer = js.slice(js.indexOf("async function steerTaf("), js.indexOf("function drawSteering("));
  assert.match(steer, /if \(!\$\("tafWords"\)\.value\) \$\("tafWords"\)\.value = words;/);
  assert.match(steer, /next === "full" && r\.words \? r\.words : t\("taf_error", tafName\(\)\)/);
  assert.match(steer, /drafts\.set\(to, words\)/);
});

test("the run written to is the one at work, never the steering's", async () => {
  const at = (body) => new Coach({ token: "t", fetch: async () => reply({ messages: [], ...body }) }).tafThread("taf-a");
  assert.equal((await at({ working: { session: "s1", run: "run_2" }, steering: { run: "run_1", untaken: [] } })).run, "run_2");
  assert.equal((await at({ working: { session: "s1", run: "run_2" } })).run, "run_2");
  assert.equal((await at({ working: { session: "s1" }, steering: { run: "run_1", untaken: [] } })).run, null);
});

test("a steered or held line holding markup is drawn as text: the panel writes words through drawn (setWords), never as HTML", () => {
  const markup = '<img src=x onerror="alert(1)">only Friday';
  // setWords, on either screen, makes text and isolating spans only: a node here throws on any HTML sink.
  const node = (tag) => {
    const n = { tag, children: [], dir: "", append: (...k) => n.children.push(...k) };
    Object.defineProperty(n, "textContent", { set: (v) => (n.children = v === "" ? [] : [{ text: String(v) }]) });
    for (const sink of ["innerHTML", "outerHTML"]) Object.defineProperty(n, sink, { set: () => assert.fail("HTML sink: " + sink) });
    n.insertAdjacentHTML = () => assert.fail("HTML sink: insertAdjacentHTML");
    return n;
  };
  const doc = { createElement: (t) => node(t), createTextNode: (text) => ({ text: String(text) }) };
  const texts = (n) => (n.tag ? n.children.flatMap(texts) : [n.text]);
  for (const screen of ["ltr", "rtl"]) {
    const el = node("div");
    setWords(doc, el, markup, screen);
    assert.deepEqual(texts(el), [markup]);
    assert.ok(el.children.every((c) => !c.tag || c.tag === "span"));
  }
  const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  const line = js.slice(js.indexOf("function steeredLine("), js.indexOf('$("coachBack").onclick'));
  assert.match(line, /drawn\(box, words\);/);
  assert.match(line, /note\.textContent = line;/);
  const draw = js.slice(js.indexOf("function drawSteering("), js.indexOf("function steeredLine("));
  assert.match(draw, /steeredLine\(words, t\("steer_reads_next", tafName\(\)\), "steered"\)/);
  assert.match(draw, /steeredLine\(steering\.held, t\("steer_held"\), "held"\)/);
});
