// Whether a read given at an earlier head of a pull request carries to the head that was merged: the test a merge's approvals
// are held to (`pid_of`, `mainins_since`, `clean_merge`), run here on git's own objects in the gate's full checkout, so both hold
// one rule. A read carries only when the pull request's own diff is the same at both heads and every commit between them is a
// merge of main that git made by itself, file by file; a merge with anybody's hand in it, a conflict settled by hand, or any
// read that fails carries nothing.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A diff as merge.sh's `diff_id_text` reads it: each file's header kept but for its `index` line (kept only in a binary's
 * section), and in its hunks only the `+`, `-` and `\` lines, in order. So a main-in that moves the pull request's lines
 * keeps the text; a changed, added or dropped line doesn't.
 */
export function diffIdText(diff) {
  const out = [];
  let buf = [], bin = false, hunk = false;
  const flush = () => { for (const [line, drop] of buf) if (!(drop && !bin)) out.push(line); buf = []; bin = false; hunk = false; };
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) flush();
    if (hunk && line.startsWith("@@ ")) continue;
    if (hunk) { if (/^[-+\\]/.test(line)) buf.push([line, false]); continue; }
    if (line.startsWith("@@ ")) { hunk = true; continue; }
    buf.push([line, line.startsWith("index ")]);
    if (/^Binary files .* differ$/.test(line) || line === "GIT binary patch") bin = true;
  }
  flush();
  return out.join("\n");
}

/**
 * One path across the merge (x), its two parents (o, t) and their base (z), each "mode sha" or undefined, as merge.sh's
 * `clean_merge` reads it: "same" where one side didn't change it and the merge holds the other side's; "both" where both
 * changed it, with the same mode everywhere, for `git merge-file` to decide; "no" for anything else.
 */
export function want([x, o, t, z]) {
  const w = o === t || t === z ? o : o === z ? t : "both";
  if (w !== "both") return w === x ? "same" : "no";
  const all = [x, o, t, z];
  if (all.some((v) => v === undefined) || new Set(all.map((v) => v.split(" ")[0])).size > 1) return "no";
  return "both";
}

export function carryAt(root) {
  const run = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 30 });
  const ok = (args) => spawnSync("git", args, { cwd: root, stdio: "ignore" }).status === 0;
  const tree = (sha) => {
    const m = new Map();
    for (const rec of run(["ls-tree", "-r", "-z", "--full-tree", sha]).split("\0").filter(Boolean)) {
      const tab = rec.indexOf("\t");
      const [mode, type, obj] = rec.slice(0, tab).split(" ");
      if (type !== "tree") m.set(rec.slice(tab + 1), `${mode} ${obj}`);
    }
    return m;
  };

  /** The pull request's own diff at `sha`, from its merge base with `main`, hashed as merge.sh hashes it. */
  function pidOf(sha, main) {
    const mb = run(["merge-base", main, sha]).trim();
    const text = diffIdText(run(["diff", "--no-color", "--no-ext-diff", mb, sha]));
    if (!text.includes("diff --git ")) throw new Error("an empty diff has no id");
    return createHash("sha256").update(`${text}\n`).digest("hex");
  }

  /** Whether `m` is exactly what git makes of `p1` and `p2`, file by file, byte for byte. */
  function cleanMerge(m, p1, p2) {
    const base = run(["merge-base", p1, p2]).trim();
    const [x, o, t, z] = [m, p1, p2, base].map(tree);
    const dir = mkdtempSync(join(tmpdir(), "carry-"));
    try {
      for (const path of new Set([...x.keys(), ...o.keys(), ...t.keys(), ...z.keys()])) {
        const v = [x.get(path), o.get(path), t.get(path), z.get(path)];
        const w = want(v);
        if (w === "same") continue;
        if (w === "no") return false;
        const [xb, ob, tb, zb] = v.map((s) => execFileSync("git", ["cat-file", "blob", s.split(" ")[1]], { cwd: root, maxBuffer: 1 << 30 }));
        writeFileSync(join(dir, "o"), ob); writeFileSync(join(dir, "z"), zb); writeFileSync(join(dir, "t"), tb);
        const got = spawnSync("git", ["merge-file", "-p", "-q", join(dir, "o"), join(dir, "z"), join(dir, "t")], { cwd: root, maxBuffer: 1 << 30 });
        if (got.status !== 0 || !Buffer.from(got.stdout).equals(xb)) return false;
      }
      return true;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }

  /** Whether every commit from `head` back to `read`, by first parents, is a clean merge of a commit already on `main`. */
  function mainInsSince(read, head, main) {
    let cur = head;
    for (let k = 0; k < 100; k++) {
      if (cur === read) return true;
      const parents = run(["rev-list", "--parents", "-n", "1", cur]).trim().split(" ").slice(1);
      if (parents.length !== 2) return false;
      const [p1, p2] = parents;
      if (!ok(["merge-base", "--is-ancestor", p2, main])) return false;
      if (!cleanMerge(cur, p1, p2)) return false;
      cur = p1;
    }
    return false;
  }

  return {
    pidOf, cleanMerge, mainInsSince,
    /** Whether a read at `read` carries to the pull request's merged `head`; any read that fails carries nothing. */
    carries(read, head, main) {
      try {
        if (!ok(["cat-file", "-e", `${read}^{commit}`]) || !ok(["cat-file", "-e", `${head}^{commit}`])) return false;
        return pidOf(read, main) === pidOf(head, main) && mainInsSince(read, head, main);
      } catch { return false; }
    },
  };
}
