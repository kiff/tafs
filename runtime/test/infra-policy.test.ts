import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Infra workflow's role and each role's boundary (infra/github-infra-policy.sh), read as IAM will: each document
// as infra/github-infra.sh writes it, from the shell functions themselves.
const POLICIES = new URL("../../infra/github-infra-policy.sh", import.meta.url).pathname;
const doc = (fn: string, ...args: string[]) =>
  JSON.parse(execFileSync("bash", ["-c", `. "$0"; ${fn} "$@"`, POLICIES, ...args], { encoding: "utf8" })) as { Statement: Statement[] };
type Statement = { Sid?: string; Effect: "Allow" | "Deny"; Action: string | string[]; Resource: string | string[]; Condition?: Record<string, Record<string, string>> };
const list = (v: string | string[]) => (Array.isArray(v) ? v : [v]);
const R = "eu-west-1", A = "123456789012";
const READS = JSON.stringify([`arn:aws:secretsmanager:${R}:${A}:secret:tafs/one-AbCdEf`, `arn:aws:secretsmanager:${R}:${A}:secret:doors-GhIjKl`]);
const KEY = `arn:aws:secretsmanager:${R}:${A}:secret:android-upload-MnOpQr`;
const allows = (d: { Statement: Statement[] }, action: string) => d.Statement.filter((s) => s.Effect === "Allow" && list(s.Action).includes(action));
const denies = (d: { Statement: Statement[] }, action: string, resource = "*") =>
  d.Statement.some((s) => s.Effect === "Deny" && (list(s.Action).includes(action) || list(s.Action).includes("iam:*")) && list(s.Resource).some((r) => r === "*" || r === resource));

