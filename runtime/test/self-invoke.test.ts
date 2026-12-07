import { describe, expect, it } from "vitest";
import { invokeSelf } from "../src/cloud/self-invoke.js";

const creds = async () => ({ accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" });

describe("tafs cloud invoking itself", () => {
  it("signs one Event invoke of its own function, with the payload as the body", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    await invokeSelf({ fn: "tafs-cloud", region: "eu-west-1", credentials: creds, now: () => new Date("2026-12-07T22:00:00Z"),
      fetch: (async (url: string, init: RequestInit) => { seen.push({ url, init }); return new Response(null, { status: 202 }); }) as unknown as typeof fetch,
    }, { data_export_job: { tenant: "t_acme", id: "1" } });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://lambda.eu-west-1.amazonaws.com/2015-03-31/functions/tafs-cloud/invocations");
    const h = seen[0]!.init.headers as Record<string, string>;
    expect(h["x-amz-invocation-type"]).toBe("Event");
    expect(h.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261207\/eu-west-1\/lambda\/aws4_request, SignedHeaders=[^,]*x-amz-invocation-type/);
    expect(seen[0]!.init.body).toBe(JSON.stringify({ data_export_job: { tenant: "t_acme", id: "1" } }));
  });

  it("throws when Lambda doesn't queue it", async () => {
    await expect(invokeSelf({ fn: "tafs-cloud", region: "eu-west-1", credentials: creds,
      fetch: (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch }, {})).rejects.toThrow(/answered 403/);
  });
});
