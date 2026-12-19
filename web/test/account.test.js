// The KIFF account page's reads (src/account.js): KIFF's `/v1/me` as the Mac reads it, Download my data's state as tafs
// cloud keeps it, and the one proof the web signs for it (the person's own, never the whole account's).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash, createPublicKey, createVerify } from "node:crypto";
import { readMe, readDataExport, usableLink, fileSize, readyLine, exportFileName, refusedKey, tapFailedKey, exportMinePath, readProof, startBody, planqueGet } from "../src/account.js";
import { planqueMessage } from "../src/hands.js";

test("KIFF's /v1/me: the account's name, else its slug; its id only when it isn't the name; the email unless it is the name", () => {
  const me = readMe({ tenant_slug: "acme", tenant_display_name: "Acme Ltd", email: "a@example.com", time_zone: "Europe/Paris", member_role: "owner", device_id: "dev_1" });
  assert.deepEqual([me.account, me.accountId, me.signedInAs, me.timeZone, me.role, me.deviceId], ["Acme Ltd", "acme", "a@example.com", "Europe/Paris", "owner", "dev_1"]);
  assert.equal(readMe({ tenant_slug: "acme", tenant_display_name: "  " }).account, "acme", "a blank name reads the slug");
  assert.equal(readMe({ tenant_slug: "acme" }).accountId, undefined, "the id isn't shown twice");
  assert.equal(readMe({ tenant_slug: "s", tenant_display_name: "A@Example.com", email: "a@example.com" }).signedInAs, undefined, "a Solo account");
  assert.equal(readMe({ tenant: "t", account: "x" }).account, undefined, "fields KIFF doesn't send are not read");
  assert.equal(readMe(null), null);
});

test("Delete account and the whole account's export follow KIFF's capabilities, as the Mac's", () => {
  assert.equal(readMe({}).mayDeleteAccount, true, "a KIFF that lists none may");
  assert.equal(readMe({ capabilities: ["cards.manage"] }).mayDeleteAccount, false);
  assert.equal(readMe({ capabilities: ["account.delete"] }).mayDeleteAccount, true);
  assert.equal(readMe({}).exportsAccount, false);
  assert.equal(readMe({ capabilities: ["account.export"] }).exportsAccount, true);
});

test("Download my data reads leniently: unknown is none; ready only with an https link to a host, no user or password", () => {
  assert.deepEqual(readDataExport({ status: "weird" }), { status: "none", at: undefined });
  assert.deepEqual(readDataExport(null), { status: "none", at: undefined });
  assert.equal(readDataExport({ status: "preparing", at: "2026-12-19T15:00:00Z" }).at, "2026-12-19T15:00:00Z");
  const ready = readDataExport({ status: "ready", at: "a", size: 12, url: "https://s3.example/x" });
  assert.deepEqual(ready, { status: "ready", at: "a", size: 12, url: "https://s3.example/x" });
  for (const url of ["http://s3.example/x", "https://u:p@s3.example/x", "https://user@s3.example/x", "javascript:alert(1)", "data:text/html,x", "", 7, undefined])
    assert.equal(readDataExport({ status: "ready", url }).status, "failed", String(url));
  assert.equal(readDataExport({ status: "ready", url: "https://s3.example/x", size: -1 }).size, undefined);
  assert.equal(readDataExport({ status: "ready", url: "https://s3.example/x", size: 1.5 }).size, undefined);
  assert.equal(readDataExport({ status: "ready", url: "https://s3.example/x", size: "12" }).size, undefined);
  assert.equal(usableLink("https://s3.example/a?b=c"), "https://s3.example/a?b=c");
});

test("the ready line gives the size as a Mac writes a file's, and reads Ready with none", () => {
  assert.equal(fileSize(48213504, "en"), "48.2 MB");
  assert.equal(fileSize(999, "en"), "999 bytes");
  assert.equal(fileSize(1500, "en"), "2 kB");
  assert.equal(fileSize(-1), "");
  const w = (key, v) => (key === "export.download_ready" ? `Ready · ${v.size}` : key);
  assert.equal(readyLine(w, "48.2 MB"), "Ready · 48.2 MB");
  assert.equal(readyLine(w, ""), "Ready");
  assert.equal(readyLine((k, v) => `${v.size} · Prêt`, ""), "Prêt", "a size first trims from the front");
});

