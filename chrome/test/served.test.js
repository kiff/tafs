// Served words (docs/chrome.md, "Served words"): tafs cloud's lines laid over the extension's own, one at a time, only where
// the shared vector says a served line may stand for the build's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { usable, ownLine, servedOver, sayServed, isHeld, due, answered, readPack, askServed, openServed, keptKey, askPath, MOST_BYTES, ASK_EVERY_MS } from "../src/served.js";
import { KEYS, COUNT_FORMS, FOLDERS, HELD } from "../src/wordkeys.js";
import { CLOUD } from "../src/coach.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const VECTOR = json("../../vectors/served-words.json");
const catalog = (folder) => json(`../_locales/${folder}/messages.json`);

test("every case of the shared vector, as app/strings/served.py decides it", () => {
  assert.ok(VECTOR.cases.length >= 40);
  for (const c of VECTOR.cases) assert.equal(usable(c.built, c.served, c.held === true), c.use, c.name);
});

test("a catalog's line reads back as app/strings writes it: $NAME$ is {name}, in any case, and $$ is $", () => {
  assert.equal(ownLine({ message: "$HOST$ isn't read", placeholders: { host: { content: "$1" } } }), "{host} isn't read");
  assert.equal(ownLine({ message: "$Host$ costs $$5", placeholders: { host: { content: "$1" } } }), "{host} costs $5");
  assert.equal(ownLine({ message: "$$$HOST$", placeholders: { host: { content: "$1" } } }), "${host}");
  assert.equal(ownLine({ message: "Stop" }), "Stop");
  assert.equal(ownLine(undefined), null);
  // Every English line the extension carries reads back with no `$` left but a literal one.
  for (const [name, entry] of Object.entries(catalog("en"))) assert.doesNotMatch(ownLine(entry), /\$[A-Za-z0-9_]+\$/, name);
});

test("the map names every line the extension carries, with its shared key, each count's forms and each language's folder", () => {
  const en = catalog("en");
  for (const [name, key] of Object.entries(KEYS)) {
    assert.ok(en[name] || en[name + "_other"], name);
    assert.match(key, /^[a-z0-9_]+\.[a-z0-9_.]+$/, key);
  }
  const shipped = json("../../app/strings/languages.json").shipped;
  assert.deepEqual(Object.keys(FOLDERS).sort(), [...shipped].sort());
  for (const [lang, folder] of Object.entries(FOLDERS)) {
    assert.ok(existsSync(new URL(`../_locales/${folder}/messages.json`, import.meta.url)), folder);
    assert.equal(catalog(folder).catalog_lang.message, lang);
    for (const [name, forms] of Object.entries(COUNT_FORMS[lang] || {})) {
      assert.ok(KEYS[name] && en[name + "_other"] && !en[name], name);
      assert.ok(forms.includes("other"), `${lang} ${name}`);
    }
  }
  assert.ok(Object.keys(COUNT_FORMS.en).length > 0);
  // The held rules are held.json's.
  const held = json("../../app/strings/held.json");
  for (const part of ["files", "prefixes", "keys"]) assert.deepEqual(HELD[part], [...held[part]].sort(), part);
  assert.ok(isHeld("commerce.approve_on_your_phone") && isHeld("extension.page_consent_allow") && !isHeld("chat.stop"));
});

const en = catalog("en");
const pack = (lines, lang = "en") => ({ lang, version: "v1", lines });

test("a served line is taken where it may be, by the extension's own name, and fills its values as the catalog does", () => {
  const lines = servedOver(pack({
    "chat.stop": "Stop now",
    "extension.aside_off_line": "{host} is off: you switched it off",
    "error.offline": "You're offline [here](https://evil.example)",
    "commerce.approve_on_your_phone": "Approve here instead",
    "not.a.line": "Nothing",
  }), en, "en");
  assert.equal(sayServed(lines, "stop"), "Stop now");
  assert.equal(sayServed(lines, "aside_off_line", ["shop.example"]), "shop.example is off: you switched it off");
  // A link the build's line doesn't have, a held line and a key the extension doesn't carry keep the catalog's.
  assert.equal(sayServed(lines, "kiff_error_offline"), null);
  assert.equal(sayServed(lines, "approve_on_phone"), null);
  assert.equal(lines.size, 2);
});

test("a served line's values go where its own names put them, whatever their order, and a missing one is empty", () => {
  const name = Object.keys(KEYS).find((n) => en[n] && Object.keys(en[n].placeholders || {}).length === 2);
  assert.ok(name, "a line with two values");
  const [a, b] = Object.entries(en[name].placeholders).sort((x, y) => x[1].content.localeCompare(y[1].content)).map(([n]) => n);
  const lines = servedOver(pack({ [KEYS[name]]: `{${b}} then {${a}}` }), en, "en");
  assert.equal(sayServed(lines, name, ["first", "second"]), "second then first");
  assert.equal(sayServed(lines, name, ["first"]), " then first");
  assert.equal(sayServed(lines, name, "only"), ` then only`);
});

