// The browser's check of a KIFF receipt, against the same receipt the other apps check: signed the way KIFF signs and
// written by the receipts endpoint's encoder, with a test key. Its chain has what a re-encoding would change: escaped
// <, > and &, a map's sorted keys, and Go's 1e+21.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sha256 } from "../../chrome/src/crypto.js";
import { checkReceipt, jsonValue, keccak256, keysAreUnique, signerAddress, hex, KIFF_SIGNER } from "../src/receipt.js";

const SIGNED = readFileSync(new URL("./receipt-signed.json", import.meta.url), "utf8");
const TEST_SIGNER = "0x2c7536e3605d9c16a7a3d7b1898e529396a65c23";
const B = (s) => new TextEncoder().encode(s);
const Q = (s) => s.replaceAll("'", '"');
const check = (s, expected = TEST_SIGNER) => checkReceipt(B(s), { sha256, expected });

test("keccak matches the standard vectors, either side of a block", () => {
  assert.equal(hex(keccak256(new Uint8Array())), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(hex(keccak256(B("abc"))), "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
  assert.equal(hex(keccak256(new Uint8Array(135).fill(0x61))), "34367dc248bbd832f4e3e69dfaac2f92638bd0bbd18f2912ba4ef454919cf446");
  assert.equal(hex(keccak256(new Uint8Array(136).fill(0x61))), "a6c4d403279fe3e0af03729caada8374b5ca54d8065329a3ebcaeb4b60aa386e");
  assert.equal(hex(keccak256(new Uint8Array(300).fill(0x61))), "5b7e0e47a96f32a88b4f14ca177982790807c40e1a105742ba0fc1babe1ef826");
});

test("a receipt KIFF signed checks out; production pins KIFF's own signer", async () => {
  assert.deepEqual(await check(SIGNED), { verified: TEST_SIGNER });
  assert.deepEqual(await checkReceipt(B(SIGNED), { sha256 }), { failed: "receipt.check.not_kiff" });
  assert.equal(KIFF_SIGNER, "0x2f297affd7b62ef712a1e3158421ccb4bf2efcbe");
});

test("the chain is hashed as written, not re-encoded", () => {
  const chain = new TextDecoder().decode(jsonValue(B(SIGNED), "causal_chain"));
  assert.ok(chain.startsWith(Q("[{'sequence':1,'kind':'decision'")));
  assert.ok(chain.includes("\\u003c€100\\u003e \\u0026 more"));
  assert.ok(chain.endsWith(Q("'big':1e+21,'tool':{'status':'done'}}}]")));
  assert.equal(jsonValue(B(SIGNED), "missing"), undefined);
});

test("a receipt that repeats a key is refused, at its top and in its attestation", async () => {
  assert.equal(keysAreUnique(B(Q("{'a':1,'b':{'a':2},'c':[{'a':3}]}"))), true);
  assert.equal(keysAreUnique(B(SIGNED)), true);
  const twice = SIGNED.slice(0, -1) + Q(",'causal_chain':[{'sequence':1,'kind':'decision','message':'refund €5'}]}");
  assert.deepEqual(await check(twice), { failed: "receipt.check.unreadable" });
  const signer = SIGNED.replace(Q("'algorithm':'secp256k1+keccak256',"), Q("'algorithm':'secp256k1+keccak256','wallet_address':'0x0',"));
  assert.notEqual(signer, SIGNED);
  assert.deepEqual(await check(signer), { failed: "receipt.check.unreadable" });
});

test("a changed byte in the chain fails", async () => {
  for (const [from, to] of [["'data_hash':'bb'", "'data_hash':'bc'"], ["'amount':15000", "'amount':95000"]]) {
    const changed = SIGNED.replace(Q(from), Q(to));
    assert.notEqual(changed, SIGNED);
    assert.deepEqual(await check(changed), { failed: "receipt.check.signature_mismatch" });
  }
});

test("not signed yet isn't a failure; a malformed or unknown signature is", async () => {
  const pending = SIGNED.replace(/"attestation":\{[^}]*\}/, '"attestation":null');
  assert.notEqual(pending, SIGNED);
  assert.deepEqual(await check(pending), { notSignedYet: true });
  assert.equal(signerAddress(new Uint8Array(32).fill(1), new Uint8Array(65)), undefined);
  assert.equal(signerAddress(new Uint8Array(32).fill(1), new Uint8Array(65).fill(0xff)), undefined);
  assert.deepEqual(await check(SIGNED.replace(/"signature":"[0-9a-f]+"/, '"signature":"00"')), { failed: "receipt.check.malformed_signature" });
  assert.deepEqual(await check("not json"), { failed: "receipt.check.unreadable" });
  assert.deepEqual(await check(SIGNED.replace("secp256k1+keccak256", "ed25519")), { failed: "receipt.check.unknown_signature" });
  const chain = new TextDecoder().decode(jsonValue(B(SIGNED), "causal_chain"));
  const noChain = SIGNED.replace(`"causal_chain":${chain},`, "");
  assert.notEqual(noChain, SIGNED);
  assert.deepEqual(await check(noChain), { failed: "receipt.check.no_steps" });
});

test("a recovery id outside 0–3 is refused; 27 and up is the same signature written the Ethereum way", async () => {
  const withV = (v) => SIGNED.replace(/"signature":"([0-9a-f]{128})01"/, (_, rs) => `"signature":"${rs}${v}"`);
  assert.notEqual(withV("1c"), SIGNED);
  for (const v of ["04", "1a", "1f"]) assert.deepEqual(await check(withV(v)), { failed: "receipt.check.signature_mismatch" });
  assert.deepEqual(await check(withV("1c")), { verified: TEST_SIGNER });
  for (const v of [4, 26, 31]) {
    const raw = new Uint8Array(65).fill(1);
    raw[64] = v;
    assert.equal(signerAddress(new Uint8Array(32).fill(1), raw), undefined);
  }
});

import { receiptSteps, stepWords, sameAmount, mismatchKey, showsWhatHappened, receiptDate } from "../src/receipt.js";

const bytes = (o) => new TextEncoder().encode(typeof o === "string" ? o : JSON.stringify(o));
const chainOf = (steps, extra = {}) => bytes({ issued_at: "2026-11-14T17:30:01Z", causal_chain: steps, attestation: { signature: "0xabcdef0123" }, ...extra });

test("a receipt's steps read as the Mac's ReceiptSteps: KIFF's step words over its message, its kind when there's none", () => {
  const r = receiptSteps(chainOf([
    { sequence: 1, kind: "decision", message: "held: over €100", occurred_at: "2026-11-14T17:30:00.25Z", data_hash: "aa12bb34cc56dd78ef34", data: { amount: { value: "150.00", unit: "EUR" }, on_hash: "sha256:00" } },
    { sequence: 2, kind: "hold_settled", data_hash: "bb", data: { answer: "reject" } },
    { sequence: true, kind: "tool_result" },
  ], { step_words: [{ sequence: 1, words: " Held: over your €100 limit " }, { sequence: 2, words: "  " }, { sequence: 1.5, words: "no" }, { sequence: "3", words: "no" }] }));
  assert.deepEqual(r.steps.map((s) => s.words), ["Held: over your €100 limit", "hold settled", "tool result"]);
  assert.deepEqual(r.steps.map((s) => s.message), ["held: over €100", "hold settled", "tool result"]);
  assert.deepEqual(r.steps.map((s) => s.hash), ["aa12…ef34", "bb", ""]);
  assert.deepEqual(r.steps[0].amount, { value: "150.00", unit: "EUR" });
  assert.equal(r.steps[0].onHash, "sha256:00");
  assert.equal(r.steps[1].answer, "reject");
  assert.equal(r.steps[0].at.toISOString(), "2026-11-14T17:30:00.250Z");
  assert.equal(r.steps[1].at, undefined);
  assert.equal(r.issuedAt.toISOString(), "2026-11-14T17:30:01.000Z");
  assert.equal(r.signature, "0xabcdef0123");
  assert.deepEqual([...stepWords({ step_words: "x" })], []);
  // A chain that doesn't read shows no steps, and nothing as what happened.
  for (const bad of [bytes("not json"), bytes({ causal_chain: "x" }), bytes({ causal_chain: [1] }), bytes({}), new Uint8Array([0xff])]) assert.deepEqual(receiptSteps(bad).steps, []);
  assert.equal(receiptDate("2026-11-14 17:30:00"), undefined);
  // Windows' signed fixture: its two steps, the second named by its kind.
  const signed = receiptSteps(readFileSync(new URL("./receipt-signed.json", import.meta.url)));
  assert.deepEqual(signed.steps.map((s) => s.words), ["held: over <€100> & more", "settled"]);
});

test("the line is held against what KIFF signed: its payment, then its amount, then its answer", async () => {
  const isOn = async (value, hash) => hash === `h(${value})`;
  const r = receiptSteps(chainOf([
    { kind: "decision", data: { amount: { value: "150.00", unit: "eur" }, on_hash: "h(pi_1)" } },
    { kind: "hold_settled", data: { answer: "approve_once" } },
  ]));
  const line = { onValue: "pi_1", amount: { value: "150", unit: "EUR" }, answer: "approved_once" };
  assert.equal(await mismatchKey(r, line, isOn), undefined);
  assert.equal(await mismatchKey(r, { ...line, onValue: "pi_2", amount: { value: "1", unit: "EUR" } }, isOn), "receipt.check.payment_mismatch");
  assert.equal(await mismatchKey(r, { ...line, amount: { value: "150.01", unit: "EUR" }, answer: "refused" }, isOn), "receipt.check.amount_mismatch");
  assert.equal(await mismatchKey(r, { ...line, amount: { value: "150", unit: "USD" } }, isOn), "receipt.check.amount_mismatch");
  assert.equal(await mismatchKey(r, { ...line, answer: "refused" }, isOn), "receipt.check.answer_mismatch");
  // A line not named, with no amount or answer, compares nothing.
  assert.equal(await mismatchKey(r, {}, isOn), undefined);
  assert.equal(await mismatchKey({ steps: [] }, line, isOn), undefined);
  assert.ok(sameAmount({ value: "-0.50", unit: "EUR" }, { value: "-0.5", unit: "eur" }));
  assert.ok(sameAmount({ value: "007", unit: "JPY" }, { value: "7.000", unit: "JPY" }));
  assert.ok(!sameAmount({ value: "150abc", unit: "EUR" }, { value: "150", unit: "EUR" }));
  assert.ok(sameAmount({ value: "1e2" }, { value: "1e2" }));
  // What happened: only verified and matching.
  assert.equal(showsWhatHappened({ verified: "0x" }, undefined), true);
  assert.equal(showsWhatHappened({ verified: "0x" }, "receipt.check.amount_mismatch"), false);
  for (const c of [{ notSignedYet: true }, { failed: "receipt.check.not_kiff" }, undefined]) assert.equal(showsWhatHappened(c, undefined), false);
});
