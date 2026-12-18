import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keysOnce, sortedJSON, batchAskable, readStart, together, startAsk, GATEWAY, TOOLS_BATCH, MAX_BODY } from "../src/coachstart.js";

const contract = (name) => JSON.parse(readFileSync(new URL(`../../contracts/${name}`, import.meta.url), "utf8")).answer;
export const SETUP_START = contract("setup-start.json");

test("no key twice: checked on the text, an escaped spelling the same key, nested too", () => {
  assert.equal(keysOnce('{"a":1,"b":{"a":2},"c":[{"a":1},{"a":2}]}'), true);
  assert.equal(keysOnce('{"a":1,"a":2}'), false);
  assert.equal(keysOnce('{"a":1,"\\u0061":2}'), false, "an escaped spelling is the same key");
  assert.equal(keysOnce('{"x":{"k":true,"k":false}}'), false, "nested");
  assert.equal(keysOnce('[{"k":1},{"z":{"q":1,"q":1}}]'), false, "inside a list");
  assert.equal(keysOnce('{"s":"{\\"a\\":1,\\"a\\":2}"}'), true, "a string that looks like JSON is a string");
  assert.equal(keysOnce("{"), false);
  assert.equal(keysOnce("not json"), false);
  assert.equal(keysOnce(' {"a" : [ 1 , -2.5e3 , true , null , "x" ] } '), true);
});

test("a body written again with its keys in order, the same value", () => {
  assert.equal(sortedJSON({ b: 1, a: { d: [true, { z: 1, y: "/" }], c: null } }), '{"a":{"c":null,"d":[true,{"y":"/","z":1}]},"b":1}');
  assert.deepEqual(JSON.parse(sortedJSON(SETUP_START.start.requests[0].body)), SETUP_START.start.requests[0].body);
});

test("KIFF's BatchAskable: connections, each control true as a JSON boolean; no key twice", () => {
  assert.equal(batchAskable('{"connections":[{"name":"a","control":true}]}'), true);
  assert.equal(batchAskable('{"connections":[{"name":"a","control":1}]}'), false, "a 1 isn't true");
  assert.equal(batchAskable('{"connections":[{"name":"a","control":"true"}]}'), false);
  assert.equal(batchAskable('{"connections":[{"name":"a","control":true},{"name":"b"}]}'), false, "every one");
  assert.equal(batchAskable('{"connections":[]}'), false);
  assert.equal(batchAskable('{"connections":[{"control":true}],"connections":[]}'), false, "a key twice");
  assert.equal(batchAskable('{"connections":[],"connections":[{"control":true}]}'), false, "a key twice whose last copy reads right");
  assert.equal(batchAskable('{"connections":[{"control":false,"control":true}]}'), false, "control twice");
  assert.equal(batchAskable("[]"), false);
});

test("the first start reads as the Mac reads it, from tafs cloud's contract", () => {
  const s = readStart(JSON.stringify(SETUP_START));
  assert.equal(s.state, "to_give");
  assert.equal(s.scheme, "kiff.requests.v1");
  assert.equal(s.listed, 2);
  assert.equal(together(s), true);
  const draft = s.requests.find((r) => r.id === "draft");
  assert.equal(draft.cards, 20, "the draft's Cards in KIFF's words");
  assert.equal(readStart(JSON.stringify({ setup: { id: "x" }, start: SETUP_START.start })), undefined, "Coach exists");
  assert.equal(readStart("{}"), undefined);
  assert.equal(readStart("nope"), undefined);
});

test("the ask: the pair's batch alone, on KIFF's gateway, in {method, url, body} order", () => {
  const ask = startAsk(readStart(JSON.stringify(SETUP_START)));
  assert.ok(ask);
  assert.match(ask, /^\{"method":"POST","url":"https:\/\/mcp\.kiff\.dev\/v1\/connections\/batch","body":"/);
  const parsed = JSON.parse(ask);
  assert.equal(parsed.url, GATEWAY + TOOLS_BATCH);
  assert.deepEqual(JSON.parse(parsed.body), SETUP_START.start.requests.find((r) => r.id === "connect").body, "the batch as tafs cloud wrote it");
  assert.equal(batchAskable(parsed.body), true);
});

test("no ask for a start that isn't the pair, a draft with no Cards in KIFF's words, a key twice, or a batch KIFF won't take", () => {
  const base = structuredClone(SETUP_START);
  const ask = (mutate, text) => { const s = structuredClone(base); mutate?.(s); return startAsk(readStart(text ?? JSON.stringify(s))); };
  assert.ok(ask());
  assert.equal(ask((s) => { s.start.state = "given"; }), undefined, "nothing to give");
  assert.equal(ask((s) => { s.start.scheme = "kiff.request.v1"; }), undefined, "not the pair");
  assert.equal(ask((s) => { s.start.requests = s.start.requests.filter((r) => r.id !== "draft"); }), undefined, "a batch alone");
  assert.equal(ask((s) => { s.start.requests.find((r) => r.id === "draft").cards = []; }), undefined, "Cards no one has read");
  assert.equal(ask((s) => { s.start.requests.find((r) => r.id === "connect").gateway = false; }), undefined, "off the gateway");
  assert.equal(ask((s) => { s.start.requests.find((r) => r.id === "connect").path = "/v1/connections"; }), undefined, "another route");
  assert.equal(ask((s) => { s.start.requests.find((r) => r.id === "connect").body.connections[0].control = 1; }), undefined, "control not a boolean");
  // A key twice anywhere in the answer, as served: never rebuilt away.
  const text = JSON.stringify(base).replace('"state":"to_give"', '"state":"to_give","state":"to_give"');
  assert.equal(ask(undefined, text), undefined, "a key twice in the answer");
  // Too big to ask.
  assert.equal(ask((s) => { s.start.requests.find((r) => r.id === "connect").body.connections[0].name = "x".repeat(MAX_BODY); }), undefined);
});
