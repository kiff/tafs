import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ITEM_LIMITS } from "../src/cloud/items.js";
import { ITEM_TOOLS, type ItemsMCPConfig, serveItemsMCP } from "../src/cloud/items-mcp.js";
import { getItem } from "../src/cloud/items-store.js";
import { sha256 } from "../src/cloud/jcs.js";
import type { ProductReadResult } from "../src/cloud/planque-products.js";
import type { ProductRead } from "../src/cloud/products.js";
import { en } from "../src/cloud/words/en.js";
import { memoryCoach } from "./fakes.js";

// A products item through the item tools a taf already has: create_item with kind "products" and its picks, update_item
// with set.picks. The picks name planque's reads, read back on the permit's own account (and kept here for their hour),
// held to the permit's own agent and run; the item is tafs cloud's to build, and each picture's address stays on the record.
const ISSUER = "https://kiff.test";
const AUD = "https://tafs.test/v1/items/mcp";
const NOW = new Date("2026-12-12T15:10:00Z");
const TENANT = "t_acme";
const AGENT = "agt_tv";
const RUN = "run_1";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");

let jti = 0;
function permit(tool: string, args: unknown, over: { sub?: string; tenant?: string; run?: string | null } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(NOW.getTime() / 1000);
  const run = over.run === undefined ? RUN : over.run;
  const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
  const c = enc({
    iss: ISSUER, aud: AUD, sub: over.sub ?? AGENT, iat, exp: iat + 60, jti: `jti_${++jti}`,
    authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: over.tenant ?? TENANT, tool, args_sha256: sha256(args), op: `op_${jti}`, ...(run ? { run } : {}) }],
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
  const call = async (tool: string, args: unknown, token = permit(tool, args), c = cfg) => {
    const r = await serveItemsMCP(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }), { "kiff-permit": token }, c);
    const result = (r.body as { result: { content: Array<{ text: string }>; isError: boolean } }).result;
    return { isError: result.isError, text: result.content[0]!.text };
  };
  return { store, cfg, call, asked };
}

const unframe = (text: string): Record<string, any> => {
  const fence = /^(----- \w+ [0-9a-f]{18} -----)\n/.exec(text)![1]!;
  return JSON.parse(text.split(fence)[1]!);
};
const reasons = (text: string) => (JSON.parse(text).refused as Array<{ path: string; reason: string }>).map((x) => `${x.path} ${x.reason}`);

const ARGS = { key: "tv55", kind: "products", title: { text: "A 55-inch TV under €600" },
  picks: { picks: [{ read_id: "prd_A1", rank: 1, reason: "Lowest with delivery" }, { read_id: "prd_B2", rank: 2 }] } };
const ID = "products:tv55";

