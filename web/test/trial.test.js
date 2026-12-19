import { test } from "node:test";
import assert from "node:assert/strict";
import { readTrial, guideLines } from "../src/trial.js";

const w = (k, v) => (v ? `${k}${JSON.stringify(v)}` : k);
const open = { id: "tr_1", n: 2, draft: "dr_1", session: "s_t", started: "2026-12-18T09:00:00Z", used: "2026-12-18T10:00:00Z",
  label: "Trial", title: "Trying version 2", changed: "Answers refunds in French", try: "Ask it for a refund in French", ends: "2026-12-25T10:00:00Z", idle_days: 7 };

test("a taf's open trial reads as tafs cloud serves it; none is null; one that doesn't read is undefined", () => {
  assert.deepEqual(readTrial({ trial: open }), { id: "tr_1", n: 2, draft: "dr_1", session: "s_t", started: open.started, used: open.used,
    changed: open.changed, tryWith: open.try, ends: open.ends, cardless: false, words: [] });
  assert.equal(readTrial({ trial: null }), null);
  for (const bad of [undefined, {}, { trial: "x" }, { trial: { ...open, n: 0 } }, { trial: { ...open, n: "2" } }, { trial: { ...open, id: " " } },
    { trial: { ...open, draft: undefined } }, { trial: { ...open, started: "soon" } }, { trial: { ...open, used: undefined } }])
    assert.equal(readTrial(bad), undefined, JSON.stringify(bad));
  // Its guide is tafs cloud's words, each left out when it isn't.
  const thin = readTrial({ trial: { ...open, changed: " ", try: 3, ends: "never", session: undefined } });
  assert.deepEqual([thin.changed, thin.tryWith, thin.ends, thin.session], [undefined, undefined, undefined, undefined]);
});

test("a trial with no Card of its own says what it is in tafs cloud's words", () => {
  const t = readTrial({ trial: { ...open, draft: "", cardless: true, words: ["Version 2 runs with no Card of its own.", " ", "It ends after 7 days unused."] } });
  assert.equal(t.cardless, true);
  assert.deepEqual(t.words, ["Version 2 runs with no Card of its own.", "It ends after 7 days unused."]);
  assert.deepEqual(guideLines(t, "Rae", w, (d) => d), [
    { text: 'version.guide.whats_new{"changed":"Answers refunds in French"}' },
    { text: "Version 2 runs with no Card of its own.", soft: false },
    { text: "It ends after 7 days unused.", soft: true },
  ]);
});

test("the guide, as the iPad's: what's new, the task to try it with or to give it one, and what the trial is", () => {
  const day = (iso) => `day(${iso.slice(0, 10)})`;
  assert.deepEqual(guideLines(readTrial({ trial: open }), "Rae", w, day), [
    { text: 'version.guide.whats_new{"changed":"Answers refunds in French"}' },
    { text: 'version.guide.try_with{"try_with":"Ask it for a refund in French"}' },
    { text: 'version.guide.keeps_working{"name":"Rae"} version.guide.trial_ends{"date":"day(2026-12-25)"} version.guide.install_or_back', soft: true },
  ]);
  const bare = readTrial({ trial: { ...open, changed: undefined, try: undefined, ends: undefined } });
  assert.deepEqual(guideLines(bare, "Rae", w, day), [
    { text: 'version.guide.give_task{"name":"Rae"}' },
    { text: 'version.guide.keeps_working{"name":"Rae"} version.guide.install_or_back', soft: true },
  ]);
});