describe("the Infra workflow's role", () => {
  const infra = doc("infra_role_policy", R, A, JSON.stringify([...JSON.parse(READS), KEY]));
  const role = (n: string) => `arn:aws:iam::${A}:role/${n}`;
  const boundary = (n: string) => `arn:aws:iam::${A}:policy/${n}`;

  it("tags only the three roles it makes, and the boundary still bounds every role it makes or writes", () => {
    const tag = allows(infra, "iam:TagRole");
    expect(tag).toHaveLength(1);
    expect(list(tag[0]!.Resource).sort()).toEqual([role("tafs-android-release"), role("tafs-cloud-lambda"), role("tafs-github-deploy")]);
    for (const s of allows(infra, "iam:CreateRole")) expect(s.Condition?.StringEquals?.["iam:PermissionsBoundary"], s.Sid).toBeDefined();
  });

  it("writes each role only under that role's own boundary, never another's", () => {
    for (const [r, b] of [["tafs-cloud-lambda", "tafs-lambda-boundary"], ["tafs-github-deploy", "tafs-deploy-boundary"], ["tafs-android-release", "tafs-release-boundary"]]) {
      const writes = allows(infra, "iam:PutRolePolicy").filter((s) => list(s.Resource).includes(role(r!)));
      expect(writes, r).toHaveLength(1);
      expect(writes[0]!.Condition, r).toEqual({ StringEquals: { "iam:PermissionsBoundary": boundary(b!) } });
      expect(list(writes[0]!.Resource), r).toEqual([role(r!)]);
    }
  });

  it("attaches one managed policy, AWS's basic execution role, to the function's role alone", () => {
    const attach = allows(infra, "iam:AttachRolePolicy");
    expect(attach).toHaveLength(1);
    expect(list(attach[0]!.Resource)).toEqual([role("tafs-cloud-lambda")]);
    expect(attach[0]!.Condition).toEqual({ ArnEquals: { "iam:PolicyARN": "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" } });
    expect(denies(infra, "iam:DetachRolePolicy")).toBe(true);
  });

  it("passes only the function's role, and only to Lambda", () => {
    const pass = allows(infra, "iam:PassRole");
    expect(pass).toHaveLength(1);
    expect(list(pass[0]!.Resource)).toEqual([role("tafs-cloud-lambda")]);
    expect(pass[0]!.Condition).toEqual({ StringEquals: { "iam:PassedToService": "lambda.amazonaws.com" } });
  });

  it("can never change its own role, a trust, a boundary or GitHub's OIDC provider", () => {
    expect(denies(infra, "iam:PutRolePolicy", role("tafs-github-infra"))).toBe(true);
    for (const a of ["iam:UpdateAssumeRolePolicy", "iam:PutRolePermissionsBoundary", "iam:DeleteRolePermissionsBoundary", "iam:CreatePolicyVersion",
      "iam:SetDefaultPolicyVersion", "iam:DeletePolicy", "iam:CreatePolicy", "iam:CreateOpenIDConnectProvider", "iam:DeleteOpenIDConnectProvider"]) {
      expect(denies(infra, a), a).toBe(true);
    }
    // It reads the provider, and reads no secret's value.
    expect(allows(infra, "iam:GetOpenIDConnectProvider")).toHaveLength(1);
    expect(allows(infra, "secretsmanager:GetSecretValue")).toEqual([]);
  });

  it("opens no new way into the functions, and runs no code on them but the Runtime workflow's", () => {
    // A permission or a URL is added only in a person's run (infra/aws.sh adds one only when missing).
    for (const a of ["lambda:AddPermission", "lambda:CreateFunctionUrlConfig", "lambda:UpdateFunctionUrlConfig"]) {
      expect(allows(infra, a), a).toEqual([]);
      expect(denies(infra, a), a).toBe(true);
    }
    // No layer on a function made or changed: code that never went through the Runtime workflow.
    const layers = infra.Statement.find((s) => s.Sid === "NoLayers")!;
    expect(layers.Effect).toBe("Deny");
    expect(list(layers.Action).sort()).toEqual(["lambda:CreateFunction", "lambda:UpdateFunctionConfiguration"]);
    expect(layers.Condition).toEqual({ "ForAnyValue:StringLike": { "lambda:Layer": "*" } });
  });

  it("touches only tafs's own names", () => {
    for (const s of infra.Statement.filter((x) => x.Effect === "Allow")) {
      for (const r of list(s.Resource)) {
        expect(r, s.Sid).not.toBe("*");
        expect(r, s.Sid).toMatch(/tafs|agents(-kiffalerts)?$|oidc-provider|doors-|android-upload/);
      }
    }
  });
});

describe("each role's boundary", () => {
  it("lets the function's role read exactly the secrets its live policy reads, and reach agents only as it does today", () => {
    const b = doc("tafs_lambda_boundary", R, A, READS);
    expect(allows(b, "secretsmanager:GetSecretValue").flatMap((s) => list(s.Resource))).toEqual(JSON.parse(READS));
    const url = allows(b, "lambda:InvokeFunctionUrl");
    expect(url.map((s) => s.Condition)).toEqual([{ StringEquals: { "lambda:FunctionUrlAuthType": "AWS_IAM" } }]);
    const invoke = allows(b, "lambda:InvokeFunction");
    expect(invoke.map((s) => [list(s.Resource), s.Condition ?? null])).toEqual([
      [[`arn:aws:lambda:${R}:${A}:function:agents`], { Bool: { "lambda:InvokedViaFunctionUrl": "true" } }],
      [[`arn:aws:lambda:${R}:${A}:function:tafs-cloud`], null],
    ]);
  });

  it("lets the function's role assume the phone door's claim role alone, its only sts action", () => {
    const b = doc("tafs_lambda_boundary", R, A, READS);
    const sts = b.Statement.filter((s) => s.Effect === "Allow" && list(s.Action).some((a) => a.startsWith("sts:") || a === "*"));
    expect(sts.map((s) => [list(s.Action), list(s.Resource)])).toEqual([[["sts:AssumeRole"], [`arn:aws:iam::${A}:role/kiff-phone-claim`]]]);
  });

  it("gives the deploy role no secret and the release role nothing but the upload key", () => {
    const deploy = doc("tafs_deploy_boundary", R, A);
    expect(deploy.Statement.flatMap((s) => list(s.Action)).some((a) => a.startsWith("secretsmanager:") || a.startsWith("iam:"))).toBe(false);
    const release = doc("tafs_release_boundary", R, A, KEY);
    expect(release.Statement).toEqual([{ Sid: "TheUploadKey", Effect: "Allow", Action: "secretsmanager:GetSecretValue", Resource: KEY }]);
  });
});

