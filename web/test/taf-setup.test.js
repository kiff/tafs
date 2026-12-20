import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jobOf, readTafSetup } from "../src/taf.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url), "utf8")).answer;

test("a taf's whole job from tafs cloud's list, by its id; none for another taf, an empty job or no list", () => {
  const tafs = contract("tafs.json");
  assert.equal(jobOf(tafs, tafs.tafs[0].id), tafs.tafs[0].job);
  assert.equal(jobOf(tafs, "taf-nobody"), undefined);
  assert.equal(jobOf({ tafs: [{ id: "t", job: "  " }] }, "t"), undefined);
  assert.equal(jobOf({}, "t"), undefined);
  assert.equal(jobOf(null, "t"), undefined);
});

test("a Setup's notes as tafs cloud words them: its count, its title, its latest only when there is one", () => {
  assert.deepEqual(readTafSetup(contract("taf-setup.json")), { memory: { count: 0, title: "0 notes" } });
  assert.deepEqual(readTafSetup({ memory: { count: 2, title: "2 notes", latest: "Regulars get a same-morning reply." } }),
    { memory: { count: 2, title: "2 notes", latest: "Regulars get a same-morning reply." } });
  assert.equal(readTafSetup({ memory: { count: "2", title: "2 notes" } }), undefined);
  assert.equal(readTafSetup({}), undefined);
});
