// The Security rows for tafs on the web, read against the code itself: the device key's one signer and what it
// refuses, every signing site in web/src, no markup from text, the page's CSP and the hosts it may reach, and no cookie.
// The server's own refusals of a device-key approval are KIFF's (api/internal/handlers: TestAViewOnlySessionNeverApprovesAHeldCall,
// TestTheWebCantSendWhatWouldApprove); the session forgotten at sign-out is m1's e2e row.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { mayDeviceSign, deviceSign, signatureHeader } from "../src/signing.js";
import { approveOnceAsk } from "../src/asks.js";
import { HOSTS, RETURN } from "../src/config.js";
import { readCard as readCoachCard } from "../src/coachcards.js";
import { readCard as readTafCard } from "../src/taf.js";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(WEB, "src");

function sources(dir = SRC) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? sources(p) : p.endsWith(".js") ? [p] : [];
  });
}
const files = sources().map((p) => ({ file: relative(SRC, p), text: readFileSync(p, "utf8") }));
const where = (re) => files.filter((f) => re.test(f.text)).map((f) => f.file).sort();

const key = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);

test("the device key signs every call this page makes with it: reads, Refuse, a step's Done or Skip, an ask, a hand's view or decline", () => {
  const ok = [
    { method: "GET", path: "/v1/me" },
    { method: "GET", path: "/v1/accounts/t1/grants" },
    { method: "GET", path: "/v1/accounts/t1/export/mine" },
    { method: "POST", path: "/v1/me/card-exceptions/exc_1/reject", answer: "reject" },
    { method: "POST", path: "/v1/me/handoffs/h1/answer", answer: "done", body: JSON.stringify({ answer: "done", signature: {} }) },
    { method: "POST", path: "/v1/me/handoffs/h1/answer", answer: "skipped" },
    // An ask names the phone's approve route inside its body: the phone answers it, not this key.
    { method: "POST", path: "/v1/me/asks", body: approveOnceAsk("https://api.kiff.dev", "exc_1") },
    { method: "POST", path: "/v1/me/asks/ask_1/cancel" },
    { method: "POST", path: "/v1/accounts/t1/grants/g1/sign-in", body: "{}" },
    { method: "POST", path: "/v1/accounts/t1/grants/g1/hands/h1/view", body: "{}" },
    { method: "POST", path: "/v1/accounts/t1/grants/g1/hands/h1/decline", body: "{}" },
  ];
  for (const what of ok) assert.equal(mayDeviceSign(what), true, JSON.stringify(what));
});

test("the device key never signs an approval or a delete: a route that approves, an answer that does, or a DELETE", () => {
  const refused = [
    { method: "DELETE", path: "/v1/me/devices/d1" },
    { method: "delete", path: "/v1/tafs/t/conversations/c" },
    { method: "POST", path: "/v1/me/card-exceptions/exc_1/approve" },
    { method: "POST", path: "/v1/me/card-exceptions/exc_1/approve-once" },
    { method: "POST", path: "/v1/me/card-exceptions/exc_1/%61pprove-once" },
    { method: "POST", path: "/v1/me/APPROVALS/a1" },
    { method: "POST", path: "/v1/accounts/t1/grants/g1/approve?x=1" },
    { method: "POST", path: "/v1/me/card-exceptions/exc_1/reject", answer: "approve" },
    { method: "POST", path: "/v1/me/handoffs/h1/answer", answer: " Approved " },
    { method: "POST", path: "/v1/me/x", body: JSON.stringify({ answer: "approve_once" }) },
    { method: "POST", path: "/v1/me/x", body: JSON.stringify({ decision: "allow" }) },
    { method: "POST", path: "/v1/me/x", body: JSON.stringify({ answer: "YES" }) },
    // The whole account's export, at planque or KIFF: never this key's.
    { method: "GET", path: "/v1/accounts/t1/export" },
    { method: "GET", path: "/v1/accounts/t1/export?since=x" },
    { method: "GET", path: "/v1/me/export" },
  ];
  for (const what of refused) assert.equal(mayDeviceSign(what), false, JSON.stringify(what));
});

test("the signer throws on an approve body or route before anything is signed, and signs what it may", async () => {
  const { privateKey } = await key();
  await assert.rejects(deviceSign(privateKey, "m", { method: "POST", path: "/v1/me/x", body: '{"answer":"approve"}' }), /never approves or deletes/);
  await assert.rejects(signatureHeader(privateKey, { tenant: "t1", method: "POST", path: "/v1/me/card-exceptions/e/approve-once", body: "" }), /never approves/);
  await assert.rejects(signatureHeader(privateKey, { tenant: "t1", method: "DELETE", path: "/v1/me/devices/d1" }), /never approves or deletes/);
  assert.equal((await deviceSign(privateKey, "m", { method: "GET", path: "/v1/me" })).length, 64);
  assert.match(await signatureHeader(privateKey, { tenant: "t1", method: "GET", path: "/v1/me" }), /^t=[^,]+,v1=[A-Za-z0-9+/=]+$/);
});

