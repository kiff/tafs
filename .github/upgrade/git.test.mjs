import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { gitAt } from "./git.mjs";

const root = mkdtempSync(join(tmpdir(), "gate-git-"));
after(() => rmSync(root, { recursive: true, force: true }));
const g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: root, encoding: "utf8" }).trim();
const commit = (path, text) => { writeFileSync(join(root, path), text); g("add", "-A"); g("commit", "-qm", path); return g("rev-parse", "HEAD"); };
g("init", "-q", "-b", "main");
mkdirSync(join(root, "skills"));
const first = commit("skills/a.md", "one"), changed = commit("skills/a.md", "two"), other = commit("other.txt", "x");
const back = commit("skills/a.md", "one"), again = commit("skills/a.md", "two");
g("checkout", "-qb", "side", first);
const side = commit("skills/a.md", "side");
g("checkout", "-q", "main");
const git = gitAt(root);

test("each commit that touched a path is its own, one taken back and one landed again included", () => {
  assert.deepEqual(git.touching(first, again, ["skills"]), [again, back, changed]);
});
test("a path that isn't at the older commit is asked about from the change that made it", () => {
  assert.deepEqual(git.touching(first, again, ["skills", "other.txt"]), [again, back, other, changed]);
  assert.deepEqual(git.changed(first, again, ["other.txt"]), ["other.txt"]);
  assert.deepEqual([git.touching(first, changed, ["other.txt"]), git.changed(first, changed, ["other.txt"])], [[], []]);
});
test("what differs is asked of the paths alone", () => {
  assert.deepEqual(git.changed(changed, again, ["skills"]), []);
  assert.deepEqual(git.changed(first, again, ["skills"]), ["skills/a.md"]);
  assert.deepEqual(git.changed(first, again, ["skills/*.md"]), [], "a path is never a pattern");
});
test("a commit on main, on a branch, and one nobody holds", () => {
  assert.deepEqual([git.within(other, again), git.within(again, again), git.within(side, again), git.within(again, other)], [true, true, false, false]);
  assert.deepEqual([git.holds(side), git.holds("f".repeat(40))], [true, false]);
});
test("an earlier commit's paths unpack as they were", () => {
  const dir = mkdtempSync(join(root, "out-"));
  git.unpack(first, ["skills"], dir);
  assert.ok(existsSync(join(dir, "skills/a.md")) && !existsSync(join(dir, "other.txt")));
});
