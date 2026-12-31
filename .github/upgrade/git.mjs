// What the gate asks git, in a full checkout.
import { execFileSync, spawnSync } from "node:child_process";

export function gitAt(root) {
  // A path is itself, never a pattern.
  const env = { ...process.env, GIT_LITERAL_PATHSPECS: "1" };
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", maxBuffer: 1 << 28 });
  const lines = (...args) => git(...args).split("\n").filter(Boolean);
  const yes = (...args) => spawnSync("git", args, { cwd: root, env, stdio: "ignore" }).status === 0;
  return {
    /** Whether this checkout holds a commit. */
    holds: (sha) => yes("cat-file", "-e", `${sha}^{commit}`),
    /** Whether `sha` is `head` or in its history. */
    within: (sha, head) => yes("merge-base", "--is-ancestor", sha, head),
    /** The files of `paths` that differ between two commits. */
    changed: (a, b, paths) => lines("diff", "--no-renames", "--name-only", a, b, "--", ...paths),
    /** main's own commits after `a` up to `b` that touched one of `paths`, one taken back or landed again included. */
    touching: (a, b, paths) => lines("log", "--first-parent", "--format=%H", `${a}..${b}`, "--", ...paths),
    /** A merged pull request's own commits, which a squash leaves off main: its head ref, fetched by name (the repository is public). */
    fetchPull: (n) => { git("fetch", "--no-tags", "--quiet", "origin", `+refs/pull/${Number(n)}/head:refs/upgrade/pull/${Number(n)}`); },
    /** A commit's `paths`, unpacked into `dir`. */
    unpack: (sha, paths, dir) => execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["archive", sha, ...paths], { cwd: root, maxBuffer: 1 << 30 }) }),
  };
}
