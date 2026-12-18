import { test } from "node:test";
import assert from "node:assert/strict";
import { chatClient, clientID, sendKind } from "../src/chat.js";

test("words to a taf's run at work are written to that run; otherwise, and always to Coach, they're a message", () => {
  assert.equal(sendKind({ working: "s1", run: "run1" }, false), "steer");
  assert.equal(sendKind({ working: "s1", run: null }, false), "message");
  assert.equal(sendKind({ working: null, run: null }, false), "message");
  assert.equal(sendKind({ working: "s1", run: "run1" }, true), "message");
  assert.equal(sendKind(null, false), "message");
});

test("each message this page sends has its own id", () => {
  const a = clientID(), b = clientID();
  assert.match(a, /^web_[0-9a-f]{24}$/);
  assert.notEqual(a, b);
});

test("the chat client reads tafs cloud with the session's bearer, in the page's language", async () => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ setup: { id: "coach 1" } }), { status: 200 });
  };
  const c = chatClient({ fetch, base: "https://cloud.example", session: { token: "tok" }, lang: "fr" });
  assert.equal(await c.coach(), "coach 1");
  assert.equal(seen[0].url, "https://cloud.example/v1/setup");
  assert.equal(seen[0].init.headers.authorization, "Bearer tok");
  assert.equal(seen[0].init.headers["accept-language"], "fr");
});

test("the browser's fetch reaches the client bound: called as its method, it never sees the client as `this`", async () => {
  function strictFetch() {
    // A browser's fetch throws "Illegal invocation" when called with another object as `this`.
    if (this !== undefined) throw new TypeError("Illegal invocation");
    return Promise.resolve(new Response(JSON.stringify({ setup: { id: "c" } }), { status: 200 }));
  }
  const c = chatClient({ fetch: strictFetch, base: "https://cloud.example", session: { token: "t" }, lang: "en" });
  assert.equal(await c.coach(), "c");
});

import { consentScreen } from "../src/consent.js";
import { readFileSync } from "node:fs";

test("tafs cloud's consent, as its contract writes it, is a screen; one without its words is none", () => {
  const cases = JSON.parse(readFileSync(new URL("../../contracts/ai-consent.json", import.meta.url), "utf8")).cases;
  const s = consentScreen(cases.find((c) => c.name === "a turn refused for want of it").body.consent);
  assert.equal(s.version, "5");
  assert.equal(s.title, "Your data and the AI");
  assert.equal(s.allow, "Allow");
  assert.ok(s.lines.length >= 5);
  assert.equal(consentScreen({ version: "5", words: { title: "T", lines: [] , allow: "A", not_now: "N"} }), undefined);
  assert.equal(consentScreen({ version: "5" }), undefined);
  assert.equal(consentScreen(undefined), undefined);
});

import { upgradeScreen, upgradeSeen, allow } from "../src/consent.js";

const cases = JSON.parse(readFileSync(new URL("../../contracts/ai-consent.json", import.meta.url), "utf8")).cases;

test("what's new reads only for a yes at an earlier version, with both its fields, over the current lines", () => {
  const earlier = cases.find((c) => c.name === "an earlier yes, with what's new").body.consent;
  const s = upgradeScreen(earlier);
  assert.equal(s.version, "5");
  assert.match(s.whatsNew, /^Said more clearly:/);
  assert.deepEqual(s.lines, earlier.upgrade.lines, "the current version's lines, not the ones the yes agreed to");
  assert.equal(upgradeScreen(cases.find((c) => c.name === "given").body.consent), undefined);
  assert.equal(upgradeScreen({ ...earlier, given: false }), undefined);
  assert.equal(upgradeScreen({ ...earlier, upgrade: { whats_new: "", lines: ["x"] } }), undefined);
  assert.equal(upgradeScreen({ ...earlier, upgrade: { whats_new: "New", lines: [] } }), undefined);
  assert.equal(upgradeScreen({ ...earlier, upgrade: { whats_new: "New" } }), undefined);
});

test("Not now on what's new: kept, a 409 with what's new again, anything else by its status", async () => {
  const earlier = cases.find((c) => c.name === "an earlier yes, with what's new").body;
  const at = (status, data) => ({ fetch: async (url, init) => { at.sent = { url, body: init.body }; return new Response(JSON.stringify(data), { status }); },
    base: "https://cloud.example", session: { token: "t" } });
  assert.deepEqual(await upgradeSeen(at(200, {}), "5"), { seen: true });
  assert.equal(at.sent.url, "https://cloud.example/v1/me/ai-consent/upgrade-seen");
  assert.deepEqual(JSON.parse(at.sent.body), { version: "5" });
  const again = await upgradeSeen(at(409, earlier), "4");
  assert.equal(again.status, 409);
  assert.match(again.screen.whatsNew, /^Said more clearly:/);
  assert.deepEqual(await upgradeSeen(at(404, { error: "not_found" }), "5"), { status: 404 });
  const a = await allow(at(409, earlier), "4");
  assert.equal(a.status, 409);
  assert.ok(a.screen && a.upgrade, "Allow's 409 gives the screen and what's new");
});
