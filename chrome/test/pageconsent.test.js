import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { readForCoach } from "../src/asideread.js";
import { allowedHere, pageForSend, PAGE_CONSENT_VERSION } from "../src/pageconsent.js";
import { Coach } from "../src/coach.js";

// A Chrome whose tab in front is a shop, counting every touch of a tab: a read of its address or a script in it.
function chromeCounting() {
  const touched = [];
  return {
    touched,
    tabs: { get: async (id) => { touched.push("tab"); return { id, active: true, windowId: 2, incognito: false, url: "https://shop.example/a" }; } },
    scripting: {
      executeScript: async (o) => {
        touched.push(o.files ? "inject" : "read");
        return o.files ? [{}] : [{ result: { href: "https://shop.example/a", url: "https://shop.example/a", title: "T", text: "words", truncated: false } }];
      },
    },
  };
}

test("without the page consent, or sending alone, the tab is never touched: no script, no read, the words go alone", async () => {
  for (const [alone, given, why] of [[false, false, "consent"], [true, true, "alone"], [true, false, "alone"]]) {
    const c = chromeCounting();
    let asked = 0;
    const got = await pageForSend({ alone, consent: async () => { asked++; return given; }, read: () => readForCoach(c, 7, 2, []) });
    assert.deepEqual(got, { page: null, why }, `alone ${alone}, given ${given}`);
    assert.deepEqual(c.touched, [], `alone ${alone}, given ${given}: the tab was touched`);
    assert.equal(asked, alone ? 0 : 1, "sending alone doesn't even ask");
  }
  // With it, and not alone: read, once.
  const c = chromeCounting();
  const got = await pageForSend({ alone: false, consent: async () => true, read: () => readForCoach(c, 7, 2, []) });
  assert.equal(got.host, "shop.example");
  assert.ok(c.touched.includes("read"));
});

test("the allow kept here holds only for this pairing's person and the current words", () => {
  const session = { token: "t", tenant: "t_acme", subject: "u_ana" };
  const allow = { tenant: "t_acme", subject: "u_ana", version: PAGE_CONSENT_VERSION, at: 1 };
  assert.equal(allowedHere(session, allow), true);
  assert.equal(allowedHere(null, allow), false, "no session: signed out or unpaired");
  assert.equal(allowedHere(session, null), false, "never allowed, or withdrawn");
  assert.equal(allowedHere({ ...session, subject: "u_bo" }, allow), false, "another person's");
  assert.equal(allowedHere({ ...session, tenant: "t_other" }, allow), false, "another account's");
  assert.equal(allowedHere(session, { ...allow, version: "0" }), false, "older words");
  // "3": the words no longer name mail among the sites never read, so an allow to "2" (which promised that) is asked again.
  assert.equal(PAGE_CONSENT_VERSION, "3");
  assert.equal(allowedHere(session, { ...allow, version: "2" }), false, "the words that still named mail");
});

