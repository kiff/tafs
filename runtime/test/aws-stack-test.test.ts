import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
// Answers the account check with FAKE_ACCOUNT (when set); every other call fails, so a run stops at its first change.
writeFileSync(join(dir, "aws"), `#!/bin/sh\necho "$@" >> "${calls}"\ncase "$*" in *get-caller-identity*) [ -n "$FAKE_ACCOUNT" ] && { echo "$FAKE_ACCOUNT"; exit 0; } ;; esac\nexit 1\n`);
chmodSync(join(dir, "aws"), 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// A copy of the script whose pinned production hash is a stand-in account's, so its refusal is run for real.
const standIn = "999999999999";
const pinnedCopy = join(dir, "aws-pinned.sh");
writeFileSync(pinnedCopy, script.replace(/PRODUCTION_ACCOUNT_SHA256=[0-9a-f]{64}/, `PRODUCTION_ACCOUNT_SHA256=${createHash("sha256").update(standIn).digest("hex")}`));

function run(env: Record<string, string>, path = scriptPath): { code: number | null; err: string; aws: string } {
  rmSync(calls, { force: true });
  const r = spawnSync("bash", [path, "lambda.zip"], { env: { PATH: `${dir}:/usr/bin:/bin`, ...env }, encoding: "utf8" });
  let aws = "";
  try { aws = readFileSync(calls, "utf8"); } catch { /* never called */ }
  return { code: r.status, err: r.stderr, aws };
}
const good = { TAFS_STACK: "test", TAFS_EXPECT_ACCOUNT: "111111111111", PLANQUE_URL: "https://planque-test.example.net",
  KIFF_API_URL: "https://api.kiff-test.example.net", KIFF_GATEWAY_URL: "https://mcp.kiff-test.example.net" };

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
      expect(r.err, url).toMatch(/PLANQUE_URL (is production.s|is an address by number|has no plain host name|must start with https:\/\/)/);
      expect(r.aws, url).toBe("");
    }
  });

  it("needs its own KIFF, the API and the gateway, and refuses production's however it's written", () => {
    for (const v of ["KIFF_API_URL", "KIFF_GATEWAY_URL"] as const) {
      const { [v]: _left, ...without } = good;
      expect(run(without).err, v).toContain(`set ${v}`);
      for (const url of ["https://api.kiff.dev", "https://MCP.KIFF.DEV.", "https://x@mcp.kiff.dev:443/mcp", "https://kiff.dev", "https://10.0.0.1/", "http://api.kiff-test.example.net"]) {
        const r = run({ ...good, [v]: url });
        expect(r.aws, `${v} ${url}`).toBe("");
        expect(r.err, `${v} ${url}`).toMatch(new RegExp(`${v} (is production.s|is an address by number|has no plain host name|must start with https://)`));
      }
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

  it("refuses production's account, by its hash, right after the account check and before any change", () => {
    const r = run({ ...good, TAFS_EXPECT_ACCOUNT: standIn, FAKE_ACCOUNT: standIn }, pinnedCopy);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("these credentials are production's account");
    expect(r.aws.trim().split("\n")).toEqual([expect.stringContaining("sts get-caller-identity")]);
    // Another account goes past it.
    expect(run({ ...good, TAFS_EXPECT_ACCOUNT: "111111111111", FAKE_ACCOUNT: "111111111111" }, pinnedCopy).aws.trim().split("\n").length).toBeGreaterThan(1);
    // The pin is kiff/agents' own (infra/stack.sh): the two share production's account.
    expect(script).toContain("PRODUCTION_ACCOUNT_SHA256=4a239c5ff57402fba6420ffd0141271a353fceae91dab1f0234dad291580193e");
  });

  it("refuses a production run in any other account", () => {
    const r = run({ APNS_KEY_ID: "K", APNS_TEAM_ID: "T", FAKE_ACCOUNT: "111111111111" }, pinnedCopy);
    expect(r.err).toContain("production's run (no TAFS_STACK) in another account");
    expect(r.aws.trim().split("\n")).toEqual([expect.stringContaining("sts get-caller-identity")]);
  });

  it("holds every other address, domain and secret ARN it's given to the same, before any AWS call", () => {
    const rows: Array<[Record<string, string>, RegExp]> = [
      [{ DOORS_PUBLIC_URL: "https://doors.kiff.dev" }, /DOORS_PUBLIC_URL is production's/],
      [{ TAFS_VOICE_RELAY_URL: "wss://relay.KIFF.dev/x" }, /TAFS_VOICE_RELAY_URL is production's/],
      [{ TAFS_VOICE_RELAY_URL: "https://relay-test.example.net" }, /TAFS_VOICE_RELAY_URL must start with wss:\/\//],
      [{ TAFS_VOICE_RELAY_KEYS_URL: "https://10.1.2.3/keys" }, /TAFS_VOICE_RELAY_KEYS_URL is an address by number/],
      [{ TAFS_WELCOME_VIDEO_URL: "https://kiff.dev/tafs/video" }, /TAFS_WELCOME_VIDEO_URL is production's/],
      [{ AGENTS_HANDS_URL: "https://agents.kiff.dev/hands" }, /AGENTS_HANDS_URL is production's/],
      [{ DOORS_EMAIL_DOMAIN: "mail.kiff.dev." }, /DOORS_EMAIL_DOMAIN is production's/],
      [{ DOORS_OWN_MAIL_DOMAINS: "test.example.net;kiff.dev" }, /DOORS_OWN_MAIL_DOMAINS is production's/],
      [{ PLANQUE_URL: "https://plаnque-test.example.net" }, /PLANQUE_URL has no plain host name/],
      [{ TAFS_SECRET_ID: "arn:aws:secretsmanager:eu-west-1:222222222222:secret:tafs-x" }, /TAFS_SECRET_ID names a secret in another account/],
      [{ SEALED_CLAIM_SECRET_ID: "arn:aws:secretsmanager:eu-west-1:222222222222:secret:claim" }, /SEALED_CLAIM_SECRET_ID names a secret in another account/],
    ];
    for (const [extra, want] of rows) {
      const r = run({ ...good, ...extra });
      expect(r.err, JSON.stringify(extra)).toMatch(want);
      expect(r.aws, JSON.stringify(extra)).toBe("");
    }
    // A secret in the expected account, and test addresses and domains, pass.
    const ok = run({ ...good, TAFS_SECRET_ID: "arn:aws:secretsmanager:eu-west-1:111111111111:secret:tafs-test", DOORS_EMAIL_DOMAIN: "doors-test.example.net", TAFS_VOICE_RELAY_URL: "wss://relay-test.example.net" });
    expect(ok.aws.split("\n")[0]).toContain("sts get-caller-identity");
    // What a test function keeps is checked again before the role's policy and the function.
    expect(script).toMatch(/if \[ "\$STACK" = test \]; then test_values_ok \|\| exit 1; fi\n# tafs cloud may read its one secret/);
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
