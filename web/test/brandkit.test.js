// Account › Brand, read only (src/brandkit.js), as the iPad's BrandSlotsTests and BrandViewTests read it: the kit drawn
// only when it's exactly the one signed, on the same contract files (contracts/brand-kit*.json).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readBrand, slotRows, hexColour, logoPath, logoDataURL, httpsHost, emailDomain, visible, sha256JCS, drawnForm } from "../src/brandkit.js";
import { sortedJSON } from "../src/coachstart.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}.json`, import.meta.url), "utf8")).answer;
const RLO = String.fromCharCode(0x202e), LSEP = String.fromCharCode(0x2028);

/** The answer with its kit changed, and signed again: `signed_form` set to what's drawn, its hash rebuilt. A change made
 *  after (`after`) isn't signed. */
function edited(file, change, { resign = false, after } = {}) {
  const a = structuredClone(contract(file));
  change(a.kit);
  if (resign) {
    const k = a.kit;
    const form = { name: k.name, signature: k.signature, company: k.company, footer: k.footer ?? {}, colours: k.colours,
      links: k.shape === 2 ? Object.fromEntries(Object.entries(k.links).map(([key, s]) => [key, key === "support_email" ? s.address : key === "other" ? { label: s.label, url: s.url } : s.url]))
        : (k.links ?? []).map((l) => ({ label: l.label, url: l.url })),
      logo_sha256: k.logo?.sha256 ?? "" };
    k.signed_form = form;
    k.kit_sha256 = createHash("sha256").update(sortedJSON(form)).digest("hex");
  }
  after?.(a.kit);
  return JSON.stringify(a);
}

test("a kit with named links reads as signed, its slots listed in tafs cloud's order (BrandSlotsTests)", async () => {
  const read = await readBrand(JSON.stringify(contract("brand-kit-v2")));
  assert.equal(read.kitUnread, false);
  assert.equal(read.kit.shape, 2);
  assert.deepEqual(read.kit.links, []);
  assert.equal(read.kit.slots.pages.website.url, "https://acme.example");
  assert.equal(read.kit.slots.pages.support.hostASCII, "help.acme.example");
  assert.equal(read.kit.slots.supportEmail.address, "Support@acme.example");
  assert.equal(read.kit.slots.other.label, "Status");
  assert.equal(sortedJSON(drawnForm(read.kit)), sortedJSON(read.kit.signedForm));
  assert.equal(read.words.slots.support_email, "Support email");
  assert.equal(read.words.whereSlots.website, "In the footer of every mail, as 'Website'.");
  assert.deepEqual(slotRows(read.kit, read.words).map((r) => r.value),
    ["acme.example", "acme.example", "acme.example", "help.acme.example", "Support@acme.example", "status.acme.example"]);
});

test("a kit in the earlier form (shape 1) reads as signed, with tafs cloud's line on signing again", async () => {
  const read = await readBrand(JSON.stringify(contract("brand-kit")));
  assert.equal(read.kitUnread, false);
  assert.equal(read.kit.shape, 1);
  assert.ok(read.kit.links.length > 0);
  assert.deepEqual(slotRows(read.kit, read.words), []);
});

test("a kit that isn't exactly as signed, or in a form this app doesn't know, is unread: never drawn half", async () => {
  const unread = async (text, why) => {
    const r = await readBrand(text);
    assert.equal(r.kitUnread, true, why);
    assert.equal(r.kit, undefined, why);
  };
  await unread(edited("brand-kit-v2", (k) => { k.links.website.host_ascii = "elsewhere.example"; }), "a slot whose host isn't its value's own");
  await unread(edited("brand-kit-v2", (k) => { k.links.careers = { url: "https://acme.example/jobs", host_ascii: "acme.example" }; }), "a slot this app doesn't know");
  await unread(edited("brand-kit-v2", (k) => { k.shape = 3; }), "a form this app doesn't know");
  await unread(edited("brand-kit-v2", (k) => { k.links = []; }), "shape 2 with links as a list");
  await unread(edited("brand-kit-v2", (k) => { k.name = "Acme sales"; }), "a drawn member that isn't the signed one");
  await unread(edited("brand-kit-v2", (k) => { k.kit_sha256 = "0".repeat(64); }), "a hash that doesn't rebuild");
  await unread(edited("brand-kit-v2", () => {}, { after: (k) => { k.signed_form.extra = "x"; k.kit_sha256 = createHash("sha256").update(sortedJSON(k.signed_form)).digest("hex"); } }),
    "a signed member that isn't drawn, even with its hash rebuilt");
  await unread(edited("brand-kit-v2", (k) => { k.name = `Acme ${RLO}troppus`; }, { resign: true }), "a direction character, even signed");
  await unread(edited("brand-kit-v2", (k) => { k.signature = `Acme${LSEP}Support`; }, { resign: true }), "a line separator, even signed");
  await unread(edited("brand-kit-v2", (k) => { delete k.company; }), "a kit missing a part it needs");
});

