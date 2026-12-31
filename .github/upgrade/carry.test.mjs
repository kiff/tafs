import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { carryAt, diffIdText, want } from "./carry.mjs";
import { readHead, unread } from "./read.mjs";
import { READER } from "./who.mjs";

/** A repository of its own: main, and a pull request's branch with one change of its own, read at that head. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), "carry-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" } }).trim();
  const put = (file, text) => writeFileSync(join(root, file), text);
  const commit = (msg) => { git("add", "-A"); git("commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "main");
  put("own.txt", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n");
  put("other.txt", "a\nb\nc\n");
  commit("base");
  git("checkout", "-q", "-b", "pr");
  put("own.txt", "one\nTWO, the pull request's\nthree\nfour\nfive\nsix\nseven\neight\n");
  const read = commit("the pull request's own change");
  return { root, git, put, commit, read, done: () => rmSync(root, { recursive: true, force: true }) };
}

/** Main moves on `file`, then main is merged into the pull request; `after` runs before the merge is committed. */
function mainIn(r, file, text, { after } = {}) {
  r.git("checkout", "-q", "main");
  r.put(file, text);
  const main = r.commit("main moves on");
  r.git("checkout", "-q", "pr");
  const merged = (() => { try { r.git("merge", "-q", "--no-ff", "--no-edit", "main"); return true; } catch { return false; } })();
  if (after) after(merged);
  if (!merged) r.commit("merge main");
  return { main, head: r.git("rev-parse", "HEAD") };
}

test("a read carries over a main merged in by git alone, its own lines the same", () => {
  const r = repo();
  try {
    const { main, head } = mainIn(r, "other.txt", "a\nb\nc\nd, main's\n");
    assert.equal(carryAt(r.root).carries(r.read, head, main), true);
    const [p1, p2] = r.git("rev-list", "--parents", "-n", "1", head).split(" ").slice(1);
    assert.equal(carryAt(r.root).cleanMerge(head, p1, p2), true);
  } finally { r.done(); }
});

test("a merge of main with one byte changed by hand carries nothing", () => {
  const r = repo();
  try {
    const { main, head } = mainIn(r, "other.txt", "a\nb\nc\nd, main's\n", {
      after: () => { r.put("other.txt", "a\nb\nc\nd, main's!\n"); r.git("add", "-A"); r.git("commit", "-q", "--amend", "--no-edit"); },
    });
    // Git's own merge is told apart from this one file by file, whatever the diff's id says.
    const [p1, p2] = r.git("rev-list", "--parents", "-n", "1", head).split(" ").slice(1);
    assert.equal(carryAt(r.root).cleanMerge(head, p1, p2), false);
    assert.equal(carryAt(r.root).carries(r.read, head, main), false);
  } finally { r.done(); }
});

test("a conflict with main settled by hand carries nothing", () => {
  const r = repo();
  try {
    const { main, head } = mainIn(r, "own.txt", "one\nTWO, main's\nthree\nfour\nfive\nsix\nseven\neight\n", {
      after: () => r.put("own.txt", "one\nTWO, the pull request's\nthree\nfour\nfive\nsix\nseven\neight\n"),
    });
    // Git's own merge is told apart from this one file by file, whatever the diff's id says.
    const [p1, p2] = r.git("rev-list", "--parents", "-n", "1", head).split(" ").slice(1);
    assert.equal(carryAt(r.root).cleanMerge(head, p1, p2), false);
    assert.equal(carryAt(r.root).carries(r.read, head, main), false);
  } finally { r.done(); }
});

test("a commit of the pull request's own after the read carries nothing, even with main merged in cleanly after it", () => {
  const r = repo();
  try {
    r.put("own.txt", "one\nTWO, the pull request's\nthree\nfour\nfive\nsix\nseven\nEIGHT\n");
    r.commit("another change of its own");
    const { main, head } = mainIn(r, "other.txt", "a\nb\nc\nd, main's\n");
    assert.equal(carryAt(r.root).carries(r.read, head, main), false);
  } finally { r.done(); }
});

