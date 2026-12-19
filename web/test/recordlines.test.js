import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readRecordEntry } from "../src/record.js";
import { line, decidedLine, resultLine, answerer, decisionWords, receiptLabel, receiptOutcome, receiptDecidedBy, receiptOn, onText, isWaiting, isOn, naming, tafsToName, readCalls } from "../src/recordlines.js";
import { makeWords, loadTable } from "../src/words.js";

// The Mac's RecordReadsTests, line for line: the same calls, the same English.
const STRINGS = new URL("../../app/strings", import.meta.url).href;
const fsFetch = async (url) => {
  try { const text = readFileSync(new URL(url)); return { ok: true, json: async () => JSON.parse(text) }; } catch { return { ok: false }; }
};
const wordsIn = async (lang) => makeWords(await loadTable(fsFetch, STRINGS, lang), lang);
const signed = { receipt: { trace_id: "01KTRACE", status: "signed" } };
const entry = (kind = "done", call = {}, detail = "tafs cloud's line", over = {}) => readRecordEntry({
  id: "a", at: "2026-11-14T17:30:00Z", kind, title: "Refund a payment", detail, time: "18:30", taf: { id: "taf_1", name: "Refunds" },
  amount_text: "€150.00", call: { proposal_id: "p", ...call }, ...over,
});
const sha256 = async (bytes) => createHash("sha256").update(bytes).digest();

test("a row's second line is the iPad's: who decided, then what became of it, in the shared words", async () => {
  const en = await wordsIn("en");
  const l = (kind, extra = {}, detail) => line(entry(kind, { ...signed, ...extra }, detail), en);
  assert.equal(l("done"), "within its Card · done");
  assert.equal(l("not_done"), "within its Card · not done");
  assert.equal(l("sending"), "within its Card · sent, no answer yet");
  assert.equal(l("unknown"), "within its Card · result unknown");
  assert.equal(l("refused"), "refused by its Card · nothing sent");
  assert.equal(l("revoked"), "Card revoked · nothing sent");
  assert.equal(l("approved"), "approved by you · done");
  // Held, then allowed with no answer from the owner (its Card changed): the Card's, never "approved by you".
  assert.equal(l("done", { outcome: "allowed", held: true }), "within its Card · done");
  assert.equal(l("done", { outcome: "allowed", held: true, answer: { decision: "approved_once", you: true } }), "approved by you · done");
  assert.equal(l("done", { answer: { decision: "approved_once", you: true } }), "approved by you · done");
  assert.equal(l("refused", { answer: { decision: "refused", by: "admin" } }), "refused by an admin · nothing sent");
  assert.equal(l("done", { answer: { decision: "approved_once", by: "finance_lead" } }), "approved by someone with the role finance lead · done");
  assert.equal(l("done", { answer: { decision: "approved_once" } }), "approved by someone else · done");
  assert.equal(l("held", {}, "Waiting for you"), "waiting for you · nothing sent yet");
  // The receipt's decision, in its facts line.
  const d = (kind, extra = {}) => decisionWords(entry(kind, { ...signed, ...extra }), en);
  assert.equal(d("done"), "allowed by the Card");
  assert.equal(d("refused"), "refused by the Card");
  assert.equal(d("held"), "held for you by the Card");
  assert.equal(d("approved"), "held → approved by you");
  assert.equal(d("done", { outcome: "allowed", held: true }), "allowed by the Card");
  assert.equal(d("done", { answer: { decision: "approved_once", you: true } }), "held → approved once by you");
  assert.equal(d("refused", { answer: { decision: "refused", by: "admin" } }), "held → refused by an admin");
  // No receipt and no answer: tafs cloud's line. A receipt without its trace isn't one.
  assert.equal(line(entry("done", {}, "Done, within its Card"), en), "Done, within its Card");
  assert.equal(line(entry("done", { receipt: { trace_id: "", status: "pending" } }, "d"), en), "d");
});

test("every word of a line is in each shipped language", async () => {
  const { shipped } = JSON.parse(readFileSync(new URL("../../app/strings/languages.json", import.meta.url)));
  for (const lang of shipped) {
    const say = await wordsIn(lang);
    for (const kind of ["done", "not_done", "sending", "unknown", "refused", "revoked", "approved", "started"]) {
      const e = entry(kind, { ...signed, answer: { decision: "refused", by: "viewer" } });
      for (const part of [decidedLine(e, say), resultLine(e, say), answerer(e, say), decisionWords(e, say), receiptLabel(e, say), receiptOutcome(e, say), receiptDecidedBy(e, say, lang)]) {
        assert.ok(part && !/(^|[^\p{L}])(receipt|record|people|card)\.[a-z_]/u.test(part), `${lang} ${kind}: ${part}`);
      }
    }
  }
});

test("a held line KIFF no longer holds says so; until KIFF's held list is read, it waits", async () => {
  const en = await wordsIn("en");
  const held = entry("held", signed, "Waiting for you");
  assert.equal(isWaiting(held, undefined), true);
  assert.equal(isWaiting(held, new Set(["p"])), true);
  assert.equal(isWaiting(held, new Set(["q"])), false);
  assert.equal(line(held, en, false), "no longer waiting · nothing sent");
});

