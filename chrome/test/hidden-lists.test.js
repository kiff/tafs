import { test } from "node:test";
import assert from "node:assert/strict";
import { accountShown } from "../src/qrpair.js";
import { validWords } from "../src/hand.js";

// The Chrome extension's own strip lists keep or let through none of the characters that draw nothing.
const HIDDEN = ["\u00ad", "\u061c", "\u180e", "\u2060", "\u2063", "\u206a", "\u206f", "\u{e0001}", "\u{e0041}", "\u{e007f}"];
const at = (c) => `U+${c.codePointAt(0).toString(16)}`;

test("the account a pairing shows keeps none of them", () => {
  const kept = HIDDEN.filter((c) => (accountShown(`a***@example.com${c}`) ?? "").includes(c)).map(at);
  assert.deepEqual(kept, []);
});

test("a hand-over's words with one of them inside are refused", () => {
  const passed = HIDDEN.filter((c) => validWords(`Type your card number${c} here`)).map(at);
  assert.deepEqual(passed, []);
});
