// vectors/chrome-choices.json: a paired Chrome's choices, kept by tafs cloud with the account, which tafs cloud's and the apps'
// tests read too. The extension reads only its own `go_on_after_you`, and only a yes to the words it knows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { goesOnAfterYou, goOnAfterYou, goOnAfterUseOf, asksNoSale, askNoSaleOf, CHROME_CHOICES_VERSION } from "../src/choices.js";
import { Coach } from "../src/coach.js";

const v = JSON.parse(readFileSync(new URL("../../vectors/chrome-choices.json", import.meta.url), "utf8"));
const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");

test("the words this build knows are the vector's", () => {
  assert.equal(CHROME_CHOICES_VERSION, v.version);
});

test("from the vector's answer: only the Chrome with a yes to go on after you goes on", () => {
  const byId = Object.fromEntries(v.get.chromes.map((c) => [c.chrome_id, c]));
  assert.equal(goesOnAfterYou(v.get, "chr_work0001"), true, "answered, go_on_after_you true");
  assert.equal(goesOnAfterYou(v.get, "chr_home0002"), false, "answered, go_on_after_you false");
  assert.equal(goesOnAfterYou(v.get, "chr_new00003"), false, "not answered");
  assert.equal(byId.chr_work0001.answered, true);
  assert.equal(byId.chr_new00003.answered, false);
  // A Chrome planque doesn't list for the account, or no id kept with the pairing.
  assert.equal(goesOnAfterYou(v.get, "chr_other0009"), false);
  assert.equal(goesOnAfterYou(v.get, ""), false);
  assert.equal(goesOnAfterYou(v.get, undefined), false);
});

test("an unanswered entry is no yes, whatever its choices read", () => {
  const laptop = v.get.chromes.find((c) => c.chrome_id === "chr_new00003");
  const answer = { chromes: [{ ...laptop, choices: { ask_no_sale: true, go_on_after_you: true } }] };
  assert.equal(goesOnAfterYou(answer, "chr_new00003"), false);
});

test("a yes to other words, older or newer, is no yes", () => {
  const work = v.get.chromes.find((c) => c.chrome_id === "chr_work0001");
  for (const version of ["1", "3", 2, undefined]) {
    assert.equal(goesOnAfterYou({ chromes: [{ ...work, version }] }, "chr_work0001"), false, `version ${version}`);
  }
});

test("only this Chrome's own entry counts: another's yes, or two entries under its id, are no yes", () => {
  const work = v.get.chromes.find((c) => c.chrome_id === "chr_work0001");
  const home = v.get.chromes.find((c) => c.chrome_id === "chr_home0002");
  // Work Mac's yes listed first doesn't carry to Home PC.
  assert.equal(goesOnAfterYou({ chromes: [work, home] }, "chr_home0002"), false);
  assert.equal(goesOnAfterYou({ chromes: [work, { ...work, choices: { ...work.choices, go_on_after_you: false } }] }, "chr_work0001"), false);
});

test("a malformed answer is no yes", () => {
  for (const answer of [null, undefined, {}, { chromes: null }, { chromes: "x" }, { chromes: [null] }, { chromes: [{ chrome_id: "chr_work0001", answered: true, version: "2" }] },
    { chromes: [{ chrome_id: "chr_work0001", answered: true, version: "2", choices: { go_on_after_you: "true" } }] },
    { chromes: [{ chrome_id: "chr_work0001", answered: "true", version: "2", choices: { go_on_after_you: true } }] }]) {
    assert.equal(goesOnAfterYou(answer, "chr_work0001"), false, JSON.stringify(answer));
  }
});

test("a refusal, a failure or a slow read waits for Resume", async () => {
  assert.equal(await goOnAfterYou({ chromeId: "chr_work0001", read: async () => v.get }), true);
  const unread = Object.assign(new Error("planque doesn't name this account's Chromes by id yet"), { status: 503, code: "chromes_unread" });
  assert.equal(await goOnAfterYou({ chromeId: "chr_work0001", read: async () => { throw unread; } }), false, "503 chromes_unread");
  assert.equal(await goOnAfterYou({ chromeId: "chr_work0001", read: () => { throw new Error("no session"); } }), false, "thrown at once");
  // A read that never answers: the timer fires and the answer is no.
  let fire;
  const pending = goOnAfterYou({ chromeId: "chr_work0001", read: () => new Promise(() => {}), timer: (f) => { fire = f; return 0; } });
  fire();
  assert.equal(await pending, false, "slow read");
  // No pairing id: tafs cloud isn't even asked.
  let asked = 0;
  assert.equal(await goOnAfterYou({ chromeId: null, read: async () => { asked++; return v.get; } }), false);
  assert.equal(asked, 0);
});

