import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// infra/github-infra.sh, run whole, with an `aws` that keeps what it's asked and answers from the case's own account.
const SCRIPT = new URL("../../infra/github-infra.sh", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "github-infra-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, "gh"), "#!/bin/sh\necho repo:one@1/two@2\n");
writeFileSync(join(dir, "aws"), `#!${process.execPath}
const fs = require("node:fs"), a = process.argv.slice(2), w = JSON.parse(process.env.WORLD);
const of = (n) => a.lastIndexOf(n) < 0 ? undefined : a[a.lastIndexOf(n) + 1];
const at = a.findIndex((x) => ["sts", "iam", "secretsmanager"].includes(x)), verb = a[at + 1];
fs.appendFileSync(process.env.CALLS, JSON.stringify({ verb, name: (of("--policy-arn") ?? of("--role-name") ?? "").split("/").pop(), doc: of("--policy-document") }) + "\\n");
const say = (x) => process.stdout.write((typeof x === "string" ? x : JSON.stringify(x)) + "\\n"), none = () => process.exit(254);
const boundary = (of("--policy-arn") ?? "").split("/").pop();
({
  "get-caller-identity": () => say("123456789012"),
  "list-role-policies": () => w.unread === of("--role-name") ? none() : say("one"),
  "list-attached-role-policies": () => say(""),
  "get-role-policy": () => say(w.policies[of("--role-name")] ?? w.policies.function),
  "get-policy": () => w.boundaries[boundary] ? say("v2") : none(),
  "get-policy-version": () => say(w.boundaries[boundary]),
  "list-policy-versions": () => say("2"),
  "get-role": () => say("None"),
  "describe-secret": () => w.secrets[of("--region") + " " + of("--secret-id")] ? say(w.secrets[of("--region") + " " + of("--secret-id")]) : none(),
}[verb] ?? (() => undefined))();
`);
for (const f of ["gh", "aws"]) chmodSync(join(dir, f), 0o755);

const secret = (n: string, region = "eu-west-1") => `arn:aws:secretsmanager:${region}:123456789012:secret:${n}`;
const allow = (Action: string | string[], Resource: string | string[] = "*", Sid?: string) => ({ ...(Sid ? { Sid } : {}), Effect: "Allow", Action, Resource });
const doc = (...Statement: unknown[]) => ({ Version: "2012-10-17", Statement });
const READ = "secretsmanager:GetSecretValue";

let runs = 0;
function run(names: string[] = [], over: { deploy?: string[]; boundary?: string[]; unread?: string } = {}) {
  const calls = join(dir, `calls-${++runs}`);
  const WORLD = JSON.stringify({
    unread: over.unread,
    policies: {
      function: doc(allow(READ, [secret("one-AbCdEf")])),
      "tafs-github-deploy": doc(allow(over.deploy ?? ["lambda:UpdateFunctionCode"])),
      "tafs-android-release": doc(allow(READ, secret("upload-UvWxYz"))),
    },
    boundaries: over.boundary ? { "tafs-lambda-boundary": doc(allow(READ, over.boundary.map((n) => secret(n)), "TheSecretsItReadsToday")) } : {},
    secrets: { "eu-west-1 door": secret("door-GhIjKl"), [`us-east-1 ${secret("far-MnOpQr", "us-east-1")}`]: secret("far-MnOpQr", "us-east-1") },
  }, 60_000);
  const r = spawnSync("bash", [SCRIPT, ...names], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, WORLD, CALLS: calls } });
  const asked = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { verb: string; name: string; doc?: string }) : [];
  const written = asked.filter((c) => !/^(get|list|describe)-/.test(c.verb));
  const statement = (verb: string, sid: string) => written.filter((c) => c.verb === verb && c.doc).flatMap((c) => (JSON.parse(c.doc!) as { Statement: Array<{ Sid?: string; Resource: string[] }> }).Statement)
    .find((s) => s.Sid === sid)?.Resource;
  return { ok: r.status === 0, err: r.stderr, written, statement };
}

describe("infra/github-infra.sh", () => {
  it("puts a secret named to it in the function's boundary and in what the Infra role may look up, in one run", () => {
    const r = run(["door", secret("far-MnOpQr", "us-east-1")], { boundary: ["one-AbCdEf"] });
    expect(r.err).toContain("the function's boundary gains door-GhIjKl");
    expect(r.err).not.toMatch(/loses|123456789012/);
    expect(r.ok).toBe(true);
    const reads = [secret("one-AbCdEf"), secret("door-GhIjKl"), secret("far-MnOpQr", "us-east-1")].sort();
    expect([...r.statement("create-policy-version", "TheSecretsItReadsToday")!].sort()).toEqual(reads);
    expect([...r.statement("put-role-policy", "DescribeTheSecretsItGrants")!].sort()).toEqual([...reads, secret("upload-UvWxYz")].sort());
  }, 60_000);

  it("writes nothing for a name that isn't a secret's, and says which", () => {
    const r = run(["door", "dor"], { boundary: ["one-AbCdEf"] });
    expect(r.ok).toBe(false);
    expect(r.err).toContain("no secret dor in eu-west-1: nothing was changed");
    expect(r.written).toEqual([]);
  }, 60_000);

  it("says which secret the boundary loses, one the function's policy doesn't read and nobody named", () => {
    expect(run([], { boundary: ["one-AbCdEf", "door-GhIjKl"] }).err).toContain("the function's boundary loses door-GhIjKl (name it to keep it)");
    expect(run(["door"], { boundary: ["one-AbCdEf", "door-GhIjKl"] }).err).not.toMatch(/gains|loses/);
  }, 60_000);

  it("writes nothing where a role uses what its boundary wouldn't allow, or where a role can't be read", () => {
    const used = run([], { deploy: ["lambda:UpdateFunctionCode", "lambda:InvokeFunction"], boundary: ["one-AbCdEf"] });
    expect(used.ok).toBe(false);
    expect(used.err).toContain("role tafs-github-deploy uses actions tafs-deploy-boundary wouldn't allow, so nothing was changed: lambda:InvokeFunction");
    expect(used.written).toEqual([]);
    const unread = run([], { unread: "tafs-android-release" });
    expect(unread.ok).toBe(false);
    expect(unread.written).toEqual([]);
  }, 60_000);
});