// Each layer reached alone, so a plant names the one that held: the file compare, and main's place.
test("a merge hand-edited in a file both sides changed cleanly isn't clean, by the byte compare alone", () => {
  const r = repo();
  try {
    // Main changes own.txt far from the pull request's line, so git merges the file cleanly; then a hand changes one byte of it.
    const { head } = mainIn(r, "own.txt", "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight, main's\n", {
      after: () => {
        r.put("own.txt", "one\nTWO, the pull request's\nthree\nfour\nfive\nsix\nseven\neight, main's!\n");
        r.git("add", "-A"); r.git("commit", "-q", "--amend", "--no-edit");
      },
    });
    const [p1, p2] = r.git("rev-list", "--parents", "-n", "1", head).split(" ").slice(1);
    assert.equal(carryAt(r.root).cleanMerge(head, p1, p2), false);
  } finally { r.done(); }
});

test("a clean merge of a branch that isn't on main carries nothing, by main's place alone", () => {
  const r = repo();
  try {
    r.git("checkout", "-q", "-b", "elsewhere", "main");
    r.put("new.txt", "a file main never had\n");
    const side = r.commit("a branch that isn't main");
    r.git("checkout", "-q", "main");
    const main = r.git("rev-parse", "HEAD");
    r.git("checkout", "-q", "pr");
    r.git("merge", "-q", "--no-ff", "--no-edit", side);
    const head = r.git("rev-parse", "HEAD");
    const c = carryAt(r.root);
    assert.equal(c.cleanMerge(head, r.read, side), true);
    assert.equal(c.mainInsSince(r.read, head, main), false);
  } finally { r.done(); }
});

test("a read that can't be told, a commit this checkout doesn't hold, carries nothing", () => {
  const r = repo();
  try {
    assert.equal(carryAt(r.root).carries("0".repeat(40), r.read, r.read), false);
  } finally { r.done(); }
});

test("the diff's id keeps the pull request's lines and leaves out where a main-in moved them", () => {
  const a = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n";
  const moved = "diff --git a/f b/f\nindex 3..4 100644\n--- a/f\n+++ b/f\n@@ -9,3 +9,3 @@\n zero\n-two\n+TWO\n four\n";
  assert.equal(diffIdText(a), diffIdText(moved));
  assert.notEqual(diffIdText(a), diffIdText(a.replace("+TWO", "+TWO!")));
  assert.match(diffIdText("diff --git a/b b/b\nindex 5..6 100644\nBinary files a/b and b/b differ\n"), /^index 5\.\.6/m);
});

test("each path of a merge, as merge.sh's clean_merge reads it", () => {
  assert.equal(want(["100644 x", "100644 x", "100644 z", "100644 z"]), "same");
  assert.equal(want(["100644 y", "100644 x", "100644 z", "100644 z"]), "no");
  assert.equal(want(["100644 m", "100644 o", "100644 t", "100644 z"]), "both");
  assert.equal(want(["100755 m", "100644 o", "100644 t", "100644 z"]), "no");
  assert.equal(want([undefined, "100644 o", "100644 t", "100644 z"]), "no");
});

const HEAD = "a".repeat(40), EARLIER = "b".repeat(40);
const review = (body, at, state = "APPROVED", login = READER) => ({ user: { login }, state, body, submitted_at: at });
const pull = { head: { sha: HEAD }, user: { login: "someone" } };

test("a Security read at the merged head counts; one at an earlier head counts only where it carries", () => {
  assert.equal(unread(pull, [review(`Security ✅ at ${HEAD}`, "1")]), undefined);
  const earlier = [review(`Security ✅ at ${EARLIER}`, "1")];
  assert.equal(readHead(earlier), EARLIER);
  assert.match(unread(pull, earlier), /no Security read of its merged head/);
  assert.equal(unread(pull, earlier, true), undefined);
  // Taken back after it: carried or not, nothing counts.
  const back = [...earlier, review("Security: not yet", "2", "COMMENTED")];
  assert.equal(readHead(back), undefined);
  assert.match(unread(pull, back, true), /no Security read/);
  // Another login's line is no read.
  assert.equal(readHead([review(`Security ✅ at ${HEAD}`, "1", "APPROVED", "someone-else")]), undefined);
});
