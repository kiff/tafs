import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Who may take each GitHub role infra/aws.sh makes, held against the job that takes it. The deploy role was once set by
// hand to the production environment while the script still said the main branch: its next run put the branch back, so any
// job on main could deploy with nobody's approval, and the deploy job itself was refused.
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const script = read("infra/aws.sh");

const trust = (name: string) => {
  const doc = new RegExp(`^${name}="(\\{[\\s\\S]*?^\\})"$`, "m").exec(script)?.[1];
  if (!doc) throw new Error(`infra/aws.sh has no ${name}`);
  return JSON.parse(doc.replaceAll('\\"', '"')) as { Statement: Array<{ Action: string; Condition: Record<string, Record<string, unknown>> }> };
};
/** The environment of the workflow's job that takes the role by this secret. */
const environments = (workflow: string, role: string) => read(workflow).split(/^(?=  [a-z][\w-]*:$)/m)
  .filter((job) => job.includes(role)).map((job) => /^ {4}environment: ([\w-]+)$/m.exec(job)?.[1]);

describe("the GitHub roles infra/aws.sh makes", () => {
  it("trusts the deploy role from the deploy job's own environment, and from nothing else", () => {
    expect(environments(".github/workflows/runtime.yml", "secrets.AWS_DEPLOY_ROLE")).toEqual(["production"]);
    expect(trust("TRUST").Statement.map((s) => [s.Action, s.Condition])).toEqual([["sts:AssumeRoleWithWebIdentity", { StringEquals: {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": "$REPO_SUB:environment:production",
    } }]]);
  });

  it("trusts no role from a branch", () => {
    for (const name of ["TRUST", "RELEASE_TRUST"]) expect(JSON.stringify(trust(name))).toMatch(/:environment:[a-z-]+"/);
    expect(script).not.toMatch(/REPO_SUB:ref:/);
  });

  it("lets the deploy role update the two functions' code, and invoke nothing", () => {
    const policy = /--policy-name deploy-tafs-cloud --policy-document "(\{[\s\S]*?^\})"$/m.exec(script)![1]!.replaceAll('\\"', '"');
    expect((JSON.parse(policy) as { Statement: Array<{ Action: string[] }> }).Statement.flatMap((s) => s.Action))
      .toEqual(["lambda:UpdateFunctionCode", "lambda:GetFunction", "lambda:GetFunctionConfiguration"]);
  });
});
