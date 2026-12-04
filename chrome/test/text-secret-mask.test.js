// vectors/text-secret-mask.json: a secret written in a page's text (a key, a token, a private key, an address carrying a
// credential, an IBAN, a bare key-shaped run near a credential word), masked the same by the owner's Chrome and by planque
// (internal/browser MaskShown). A secret one masks and the other shows fails one of the two suites.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../src/mask.js";

const { maskText, maskSecrets, secretSpans, CREDENTIAL_WORDS, JOINED_LANGUAGES, labelled, userInfos } = globalThis.TafsMask;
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

test("round 2: labelled values, env-style names, and a password with / # ? @ in an address", () => {
  const cases = [
    ["password=hunter2pass", "password=[masked]"],
    ["Password: hunter2pass", "Password: [masked]"],
    ["client_secret=Xk9mQ2vL7pR4tN8wZ3yB", "client_secret=[masked]"],
    ["host=db user=admin password=hunter2pass dbname=app", "host=db user=admin password=[masked] dbname=app"],
    ["AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "AWS_SECRET_ACCESS_KEY=[masked]"],
    ["STRIPE_SECRET=Xk9mQ2vL7pR4tN8wZ3yB", "STRIPE_SECRET=[masked]"],
    ["DATABASE_PASSWORD=hunter2pass", "DATABASE_PASSWORD=[masked]"],
    ["DB_PASS=hunter2pass", "DB_PASS=[masked]"],
    ["github_token: ghx9mQ2vL7pR4", "github_token: [masked]"],
    ["postgres://admin:ab/cd+ef==@db/app", "postgres://[masked]@db/app"],
    ["mysql://root:p#ss?word9@db/app", "mysql://[masked]@db/app"],
    ["postgres://admin:hunt@r2pass@db/app", "postgres://[masked]@db/app"],
    // Stays as written: "pass" alone is a label only as an env name's end, and an address with no user info.
    ["Boarding pass: AF1234 at gate", "Boarding pass: AF1234 at gate"],
    ["COMPASS_X: 1234 ok", "COMPASS_X: 1234 ok"],
    ["mail ana@shop.example or see https://shop.example/a?x=1", "mail ana@shop.example or see https://shop.example/a?x=1"],
  ];
  for (const [text, want] of cases) {
    assert.equal(maskText(text), want, text);
    if (want !== text) assert.ok(secretSpans(text).length > 0, `${text}: a picture hides it too`);
  }
});

test("hostile lines for the address and label rules stay one pass", () => {
  // Each took seconds when a rule was a regex with unbounded runs: "a://b:" repeated is 4.8 s at 240 KB.
  const pages = [
    "a://b:".repeat(40_000),
    "a://b:".repeat(40_000) + "@x",
    "x://" + "a:".repeat(100_000),
    "A1_".repeat(80_000) + "=x",
    "password password ".repeat(20_000),
    "A1_".repeat(80_000) + "PASSWORD=hunter22zz",
    "a1_".repeat(40_000) + "_pass: x ".repeat(20_000),
    "a.".repeat(100_000) + "://u:p",
    "s://" + "u".repeat(100_000) + ":" + "p".repeat(100_000),
    "x://u:p@".repeat(30_000),
    "ab_pass=".repeat(30_000),
    "pass=".repeat(50_000),
    'pass:"'.repeat(50_000),
    "__x_pass=".repeat(25_000),
    'pin:"ab '.repeat(30_000),
  ];
  for (const [i, page] of pages.entries()) {
    const started = performance.now();
    maskText(page);
    const took = performance.now() - started;
    assert.ok(took < 1500, `page ${i} took ${Math.round(took)} ms`);
  }
});

test("a name or an address past any length still has its secret masked", () => {
  // A bound that ended the match left the secret showing: an env-style name of 9 parts or with a part over 32 characters,
  // a user or a password over 256 characters, a scheme over 32. planque masks them all.
  const cases = [
    ["A_B_C_D_E_F_G_H_I_PASSWORD=hunter22zz", "A_B_C_D_E_F_G_H_I_PASSWORD=[masked]"],
    ["X" + "Y".repeat(40) + "_PASS=hunter22zz", "X" + "Y".repeat(40) + "_PASS=[masked]"],
    ["see https://" + "u".repeat(300) + ":p@ss/w0rd@db.example.com/x ok", "see https://db.example.com/x ok"],
    ["see https://u:" + "p".repeat(300) + "/@db.example.com/x ok", "see https://db.example.com/x ok"],
    ["x" + "s".repeat(40) + "://u:pw@h ok", "x" + "s".repeat(40) + "://[masked]@h ok"],
    ["redis://" + "u".repeat(300) + ":" + "p".repeat(300) + "@h ok", "redis://[masked]@h ok"],
  ];
  for (const [text, masked] of cases) {
    assert.equal(maskSecrets(text, ""), masked, text.slice(0, 40));
    assert.equal(maskText(text, ""), masked, text.slice(0, 40));
  }
  // An env-style name's parts may be empty, and a camelCase name ends at its word.
  for (const name of ["__x_password", "a__b_pass", "_PASSWORD", "dbPassword", "myDBPassword", "x_db2Password", "apiToken", "DBPassword", "IDToken", "SPINPassword", "MaxPin", "dbPwd"]) {
    assert.equal(maskText(name + "=hunter22zz", ""), name + "=[masked]", name);
  }
  // What the rules still leave: a bare "pass", and a word inside another (in lower case, or pin and pwd after a start
  // with no lower case letter).
  for (const text of ["pass=hunter22zz", "bypass=hunter22zz", "xpassword=hunter22zz", "SPIN=12345", "MAXPIN=12345", "SPWD=hunter22zz", "Spin: 12345", "dbPass=hunter22zz"]) {
    assert.equal(maskText(text, ""), text, text);
  }
  assert.equal(maskText("xaccess_token=hunter22zz", ""), "xaccess_token=[masked]");
});

test("a label that isn't one leaves the label after it to be read", () => {
  // A bare "pass" or a word inside a word is dropped; what follows it is read again, as the vector's regex reads it.
  const cases = [
    ["pass://PASSWORD=hunter22zz", "pass://PASSWORD=[masked]"],
    ["pass=pin:/hunter2pass", "pass=pin:[masked]"],
    ["pass=pin:/PASSWORD=hunter22zz", "pass=pin:[masked]"],
    ["xpass=api_key=hunter22zz", "xpass=api_key=[masked]"],
    ["SPIN=api_key=hunter22zz", "SPIN=api_key=[masked]"],
    ['token="abc"def password=hunter22zz', 'token="abc"def password=[masked]'],
    ['pin:"ab password=hunter22zz', 'pin:"ab password=[masked]'],
  ];
  for (const [text, masked] of cases) {
    assert.equal(maskSecrets(text, ""), masked, text);
    assert.equal(maskText(text, ""), masked, text);
  }
});

test("the label and user-info scanners agree with the vector's regexes", () => {
  // The vector's reference (runtime/test/text-secret-mask.test.ts) reads both rules as these regexes; the scanners do the
  // same in one pass. Each random line is short, so the regexes stay quick here.
  const words = "password|passwd|pwd|passcode|pin|secret[_ -]?access[_ -]?key|secret|client[_ -]?secret|secret[_ -]?key|private[_ -]?key|api[_ -]?key|access[_ -]?key|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|token|cookie|session[_ -]?id";
  const anyCase = (w) => w.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
  const camelOf = (ws) => ws.map((w) => w[0].toUpperCase() + anyCase(w.slice(1))).join("|");
  const camel = camelOf(words.split("|").filter((w) => w !== "pin" && w !== "pwd"));
  const short = camelOf(["pin", "pwd"]);
  const LABELLED = new RegExp(
    `(^|[^A-Za-z0-9_])(?:(?:[A-Za-z0-9]*_)*(?:${anyCase(words)}|[A-Za-z0-9]+(?:${camel})|[A-Za-z0-9]*[a-z][A-Z0-9]*(?:${short}))|(?:[A-Za-z0-9]*_)+${anyCase("pass")})` +
      `\\s*[:=]\\s*("[^"\\n]{4,}"|'[^'\\n]{4,}'|[^\\s"',;<>]{4,})`,
    "g",
  );
  const SCHEME_USER_INFO = /\b[a-z][a-z0-9+.-]*:\/\/([^\s/?#@"'<>:]*:[^\s"'<>]*)@/gi;
  const alphabets = [
    ["pass", "PASS", "Pass", "pin", "Pin", "PIN", "password", "Password", "token", "Token", "access_", "Access", "secret", "Secret", "_key", "Key", "Pwd", "PWD", "ID", "_", "__", "a", "B", "9", "abcd", "xyz9", "dB", "=", ":", " ", '"', "'", "/", "://", "@", ".", "-", "\n", ";", "http", "é"],
    ["a", "B", "9", "://", "@", ":", "/", "?", "#", " ", '"', "<", "s+", "x.", "-", "1", "_", "\n", "pass", "=", "é"],
  ];
  let seed = 12345;
  const pick = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  let labels = 0;
  let infos = 0;
  for (const bits of alphabets) {
    for (let t = 0; t < 40_000; t++) {
      let s = "";
      for (let n = 1 + pick(18); n > 0; n--) s += bits[pick(bits.length)];
      const ref = [...s.matchAll(LABELLED)].map((m) => [m.index + m[0].length - m[2].length, m.index + m[0].length]);
      labels += ref.length;
      assert.deepEqual(labelled(s).map((l) => [l.valueFrom, l.to]), ref, JSON.stringify(s));
      const refInfo = [...s.matchAll(SCHEME_USER_INFO)].map((m) => [m.index + m[0].length - 1 - m[1].length, m.index + m[0].length - 1]);
      infos += refInfo.length;
      assert.deepEqual(userInfos(s), refInfo, JSON.stringify(s));
    }
  }
  assert.ok(labels > 1000 && infos > 100, `${labels} labels and ${infos} user infos read`);
});
