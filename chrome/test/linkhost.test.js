// vectors/link-hosts.json, for the side panel's step line ("Opened …", "Stopped a move to …"): a host shows as every app shows
// it. ASCII as it is; every label in one script of the table: its letters, its punycode in brackets beside; any label that
// mixes scripts or holds a letter in no script: punycode alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCRIPTS, NEUTRAL, decodeLabel, hostShown } from "../src/linkhost.js";

const v = JSON.parse(readFileSync(new URL("../../vectors/link-hosts.json", import.meta.url), "utf8"));
const cp = (u) => parseInt(u.slice(2), 16);

/** The host part of a case's `shown`: the address's host, with the punycode in brackets when there is one. */
function hostPart(shown) {
  const pair = /^(.*) \(([^()]+)\)$/.exec(shown);
  const host = /^https:\/\/([^/:?#]+)/.exec(pair ? pair[1] : shown)[1];
  return pair ? `${host} (${pair[2]})` : host;
}

for (const c of v.cases) {
  test(`step line host: ${c.why}`, () => {
    assert.equal(hostShown(c.address), hostPart(c.shown));
  });
}

test("the script table and the neutral ranges are the vector's, range for range", () => {
  const want = Object.entries(v.scripts).map(([name, rs]) => [name, rs.map(([a, b]) => [cp(a), cp(b)])]);
  assert.deepEqual(Object.entries(SCRIPTS), want);
  assert.deepEqual(NEUTRAL, v.neutral.map(([a, b]) => [cp(a), cp(b)]));
});

test("punycode decodes as RFC 3492 says, and a label that isn't valid punycode is never shown as letters", () => {
  assert.equal(decodeLabel("xn--mgbh0fb"), "مثال");
  assert.equal(decodeLabel("xn--r8jz45g"), "例え");
  assert.equal(decodeLabel("xn--fa-hia"), "faß");
  assert.equal(decodeLabel("shop"), "shop");
  assert.equal(decodeLabel("xn--"), null);
  assert.equal(decodeLabel("xn--99999999999999"), null);
  assert.equal(decodeLabel("xn--a-é"), null);
  assert.equal(decodeLabel("xn--ab_c"), null);
});

test("an xn-- label that decodes to ASCII alone never shows as letters the host doesn't have", () => {
  // xn--paypal- decodes to "paypal": shown as letters it would read as paypal.com, which it isn't.
  assert.equal(decodeLabel("xn--paypal-"), "paypal");
  assert.equal(hostShown("https://xn--paypal-.com/"), "xn--paypal-.com");
  // Beside a real one-script label, the whole host still goes to punycode alone.
  assert.equal(hostShown("https://xn--mgbh0fb.xn--paypal-.com/"), "xn--mgbh0fb.xn--paypal-.com");
  // A plain ASCII label beside a real one is fine.
  assert.equal(hostShown("https://xn--mgbh0fb.example/"), "مثال.example (xn--mgbh0fb.example)");
});

test("a step's address that can't be read is an empty line, never a throw", () => {
  assert.equal(hostShown(""), "");
  assert.equal(hostShown(undefined), "");
  assert.equal(hostShown("not a url"), "");
});

test("the panel's step line draws the host this way", () => {
  const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  const fn = js.slice(js.indexOf("function hostOf("), js.indexOf("\n}\n", js.indexOf("function hostOf(")));
  assert.match(fn, /return hostShown\(url\);/);
  assert.doesNotMatch(fn, /new URL\(url\)\.hostname/);
  assert.match(js, /import \{ hostShown \} from "\.\.\/src\/linkhost\.js";/);
});
