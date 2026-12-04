// vectors/text-secret-mask.json: a secret written in a page's text (a key, a token, a private key, an address carrying a
// credential, an IBAN, a bare key-shaped run near a credential word), masked the same by the owner's Chrome and by planque
// (internal/browser MaskShown). A secret one masks and the other shows fails one of the two suites.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../src/mask.js";

const { maskText, maskSecrets, secretSpans, CREDENTIAL_WORDS, JOINED_LANGUAGES } = globalThis.TafsMask;
const v = JSON.parse(readFileSync(new URL("../../vectors/text-secret-mask.json", import.meta.url), "utf8"));
const RUN = "AbCdEf0123456789AbCdEf0123456789xy";

test("the credential words and joined languages are the vector's", () => {
  assert.deepEqual(CREDENTIAL_WORDS, v.credential_words, "CREDENTIAL_WORDS: write it again from the vector's credential_words");
  assert.deepEqual(JOINED_LANGUAGES, v.joined_languages, "JOINED_LANGUAGES: write it again from the vector's joined_languages");
  assert.equal(v.mask, "[masked]");
});

test("every case reads as the vector says, through the page's own masking", () => {
  for (const c of v.cases) {
    assert.equal(maskSecrets(c.text, c.label ?? ""), c.masked, `${c.name} (maskSecrets)`);
    assert.equal(maskText(c.text, c.label ?? ""), c.masked, `${c.name} (maskText)`);
  }
});

test("every credential word masks a key-shaped run beside it and as its field's label", () => {
  for (const [lang, ws] of Object.entries(v.credential_words)) {
    for (const w of ws) {
      assert.ok(!maskText(`${w}: ${RUN}`).includes(RUN), `${lang} ${w}`);
      assert.equal(maskText(RUN, w), "[masked]", `${lang} ${w} as a label`);
    }
  }
});

test("a picture hides what the text masks: each masked case has a span over its secret", () => {
  for (const c of v.cases) {
    if (c.masked === c.text || c.label) continue;
    const spans = secretSpans(c.text);
    assert.ok(spans.length > 0, c.name);
  }
});

test("Chrome keeps masking more than the vector where it already did", () => {
  // A value after an Authorization header, token-shaped or not; a labelled password the vector's shapes don't reach.
  assert.equal(maskText("Authorization: Bearer abcdefghijklmnop"), "Authorization: Bearer [masked]");
  assert.equal(maskText("use Bearer abcdefghijklmnop for it"), "use Bearer [masked] for it", "16 letters, no header");
  assert.equal(maskText("Bearer authentication"), "Bearer authentication", "a short word stays");
  assert.equal(maskText("password: hunter2"), "password: [masked]");
  // An address after a label isn't the secret: only its credential is masked.
  assert.equal(maskText("password: https://shop.example/help"), "password: https://shop.example/help");
});

test("a long page full of runs stays one pass, on many lines or one", () => {
  const pages = [
    `Reference ${RUN}\n\n\n`.repeat(Math.ceil(1_000_000 / (RUN.length + 13))),
    `${RUN} `.repeat(Math.ceil(1_000_000 / (RUN.length + 1))),
    "token " + `${RUN} `.repeat(Math.ceil(1_000_000 / (RUN.length + 1))),
    "x " + `Ab\u200b${RUN.slice(2)} `.repeat(Math.ceil(1_000_000 / (RUN.length + 2))), // folded, one line
  ];
  for (const [i, page] of pages.entries()) {
    const started = performance.now();
    const out = maskSecrets(page, "");
    const took = performance.now() - started;
    assert.equal(out === page, i !== 2, `page ${i}`);
    assert.ok(took < 3000, `page ${i} took ${Math.round(took)} ms`);
  }
});

test("a picture's span covers the text's own stretch, a hidden character inside a key included", () => {
  const text = "key: Ab\u200bCdEf0123456789AbCdEf0123456789xy.";
  const spans = secretSpans(text);
  assert.deepEqual(spans, [[5, text.length - 1]]);
  assert.equal(maskText(text), "key: [masked].");
});
