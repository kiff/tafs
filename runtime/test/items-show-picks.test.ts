import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ITEM_LIMITS } from "../src/cloud/items.js";
import { type ItemsMCPConfig, picksKey, serveItemsMCP } from "../src/cloud/items-mcp.js";
import { getItem } from "../src/cloud/items-store.js";
import { sha256 } from "../src/cloud/jcs.js";
import type { ProductReadResult } from "../src/cloud/planque-products.js";
import type { ProductRead } from "../src/cloud/products.js";
import { en } from "../src/cloud/words/en.js";
import { memoryCoach } from "./fakes.js";

// show_picks through KIFF's permit: the picks name planque's reads, read back on the permit's own account, held to the
// permit's own agent and run, and kept as one products item a run, with each picture's address on the record only.
const ISSUER = "https://kiff.test";
const AUD = "https://tafs.test/v1/items/mcp";
const NOW = new Date("2026-12-12T15:10:00Z");
const TENANT = "t_acme";
const AGENT = "agt_tv";
const RUN = "run_1";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");

let jti = 0;
function permit(args: unknown, over: { sub?: string; tenant?: string; run?: string | null } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(NOW.getTime() / 1000);
  const run = over.run === undefined ? RUN : over.run;
  const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
  const c = enc({
    iss: ISSUER, aud: AUD, sub: over.sub ?? AGENT, iat, exp: iat + 60, jti: `jti_${++jti}`,
    authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: over.tenant ?? TENANT, tool: "show_picks", args_sha256: sha256(args), op: `op_${jti}`, ...(run ? { run } : {}) }],
  });
  return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
}

const read = (id: string, over: Partial<ProductRead> = {}): ProductRead => ({
  id, agent: AGENT, run: RUN, url: `https://www.tv-shop-a.example/p/${id}`, read_at: "2026-12-12T15:00:00Z",
  product: { name: `TV ${id}`, image: `https://img.tv-shop-a.example/${id}.jpg`, price: { minor: 37900, currency: "EUR" } },
  ...over,
});

function world(answers: Record<string, ProductReadResult> = {}) {
  const store = memoryCoach(() => NOW);
  const asked: Array<[string, string]> = [];
  const cfg: ItemsMCPConfig = {
    audience: AUD, issuer: ISSUER, store, now: () => NOW,
    keys: async (kid: string) => { if (kid !== "k1") throw new Error("unknown key"); return publicKey; },
    tafOf: async (tenant, agent) => (tenant === TENANT && agent === AGENT
      ? { id: "taf_tv", name: "TV finder", reach: "outside", context: { connection: async () => undefined, file: async () => undefined }, apps: () => undefined }
      : undefined),
    productRead: async (tenant, id) => {
      asked.push([tenant, id]);
      return answers[id] ?? { ok: read(id) };
    },
  };
  const call = async (args: unknown, token = permit(args), c = cfg) => {
    const r = await serveItemsMCP(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "show_picks", arguments: args } }), { "kiff-permit": token }, c);
    const result = (r.body as { result: { content: Array<{ text: string }>; isError: boolean } }).result;
    return { isError: result.isError, text: result.content[0]!.text };
  };
  return { store, cfg, call, asked };
}

const unframe = (text: string): Record<string, any> => {
  const fence = /^(----- \w+ [0-9a-f]{18} -----)\n/.exec(text)![1]!;
  return JSON.parse(text.split(fence)[1]!);
};

const ARGS = { title: "A 55-inch TV under €600", picks: [{ read_id: "prd_A1", rank: 1, reason: "Lowest with delivery" }, { read_id: "prd_B2", rank: 2 }] };

