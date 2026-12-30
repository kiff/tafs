import assert from "node:assert/strict";
import { test } from "node:test";
import { eachRead, unread } from "./read.mjs";
import { READER } from "./who.mjs";
const HEAD = "a".repeat(40), OLD = "b".repeat(40);
const pull = (over = {}) => ({ number: 7, head: { sha: HEAD }, base: { ref: "main" }, user: { login: "someone" }, merged_at: "2026-12-20T10:00:00Z", merge_commit_sha: "m1", ...over });
let t = 0;
const review = (login, body, state = "APPROVED", commit_id = HEAD) => ({ user: { login }, body, state, commit_id, submitted_at: `2026-12-20T09:00:${String(t++ % 60).padStart(2, "0")}Z` });
const ok = `Security ✅ on ${HEAD}`;
test("a Security read of the merged head opens it, approved or written as a comment review", () => {
  assert.equal(unread(pull(), [review(READER, `${ok}\n\nwhat was read`)]), undefined);
  assert.equal(unread(pull(), [review(READER, ok, "COMMENTED")]), undefined);
});
test("the read as the reader writes it on a review, \"at\" its whole head, opens it too, and the older head's doesn't", () => {
  assert.equal(unread(pull(), [review(READER, `Security ✅ at ${HEAD}\n\nwhat was read`)]), undefined);
  assert.match(unread(pull(), [review(READER, `Security ✅ at ${OLD}`)]), /no Security read/);
  assert.match(unread(pull(), [review(READER, `Security ✅ at ${HEAD.slice(0, 12)}`)]), /no Security read/);
  assert.match(unread(pull(), [review(READER, `Security ✅ at ${HEAD}`), { ...review(READER, "Security withdrawn at this head", "CHANGES_REQUESTED"), submitted_at: "2026-12-20T11:00:00Z" }]), /no Security read/);
});
test("no read, an older head's, another login's, a short head, or another kind of ✅ opens nothing", () => {
  for (const rs of [[], [review(READER, `Security ✅ on ${OLD}`)], [review("other", ok)], [review(READER, `Security ✅ on ${HEAD.slice(0, 7)}`)],
    [review(READER, `Words ✅ on ${HEAD}`)], [review(READER, `Read whole.\n${ok}`)], [review(READER, ok, "DISMISSED")]]) assert.match(unread(pull(), rs), /no Security read/);
});
test("a carry of the older read to the merged head, in the same line, counts", () => {
  assert.equal(unread(pull(), [review(READER, `Security ✅ on ${OLD}`), review(READER, ok)]), undefined);
});
test("the reader's later not yet, hold or asked changes take the read back, and a new one gives it again", () => {
  for (const later of [review(READER, "Security: not yet, on this head", "COMMENTED"), review(READER, "Hold: one thing", "COMMENTED"), review(READER, "one must", "CHANGES_REQUESTED")]) {
    const rs = [review(READER, ok), { ...later, submitted_at: "2026-12-20T11:00:00Z" }];
    assert.match(unread(pull(), rs), /no Security read/);
    assert.equal(unread(pull(), [...rs, { ...review(READER, ok), submitted_at: "2026-12-20T12:00:00Z" }]), undefined);
  }
});
test("the reader's own change asks for two others at the merged head beside its read", () => {
  const own = pull({ user: { login: READER } }), read = review(READER, ok, "COMMENTED");
  assert.match(unread(own, [read, review("x", "ok")]), /1 did/);
  assert.match(unread(own, [read, review("x", "ok"), review("y", "ok", "APPROVED", OLD)]), /1 did/);
  assert.match(unread(own, [read, review("x", "ok"), review("x", "ok")]), /1 did/);
  assert.equal(unread(own, [read, review("x", "ok"), review("y", "ok")]), undefined);
});
test("a commit with no pull request of its own is a change nobody read, and each one is named", async () => {
  const pulls = { m1: [pull()], m2: [], m3: [pull({ number: 9, merge_commit_sha: "else" })], m4: [pull({ number: 10, merge_commit_sha: "m4", base: { ref: "side" } })] };
  const got = await eachRead(["m1", "m2", "m3", "m4"], { pullsOf: async (s) => pulls[s], reviewsOf: async () => [review(READER, ok)] });
  assert.deepEqual(got.filter((g) => g.why).map((g) => g.sha), ["m2", "m3", "m4"]);
});
