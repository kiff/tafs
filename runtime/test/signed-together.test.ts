import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkTogether, confirmBody, confirmPath, kiffMessage, sendConfirm, TogetherError } from "../src/cloud/signed-together.js";

const TENANT = "t_acme";
const AT = "2026-12-25T09:00:00Z";
const DRAFT = { id: "drf_v2", version: "v4" };
const OWN = { method: "POST", uri: "/v1/tafs/rae/versions/2/switch", body: "{}" };
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const cardSum = (draft = DRAFT, tenant = TENANT, at = AT) => sha(kiffMessage(tenant, "POST", confirmPath(draft.id), confirmBody(draft.version), at));
const switchSum = (own = OWN, tenant = TENANT, at = AT) => sha(kiffMessage(tenant, own.method, own.uri, own.body, at));
const half = (withSum: string, at = AT, sig = "c2ln") => `t=${at},v3=${sig},with=sha256:${withSum}`;
const code = (o: { signature?: string; confirm?: string; own?: typeof OWN; draft?: typeof DRAFT; tenant?: string } = {}) => {
  try {
    checkTogether({ ...(o.own ?? OWN), signature: o.signature ?? half(cardSum()) }, o.confirm ?? half(switchSum()), o.draft ?? DRAFT, o.tenant ?? TENANT);
  } catch (err) {
    return err instanceof TogetherError ? err.code : String(err);
  }
  return "none";
};

describe("a version and its Card, signed together", () => {
  it("words the confirm as KIFF does, to the byte", () => {
    // The phones hash these same texts (kiff/cloud's device signature, docs/secure-connection.md).
    expect(confirmPath("drf_v2")).toBe("/v1/me/agent-drafts/drf_v2/confirm");
    expect(confirmBody("v4")).toBe('{"version":"v4","after_with":true}');
    expect(kiffMessage("t_acme", "POST", "/p", "{}", AT)).toBe(`kiff.request.v1\nt_acme\nPOST\n/p\n${sha("{}")}\n${AT}`);
  });

  it("holds only for this switch and this draft at this version, each naming the other", () => {
    expect(code()).toBe("none");
    const others = {
      "another draft": code({ draft: { ...DRAFT, id: "drf_v3" } }),
      "the draft at another version": code({ draft: { ...DRAFT, version: "v5" } }),
      "another account": code({ tenant: "t_other" }),
      "another version of the taf": code({ own: { ...OWN, uri: "/v1/tafs/rae/versions/3/switch" } }),
      "another body": code({ own: { ...OWN, body: '{"stop_blocking":true}' } }),
      "a confirm signed with another request": code({ confirm: half("b".repeat(64)) }),
      "another signature": code({ confirm: half(switchSum(), AT, "b3RoZXI=") }),
      "another moment": code({ confirm: half(switchSum(), "2026-12-25T09:00:01Z") }),
    };
    for (const [what, said] of Object.entries(others)) expect([what, said]).toEqual([what, "signed_together_mismatch"]);
  });

  it("is never a signature of one request alone, nor one that carries two", () => {
    for (const header of ["", `t=${AT},v1=c2ln`, `t=${AT},v2=c2ln,w=60`, `t=${AT},v1=c2ln,v3=c2ln,with=sha256:${cardSum()}`,
      `t=${AT},v3=c2ln,v3=b3RoZXI=,with=sha256:${cardSum()}`, `t=${AT},v3=c2ln`, half(cardSum(), AT, "a".repeat(5000))]) {
      expect([header.slice(0, 60), code({ signature: header })]).toEqual([header.slice(0, 60), "signed_together_invalid"]);
      expect([header.slice(0, 60), code({ confirm: header })]).toEqual([header.slice(0, 60), "signed_together_invalid"]);
    }
  });

  it("sends KIFF the confirm it wrote, under the signature as it came, and answers with its status alone", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const net = (status: number) => (async (url: string, init?: RequestInit) => { seen.push({ url, init }); return new Response("{}", { status }); }) as typeof fetch;
    expect(await sendConfirm("tok", DRAFT, half(switchSum()), net(200), "https://kiff.example")).toBe(200);
    expect(seen[0]).toMatchObject({ url: "https://kiff.example/v1/me/agent-drafts/drf_v2/confirm",
      init: { method: "POST", redirect: "manual", body: confirmBody("v4"), headers: { authorization: "Bearer tok", "KIFF-Device-Signature": half(switchSum()) } } });
    expect(await sendConfirm("tok", DRAFT, "s", net(409))).toBe(409);
    expect(await sendConfirm("tok", DRAFT, "s", (async () => { throw new Error("no answer"); }) as unknown as typeof fetch)).toBe(0);
  });
});