test("one signer in web/src: crypto.subtle.sign only in signing.js, once; no passkey or WebAuthn call; the signing files pinned", () => {
  assert.deepEqual(where(/subtle\s*\.\s*sign\b/), ["signing.js"]);
  assert.equal(files.find((f) => f.file === "signing.js").text.match(/subtle\.sign\(/g).length, 1);
  assert.deepEqual(where(/navigator\s*\.\s*credentials|PublicKeyCredential/), []);
  // Who signs, and nothing new without this list changing: KIFF's request header, planque's read proofs and hand calls,
  // Refuse's answer, a step's Done or Skip, and the asks sent to the phone.
  assert.deepEqual(where(/\b(deviceSign|signatureHeader)\s*\(/), ["account.js", "asks.js", "hands.js", "held.js", "kiff.js", "signing.js", "yourstep.js"]);
  // No key is made, read out or wrapped in web/src: the device key is the shared non-extractable one (chrome/src/crypto.js,
  // pinned by signing.test.js's "can't be exported").
  assert.deepEqual(where(/subtle\s*\.\s*(generateKey|importKey|exportKey|unwrapKey|wrapKey)\b/), []);
});

test("text never runs as markup: no innerHTML, outerHTML, insertAdjacentHTML, document.write, DOMParser, srcdoc or eval in web/src", () => {
  assert.deepEqual(where(/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|srcdoc|\beval\s*\(|new Function\s*\(/), []);
});

test("no cookie: web/src never reads or writes one, and never asks fetch to send one", () => {
  assert.deepEqual(where(/document\s*\.\s*cookie|cookieStore/), []);
  assert.deepEqual(where(/credentials\s*:\s*["']include["']/), []);
});

test("the page's CSP: nothing inline, nothing from another origin, and connect-src exactly the three hosts every app names", () => {
  const html = readFileSync(join(WEB, "index.html"), "utf8");
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const rules = Object.fromEntries(csp.split(";").map((r) => r.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(rules["default-src"], ["'none'"]);
  assert.deepEqual(rules["script-src"], ["'self'"]);
  assert.deepEqual(rules["style-src"], ["'self'"]);
  assert.deepEqual(rules["base-uri"], ["'none'"]);
  assert.deepEqual(rules["form-action"], ["'none'"]);
  assert.deepEqual(rules["connect-src"].sort(), ["'self'", HOSTS.kiff, HOSTS.cloud, HOSTS.planque].sort());
  assert.doesNotMatch(csp, /unsafe-|\*|http:/);
  // Its scripts are this origin's files, never inline; no style attribute, no inline handler.
  for (const tag of html.match(/<script\b[^>]*>[\s\S]*?<\/script>/g) ?? []) assert.match(tag, /^<script\b[^>]*\bsrc="(?!https?:|\/\/)[^"]+"[^>]*><\/script>$/);
  assert.doesNotMatch(html, /\sstyle=|\son[a-z]+=/i);
  assert.doesNotMatch(html, /<link\b[^>]*href="(https?:)?\/\//);
});

test("hosts: the three every tafs app names, tafs cloud's as app/hosts.json pins it; any other address in web/src is a link or a name, never fetched", () => {
  assert.deepEqual({ ...HOSTS }, { kiff: "https://api.kiff.dev", cloud: "https://cloud.tafs.kiff.dev", planque: "https://planque.kiff.dev" });
  assert.equal(JSON.parse(readFileSync(join(WEB, "..", "app", "hosts.json"), "utf8")).tafs_cloud, HOSTS.cloud);
  assert.equal(RETURN, "https://tafs.kiff.dev/");
  const hosts = new Set(files.flatMap((f) => [...f.text.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase())));
  // Links the person opens (Legal, the status page, Apple's subscriptions) and the gateway an ask names for the phone.
  const links = ["kiff.dev", "status.kiff.dev", "apps.apple.com", "mcp.kiff.dev"];
  assert.deepEqual([...hosts].sort(), [...Object.values(HOSTS).map((u) => new URL(u).host), new URL(RETURN).host, ...links].sort());
});

test("Coach's cards are drawn visible: no direction mark reorders a title, a step, an option or the text, and the text keeps its paragraphs", () => {
  const card = readCoachCard({ key: "c1", component: { id: "c1", type: "questions", title: "\u202EPay\u202C\nnow", text: "First\u2067 line\n\nSecond\tline",
    options: [{ label: "\u200FYes", value: "yes" }], steps: [{ label: "Step\u0007 one", status: "done" }] } });
  assert.equal(card.title, "Pay now");
  assert.equal(card.text, "First line\n\nSecond line");
  assert.deepEqual(card.options, [{ label: "Yes", value: "yes" }]);
  assert.equal(card.plan?.[0]?.label ?? card.steps?.[0]?.label, "Step  one");
});

test("a Card's lines are drawn visible: no direction mark, and no line of their own", () => {
  const card = readTafCard({ id: "card_1", title: "Refunds", lines: ["\u202EUp to $50\u202C", "Each\ncall", "  "] });
  assert.deepEqual(card.kiffLines, [["Up to $50", "Each call"]]);
});
