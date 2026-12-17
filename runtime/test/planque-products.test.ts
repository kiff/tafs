import { describe, expect, it } from "vitest";
import { PRODUCT_ANSWER_MAX, productsKey, readProduct } from "../src/cloud/planque-products.js";

const KEY = "tafs-products-key-one-0123456789abcdef";
const BASE = "https://planque.example/";
const answer = {
  read_id: "prd_ABC234", agent: "taf_1", run: "run_01", site: "shop.example", url: "https://shop.example/tv?variant=black",
  read_at: "2026-12-12T16:00:00Z",
  product: { name: "TV", image: "https://img.example/tv.jpg", price: { minor: 37900, currency: "EUR" }, was: { minor: 39900, currency: "EUR" },
    seller: "Shop Example", delivery: { rate: { minor: 0, currency: "EUR" }, max_days: 4 }, returns: { window: "finite", days: 30, free: true } },
};

function net(status: number, body: unknown) {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(text, { status });
  }) as unknown as typeof fetch;
  return { f, seen };
}

describe("tafs cloud reads a kept product read from planque", () => {
  it("asks with its own key, for the account it names, following no redirect, and takes the facts", async () => {
    const n = net(200, answer);
    const r = await readProduct(BASE, KEY, "t_acme", "prd_ABC234", n.f);
    expect(r).toEqual({ ok: { id: "prd_ABC234", agent: "taf_1", run: "run_01", url: answer.url, read_at: answer.read_at, product: answer.product } });
    expect(n.seen).toHaveLength(1);
    expect(n.seen[0].url).toBe("https://planque.example/v1/accounts/t_acme/products/prd_ABC234");
    expect((n.seen[0].init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(n.seen[0].init.redirect).toBe("manual");
  });

  it("reads a 404 as gone, and asks nothing for a tenant or id planque wouldn't name", async () => {
    expect(await readProduct(BASE, KEY, "t_acme", "prd_GONE22", net(404, { error: "x" }).f)).toEqual({ gone: true });
    for (const [tenant, id] of [["t/../x", "prd_ABC234"], ["t_acme", "prd_ABC/../x"], ["t_acme", "not_a_read"]]) {
      const n = net(200, answer);
      expect(await readProduct(BASE, KEY, tenant, id, n.f)).toEqual({ gone: true });
      expect(n.seen).toHaveLength(0);
    }
  });

  it("never takes a product from a redirect, a refusal, an answer too big or not its own", async () => {
    expect(await readProduct(BASE, undefined, "t_acme", "prd_ABC234", net(200, answer).f)).toEqual({ unavailable: "no_key" });
    // What fetch answers for a redirect with redirect: "manual": status 0, type opaqueredirect.
    const redirected = (async () => ({ status: 0, type: "opaqueredirect", arrayBuffer: async () => new ArrayBuffer(0) })) as unknown as typeof fetch;
    expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", redirected)).toEqual({ unavailable: "refused" });
    for (const s of [401, 503, 500]) expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", net(s, { error: "x" }).f)).toEqual({ unavailable: "refused" });
    expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", net(200, "not json").f)).toEqual({ unavailable: "not_json" });
    expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", net(200, "x".repeat(PRODUCT_ANSWER_MAX + 1)).f)).toEqual({ unavailable: "shape" });
    // Another read's answer, or one missing what the card needs.
    for (const bad of [{ ...answer, read_id: "prd_OTHER2" }, { ...answer, agent: "" }, { ...answer, product: { ...answer.product, name: "" } }, [answer]]) {
      expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", net(200, bad).f)).toEqual({ unavailable: "shape" });
    }
    const failing = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", failing)).toEqual({ unavailable: "no_answer" });
  });

  it("stops reading an answer once it's past the cap, never holding it whole", async () => {
    let pulled = 0;
    // Ten 16 KiB chunks, 160 KiB against a 64 KiB cap: the read stops after the chunk that passes it.
    const big = new ReadableStream<Uint8Array>({ pull(c) { pulled++; if (pulled > 10) c.close(); else c.enqueue(new Uint8Array(16 * 1024).fill(120)); } });
    const f = (async () => new Response(big, { status: 200 })) as unknown as typeof fetch;
    expect(await readProduct(BASE, KEY, "t_acme", "prd_ABC234", f)).toEqual({ unavailable: "shape" });
    expect(pulled).toBeLessThanOrEqual(PRODUCT_ANSWER_MAX / (16 * 1024) + 2);
  });

  it("leaves out an optional fact in the wrong shape, never the read", async () => {
    const odd = { ...answer, product: { name: "TV", price: { minor: -1, currency: "EUR" }, was: { minor: 1, currency: "euro" }, seller: 7,
      delivery: { rate: "free", max_days: 2.5 }, returns: { window: "sometimes" }, grant: "g_1", page: "<html>" } };
    const r = await readProduct(BASE, KEY, "t_acme", "prd_ABC234", net(200, odd).f);
    expect(r).toEqual({ ok: { id: "prd_ABC234", agent: "taf_1", run: "run_01", url: answer.url, read_at: answer.read_at, product: { name: "TV" } } });
  });

  it("takes one key of a token's length as the part, nothing else", () => {
    expect(productsKey(` ${KEY} `)).toBe(KEY);
    for (const bad of [undefined, "", "short", `["${KEY}"]`, `${KEY} x`]) expect(productsKey(bad)).toBeUndefined();
  });
});