test("each pause reads afresh: a choice the phone turned off holds from the next pause, and nothing is read without a pairing id", async () => {
  const off = { chromes: v.get.chromes.map((c) => (c.chrome_id === "chr_work0001" ? { ...c, choices: { ...c.choices, go_on_after_you: false } } : c)) };
  const answers = [v.get, off, v.get];
  let reads = 0;
  let pairing = { chromeId: "chr_work0001" };
  const goOn = goOnAfterUseOf({ pairing: () => pairing, choices: async () => answers[reads++] });
  assert.equal(await goOn({ id: "r1" }), true, "first pause: yes");
  assert.equal(await goOn({ id: "r1" }), false, "second pause: turned off on the phone");
  assert.equal(await goOn({ id: "r2" }), true, "third pause: on again");
  assert.equal(reads, 3, "one read per pause, none kept");
  // The id is the pairing's, read at each pause: an unpaired Chrome reads nothing and waits.
  pairing = null;
  assert.equal(await goOn({ id: "r3" }), false);
  pairing = { chromeId: "chr_home0002" };
  assert.equal(await goOn({ id: "r4" }), false, "Home PC has no yes, whatever Work Mac's entry says");
  assert.equal(reads, 4);
});

// A fetch that answers [status] with [body]; [redirected] as a fetch that followed one anyway would say.
function answering(status, body, { redirected = false } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init });
    return { ok: status >= 200 && status < 300, status, redirected, json: async () => body };
  };
  return { fetch, calls };
}

test("Coach reads the choices with the pairing's session, by GET only, from its own base, no redirect, no cookie, nothing cached", async () => {
  const { fetch, calls } = answering(200, v.get);
  const answer = await new Coach({ token: "view-token", fetch, base: "https://cloud.example" }).chromeChoices();
  assert.deepEqual(answer, v.get);
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.url, "https://cloud.example/v1/me/chromes/choices");
  assert.equal(c.method, "GET");
  assert.equal(c.headers.authorization, "Bearer view-token");
  assert.equal(c.body, undefined);
  assert.equal(c.redirect, "error", "a redirect fails the read");
  assert.equal(c.credentials, "omit");
  assert.equal(c.cache, "no-store", "a cached yes is never read");
  // By default, the build's own tafs cloud.
  const d = answering(200, v.get);
  await new Coach({ token: "t", fetch: d.fetch }).chromeChoices();
  assert.equal(d.calls[0].url, "https://cloud.tafs.kiff.dev/v1/me/chromes/choices");
});

test("only a 200 answers: a refusal, any other status, or a redirect followed anyway reads as no yes", async () => {
  const refused = answering(503, { code: "chromes_unread", error: "planque doesn't name this account's Chromes by id yet" });
  await assert.rejects(new Coach({ token: "t", fetch: refused.fetch }).chromeChoices(), (e) => e.status === 503 && e.code === "chromes_unread");
  for (const [status, opts] of [[503, {}], [502, {}], [401, {}], [204, {}], [201, {}], [200, { redirected: true }]]) {
    const { fetch } = answering(status, v.get, opts);
    const coach = new Coach({ token: "t", fetch });
    assert.equal(await goOnAfterYou({ chromeId: "chr_work0001", read: () => coach.chromeChoices() }), false, `${status} ${JSON.stringify(opts)}`);
  }
  // A body that doesn't parse.
  const bad = { fetch: async () => ({ ok: true, status: 200, redirected: false, json: async () => { throw new SyntaxError("Unexpected token"); } }) };
  assert.equal(await goOnAfterYou({ chromeId: "chr_work0001", read: () => new Coach({ token: "t", fetch: bad.fetch }).chromeChoices() }), false);
  // The fetch itself failing: a redirect refused by `redirect: "error"`, or no network.
  const thrown = { fetch: async () => { throw new TypeError("Failed to fetch"); } };
  assert.equal(await goOnAfterYou({ chromeId: "chr_work0001", read: () => new Coach({ token: "t", fetch: thrown.fetch }).chromeChoices() }), false);
});

