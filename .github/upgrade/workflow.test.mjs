import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { EVERY, FIVE, LOOK, LOOK_FIRST } from "./gate.mjs";

const text = readFileSync(new URL("../workflows/upgrade.yml", import.meta.url), "utf8");
const code = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const [head, body] = code.split(/^jobs:$/m);
const jobs = Object.fromEntries(body.split(/^(?=  [a-z]+:$)/m).filter((j) => j.trim()).map((j) => [/^ {4}name: (.+)$/m.exec(j)[1], j]));
const environment = (j) => /^ {4}environment: (.+)$/m.exec(j)?.[1];

test("a run starts by hand and in no other way", () => {
  assert.deepEqual(/^on:\n((?: .*\n|\n)*)/m.exec(code)[1].match(/^ {2}\S+:/gm), ["  workflow_dispatch:"]);
  assert.doesNotMatch(code, /schedule|cron/);
});
test("the jobs have the names the gate looks for", () => assert.deepEqual(Object.keys(jobs), ["check", FIVE, "back", LOOK, EVERY]));
test("only the look waits on its environment, with no secret, no role and nothing it could write with", () => {
  assert.deepEqual(Object.entries(jobs).filter(([, j]) => environment(j) === LOOK_FIRST).map(([n]) => n), [LOOK]);
  assert.match(jobs[LOOK], /^ {4}permissions: \{\}$/m);
  assert.doesNotMatch(jobs[LOOK], /secrets\.|vars\.|uses:|write\.sh|aws/);
  assert.match(jobs[LOOK], /^ {4}needs: five$/m);
});
test("a job writes only its own accounts, once the check says so and after asking again, one at a time", () => {
  const writes = Object.entries(jobs).filter(([, j]) => /write\.sh .*real/.test(j));
  assert.deepEqual(writes.map(([n]) => n), [FIVE, EVERY]);
  assert.match(jobs.back, /^ {4}concurrency:\n {6}group: upgrade-writes\n {6}cancel-in-progress: false$/m);
  for (const [name, who] of [[FIVE, "five"], [EVERY, "every"]]) {
    const j = jobs[name];
    assert.deepEqual(j.match(/write\.sh .*/g), [`write.sh ${who} real`]);
    assert.match(j, new RegExp(`^ {4}if: needs\\.check\\.outputs\\.go == '${who}'$`, "m"));
    assert.ok(j.indexOf("run.mjs") > 0 && j.indexOf("run.mjs") < j.indexOf("write.sh"));
    assert.match(j, /^ {4}concurrency:\n {6}group: upgrade-writes\n {6}cancel-in-progress: false$/m);
  }
  assert.doesNotMatch(head, /^concurrency:/m);
  // A step that could be skipped or forgiven would leave a green job that wrote nobody.
  assert.doesNotMatch(jobs[EVERY], /^ {8}if:|^ {6}- if:|continue-on-error/m);
});
test("every account is written only on the gate's own word, said again right before the write", () => {
  const steps = jobs[EVERY].split(/^ {6}- /m);
  assert.match(steps.at(-2), /GO: \$\{\{ steps\.gate\.outputs\.go \}\}\n {8}run: test "\$GO" = every\n/);
  assert.match(steps.at(-1), /run: bash \.github\/upgrade\/write\.sh every real/);
});
test("every job that calls tafs cloud has the upgrade environment and its own role, never the deploy one", () => {
  for (const name of ["check", FIVE, EVERY]) {
    assert.equal(environment(jobs[name]), "upgrade");
    assert.ok(jobs[name].includes("role-to-assume: ${{ secrets.AWS_UPGRADE_ROLE }}") && jobs[name].includes("TEST_URL: ${{ vars.TAFS_TEST_URL }}"));
  }
  assert.doesNotMatch(text, /AWS_DEPLOY_ROLE/);
  assert.match(jobs.check, /^ {4}if: github\.ref == 'refs\/heads\/main' && vars\.TAFS_CLOUD == 'on' && !inputs\.back$/m);
});
test("a way back is a run of its own: the accounts a secret names, dry unless told, and no other job beside it", () => {
  const j = jobs.back;
  assert.match(j, /^ {4}if: github\.ref == 'refs\/heads\/main' && vars\.TAFS_CLOUD == 'on' && inputs\.back$/m);
  assert.equal(environment(j), "upgrade");
  assert.ok(j.includes("role-to-assume: ${{ secrets.AWS_UPGRADE_ROLE }}") && j.includes("BACK_TENANTS: ${{ secrets.UPGRADE_BACK_TENANTS }}"));
  assert.ok(j.includes("MODE: ${{ inputs.dry_run && 'dry' || 'real' }}"));
  assert.deepEqual(j.match(/write\.sh .*/g), ['write.sh back "$MODE"']);
  // The others start from the check, which such a run leaves out.
  for (const name of [FIVE, EVERY]) assert.match(jobs[name], /^ {4}needs: check$/m);
});
test("it takes these inputs and no other, dry unless told, and none goes into a script but by its environment", () => {
  const inputs = head.slice(head.indexOf("    inputs:"), head.indexOf("\npermissions:"));
  assert.deepEqual([...inputs.matchAll(/^ {6}(\w+):$/gm)].map((m) => m[1]), ["dry_run", "test_accounts_only", "back", "owner_go", "owner_go_commit", "look_run"]);
  assert.match(inputs, /dry_run:\n.*\n.*\n {8}default: true/);
  for (const run of code.match(/^ +(- )?run: .*$/gm)) assert.doesNotMatch(run, /\$\{\{|run: [|>]/);
});
test("the dry run names Coaches to be fresh only when it previews the five, whose write takes the list; every account's names none", () => {
  assert.match(text, /\n {10}FRESH_TENANTS: \$\{\{ inputs\.test_accounts_only && secrets\.UPGRADE_FRESH_TENANTS \|\| '' \}\}\n {10}WHO: /);
  assert.doesNotMatch(jobs[EVERY] ? JSON.stringify(jobs[EVERY]) : "", /FRESH_TENANTS/);
});
test("nothing in front of a write reads another repository", () => {
  for (const f of ["gate.mjs", "git.mjs", "read.mjs", "run.mjs", "sources.mjs", "who.mjs"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /kiff\/agents/);
  assert.doesNotMatch(code, /kiff\/agents/);
});
test("the test stack's Upgrade follows its own deploy, under a role that isn't the deploy's, and calls that one function", () => {
  const all = readFileSync(new URL("../workflows/runtime.yml", import.meta.url), "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").split(/^jobs:$/m)[1];
  const by = Object.fromEntries(all.split(/^(?=  [a-z-]+:$)/m).filter((j) => j.trim()).map((j) => [/^ {2}([a-z-]+):$/m.exec(j)[1], j]));
  const j = by["upgrade-test"];
  assert.match(j, /^ {4}needs: deploy-test\n {4}if: needs\.deploy-test\.outputs\.deployed == 'true'$/m);
  assert.equal(environment(j), "test-upgrade");
  // Its role, and the list of the test stack's accounts whose Coach is the fresh one: nothing else.
  assert.deepEqual(j.match(/\b(secrets|vars)\b.*/g), ["secrets.AWS_TEST_UPGRADE_ROLE }}", "secrets.UPGRADE_TEST_FRESH_TENANTS }}"]);
  assert.deepEqual(j.match(/^ +(- )?(run|uses):.*$/gm).map((l) => l.trim().split("@")[0]), ["run:", "- uses: actions/checkout", "- uses: aws-actions/configure-aws-credentials", "- run: bash .github/upgrade/write.sh every real tafs-cloud-test"]);
  assert.equal(/^ {4}permissions:\n((?: {6}.*\n)+)/m.exec(j)[1], "      id-token: write\n      contents: read\n");
  assert.doesNotMatch(j, /continue-on-error|cancel-in-progress: true/);
  // Nothing else in that file upgrades, and production waits for no Upgrade.
  for (const [name, other] of Object.entries(by)) if (name !== "upgrade-test") assert.doesNotMatch(other, /write\.sh|AWS_TEST_UPGRADE_ROLE|test-upgrade/);
  assert.match(by["deploy-production"], /^ {4}needs: deploy-test$/m);
});
test("every sign-in to AWS keeps the account's number out of the public log", () => {
  const dir = new URL("../workflows/", import.meta.url);
  const steps = readdirSync(dir).flatMap((f) => readFileSync(new URL(f, dir), "utf8").split(/^ +- (?=\w+:)/m).filter((s) => /^(?!\s*#).*uses: aws-actions\/configure-aws-credentials@/m.test(s)).map((s) => [f, s]));
  assert.ok(steps.length >= 9);
  assert.deepEqual(steps.filter(([, s]) => !/^ +mask-aws-account-id: true$/m.test(s)).map(([f]) => f), []);
});