test("a line is named only by a value whose SHA-256 is KIFF's hash, and shows its last five", async () => {
  const en = await wordsIn("en");
  const value = "pi_3QbstR";
  const hash = "sha256:" + createHash("sha256").update(value).digest("hex");
  const e = entry("done", { ...signed, entity_id: "inv_1", on_hash: hash, on_arg: "payment_intent" });
  assert.deepEqual(tafsToName([e], new Set(["taf_1"])), ["taf_1"]);
  assert.deepEqual(tafsToName([e], new Set(["taf_2"])), []);
  const [g] = await naming([{ id: "g", entries: [e] }], new Map([["inv_1", value]]), sha256);
  assert.equal(onText(g.entries[0], en), "payment intent …QbstR");
  assert.equal(receiptOn(g.entries[0]), "payment intent pi_3QbstR");
  assert.equal(line(g.entries[0], en), "payment intent …QbstR · within its Card · done");
  const [bad] = await naming([{ id: "g", entries: [e] }], new Map([["inv_1", "pi_other"]]), sha256);
  assert.equal(bad.entries[0].onValue, undefined);
  assert.equal(await isOn(value, hash.toUpperCase(), sha256), false);
  assert.equal(onText({ ...g.entries[0], onValue: "short", onArg: undefined }, en), "it short");
  assert.deepEqual(readCalls({ calls: [{ invocation: "inv_1", value }] }), [["inv_1", value]]);
  assert.equal(readCalls({ calls: [{ invocation: "inv_1" }] }), undefined);
  assert.equal(readCalls({}), undefined);
});

test("the receipt sheet's facts read as the Mac's", async () => {
  const en = await wordsIn("en");
  assert.equal(receiptLabel(entry("done", signed), en), en("receipt.label.done"));
  assert.equal(receiptLabel(entry("refused", { ...signed, answer: { decision: "refused", you: true } }), en), "Refused by you");
  assert.equal(receiptOutcome(entry("done", { ...signed, amount: { value: "150.00", unit: "EUR" } }), en), "Done. €150.00 moved.");
  assert.equal(receiptDecidedBy(entry("done", { ...signed, answer: { decision: "approved_once", by: "admin", signed: true, device: "Mac" } }), en, "en"), "An admin, signed on Mac");
  assert.equal(receiptDecidedBy(entry("done", signed), en, "en"), en("receipt.decided_by.kiff"));
});

import { heldProposals } from "../src/recordlines.js";
test("KIFF's held list, by proposal: a Card unit request isn't a held call; a list that doesn't read whole is none", () => {
  assert.deepEqual([...heldProposals({ exceptions: [{ id: "h1", proposal_id: "p1" }, { id: "h2" }, { id: "h3", kind: "card_unit", proposal_id: "p3" }] })], ["p1", "h2"]);
  assert.equal(heldProposals({ exceptions: [{ id: "h1" }, { proposal_id: "p" }] }), undefined);
  assert.equal(heldProposals({}), undefined);
  assert.deepEqual([...heldProposals({ exceptions: [] })], []);
});

import { spent, spentWords } from "../src/recordlines.js";
import currencies from "../../vectors/currency-digits.json" with { type: "json" };
test("a day's spent sum, as the Mac's: per currency in the order met, exact, only what Money moved keeps, only ISO money", async () => {
  const en = await wordsIn("en");
  const fr = await wordsIn("fr");
  const moved = (value, unit, kind = "done") => entry(kind, { amount: { value, unit } });
  const day = [moved("150.00", "EUR"), moved("20", "USD"), moved("20.5", "EUR"), moved("0.1", "EUR"), moved("999", "EUR", "refused"),
    moved("3", "XAU"), moved("7", "calls"), moved("1e3", "EUR"), entry("done", {}, "d", { amount_text: undefined })];
  assert.deepEqual(spent(day, currencies.digits).map((s) => [s.unit, String(s.minor), s.scale]), [["EUR", "17060", 2], ["USD", "20", 0]]);
  const line = spentWords(day, currencies.digits, en);
  assert.equal(line, "€170.60 + $20 spent");
  assert.ok(line.indexOf("€") < line.indexOf("$"));
  const french = spentWords(day, currencies.digits, fr);
  assert.ok(french.includes("170,60") && !french.includes("spent"), french);
  assert.equal(spentWords([], currencies.digits, en), undefined);
  // Exact where a float isn't (0.1 + 0.2), at its parts' decimals, as the Mac writes it.
  assert.equal(spentWords([moved("0.1", "EUR"), moved("0.2", "EUR")], currencies.digits, en), "€0.3 spent");
  // A fund code keeps its digits; a code ISO doesn't list isn't money.
  assert.equal(spent([moved("1.2345", "CLF"), moved("5", "HRK")], currencies.digits).map((s) => s.unit).join(), "CLF");
});
