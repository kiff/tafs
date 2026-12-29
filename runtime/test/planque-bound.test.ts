import { describe, expect, it } from "vitest";
import { planqueBound } from "../src/cloud/planque-bound.js";
import { readGrants } from "../src/cloud/approval.js";

const PLANQUE = "https://planque.test.example";

/** A server that never answers: it ends only when the call's signal does. */
const never = (seen: Array<{ url: string; signal?: AbortSignal | null }>) =>
  (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    seen.push({ url, signal: init?.signal });
    return await new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    });
  }) as typeof fetch;

// 29 Dec: planque took some 50 s to list one account's connections, and every request of tafs cloud that read it was cut
// at the function's 60 s, so the phone said it couldn't reach anything.
describe("a read of planque has a bound", () => {
  it("ends a call to planque that never answers at its bound, and the list says it couldn't be read", async () => {
    const seen: Array<{ url: string; signal?: AbortSignal | null }> = [];
    const net = planqueBound(PLANQUE, never(seen), 50);
    const began = Date.now();
    await expect(readGrants(PLANQUE, "t_one", "proof", net)).rejects.toMatchObject({ message: expect.stringContaining("could not be read") });
    expect(Date.now() - began).toBeLessThan(2_000);
    expect(seen[0]!.url).toBe(`${PLANQUE}/v1/accounts/t_one/grants`);
    expect(seen[0]!.signal).toBeDefined();
  });

  it("leaves a write to planque, every other server's call and a caller's own signal as they were", async () => {
    const seen: Array<{ url: string; signal?: AbortSignal | null }> = [];
    const ok = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      seen.push({ url: String(input), signal: init?.signal });
      return new Response("{}");
    }) as typeof fetch;
    const net = planqueBound(PLANQUE, ok, 50);
    const own = new AbortController().signal;
    await net("https://api.kiff.test.example/v1/me/mandates");
    await net(`${PLANQUE}.other.example/v1/x`);
    await net(`${PLANQUE}/v1/x`, { signal: own });
    // A write waits as it did: cut, it may still be done at planque while its person is told it wasn't.
    await net(`${PLANQUE}/v1/accounts/t_one/grants/g_1/approve`, { method: "POST" });
    await net(`${PLANQUE}/v1/accounts/t_one/grants/g_1`, { method: "delete" });
    await net(`${PLANQUE}/v1/accounts/t_one/grants`, { method: "GET" });
    expect(seen.map((s) => s.signal)).toEqual([undefined, undefined, own, undefined, undefined, expect.any(AbortSignal)]);
  });

  it("is the given fetch itself where there's no planque", () => {
    const net = (async () => new Response("{}")) as unknown as typeof fetch;
    expect(planqueBound(undefined, net)).toBe(net);
    expect(planqueBound("", net)).toBe(net);
  });
});