describe("a products item through the item tools", () => {
  it("is the same four tools: no tool and no Card of its own", () => {
    expect(ITEM_TOOLS.map((t) => t.name)).toEqual(["create_item", "update_item", "list_items", "read_item"]);
  });

  it("is made with create_item from planque's reads on the permit's account, its pictures on the record only", async () => {
    const w = world();
    const r = await w.call("create_item", ARGS);
    expect(r.isError, r.text).toBe(false);
    expect(w.asked).toEqual([[TENANT, "prd_A1"], [TENANT, "prd_B2"]]);
    const got = unframe(r.text);
    expect(got.id).toBe(ID);
    expect(got.item).toMatchObject({ kind: "products", title: { text: ARGS.title.text, by: "taf" }, icon: "cart", look: "products",
      kind_label: { text: en.products_kind_label, by: "tafs" }, state: { code: "done" } });
    expect(got.item.preview.items.map((i: { product: string }) => i.product)).toEqual(["prd_A1", "prd_B2"]);
    expect(r.text).not.toContain("img.tv-shop-a.example");
    const kept = await getItem(w.store, TENANT, "taf_tv", ID);
    expect(Object.values(kept!.item.thumbs ?? {}).sort()).toEqual(["https://img.tv-shop-a.example/prd_A1.jpg", "https://img.tv-shop-a.example/prd_B2.jpg"]);
    // The same key again is refused with the item's id, as any create_item: new picks go through update_item.
    expect(reasons((await w.call("create_item", ARGS)).text)).toEqual(["key exists"]);
  });

  it("takes new picks, and a new title, with update_item set.picks, as the next version with the new pictures", async () => {
    const w = world();
    await w.call("create_item", ARGS);
    const again = { id: ID, set: { title: { text: "A 55-inch TV" }, picks: { picks: [{ read_id: "prd_C3", rank: 1 }] } } };
    const r = await w.call("update_item", again);
    expect(r.isError, r.text).toBe(false);
    expect(unframe(r.text)).toMatchObject({ id: ID, version: 2 });
    const kept = await getItem(w.store, TENANT, "taf_tv", ID);
    expect(Object.values(kept!.item.thumbs!)).toEqual(["https://img.tv-shop-a.example/prd_C3.jpg"]);
    expect(kept!.item.fields.title.text).toBe("A 55-inch TV");
    // Without a title, the item keeps its own.
    expect((await w.call("update_item", { id: ID, set: { picks: { picks: [{ read_id: "prd_A1", rank: 1 }] } } })).isError).toBe(false);
    expect((await getItem(w.store, TENANT, "taf_tv", ID))!.item.fields.title.text).toBe("A 55-inch TV");
  });

  it("asks planque once for a read: the same picks shown again are read from what this server kept", async () => {
    const w = world();
    await w.call("create_item", ARGS);
    await w.call("update_item", { id: ID, set: { picks: { picks: [{ read_id: "prd_B2", rank: 1 }, { read_id: "prd_A1", rank: 2 }] } } });
    expect(w.asked).toEqual([[TENANT, "prd_A1"], [TENANT, "prd_B2"]]);
  });

  it("refuses a read that's gone, or another taf's or another run's, as not found, and keeps nothing", async () => {
    for (const [what, answer] of [
      ["gone", { gone: true }],
      ["another taf's", { ok: read("prd_B2", { agent: "agt_other" }) }],
      ["another run's", { ok: read("prd_B2", { run: "run_2" }) }],
    ] as const) {
      const w = world({ prd_B2: answer as ProductReadResult });
      const r = await w.call("create_item", ARGS);
      expect(r.isError, what).toBe(true);
      expect(reasons(r.text), what).toEqual(["picks.picks[1].read_id not_found"]);
      expect(await getItem(w.store, TENANT, "taf_tv", ID), what).toBeUndefined();
    }
  });

  it("keeps nothing when planque can't answer, or tafs cloud has no product reads at all", async () => {
    for (const why of ["no_key", "no_answer", "refused", "not_json", "shape"] as const) {
      const w = world({ prd_B2: { unavailable: why } });
      const r = await w.call("create_item", ARGS);
      expect(r).toEqual({ isError: true, text: "Refused by tafs: planque couldn't give the product reads just now: call again. Nothing was kept." });
      expect(await getItem(w.store, TENANT, "taf_tv", ID)).toBeUndefined();
    }
    const w = world();
    const { productRead: _, ...none } = w.cfg;
    expect((await w.call("create_item", ARGS, permit("create_item", ARGS), none)).text).toMatch(/product reads aren't connected here/);
    expect(w.asked).toEqual([]);
  });

  it("checks the call before asking planque anything", async () => {
    const w = world();
    for (const [args, path] of [
      [{ ...ARGS, kind: "receipt" }, "picks not_allowed"],
      [{ key: "tv55", kind: "products", title: ARGS.title }, "picks bad_value"],
      [{ ...ARGS, preview: { type: "text", text: "x" } }, "preview unknown_field"],
      [{ ...ARGS, picks: { ...ARGS.picks, how: "Best deals" } }, "picks.how unknown_field"],
      [{ ...ARGS, picks: { picks: [{ read_id: "prd_A1", rank: 1, price: 1 }] } }, "picks.picks[0].price unknown_field"],
      [{ ...ARGS, title: { text: "x".repeat(121) } }, "title.text too_long"],
      [{ ...ARGS, title: "A TV" }, "title bad_value"],
      [{ ...ARGS, key: "bad key" }, "key bad_value"],
    ] as const) {
      expect(reasons((await w.call("create_item", args)).text), path).toContain(path);
    }
    // update_item: set.picks only on a products item, and nothing beside the title and the picks.
    await w.call("create_item", ARGS);
    expect(reasons((await w.call("update_item", { id: ID, set: { picks: ARGS.picks, state: { code: "done" } } })).text)).toEqual(["set.state unknown_field"]);
    expect(reasons((await w.call("update_item", { id: "products:none", set: { picks: ARGS.picks } })).text)).toEqual(["id not_found"]);
    expect(w.asked).toEqual([[TENANT, "prd_A1"], [TENANT, "prd_B2"]]);
  });

  it("a taf's own products item, without picks, is still refused: the kind is tafs cloud's", async () => {
    const w = world();
    const own = { key: "x", kind: "products", title: { text: "Mine" }, preview: { type: "products", items: [] } };
    const r = await w.call("create_item", own);
    expect(r.isError).toBe(true);
    expect(w.asked).toEqual([]);
  });

  it("answers only the permit's taf, and planque isn't asked for another's", async () => {
    const w = world();
    expect((await w.call("create_item", ARGS, permit("create_item", ARGS, { sub: "agt_other" }))).text).toMatch(/only a taf keeps items/);
    expect((await w.call("create_item", ARGS, permit("create_item", ARGS, { tenant: "t_other" }))).text).toMatch(/only a taf keeps items/);
    expect(w.asked).toEqual([]);
  });

  it("keeps a read per account: another account's same read id is asked of planque, never served from the first's copy", async () => {
    const w = world();
    const both: ItemsMCPConfig = { ...w.cfg, tafOf: async (tenant, agent) => ((tenant === TENANT || tenant === "t_other") && agent === AGENT ? (await w.cfg.tafOf(TENANT, agent)) : undefined) };
    expect((await w.call("create_item", ARGS, permit("create_item", ARGS), both)).isError).toBe(false);
    expect(w.asked).toEqual([[TENANT, "prd_A1"], [TENANT, "prd_B2"]]);
    await w.call("create_item", ARGS, permit("create_item", ARGS, { tenant: "t_other" }), both);
    expect(w.asked.slice(2)).toEqual([["t_other", "prd_A1"], ["t_other", "prd_B2"]]);
  });

  it("uses none of the run's writes when planque can't answer: only a kept item counts", async () => {
    const answers: Record<string, ProductReadResult> = { prd_B2: { unavailable: "no_answer" } };
    const w = world(answers);
    for (let i = 0; i <= ITEM_LIMITS.minute_writes; i++) {
      expect((await w.call("create_item", { ...ARGS, key: `tv${i}` })).text).toMatch(/planque couldn't give the product reads just now/);
    }
    delete answers.prd_B2;
    const r = await w.call("create_item", ARGS);
    expect(r.isError).toBe(false);
    expect(await getItem(w.store, TENANT, "taf_tv", ID)).toBeDefined();
  });

  it("counts as an item write, so the writes' limits hold", async () => {
    const w = world();
    let last = { isError: false, text: "" };
    for (let i = 0; i <= ITEM_LIMITS.minute_writes; i++) last = await w.call("create_item", { ...ARGS, key: `tv${i}` });
    expect(reasons(last.text)).toEqual([" limit"]);
  });
});