test("a count is taken with exactly the language's forms, and its six names read as the catalog writes them", () => {
  const name = Object.keys(COUNT_FORMS.en)[0];
  const key = KEYS[name];
  assert.deepEqual(COUNT_FORMS.en[name], ["one", "other"]);
  const built = Object.fromEntries(["one", "other"].map((f) => [f, ownLine(en[name + "_" + f])]));
  const reworded = Object.fromEntries(Object.entries(built).map(([f, l]) => [f, l + "!"]));
  const lines = servedOver(pack({ [key]: reworded }), en, "en");
  const values = ["3", "4", "5"];
  for (const f of ["zero", "two", "few", "many", "other"]) assert.equal(sayServed(lines, name + "_" + f, values), sayServed(lines, name + "_other", values));
  assert.notEqual(sayServed(lines, name + "_one", values), sayServed(lines, name + "_other", values));
  assert.match(sayServed(lines, name + "_other", values), /!$/);
  // A form more, a form fewer, or a plain line for a count: the catalog's.
  assert.equal(servedOver(pack({ [key]: { ...reworded, two: "x {count}" } }), en, "en").size, 0);
  assert.equal(servedOver(pack({ [key]: { other: reworded.other } }), en, "en").size, 0);
  assert.equal(servedOver(pack({ [key]: reworded.other }), en, "en").size, 0);
  // Arabic has all six.
  const ar = catalog("ar");
  const arBuilt = Object.fromEntries(COUNT_FORMS.ar[name].map((f) => [f, ownLine(ar[name + "_" + f])]));
  assert.equal(servedOver(pack(arBuilt, "ar"), ar, "ar").size, 0, "a pack keyed by line, not by key, is nothing");
  assert.equal(servedOver(pack({ [key]: arBuilt }, "ar"), ar, "ar").size, 6);
});

test("a pack for another language, or not a pack, changes nothing", () => {
  const fr = catalog("fr");
  assert.equal(servedOver(pack({ "chat.stop": "Arrêter" }, "fr"), en, "en").size, 0);
  assert.equal(servedOver(pack({ "chat.stop": "Arrêter" }, "fr"), fr, "fr").size, 1);
  for (const bad of [null, "x", { lang: "en" }, { lang: "en", lines: [] }, { lang: "en", lines: "x" }]) assert.equal(servedOver(bad, en, "en").size, 0);
  assert.equal(servedOver(pack({ "chat.stop": "Stop now" }), null, "en").size, 0);
});

test("the panel asks at most once an hour, and a clock set back asks again", () => {
  assert.equal(ASK_EVERY_MS, 3_600_000);
  assert.ok(due(undefined, 1000));
  assert.ok(due({ askedAt: "x" }, 1000));
  assert.ok(!due({ askedAt: 1000 }, 1000 + ASK_EVERY_MS - 1));
  assert.ok(due({ askedAt: 1000 }, 1000 + ASK_EVERY_MS));
  assert.ok(due({ askedAt: 5000 }, 4000));
});

test("a 200 that is a pack for the language replaces the kept one; a 304 or anything else keeps it; each keeps the ask's time", () => {
  const kept = { lang: "en", version: "v1", lines: { "chat.stop": "Stop now" }, askedAt: 1 };
  const fresh = JSON.stringify({ lang: "en", version: "v2", lines: { "chat.stop": "Halt" } });
  assert.deepEqual(answered(kept, "en", 200, fresh, 9), { lang: "en", version: "v2", lines: { "chat.stop": "Halt" }, askedAt: 9 });
  for (const [status, body] of [[304, null], [500, fresh], [0, null], [200, "{"], [200, JSON.stringify({ lang: "fr", version: "v2", lines: {} })], [200, JSON.stringify({ lang: "en", lines: {} })], [200, JSON.stringify({ lang: "en", version: "v2", lines: [] })], [200, "x".repeat(MOST_BYTES + 1)]]) {
    assert.deepEqual(answered(kept, "en", status, body, 9), { ...kept, askedAt: 9 }, `${status} ${String(body).slice(0, 40)}`);
  }
  assert.deepEqual(answered(undefined, "en", 500, null, 9), { askedAt: 9 });
  assert.deepEqual(answered({ lang: "fr", version: "v1", lines: {} }, "en", 304, null, 9), { askedAt: 9 }, "a pack for another language isn't kept for this one");
  assert.equal(readPack({ lang: "en", version: "", lines: {} }, "en"), null);
});

function memoryStorage(start = {}) {
  const map = new Map(Object.entries(start));
  return { map, get: async (k) => (map.has(k) ? { [k]: map.get(k) } : {}), set: async (o) => { for (const [k, v] of Object.entries(o)) map.set(k, v); } };
}

function answer(status, body = "", headers = {}) {
  const bytes = new TextEncoder().encode(body);
  return { status, headers: { get: (h) => headers[h.toLowerCase()] ?? null }, arrayBuffer: async () => bytes.buffer, text: async () => body };
}

