import { test } from "node:test";
import assert from "node:assert/strict";
import { approveOnceAsk, readAsk, askState, askLine, READ_PAST_END_MS } from "../src/asks.js";

const w = (k, v = {}) => (v.device ? `${k}(${v.device})` : k);

test("Approve once is asked with no body, on KIFF's own host, its fields in that order", () => {
  assert.equal(approveOnceAsk("https://api.kiff.dev", "exc_1"), '{"method":"POST","url":"https://api.kiff.dev/v1/me/card-exceptions/exc_1/approve-once","body":""}');
  assert.equal(JSON.parse(approveOnceAsk("https://api.kiff.dev", "a/b")).url, "https://api.kiff.dev/v1/me/card-exceptions/a%2Fb/approve-once");
});

test("an ask must name an id and an end, or it isn't one; the phone's name is cleaned and capped", () => {
  assert.equal(readAsk({ status: "open", expires_at: "2026-12-18T05:00:00Z" }), undefined);
  assert.equal(readAsk({ id: "a", status: "open", expires_at: "soon" }), undefined);
  const a = readAsk({ id: "a", status: "open", expires_at: "2026-12-18T05:00:00Z", phone_name: "Ana's\niPhone" + "x".repeat(80) });
  assert.equal(a.phone.length, 64);
  assert.ok(!/[\u0000-\u001f]/.test(a.phone));
});

test("the card's state for each answer, and an open ask past its end is no answer, never done", () => {
  const ask = (status, expiresAt = "2026-12-18T05:05:00Z") => ({ id: "a", status, expiresAt, phone: "Ana's iPhone" });
  const now = Date.parse("2026-12-18T05:00:00Z");
  assert.equal(askState({ ask: ask("open") }, now).kind, "waiting");
  assert.equal(askState({ ask: ask("done") }, now).kind, "done");
  assert.equal(askState({ ask: ask("declined") }, now).kind, "declined");
  assert.equal(askState({ ask: ask("expired") }, now).kind, "no_answer");
  assert.equal(askState({ ask: ask("ended") }, now).kind, "cant");
  assert.equal(askState({ ask: ask("cancelled") }, now).kind, "cancelled");
  assert.equal(askState({ ask: ask("something new") }, now).kind, "waiting", "a status this page doesn't know waits on");
  assert.equal(askState({ ask: ask("open", "2026-12-18T04:59:45Z") }, now).kind, "waiting", "read on for 30 s past its end");
  assert.equal(askState({ ask: ask("open", "2026-12-18T04:59:00Z") }, now + READ_PAST_END_MS + 61_000).kind, "no_answer");
  assert.deepEqual(askState({ refused: "asks_paused", phone: "Ana's iPhone" }), { kind: "paused", phone: "Ana's iPhone" });
  assert.equal(askState({ refused: "no_phone_to_ask" }).kind, "cant");
  assert.equal(askState({ refused: "not_askable" }).kind, "cant");
});

test("each state's line, in the shared words; Ask again only after a decline or no answer", () => {
  assert.deepEqual(askLine({ kind: "waiting", phone: "P" }, w), { text: "approval.sent_to_device(P)", cancel: true });
  assert.deepEqual(askLine({ kind: "waiting" }, w), { text: "approval.sent_to_device_unnamed", cancel: true });
  assert.equal(askLine({ kind: "declined", phone: "P" }, w).again, true);
  assert.equal(askLine({ kind: "no_answer" }, w).again, true);
  assert.equal(askLine({ kind: "cant" }, w).again, undefined);
  // A paused computer is never a dead end: how the pause ends, and Ask again.
  assert.deepEqual(askLine({ kind: "paused", phone: "P" }, w), { text: "approval.ask_paused(P) approval.ask_paused_how", again: true });
});

test("an ask KIFF didn't take (one already open, or unavailable) didn't go through, with Ask again; never \"can't approve here\"", () => {
  const w = (k, v) => (k === "common.didnt_go_through" ? `“${v.what}” didn't go through. ${v.why}` : k);
  for (const refused of ["ask_open", "unavailable", "500"]) {
    const st = askState({ refused });
    assert.equal(st.kind, "not_taken");
    const line = askLine(st, w);
    assert.equal(line.text, "“needs_you.approve_once” didn't go through.");
    assert.equal(line.again, true);
  }
});