test("the worker reads the tab for Coach only through the page consent, and keeps the allow with the pairing", () => {
  const sw = readFileSync(new URL("../src/sw.js", import.meta.url), "utf8");
  const send = sw.slice(sw.indexOf("coach_send:"), sw.indexOf("aside_status:"));
  // "Send without the page", or files with no words (a page goes only with words): the page is never read.
  assert.match(send, /const alone = m\.alone === true \|\| !String\(m\.words \|\| ""\)\.trim\(\);/);
  assert.match(send, /pageForSend\(\{ alone, consent: pageConsentReady, read: \(\) => asideRead\(/);
  assert.equal((sw.match(/asideRead\(/g) || []).length, 3, "asideRead is defined once and called only through pageForSend, for Coach and for a taf");
  // A message to a taf: the same consent, the same words-only rule, the same read, within the taf's own signed sites.
  const taf = sw.slice(sw.indexOf("taf_send:"), sw.indexOf("attach:"));
  assert.match(taf, /const alone = m\.alone === true \|\| !String\(m\.words \|\| ""\)\.trim\(\);/);
  assert.match(taf, /pageForSend\(\{ alone, consent: pageConsentReady, read: async \(\) => asideRead\(m\.tabId, m\.windowId, await tafSites\(m\.taf\)\) \}\)/);
  assert.match(taf, /sendToTaf\(m\.taf, m\.words, m\.clientID, m\.attachments, page\.page\)/);
  assert.match(sw, /async function tafSites\(taf\) \{[\s\S]*?signedSitesOf\(one\.grants, \(relay && relay\.connections\) \|\| \[\], kept\.pairing\)/, "the phone's signed sites, never planque's list");
  // The allow is in the pairing's own store, which an unpair (also the sign-out) wipes whole; a withdrawal clears it first.
  assert.match(sw, /indexedStore\.set\(PAGE_CONSENT, \{ tenant: session\.tenant, subject: session\.subject, version: PAGE_CONSENT_VERSION/);
  assert.match(sw, /async function pageWithdraw\(\) \{\n  await indexedStore\.set\(PAGE_CONSENT, null\);/);
  assert.match(sw, /async function wipe\(\) \{[\s\S]*?await indexedStore\.wipe\(\);/);
});

test("the page consent is read, given and withdrawn at tafs cloud, as the session's own", async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([init.method, url.replace(/^https:\/\/[^/]+/, ""), init.headers.authorization, init.body && JSON.parse(init.body)]);
    const given = init.method === "POST";
    return { ok: true, status: 200, json: async () => ({ consent: { given, version: PAGE_CONSENT_VERSION } }) };
  };
  const c = new Coach({ fetch, token: "tok" });
  assert.equal((await c.pageConsent()).given, false);
  assert.equal((await c.allowPage(PAGE_CONSENT_VERSION)).given, true);
  assert.equal((await c.withdrawPage()).given, false);
  assert.deepEqual(calls, [
    ["GET", "/v1/me/page-consent", "Bearer tok", undefined],
    ["POST", "/v1/me/page-consent", "Bearer tok", { version: PAGE_CONSENT_VERSION }],
    ["DELETE", "/v1/me/page-consent", "Bearer tok", undefined],
  ]);
});

test("the extension's page consent words' version is tafs cloud's", () => {
  const consent = readFileSync(new URL("../../runtime/src/cloud/consent.ts", import.meta.url), "utf8");
  assert.match(consent, new RegExp(`PAGE_CONSENT_VERSION = "${PAGE_CONSENT_VERSION}"`));
});

// A decimal digit of any script, as its Latin digit: Unicode puts each script's 0 to 9 in a row, so its value is how far
// it sits from the start of its run, counted in tens.
function latinDigits(text) {
  const nd = /\p{Nd}/u;
  return text.replace(/\p{Nd}/gu, (d) => {
    let k = 0;
    while (nd.test(String.fromCodePoint(d.codePointAt(0) - k - 1))) k++;
    return String(k % 10);
  });
}

test("a count in Bengali or Nepali digits is read by its value, so a wrong one still fails", () => {
  assert.equal(latinDigits("৩৫টি"), "35টি");
  assert.equal(latinDigits("३५ वटा"), "35 वटा");
  assert.equal(latinDigits("35"), "35");
  assert.notDeepEqual(latinDigits("৩৬টি").match(/\d+/g), ["35"]);
});

test("the consent says how many languages' one-time codes are masked, the number the readers hold, in every language", () => {
  // The readers (src/mask.js, tafs cloud's page check) hold the fixture's labels less the languages whose native read is pending.
  const codes = JSON.parse(readFileSync(new URL("../../runtime/test/fixtures/one-time-codes.json", import.meta.url), "utf8"));
  const held = Object.keys(codes.labels).filter((l) => !codes.native_read_pending.includes(l)).length;
  const dir = new URL("../_locales/", import.meta.url);
  const langs = readdirSync(dir);
  assert.ok(langs.length > 40, "every locale read");
  for (const lang of langs) {
    const what = JSON.parse(readFileSync(new URL(`${lang}/messages.json`, dir), "utf8")).page_consent_what.message;
    // Nepali and Bengali write the count in their own digits, so any decimal digit counts, read by its value.
    assert.deepEqual(latinDigits(what).match(/\d+/g), [String(held)], `${lang}: ${what}`);
    // A language still waiting for its native read says its own isn't masked yet, by naming itself; one the readers
    // hold doesn't. Its name is the platform's own (Intl.DisplayNames), so a read that lands without its line changing
    // fails here.
    const code = lang.replace("_", "-");
    const name = new Intl.DisplayNames([code], { type: "language" }).of(code.split("-")[0]).toLocaleLowerCase(code);
    const pending = codes.native_read_pending.includes(code);
    assert.equal(what.toLocaleLowerCase(code).includes(name), pending, `${lang} names ${name}: ${pending}`);
  }
});
