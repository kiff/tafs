// What a press sends, as it leaves this Chrome (sends.js): keyed by a key nobody can read, or not at all.

import { test } from "node:test";
import assert from "node:assert/strict";
import { keySends, keptSendsKey } from "../src/sends.js";
import { memoryStore } from "../src/store.js";

const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const page = () => ({ fields: [{ ref: "f1", sends: D1 }, { ref: "f2" }], controls: [{ ref: "c1", sends: D1 }, { ref: "c2", sends: D2 }] });

test("a press's digest leaves this Chrome keyed, the same for the same press and another for another", async () => {
  const key = await keptSendsKey(memoryStore());
  const [a, b] = [page(), page()];
  await keySends(a, key);
  await keySends(b, key);
  assert.deepEqual(a, b, "two reads of one page agree");
  assert.match(a.controls[0].sends, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(a.fields[0].sends, a.controls[0].sends);
  assert.notEqual(a.controls[1].sends, a.controls[0].sends);
  assert.ok(!("sends" in a.fields[1]), "a press that said nothing says nothing");
  assert.ok(!JSON.stringify(a).includes(D1), "the page's own digest stays here");
  const c = page();
  await keySends(c, await keptSendsKey(memoryStore()));
  assert.notEqual(c.controls[0].sends, a.controls[0].sends, "another pairing's says something else of the same page");
});

test("with no key, or a digest of another shape, a press says nothing", async () => {
  const none = page();
  await keySends(none, null);
  const odd = { fields: [], controls: [{ ref: "c1", sends: "ana@shop.example" }, { ref: "c2", sends: 7 }] };
  await keySends(odd, await keptSendsKey(memoryStore()));
  for (const p of [none, odd]) assert.ok([...p.fields, ...p.controls].every((x) => !("sends" in x)));
});

test("the key is made once, outlives the worker, can't be read, and goes with the pairing", async () => {
  const store = memoryStore();
  const key = await keptSendsKey(store);
  assert.equal(await keptSendsKey(store), key, "a worker that starts again has the same one");
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("raw", key));
  await store.wipe();
  assert.notEqual(await keptSendsKey(store), key);
});
