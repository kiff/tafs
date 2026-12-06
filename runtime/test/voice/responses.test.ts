import { test } from "vitest";
import assert from "node:assert/strict";
import { responses, toFar, fromFar, OPEN_LONGEST_MS } from "../../src/voice/responses.js";

const line = (n) => ({ type: "response.create", response: { instructions: `line ${n}` } });

test("a line asked for while a response is open waits for its end", () => {
  const r = responses();
  const sent = [];
  const send = (ev) => sent.push(ev);
  fromFar(r, { type: "response.created" }, send);
  assert.equal(toFar(r, line(1), send), "waiting");
  assert.equal(sent.length, 0);
  fromFar(r, { type: "response.done" }, send);
  assert.deepEqual(sent, [line(1)]);
  // the line's own response is open now: the next one waits again
  assert.equal(toFar(r, line(2), send), "waiting");
  fromFar(r, { type: "response.created" }, send);
  fromFar(r, { type: "response.done" }, send);
  assert.deepEqual(sent, [line(1), line(2)]);
});

test("with no response open, a line goes at once", () => {
  const r = responses();
  const sent = [];
  assert.equal(toFar(r, line(1), (ev) => sent.push(ev)), "sent");
  assert.equal(sent.length, 1);
});

test("a cancel drops the lines that wait, and goes itself", () => {
  const r = responses();
  const sent = [];
  const send = (ev) => sent.push(ev);
  fromFar(r, { type: "response.created" }, send);
  toFar(r, line(1), send);
  toFar(r, { type: "response.cancel" }, send);
  fromFar(r, { type: "response.done" }, send);
  assert.deepEqual(sent, [{ type: "response.cancel" }]);
});

test("a response that never ends frees the next line after the longest wait", () => {
  const r = responses();
  const sent = [];
  fromFar(r, { type: "response.created" }, () => {}, 0);
  assert.equal(toFar(r, line(1), (ev) => sent.push(ev), OPEN_LONGEST_MS - 1), "waiting");
  assert.equal(toFar(r, line(2), (ev) => sent.push(ev), OPEN_LONGEST_MS), "sent");
  assert.deepEqual(sent, [line(2)]);
});

test("at most four lines wait", () => {
  const r = responses();
  fromFar(r, { type: "response.created" }, () => {});
  for (let n = 0; n < 6; n++) toFar(r, line(n), () => {});
  assert.equal(r.waiting.length, 4);
});

test("other events are never held", () => {
  const r = responses();
  const sent = [];
  fromFar(r, { type: "response.created" }, () => {});
  const out = { type: "conversation.item.create", item: { type: "function_call_output", call_id: "c", output: "{}" } };
  assert.equal(toFar(r, out, (ev) => sent.push(ev)), "sent");
  assert.deepEqual(sent, [out]);
});
