import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { grantDigest, type ApprovalGrant } from "../src/cloud/approval.js";

/*
 * The shared vector for what a planque grant's digest covers (vectors/grant-digest.json): planque's digestV2 and the
 * phones' digestCovers. tafs cloud recomputes the digest from the view before anything is signed; a case it reads
 * otherwise fails here first.
 */

const root = new URL("../../", import.meta.url);
const vector = JSON.parse(readFileSync(new URL("vectors/grant-digest.json", root), "utf8")) as {
  request: ApprovalGrant["request"]; cases: Array<{ name: string; view: Record<string, unknown>; digest: string | null }>;
};

describe("a grant's digest, recomputed from planque's view (vectors/grant-digest.json)", () => {
  it("the vector holds v1, v2 and refusals", () => {
    expect(vector.cases.filter((c) => c.digest !== null).length).toBeGreaterThanOrEqual(4);
    expect(vector.cases.filter((c) => c.digest === null).length).toBeGreaterThanOrEqual(8);
    expect(vector.cases.map((c) => c.digest)).toContain("f1ca3ab371ecf97a82d134204e4931ef39ea474b7cd6a3e233b36f97499fbb32");
  });

  for (const c of vector.cases) {
    it(c.name, () => {
      const view = { request: vector.request, ...c.view } as unknown as ApprovalGrant;
      expect(grantDigest(view) ?? null).toBe(c.digest);
    });
  }

  it("a v2 view's digest is never its request's alone: no downgrade to v1", () => {
    const v1 = grantDigest({ request: vector.request });
    for (const c of vector.cases.filter((x) => "digest_v" in x.view)) {
      expect(grantDigest({ request: vector.request, ...c.view } as unknown as ApprovalGrant)).not.toBe(v1);
    }
  });
});
