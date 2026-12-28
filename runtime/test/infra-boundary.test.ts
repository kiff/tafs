import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// infra/aws.sh's within_boundary, run as the script runs it, with an `aws` that answers a role's boundary.
const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
const dir = mkdtempSync(join(tmpdir(), "boundary-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, "aws"), `#!/bin/sh
case "$*" in
  *get-role\\ *) echo "$BOUNDARY" ;;
  *get-policy\\ *) echo v3 ;;
  *get-policy-version\\ *--version-id\\ v3*) [ -n "$DOC" ] && echo "$DOC" || exit 1 ;;
  *) exit 1 ;;
esac
`);
chmodSync(join(dir, "aws"), 0o755);

const secret = (n: string) => `arn:aws:secretsmanager:eu-west-1:123456789012:secret:${n}`;
const policy = (...reads: (string | string[])[]) => JSON.stringify({ Version: "2012-10-17", Statement: [
  { Effect: "Allow", Action: "sts:AssumeRole", Resource: "arn:aws:iam::123456789012:role/one" },
  { Effect: "Allow", Action: ["secretsmanager:PutSecretValue"], Resource: secret("written-only") },
  ...reads.map((Resource) => ({ Effect: "Allow", Action: "secretsmanager:GetSecretValue", Resource })),
] });
const within = (granted: string, doc: string, boundary = "arn:aws:iam::123456789012:policy/its-boundary") => {
  const fn = script.match(/\nwithin_boundary\(\) \{\n[\s\S]*?\n\}\n/)![0];
  const r = spawnSync("bash", ["-c", `set -euo pipefail\n${fn}\nwithin_boundary the-role "$POLICY"\necho went on`], {
    encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, BOUNDARY: boundary, DOC: doc, POLICY: granted } });
  return { on: r.stdout.trim() === "went on", err: r.stderr };
};

describe("infra/aws.sh within_boundary", () => {
  it("stops at a secret the role's boundary doesn't have, and names it without its account", () => {
    const r = within(policy([secret("one-AbCdEf")], secret("door-GhIjKl")), policy([secret("one-AbCdEf")]));
    expect(r.on).toBe(false);
    expect(r.err).toContain("its-boundary, doesn't have: secretsmanager:GetSecretValue secret:door-GhIjKl. A person");
    expect(r.err).not.toMatch(/one-AbCdEf|123456789012/);
  });

  it("stops at anything else that it doesn't have: a table, or one more act on a table that it has", () => {
    const table = (n: string) => `arn:aws:dynamodb:eu-west-1:123456789012:table/${n}`;
    const doc = (Action: string | string[], Resource: string) => JSON.stringify({ Statement: [{ Effect: "Allow", Action, Resource }] });
    const r = within(doc("dynamodb:PutItem", table("records")), doc(["dynamodb:GetItem", "dynamodb:PutItem"], table("names")));
    expect(r.on).toBe(false);
    expect(r.err).toContain("its-boundary, doesn't have: dynamodb:PutItem table/records. A person");
    expect(within(doc(["dynamodb:PutItem", "dynamodb:Scan"], table("records")), doc("dynamodb:PutItem", table("records"))).err).toContain("doesn't have: dynamodb:Scan table/records.");
    // One that the boundary has by a star, and one that only begins alike.
    expect(within(doc("dynamodb:PutItem", table("records/one")), doc("dynamodb:PutItem", table("records/*"))).on).toBe(true);
    expect(within(doc("dynamodb:PutItem", table("records")), doc("dynamodb:PutItem", table("rec"))).on).toBe(false);
  });

  it("goes on with all that the script grants tafs cloud, on the boundary that infra/github-infra.sh writes", () => {
    const policy = script.match(/\nLAMBDA_POLICY="\{\n[\s\S]*?\n\}"\n/)![0], put = script.match(/\n  ACCESS_RECORDS_PUT=",\n[\s\S]*?\}"\n/)![0];
    const at = "arn:aws:dynamodb:eu-west-1:123456789012:table";
    const print = (body: string) => spawnSync("bash", [], { encoding: "utf8", input: `set -euo pipefail\n${body}\n` });
    const granted = print(`S= REGION=eu-west-1 ACCOUNT=123456789012 FN=tafs-cloud APNS_READ= DOORS_READ= FCM_READ= TAFS_SECRET_READ= SEALED_CLAIM_READ= FRONT_DOOR_READ=
      TABLE_ARN=${at}/tafs-cloud-names ACCESS_RECORDS_ARN=${at}/tafs-access-records AGENTS_FN_ARN=arn:aws:lambda:eu-west-1:123456789012:function:agents
      AGENTS_SECRETS=arn:aws:secretsmanager:eu-west-1:123456789012:secret${put}${policy}printf %s "$LAMBDA_POLICY"`);
    expect(granted.stderr).toBe("");
    expect(granted.stdout).toContain(`${at}/tafs-access-records`);
    const boundary = print(`${readFileSync(new URL("../../infra/github-infra-policy.sh", import.meta.url), "utf8")}\ntafs_lambda_boundary eu-west-1 123456789012 '[]'`);
    expect(within(granted.stdout, boundary.stdout)).toEqual({ on: true, err: "" });
  });

  it("goes on where the boundary has each of them, and where the role has no boundary", () => {
    expect(within(policy(secret("one-AbCdEf")), policy([secret("two-GhIjKl"), secret("one-AbCdEf")]))).toEqual({ on: true, err: "" });
    expect(within(policy(secret("one-AbCdEf")), "", "None").on).toBe(true);
  });

  it("stops where the boundary can't be read", () => {
    expect(within(policy(secret("one-AbCdEf")), "").on).toBe(false);
  });

  it("is asked before the function's role or a setting changes", () => {
    const asked = script.indexOf('\nwithin_boundary "$LAMBDA_ROLE" "$LAMBDA_POLICY"\n');
    expect(asked).toBeGreaterThan(0);
    for (const change of ['iam put-role-policy --role-name "$LAMBDA_ROLE"', "lambda update-function-configuration", "lambda update-function-code"]) {
      expect(script.indexOf(change), change).toBeGreaterThan(asked);
    }
  });
});
