import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "write-"));
after(() => rmSync(dir, { recursive: true, force: true }));
// A stand-in for aws: keeps each payload it was given and the function it called, and answers one more of $ANSWERS each time.
writeFileSync(join(dir, "aws"), `#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in --payload) printf '%s\\n' "$2" >> "$DIR/payloads"; shift 2 ;; --function-name) printf '%s' "$2" > "$DIR/fn"; shift 2 ;; --*) shift 2 ;; *) last=$1; shift ;; esac; done
n=$(wc -l < "$DIR/payloads"); printf '%s' "$ANSWERS" | jq -c --argjson i "$((n - 1))" '.[$i] // error("asked too often")' > "$last"
`);
chmodSync(join(dir, "aws"), 0o755);
const script = fileURLToPath(new URL("write.sh", import.meta.url));
const CURRENT = { upgraded: [{ tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "current" }] };
function write(args, { answer = CURRENT, answers = [answer], tenants = " t_one,t_two ,,t_one", back = "", fresh = "" } = {}) {
  rmSync(join(dir, "payloads"), { force: true });
  const r = spawnSync("bash", [script, ...args], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, DIR: dir, ANSWERS: JSON.stringify(answers), TEST_TENANTS: tenants, BACK_TENANTS: back, FRESH_TENANTS: fresh, GITHUB_STEP_SUMMARY: join(dir, "summary") } });
  const payloads = existsSync(join(dir, "payloads")) ? readFileSync(join(dir, "payloads"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  return { code: r.status, said: r.stdout + r.stderr, payload: payloads[0], payloads, fn: payloads.length ? readFileSync(join(dir, "fn"), "utf8") : undefined };
}

test("our five are named, every account names none, and only a real pass writes", () => {
  assert.deepEqual(write(["five", "real"]).payload, { upgrade: { dry_run: false, tenants: ["t_one", "t_two"] } });
  assert.deepEqual(write(["five", "dry"]).payload, { upgrade: { dry_run: true, tenants: ["t_one", "t_two"] } });
  assert.deepEqual(write(["every", "real"]).payload, { upgrade: { dry_run: false } });
  assert.deepEqual(write(["every", "dry"]).payload, { upgrade: { dry_run: true } });
});
test("the accounts named fresh are asked for as such, and none is when the list is unset or empty", () => {
  const marked = { upgraded: [{ tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "written", markedFresh: true }] };
  const one = write(["five", "real"], { answer: marked, fresh: " t_one ,," });
  assert.deepEqual([one.code, one.payload], [0, { upgrade: { dry_run: false, tenants: ["t_one", "t_two"], fresh: ["t_one"] } }]);
  assert.match(one.said, /Coaches to be fresh: 1\n[^]*marked fresh: 1/);
  assert.doesNotMatch(one.said, /t_one|taf-abc/);
  assert.deepEqual(write(["every", "dry"], { fresh: "t_x" }).payload, { upgrade: { dry_run: true, fresh: ["t_x"] } });
  for (const fresh of ["", " , "]) assert.deepEqual(write(["five", "real"], { fresh }).payload, { upgrade: { dry_run: false, tenants: ["t_one", "t_two"] } });
  // A way back marks nobody, whatever the list says.
  const gone = { upgraded: [{ tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "back" }] };
  assert.deepEqual(write(["back", "real"], { answer: gone, back: "t_one", fresh: "t_one" }).payload, { go_back: { dry_run: false, tenants: ["t_one"] } });
});
test("an account named fresh with no Coach of its own is said, by count, and the run stops, dry or real", () => {
  const noCoach = { upgraded: [{ tenant: "t_two", taf: "taf-def", job: "custom", outcome: "written" }, { tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "written", markedFresh: true }] };
  for (const mode of ["real", "dry"]) {
    const got = write(["five", mode], { answer: noCoach, fresh: "t_one,t_two" });
    assert.equal(got.code, 1, mode);
    assert.match(got.said, /marked fresh: 1\n[^]*named fresh with no Coach to mark: 1/, mode);
    assert.doesNotMatch(got.said, /t_one|t_two|taf-abc|taf-def/, mode);
  }
  // Already fresh from an earlier run: its Coach is there, so nothing is said and the run goes on.
  const already = { upgraded: [{ tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "current" }] };
  const kept = write(["five", "real"], { answer: already, fresh: "t_one" });
  assert.equal(kept.code, 0);
  assert.doesNotMatch(kept.said, /no Coach to mark/);
});
test("a list that names no account, or an unknown word, calls nothing", () => {
  for (const got of [write(["five", "real"], { tenants: " , " }), write(["", "real"]), write(["five"]), write(["all", "real"])]) assert.deepEqual([got.code, got.payload], [1, undefined]);
});
test("only the accounts named to go back do, each of them, and none of them is said", () => {
  const gone = { upgraded: [{ tenant: "t_one", taf: "taf-abc", job: "setup", outcome: "back" }] };
  const one = write(["back", "real"], { answer: gone, back: " t_one ," });
  assert.deepEqual([one.code, one.payload], [0, { go_back: { dry_run: false, tenants: ["t_one"] } }]);
  assert.match(one.said, /accounts named to go back: 1\n[^]*back: 1 \(setup 1\)/);
  assert.doesNotMatch(one.said, /t_one|taf-abc/);
  assert.equal(write(["back", "dry"], { answer: gone, back: "t_one" }).payload.go_back.dry_run, true);
  // A server from before it has nothing to count: said, with nothing taken for an upgrade.
  assert.equal(write(["back", "real"], { answer: { statusCode: 404 }, back: "t_one" }).code, 1);
  // Our five are never taken for them, and one that has no Coach is said.
  assert.deepEqual([write(["back", "real"]).code, write(["back", "real"]).payload], [1, undefined]);
  assert.equal(write(["back", "real"], { answer: gone, back: "t_one,t_two" }).code, 1);
  // An Upgrade says how many it brought forward again.
  assert.match(write(["every", "real"], { answer: { upgraded: [{ ...CURRENT.upgraded[0], outcome: "written", hadGoneBack: true }] } }).said, /had gone back to the one before: 1/);
  assert.doesNotMatch(write(["every", "real"]).said, /had gone back/);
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
test("it asks again from where each pass stopped until none is left, and its counts are the sum", () => {
  const one = (taf, outcome, more = {}) => ({ upgraded: [{ tenant: "t_one", taf, job: "custom", outcome }], ...more });
  const next = (taf) => ({ next: { tenant: "t_one", taf } });
  const got = write(["five", "real"], { answers: [one("taf-a", "written", next("taf-a")), one("taf-b", "switching", next("taf-b")), one("taf-c", "written")] });
  assert.equal(got.code, 0, got.said);
  assert.deepEqual(got.payloads.map((p) => p.upgrade.after), [undefined, next("taf-a").next, next("taf-b").next]);
  for (const p of got.payloads) assert.deepEqual([p.upgrade.dry_run, p.upgrade.tenants], [false, ["t_one", "t_two"]]);
  assert.match(got.said, /passes: 3\n/);
  assert.match(got.said, /switching: 1 \(custom 1\)\nwritten: 2 \(custom 2\)/);
  assert.doesNotMatch(got.said, /t_one|taf-[abc]/);
  // A write that failed in an early pass fails the whole, after the rest is done.
  const early = write(["every", "real"], { answers: [one("taf-a", "failed", { ...next("taf-a"), upgraded: [{ tenant: "t_one", taf: "taf-a", job: "custom", outcome: "failed", error: "an error" }] }), one("taf-b", "written")] });
  assert.deepEqual([early.code, early.payloads.length], [1, 2]);
});
test("a pass that is cut off, or stops where the last one did, ends it red", () => {
  const stuck = { ...CURRENT, next: { tenant: "t_one", taf: "taf-abc" } };
  const cut = write(["every", "real"], { answers: [stuck, { errorMessage: "Task timed out" }] });
  assert.deepEqual([cut.code, cut.payloads.length], [1, 2]);
  assert.match(cut.said, /pass 2: Task timed out/);
  const same = write(["every", "real"], { answers: [stuck, stuck] });
  assert.deepEqual([same.code, same.payloads.length], [1, 2]);
  assert.match(same.said, /pass 2 stopped where the one before it did/);
});
test("it calls production's function, or the one it's told", () => {
  assert.equal(write(["every", "dry"]).fn, "tafs-cloud");
  assert.equal(write(["every", "real", "tafs-cloud-test"]).fn, "tafs-cloud-test");
});