describe("show_picks through the items tools", () => {
  it("keeps one products item for the run, from planque's reads on the permit's account, its pictures on the record only", async () => {
    const w = world();
    const r = await w.call(ARGS);
    expect(r.isError, r.text).toBe(false);
    expect(w.asked).toEqual([[TENANT, "prd_A1"], [TENANT, "prd_B2"]]);
    const got = unframe(r.text);
    expect(got.id).toBe(`products:${RUN}`);
    expect(got.item).toMatchObject({ kind: "products", title: { text: ARGS.title, by: "taf" }, icon: "cart", look: "products",
      kind_label: { text: en.products_kind_label, by: "tafs" }, state: { code: "done" } });
    expect(got.item.preview.items.map((i: { product: string }) => i.product)).toEqual(["prd_A1", "prd_B2"]);
    // The model and the apps get thumb ids; the shop's picture address is on the record only.
    expect(r.text).not.toContain("img.tv-shop-a.example");
    const kept = await getItem(w.store, TENANT, "taf_tv", `products:${RUN}`);
    expect(Object.values(kept!.item.thumbs ?? {}).sort()).toEqual(["https://img.tv-shop-a.example/prd_A1.jpg", "https://img.tv-shop-a.example/prd_B2.jpg"]);
    expect(Object.keys(kept!.item.thumbs!).sort()).toEqual(kept!.item.fields.preview!.type === "products"
      ? kept!.item.fields.preview!.items.map((i) => i.thumb!).sort() : []);
  });

  it("replaces the run's picks when called again in it, with the new pictures, as the next version", async () => {
    const w = world();
    await w.call(ARGS);
    const again = { title: "A 55-inch TV", picks: [{ read_id: "prd_C3", rank: 1 }] };
    const r = await w.call(again);
    expect(r.isError, r.text).toBe(false);
    expect(unframe(r.text)).toMatchObject({ id: `products:${RUN}`, version: 2 });
    const kept = await getItem(w.store, TENANT, "taf_tv", `products:${RUN}`);
    expect(Object.values(kept!.item.thumbs!)).toEqual(["https://img.tv-shop-a.example/prd_C3.jpg"]);
    expect(kept!.item.fields.title.text).toBe("A 55-inch TV");
  });

  it("refuses a read that's gone, or another taf's or another run's, as not found, and keeps nothing", async () => {
    for (const [what, answer] of [
      ["gone", { gone: true }],
      ["another taf's", { ok: read("prd_B2", { agent: "agt_other" }) }],
      ["another run's", { ok: read("prd_B2", { run: "run_2" }) }],
    ] as const) {
      const w = world({ prd_B2: answer as ProductReadResult });
      const r = await w.call(ARGS);
      expect(r.isError, what).toBe(true);
      expect(JSON.parse(r.text), what).toEqual({ refused: [{ path: "picks[1].read_id", reason: "not_found" }] });
      expect(await getItem(w.store, TENANT, "taf_tv", `products:${RUN}`), what).toBeUndefined();
    }
  });

  it("holds a read with no run to a permit with no run, and the other way round", async () => {
    const w = world({ prd_A1: { ok: read("prd_A1", { run: undefined }) }, prd_B2: { ok: read("prd_B2", { run: undefined }) } });
    expect((await w.call(ARGS)).isError).toBe(true);
    const r = await w.call(ARGS, permit(ARGS, { run: null }));
    expect(r.isError, r.text).toBe(false);
  });

  it("keeps nothing when planque can't answer, or tafs cloud has no key or no product reads at all", async () => {
    for (const why of ["no_key", "no_answer", "refused", "not_json", "shape"] as const) {
      const w = world({ prd_B2: { unavailable: why } });
      const r = await w.call(ARGS);
      expect(r).toEqual({ isError: true, text: "Refused by tafs: planque couldn't give the product reads just now: call again. Nothing was kept." });
      expect(await getItem(w.store, TENANT, "taf_tv", `products:${RUN}`)).toBeUndefined();
    }
    const w = world();
    const { productRead: _, ...none } = w.cfg;
    expect((await w.call(ARGS, permit(ARGS), none)).text).toMatch(/product reads aren't connected here/);
    expect(w.asked).toEqual([]);
  });

  it("checks the call before asking planque anything: no title, a shop fact or a how line is refused", async () => {
    const w = world();
    for (const [args, path] of [
      [{ picks: ARGS.picks }, "title missing"],
      [{ ...ARGS, how: "Best deals" }, "how unknown_field"],
      [{ ...ARGS, picks: [{ read_id: "prd_A1", rank: 1, price: 1 }] }, "picks[0].price unknown_field"],
      [{ ...ARGS, title: "x".repeat(121) }, "title too_long"],
    ] as const) {
      const r = await w.call(args);
      expect(JSON.parse(r.text).refused.map((x: { path: string; reason: string }) => `${x.path} ${x.reason}`)).toContain(path);
    }
    expect(w.asked).toEqual([]);
  });

  it("answers only the permit's taf: another agent or another account reads as no taf, and planque isn't asked", async () => {
    const w = world();
    expect((await w.call(ARGS, permit(ARGS, { sub: "agt_other" }))).text).toMatch(/only a taf keeps items/);
    expect((await w.call(ARGS, permit(ARGS, { tenant: "t_other" }))).text).toMatch(/only a taf keeps items/);
    expect(w.asked).toEqual([]);
  });

  it("counts each call as a write, so the writes' limits hold", async () => {
    const w = world();
    let last = { isError: false, text: "" };
    for (let i = 0; i <= ITEM_LIMITS.minute_writes; i++) last = await w.call(ARGS);
    expect(JSON.parse(last.text)).toEqual({ refused: [{ path: "", reason: "limit" }] });
  });

  it("keys a run that can't be an item key by its hash, the same each time", () => {
    expect(picksKey("run_1")).toBe("run_1");
    const long = `run_${"x".repeat(80)}`;
    expect(picksKey(long)).toMatch(/^r_[A-Za-z0-9_-]{43}$/);
    expect(picksKey(long)).toBe(picksKey(long));
    expect(picksKey("run with space")).not.toBe(picksKey("run with spaces"));
  });
});