test("the zip's name is the day of the click that made it, in the person's zone, else today", () => {
  assert.equal(exportFileName("2026-12-13T23:30:00.000Z", "Europe/Paris"), "tafs-data-2026-12-14.zip");
  assert.equal(exportFileName("2026-12-13T23:30:00.000Z", "America/New_York"), "tafs-data-2026-12-13.zip");
  assert.equal(exportFileName(undefined, "UTC", new Date("2026-12-19T10:00:00Z")), "tafs-data-2026-12-19.zip");
  assert.equal(exportFileName("2026-12-13T23:30:00Z", "Not/AZone"), "tafs-data-2026-12-13.zip");
});

test("what a refusal or a failed Save says, as the Mac's keys", () => {
  assert.deepEqual([401, 403, 500].map(refusedKey), ["error.youre_signed_out", "error.not_allowed", "export.download_failed"]);
  assert.deepEqual([401, 403, 0, 502].map(tapFailedKey), ["error.youre_signed_out", "error.not_allowed", "error.offline", "error.ours"]);
});

test("Start signs one read, planque's export/mine, over planque's GET message, and sends nothing else", async () => {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const spki = Buffer.from(await crypto.subtle.exportKey("spki", k.publicKey));
  const path = exportMinePath("01ten/ant");
  assert.equal(path, "/v1/accounts/01ten%2Fant/export/mine");
  const proof = await readProof({ base: "https://planque.kiff.dev/", tenant: "01ten/ant", path, keyPair: k, deviceId: "dev_1" });
  const m = /^t=([^,]+),v1=([^,]+),d=dev_1$/.exec(proof);
  assert.ok(m, proof);
  const message = planqueMessage({ base: "https://planque.kiff.dev", tenant: "01ten/ant", method: "GET", uri: path, bodyHash: createHash("sha256").update("").digest("hex"), signedAt: m[1] });
  assert.ok(createVerify("SHA256").update(message).verify(createPublicKey({ key: spki, format: "der", type: "spki" }), Buffer.from(m[2], "base64")));
  assert.equal(await readProof({ base: "b", tenant: "t", path, keyPair: k, deviceId: "" }), undefined, "no device id, nothing signed");
  assert.deepEqual(startBody(proof), { planque_signatures: { mine: proof } });
  assert.deepEqual(startBody(undefined), {});
});

test("no code in web/src builds the whole account's export: no kiff_signature, no planque export proof but mine", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".js"));
  for (const f of files) {
    // Code only: comments may name what the web never does.
    const s = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(s, /kiff_signature\s*[:=]|["'`]kiff_signature["'`]/, f);
    assert.doesNotMatch(s, /\/v1\/me\/export\b/, f);
    assert.doesNotMatch(s, /\/export["'`]\s*[;)]|account\s*:\s*await readProof/, f);
  }
});

test("planque's signed read: GET to planque itself with the device proof and the zone, no cookie and no token; nothing sent with no device id", async () => {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return { status: 200, json: async () => ({ grants: [] }) }; };
  const r = await planqueGet({ fetch, base: "https://planque.kiff.dev/", tenant: "t1", path: "/v1/accounts/t1/grants", keyPair: k, deviceId: "dev_1", timeZone: "Europe/Paris" });
  assert.deepEqual(r, { status: 200, data: { grants: [] } });
  assert.equal(calls[0].url, "https://planque.kiff.dev/v1/accounts/t1/grants");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "omit");
  assert.deepEqual(Object.keys(calls[0].init.headers).sort(), ["accept", "planque-device-signature", "x-time-zone"]);
  assert.match(calls[0].init.headers["planque-device-signature"], /^t=[^,]+,v1=[A-Za-z0-9+/=]+,d=dev_1$/);
  assert.equal(calls[0].init.body, undefined);
  assert.deepEqual(await planqueGet({ fetch, base: "b", tenant: "t", path: "/p", keyPair: k, deviceId: "" }), { status: 0 });
  assert.equal(calls.length, 1, "no device id, nothing sent");
});