describe("the function's own policy (infra/aws.sh, tafs-cloud-access)", () => {
  it("assumes the phone door's claim role alone: one sts statement, one action, one role", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    const start = script.indexOf('\nLAMBDA_POLICY="{\n');
    expect(start).toBeGreaterThan(0);
    expect(script).toContain('--role-name "$LAMBDA_ROLE" --policy-name tafs-cloud-access --policy-document "$LAMBDA_POLICY"\n');
    const body = script.slice(start, script.indexOf('\n}"', start));
    const sts = body.split("\n").filter((l) => /sts:|\\"\*\\"/.test(l) && !l.includes("Principal"));
    expect(sts).toEqual(['    {\\"Effect\\": \\"Allow\\", \\"Action\\": \\"sts:AssumeRole\\", \\"Resource\\": \\"arn:aws:iam::$ACCOUNT:role/kiff-phone-claim\\"}']);
  });
});

describe("the Infra workflow", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/infra.yml", import.meta.url), "utf8");
  const setup = readFileSync(new URL("../../infra/github-infra.sh", import.meta.url), "utf8");
  it("runs by hand on main in the infra environment, with the code tafs-cloud runs now", () => {
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(workflow).toContain("environment: infra");
    expect(workflow).toContain("role-to-assume: ${{ secrets.AWS_INFRA_ROLE }}");
    expect(workflow).toContain("infra/aws.sh live.zip");
    expect(workflow).not.toMatch(/npm (ci|run)/);
  });
  it("reads production's function by its own name out of infra/aws.sh, as a shell reads it", () => {
    const line = workflow.split("\n").map((l) => l.trim()).find((l) => l.startsWith("fn=$("));
    const said = execFileSync("bash", ["-euo", "pipefail", "-c", `${line}\nprintf %s "$fn"`], { cwd: new URL("../..", import.meta.url), encoding: "utf8" });
    expect(said).toBe("tafs-cloud");
  });
  it("adds a function's permission only when it's missing, so a missing one is a person's run", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    const adds = script.split("\n").filter((l) => l.includes("aws lambda add-permission"));
    expect(adds.length).toBe(5);
    for (const l of adds) expect(l, l).toMatch(/^has_permission "\$S?FN" [a-z-]+ \|\| aws lambda add-permission/);
    expect(script).not.toMatch(/add-permission[^\n]*\n[^\n]*\|\| true/);
  });
  // Infra changes production's AWS only, so it waits on production's deploy; the test stack is in another account.
  it("never runs beside a Runtime deploy: it waits in the production deploy job's own group, in order", () => {
    const runtime = readFileSync(new URL("../../.github/workflows/runtime.yml", import.meta.url), "utf8");
    const deployGroup = /\n {2}deploy-production:\n[\s\S]*?concurrency:\n\s+group: (\S+)/.exec(runtime)![1]!;
    const infraJob = /\n {2}infra:\n[\s\S]*?concurrency:\n\s+group: (\S+)\n\s+cancel-in-progress: (\S+)\n\s+queue: (\S+)/.exec(workflow)!;
    expect(infraJob[1]).toBe(deployGroup);
    expect(infraJob[2]).toBe("false");
    expect(infraJob[3]).toBe("max");
  });
  it("trusts that environment alone, from GitHub's audience", () => {
    expect(setup).toContain('"token.actions.githubusercontent.com:aud":"sts.amazonaws.com","token.actions.githubusercontent.com:sub":"$SUB:environment:infra"');
    expect(setup).not.toMatch(/StringLike/);
  });
});