test("the service worker gives the runner this Chrome's own yes, read afresh by its pairing id from the build's tafs cloud, and never writes the choices", () => {
  assert.match(sw, /new Runner\(\{[^\n]*goOnAfterUse: goOnHere \}\)/);
  assert.match(sw, /const goOnHere = goOnAfterUseOf\(\{ pairing: \(\) => kept\.pairing, choices: async \(\) => \(await coach\(\)\)\.chromeChoices\(\) \}\);/);
  assert.ok(sw.indexOf("const goOnHere") < sw.indexOf("const runner = new Runner("), "defined before the runner takes it");
  // Coach's base is the build's own: the one Coach the worker makes takes no base from storage.
  assert.match(sw, /new Coach\(\{ token, lang: chrome\.i18n\.getUILanguage\(\) \}\)/);
  assert.doesNotMatch(sw, /new Coach\(\{[^}]*base/);
  assert.doesNotMatch(sw, /PUT[^\n]*chromes|chromes\/[^\n]*\/choices/, "the extension never writes its choices");
  // The ask not to sell or share is read the same way, by the same pairing id, and handed to the runner; the worker itself names
  // no choice, so nothing here reads one to press a banner.
  assert.match(sw, /const askNoSaleHere = askNoSaleOf\(\{ pairing: \(\) => kept\.pairing, choices: async \(\) => \(await coach\(\)\)\.chromeChoices\(\) \}\);/);
  assert.match(sw, /new Runner\(\{[^\n]*askNoSale: askNoSaleHere[,} ]/);
  assert.ok(sw.indexOf("const askNoSaleHere") < sw.indexOf("const runner = new Runner("), "defined before the runner takes it");
  assert.doesNotMatch(sw, /refuse_cookies|ask_no_sale/, "the worker names no choice itself");
});

test("the shared choices file reads as its Chromes chose: Work Mac and Home PC ask, the unanswered Laptop doesn't", () => {
  assert.equal(asksNoSale(v.get, "chr_work0001"), true);
  assert.equal(asksNoSale(v.get, "chr_home0002"), true, "asks, though it doesn't go on after the person");
  assert.equal(goesOnAfterYou(v.get, "chr_home0002"), false);
  assert.equal(asksNoSale(v.get, "chr_new00003"), false, "not answered");
  assert.equal(asksNoSale(v.get, "chr_unknown"), false, "not this account's");
});

test("only this Chrome's own answered yes to ask sites not to sell or share counts; another choice's yes doesn't carry", () => {
  const work = v.get.chromes.find((c) => c.chrome_id === "chr_work0001");
  const with_ = (choices, more = {}) => ({ chromes: [{ ...work, choices, ...more }] });
  assert.equal(asksNoSale(with_({ ask_no_sale: true }), "chr_work0001"), true);
  for (const choices of [{ ask_no_sale: false }, { ask_no_sale: "true" }, { ask_no_sale: 1 }, {}, { go_on_after_you: true }, { refuse_cookies: true }]) {
    assert.equal(asksNoSale(with_(choices), "chr_work0001"), false, JSON.stringify(choices));
  }
  assert.equal(asksNoSale(with_({ ask_no_sale: true }, { answered: false }), "chr_work0001"), false, "not answered");
  assert.equal(asksNoSale(with_({ ask_no_sale: true }, { version: "0" }), "chr_work0001"), false, "other words");
  assert.equal(asksNoSale(with_({ ask_no_sale: true }), "chr_home0002"), false, "another Chrome's");
  assert.equal(asksNoSale({ chromes: [{ ...work, choices: { ask_no_sale: true } }, { ...work, choices: { ask_no_sale: true } }] }, "chr_work0001"), false, "two entries under its id");
  // And a yes to ask no sale is no yes to go on after you.
  assert.equal(goesOnAfterYou(with_({ ask_no_sale: true }), "chr_work0001"), false);
});

test("each run reads the ask afresh, with the pairing's id; a refusal, a failure, a slow read or no pairing is no", async () => {
  const work = v.get.chromes.find((c) => c.chrome_id === "chr_work0001");
  const yes = { chromes: [{ ...work, choices: { ask_no_sale: true } }] };
  const no = { chromes: [{ ...work, choices: { ask_no_sale: false } }] };
  const answers = [yes, no];
  let reads = 0;
  let pairing = { chromeId: "chr_work0001" };
  const ask = askNoSaleOf({ pairing: () => pairing, choices: async () => answers[reads++] });
  assert.equal(await ask(), true);
  assert.equal(await ask(), false, "turned off since");
  assert.equal(reads, 2);
  pairing = null;
  assert.equal(await ask(), false);
  assert.equal(reads, 2, "nothing read without a pairing id");
  pairing = { chromeId: "chr_work0001" };
  assert.equal(await askNoSaleOf({ pairing: () => pairing, choices: async () => { throw Object.assign(new Error("x"), { status: 503 }); } })(), false);
  let fire;
  const slow = askNoSaleOf({ pairing: () => pairing, choices: () => new Promise(() => {}), timer: (f) => { fire = f; return 0; } })();
  fire();
  assert.equal(await slow, false, "slow read");
});
