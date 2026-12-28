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
    expect(r.err).toContain("its-boundary, doesn't let it read: door-GhIjKl");
    expect(r.err).not.toMatch(/one-AbCdEf|123456789012/);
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
