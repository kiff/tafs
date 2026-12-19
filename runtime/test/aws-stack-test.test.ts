import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// infra/aws.sh's TAFS_STACK=test, for the test stack (kiff-test): its own names, kiff/agents' test stack, its own planque
// and address, never production's. Run for real, with an `aws` that only records it was called: every refusal comes
// before the first AWS call, and good settings reach it.
const scriptPath = new URL("../../infra/aws.sh", import.meta.url).pathname;
const script = readFileSync(scriptPath, "utf8");
const dir = mkdtempSync(join(tmpdir(), "aws-stack-"));
const calls = join(dir, "calls");
writeFileSync(join(dir, "aws"), `#!/bin/sh\necho "$@" >> "${calls}"\nexit 1\n`);
chmodSync(join(dir, "aws"), 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(env: Record<string, string>): { code: number | null; err: string; aws: string } {
  rmSync(calls, { force: true });
  const r = spawnSync("bash", [scriptPath, "lambda.zip"], { env: { PATH: `${dir}:/usr/bin:/bin`, ...env }, encoding: "utf8" });
  let aws = "";
  try { aws = readFileSync(calls, "utf8"); } catch { /* never called */ }
  return { code: r.status, err: r.stderr, aws };
}
const good = { TAFS_STACK: "test", TAFS_EXPECT_ACCOUNT: "111111111111", PLANQUE_URL: "https://planque-test.example.net" };

describe("infra/aws.sh TAFS_STACK=test", () => {
  it("refuses anything but test or unset, before any AWS call", () => {
    const r = run({ ...good, TAFS_STACK: "prod" });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('TAFS_STACK is test or unset, not "prod"');
    expect(r.aws).toBe("");
  });

  it("pushes nothing: TAFS_PUSH=on is refused", () => {
    const r = run({ ...good, TAFS_PUSH: "on" });
    expect(r.err).toContain("TAFS_PUSH must be off or unset");
    expect(r.aws).toBe("");
  });

  it("needs its planque, and refuses production's or one by number, however it's written", () => {
    expect(run({ TAFS_STACK: "test", TAFS_EXPECT_ACCOUNT: "111111111111" }).err).toContain("set PLANQUE_URL");
    for (const url of ["https://planque.kiff.dev", "https://PLANQUE.KIFF.DEV.", "https://x@planque.kiff.dev:443/v1", "https://kiff.dev", "https://10.0.0.1/", "http://planque-test.example.net"]) {
      const r = run({ ...good, PLANQUE_URL: url });
      expect(r.code, url).not.toBe(0);
      expect(r.err, url).toMatch(/PLANQUE_URL (is production's|is an address by number|must be an https address)/);
      expect(r.aws, url).toBe("");
    }
  });

  it("refuses production's address as its own", () => {
    for (const url of ["https://cloud.tafs.kiff.dev", "https://Cloud.Tafs.Kiff.Dev/"]) {
      const r = run({ ...good, TAFS_PUBLIC_URL: url });
      expect(r.err, url).toContain("TAFS_PUBLIC_URL is production's");
      expect(r.aws, url).toBe("");
    }
  });

  it("with good settings, goes on to the account check (the first AWS call)", () => {
    const r = run({ ...good, TAFS_PUBLIC_URL: "https://abc.lambda-url.eu-west-1.on.aws" });
    expect(r.aws.split("\n")[0]).toContain("sts get-caller-identity");
  });

  it("names everything with -test, reads kiff/agents' test stack, and makes no GitHub or Android role", () => {
    for (const name of ["FN=tafs-cloud$S", "LAMBDA_ROLE=tafs-cloud$S-lambda", "TABLE=tafs-cloud$S-names", "SFN=tafs-cloud$S-stream", '"tafs-cloud$S-deletions"']) {
      expect(script).toContain(name);
    }
    expect(script).toContain("function:agents$S\n");
    expect(script).toContain('--function-name "agents$S" --query FunctionUrl');
    expect(script).toContain('--function-name "agents$S-kiffalerts" --query FunctionUrl');
    expect(script).toContain('$AGENTS_SECRETS:agents$S/*\\", \\"$AGENTS_SECRETS:agents$S-accounts/*');
    expect(script).toContain('STACK_ENV=",AGENTS_SECRETS_PREFIX=agents$S/,KIFF_ACCOUNTS_PREFIX=agents$S-accounts/,PLANQUE_URL=$PLANQUE_URL"');
    const roles = script.slice(script.indexOf('if [ "$STACK" != test ]; then'), script.indexOf("# The tick:"));
    expect(roles).toContain("DEPLOY_ROLE");
    expect(roles).toContain("RELEASE_ROLE=tafs-android-release");
    // Production is as before: its own address, and no test settings.
    expect(script).toMatch(/else\n  TAFS_PUBLIC_URL=https:\/\/cloud\.tafs\.kiff\.dev\nfi/);
  });
});