test("the same kit, signed again after a legitimate change, reads: the checks follow the signature, not the contract file", async () => {
  const r = await readBrand(edited("brand-kit-v2", (k) => { k.name = "Acme sales"; }, { resign: true }));
  assert.equal(r.kitUnread, false);
  assert.equal(r.kit.name, "Acme sales");
});

test("an answer naming a key twice is no read, as the iPad's JCS parse refuses it; no kit is said as none, not unread", async () => {
  assert.equal(await readBrand('{"kit":null,"words":{"title":"Brand"},"words":{"title":"Other"}}'), undefined);
  assert.equal(await readBrand("not json"), undefined);
  const none = await readBrand(JSON.stringify({ kit: null, words: { title: "Brand", none: "No brand yet." } }));
  assert.deepEqual([none.kit, none.kitUnread, none.words.title, none.words.none], [undefined, false, "Brand", "No brand yet."]);
});

test("a colour is drawn only from its six hex digits (testAColourIsDrawnOnlyFromItsSixHexDigits)", () => {
  assert.equal(hexColour("#ff9a1a"), "#ff9a1a");
  assert.equal(hexColour("#111318"), "#111318");
  for (const bad of ["ff9a1a", "#ff9a1", "#ff9a1a0", "#gg9a1a", "", "#", undefined]) assert.equal(hexColour(bad), undefined, String(bad));
});

test("the logo is read from the signed hash's path alone, and drawn only when its bytes are the signed ones", async () => {
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const sha = createHash("sha256").update(bytes).digest("hex");
  assert.equal(logoPath(sha), `/v1/brand/logo/${sha}`);
  for (const bad of [sha.toUpperCase(), sha.slice(1), `${sha}0`, "../../v1/me", "", undefined]) assert.equal(logoPath(bad), undefined, String(bad));
  assert.match(await logoDataURL(bytes, sha), /^data:image\/png;base64,/);
  assert.equal(await logoDataURL(new Uint8Array([1, 2, 3]), sha), undefined, "other bytes are never drawn");
  assert.equal(await logoDataURL(new Uint8Array(), sha), undefined);
});

test("a host is the signed URL's own, read as the iPad reads it: https, ASCII, lower case; else none", () => {
  assert.equal(httpsHost("https://Help.Acme.example:443/x"), "help.acme.example");
  assert.equal(httpsHost("https://user@b.example/"), "b.example");
  for (const bad of ["http://a.example", "HTTPS://a.example", "https://", "https://[::1]/", `https://${String.fromCharCode(0xe9)}.example`, "a.example"]) {
    assert.equal(httpsHost(bad), undefined, bad);
  }
  assert.equal(emailDomain("Support@Acme.example"), "acme.example");
  for (const bad of ["a@b@c", "@a.example", "a@", "none"]) assert.equal(emailDomain(bad), undefined, bad);
});

test("visible drops direction characters and makes any control or line separator a space, as KIFFMapping.visible", async () => {
  assert.equal(visible(`a${RLO}b${LSEP}c${String.fromCharCode(7)}d`), "ab c d");
  assert.equal(visible("plain"), "plain");
  assert.equal(await sha256JCS({ a: String.fromCharCode(0xd800) }), undefined, "a lone surrogate is no JCS");
});
