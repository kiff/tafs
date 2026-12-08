import { test } from "vitest";
import assert from "node:assert/strict";
import { mask, forModel, firstSentenceOf } from "../../src/voice/mask.js";

test("links, emails, ids, card, account and phone numbers are masked", () => {
  const got = mask(
    "Sent to ana.lopez@example.com, see https://dash.example.com/x?id=1. " +
      "Customer " + ["cus", "Q1w2E3r4T5y6"].join("_") + ", card 4242 4242 4242 4242, " +
      "IBAN FR76 3000 6000 0112 3456 7890 189, call +33 6 12 34 56 78.",
  );
  for (const leak of ["ana.lopez", "example.com", "Q1w2E3r4", "4242", "FR76", "6 12 34"]) {
    assert.ok(!got.includes(leak), `${leak} kept: ${got}`);
  }
  assert.match(got, /\(an email address\)/);
  assert.match(got, /\(a link\)/);
  assert.match(got, /\(an id\)/);
});

test("dates, times and small numbers stay", () => {
  const s = "Moved your call to 2026-12-05 at 18:00; 3 invoices, 12 rows.";
  assert.equal(mask(s), s);
});

test("amounts stay outside the car and go in it", () => {
  const s = "Refunded 31 EUR and €1,250.00, then $9.";
  assert.equal(mask(s), s);
  const car = mask(s, true);
  for (const a of ["31", "1,250", "$9"]) assert.ok(!car.includes(a), `${a} kept: ${car}`);
});

test("forModel keeps one short line", () => {
  const got = forModel("a\n\nb   c" + "x".repeat(3000), false, 100);
  assert.ok(got.length <= 100);
  assert.ok(!got.includes("\n"));
});

test("the first sentence waits for its line to end, and is masked as a whole", () => {
  const stream = (chunks) => {
    let soFar = "";
    return chunks.map((c) => firstSentenceOf((soFar += c)));
  };
  // an account number split over two chunks
  let seen = stream(["Your new account is DE89 3704 ", "0044 0532 0130 00. Nothing else changed.", "\nMore. "]);
  assert.deepEqual(seen.slice(0, 2), [null, null], "nothing before the line ends");
  assert.equal(seen[2], "Your new account is (an account number).");
  // the credential word after the value, on the same line
  seen = stream(["4417 is", " the PIN you set.", "\nAnything else? "]);
  assert.deepEqual(seen.slice(0, 2), [null, null]);
  assert.equal(seen[2], "(a code) is the PIN you set.");
  for (const x of seen) assert.ok(!/4417/.test(x || ""), `the PIN reached the voice: ${x}`);
  // a decimal isn't a sentence's end; an email split over chunks is masked
  assert.equal(firstSentenceOf("It was €31.00 in all\n"), null);
  assert.equal(firstSentenceOf("Write to ana@exam"), null);
  assert.equal(firstSentenceOf("Write to ana@example.com today. More\n"), "Write to (an email address) today.");
  // a time and a date on a line with no credential word stay
  assert.equal(mask("Your code review is at 10:30 on 12/05."), "Your code review is at 10:30 on 12/05.");
});
