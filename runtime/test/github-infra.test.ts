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
  "get-policy": () => w.boundaries[boundary] ? say("v2") : w.unreadBoundary === boundary
    ? (process.stderr.write("An error occurred (AccessDenied) when calling the GetPolicy operation\\n"), process.exit(254))
    : (process.stderr.write("An error occurred (NoSuchEntity) when calling the GetPolicy operation\\n"), process.exit(254)),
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
function run(names: string[] = [], over: { deploy?: string[]; boundary?: string[]; deployBoundary?: unknown[]; unread?: string; unreadBoundary?: string; env?: Record<string, string> } = {}) {
  const calls = join(dir, `calls-${++runs}`);
  const WORLD = JSON.stringify({
    unread: over.unread,
    unreadBoundary: over.unreadBoundary,
    policies: {
      function: doc(allow(READ, [secret("one-AbCdEf")])),
      "tafs-github-deploy": doc(allow(over.deploy ?? ["lambda:UpdateFunctionCode"])),
      "tafs-android-release": doc(allow(READ, secret("upload-UvWxYz"))),
    },
    boundaries: {
      ...(over.boundary ? { "tafs-lambda-boundary": doc(allow(READ, over.boundary.map((n) => secret(n)), "TheSecretsItReadsToday")) } : {}),
      ...(over.deployBoundary ? { "tafs-deploy-boundary": doc(...over.deployBoundary) } : {}),
    },
    secrets: { "eu-west-1 door": secret("door-GhIjKl"), "eu-west-1 sealed": secret("sealed-StUvWx"), [`us-east-1 ${secret("far-MnOpQr", "us-east-1")}`]: secret("far-MnOpQr", "us-east-1") },
  }, 60_000);
  const r = spawnSync("bash", [SCRIPT, ...names], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, WORLD, CALLS: calls, ...over.env } });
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

  it("takes no secret away from the function's boundary that nobody named: kept when named, let go only by DROP", () => {
    const unnamed = run([], { boundary: ["one-AbCdEf", "door-GhIjKl"] });
    expect(unnamed.ok).toBe(false);
    expect(unnamed.err).toContain("tafs-lambda-boundary would take away what it holds today, so nothing was changed: door-GhIjKl");
    expect(unnamed.written).toEqual([]);
    expect(run(["door"], { boundary: ["one-AbCdEf", "door-GhIjKl"] }).err).not.toMatch(/gains|loses|take away/);
    const dropped = run([], { boundary: ["one-AbCdEf", "door-GhIjKl"], env: { DROP: "door-GhIjKl" } });
    expect(dropped.ok).toBe(true);
    expect(dropped.err).toContain("the function's boundary loses door-GhIjKl (DROP lets it go)");
    expect(dropped.statement("create-policy-version", "TheSecretsItReadsToday")).toEqual([secret("one-AbCdEf")]);
  }, 60_000);

  it("keeps the sealed claim's key that SEALED_CLAIM_SECRET_ID names, as infra/aws.sh grants it by that setting", () => {
    const kept = run([], { boundary: ["one-AbCdEf", "sealed-StUvWx"], env: { SEALED_CLAIM_SECRET_ID: "sealed" } });
    expect(kept.ok).toBe(true);
    expect(kept.err).not.toMatch(/gains|loses|take away/);
    expect(run([], { boundary: ["one-AbCdEf", "sealed-StUvWx"] }).ok).toBe(false);
  }, 60_000);

  it("takes no statement away from a live boundary unless DROP names its Sid, and writes nothing until then", () => {
    // What the deploy role's boundary holds today, as the script writes it, and one statement more that it doesn't.
    const policy = new URL("../../infra/github-infra-policy.sh", import.meta.url).pathname;
    const written = spawnSync("bash", ["-c", `. "${policy}"; tafs_deploy_boundary eu-west-1 123456789012`], { encoding: "utf8" }).stdout;
    const [deploys] = (JSON.parse(written) as { Statement: unknown[] }).Statement;
    const upgrade = allow("lambda:InvokeFunction", "*", "AnOldGrant");
    const held = run([], { boundary: ["one-AbCdEf"], deployBoundary: [deploys, upgrade] });
    expect(held.ok).toBe(false);
    expect(held.err).toContain("tafs-deploy-boundary would take away what it holds today, so nothing was changed: AnOldGrant");
    expect(held.written).toEqual([]);
    const let_go = run([], { boundary: ["one-AbCdEf"], deployBoundary: [deploys, upgrade], env: { DROP: "AnOldGrant" } });
    expect(let_go.ok).toBe(true);
    expect(let_go.written.some((c) => c.verb === "create-policy-version" && c.name === "tafs-deploy-boundary")).toBe(true);
    expect(run([], { boundary: ["one-AbCdEf"], deployBoundary: [deploys] }).ok).toBe(true);  // what it holds already: nothing taken away
  }, 60_000);

  it("writes nothing where a live boundary can't be read, and takes one that doesn't exist yet as holding nothing", () => {
    const unread = run([], { boundary: ["one-AbCdEf"], unreadBoundary: "tafs-deploy-boundary" });
    expect(unread.ok).toBe(false);
    expect(unread.err).toContain("couldn't read the boundary tafs-deploy-boundary, so nothing was changed");
    expect(unread.written).toEqual([]);
    expect(run([], { boundary: ["one-AbCdEf"] }).ok).toBe(true);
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
