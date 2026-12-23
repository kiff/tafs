import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "write-"));
after(() => rmSync(dir, { recursive: true, force: true }));
// A stand-in for aws: keeps the payload it was given, and answers $ANSWER in the file it was named.
writeFileSync(join(dir, "aws"), `#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in --payload) printf '%s' "$2" > "$DIR/payload"; shift 2 ;; --*) shift 2 ;; *) last=$1; shift ;; esac; done
printf '%s' "$ANSWER" > "$last"
`);
chmodSync(join(dir, "aws"), 0o755);
const script = fileURLToPath(new URL("write.sh", import.meta.url));
const CURRENT = { upgraded: [{ tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "current" }] };
function write(args, { answer = CURRENT, tenants = " t_one,t_two ,,t_one" } = {}) {
  rmSync(join(dir, "payload"), { force: true });
  const r = spawnSync("bash", [script, ...args], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, DIR: dir, ANSWER: JSON.stringify(answer), TEST_TENANTS: tenants, GITHUB_STEP_SUMMARY: join(dir, "summary") } });
  return { code: r.status, said: r.stdout + r.stderr, payload: existsSync(join(dir, "payload")) ? JSON.parse(readFileSync(join(dir, "payload"), "utf8")) : undefined };
}

test("our five are named, every account names none, and only a real pass writes", () => {
  assert.deepEqual(write(["five", "real"]).payload, { upgrade: { dry_run: false, tenants: ["t_one", "t_two"] } });
  assert.deepEqual(write(["five", "dry"]).payload, { upgrade: { dry_run: true, tenants: ["t_one", "t_two"] } });
  assert.deepEqual(write(["every", "real"]).payload, { upgrade: { dry_run: false } });
  assert.deepEqual(write(["every", "dry"]).payload, { upgrade: { dry_run: true } });
});
test("a list that names no account, or an unknown word, calls nothing", () => {
  for (const got of [write(["five", "real"], { tenants: " , " }), write(["", "real"]), write(["five"]), write(["all", "real"])]) assert.deepEqual([got.code, got.payload], [1, undefined]);
});
test("one failed write, an error, or no answer to count fails the pass, and no account or taf is said", () => {
  const failed = write(["every", "real"], { answer: { upgraded: [...CURRENT.upgraded, { tenant: "t_two", taf: "taf-xyz", job: "refunds", outcome: "failed", error: "taf-xyz: kiff/agents answered 500" }] } });
  assert.equal(failed.code, 1);
  assert.match(failed.said, /failed: 1 \(refunds 1\)/);
  assert.doesNotMatch(failed.said, /t_one|t_two|taf-xyz/);
  assert.equal(write(["every", "real"], { answer: { errorMessage: "Task timed out" } }).code, 1);
  assert.notEqual(write(["every", "real"], { answer: {} }).code, 0);
  assert.equal(write(["every", "real"]).code, 0);
});