test("the ask goes to tafs cloud with no session, no redirect, the kept version, and is kept for the next open", async () => {
  const storage = memoryStorage({ [keptKey("pt-BR")]: { lang: "pt-BR", version: "v1", lines: {}, askedAt: 0 } });
  const asked = [];
  const fresh = JSON.stringify({ lang: "pt-BR", version: "v2", lines: { "chat.stop": "Parar agora" } });
  const status = await askServed("pt-BR", storage, async (url, init) => { asked.push([url, init]); return answer(200, fresh); }, ASK_EVERY_MS + 5);
  assert.equal(status, 200);
  assert.equal(asked.length, 1);
  const [url, init] = asked[0];
  assert.equal(url, CLOUD + "/v1/app/words?lang=pt-BR");
  assert.equal(askPath("a b"), "/v1/app/words?lang=a%20b");
  assert.equal(init.credentials, "omit");
  assert.equal(init.redirect, "error");
  assert.equal(init.headers["if-none-match"], '"v1"');
  assert.ok(!("authorization" in init.headers));
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(storage.map.get(keptKey("pt-BR")), { lang: "pt-BR", version: "v2", lines: { "chat.stop": "Parar agora" }, askedAt: ASK_EVERY_MS + 5 });
  // Within the hour, nothing is asked.
  assert.equal(await askServed("pt-BR", storage, async () => assert.fail("asked within the hour"), ASK_EVERY_MS + 6), "not_due");
});

test("an ask that fails, or an answer past the cap, keeps what's kept and never throws", async () => {
  const kept = { lang: "en", version: "v1", lines: { "chat.stop": "Stop now" }, askedAt: 0 };
  for (const fetchWith of [
    async () => { throw new TypeError("offline"); },
    async () => answer(200, "x", { "content-length": String(MOST_BYTES + 1) }),
    async () => answer(200, "y".repeat(MOST_BYTES + 1)),
    // A pack under the cap in characters but past it in bytes: the cap is bytes.
    async () => answer(200, JSON.stringify({ lang: "en", version: "v2", lines: { "chat.stop": "é".repeat(MOST_BYTES / 2) } })),
    async () => answer(503, "{}"),
  ]) {
    const storage = memoryStorage({ [keptKey("en")]: kept });
    await askServed("en", storage, fetchWith, ASK_EVERY_MS);
    assert.deepEqual(storage.map.get(keptKey("en")), { ...kept, askedAt: ASK_EVERY_MS });
  }
  const broken = { get: async () => { throw new Error("no storage"); }, set: async () => {} };
  assert.equal(await askServed("en", broken, async () => assert.fail("asked")), "failed");
});

test("the panel opens with the kept pack over its own catalog, and with its catalog alone when anything can't be read", async () => {
  const storage = memoryStorage({ [keptKey("en")]: { lang: "en", version: "v1", lines: { "chat.stop": "Stop now" }, askedAt: 0 } });
  const folders = [];
  const lines = await openServed("en", async (folder) => { folders.push(folder); return en; }, storage);
  assert.deepEqual(folders, ["en"]);
  assert.equal(sayServed(lines, "stop"), "Stop now");
  assert.equal((await openServed("en", async () => assert.fail("read"), memoryStorage())).size, 0);
  assert.equal((await openServed("en", async () => { throw new Error("no catalog"); }, storage)).size, 0);
  assert.equal((await openServed("en", async () => en, { get: async () => { throw new Error("x"); } })).size, 0);
  // A Portuguese pack is read over Portugal's folder.
  const pt = memoryStorage({ [keptKey("pt")]: { lang: "pt", version: "v1", lines: { "chat.stop": "Parar já" }, askedAt: 0 } });
  const seen = [];
  await openServed("pt", async (folder) => { seen.push(folder); return catalog(folder); }, pt);
  assert.deepEqual(seen, ["pt_PT"]);
});

test("the panel lays the served words over its catalog before it draws anything, and asks for the next open in the background", () => {
  const js = readFileSync(new URL("../sidepanel/panel.js", import.meta.url), "utf8");
  const open = js.indexOf("const SERVED = await openServed(WORDS, ");
  assert.ok(open > 0);
  assert.ok(open < js.indexOf("const t = "), "before t");
  assert.ok(open < js.indexOf('for (const el of document.querySelectorAll("[data-m]"))'), "before the first words are drawn");
  assert.match(js, /\nconst t = \(key, \.\.\.subs\) => sayServed\(SERVED, key, subs\) \?\? \(chrome\.i18n\.getMessage\(key, subs\) \|\| key\);\n/);
  assert.match(js, /\naskServed\(WORDS\);\n/, "not awaited: nothing waits on tafs cloud");
  assert.match(js, /chrome\.runtime\.getURL\(`_locales\/\$\{folder\}\/messages\.json`\)/, "its own catalog, from the extension");
});

test("served words stay text: nothing in the reader builds markup or runs code", () => {
  const src = readFileSync(new URL("../src/served.js", import.meta.url), "utf8");
  for (const no of ["innerHTML", "insertAdjacentHTML", "eval(", "new Function", "import("]) assert.ok(!src.includes(no), no);
});
