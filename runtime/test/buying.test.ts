import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { HIDDEN } from "../src/cloud/brand.js";
import { type BuyingProfile, BuyingRefusal, buyingKey, closeLine, type Closing, documentsPlaceUnsigned, keptInFilesLine, moneyOf, profileOf, sentLine } from "../src/cloud/buying.js";
import type { VendorPlace } from "../src/cloud/places.js";
import { buyingTafs, coachTool, type Deps, handle, type HTTPEvent, NO_ADDRESS, SEVERAL_ADDRESSES, type Taf, UNREAD_ADDRESS } from "../src/cloud/handler.js";
import { contract } from "./contract.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// The buying profile (docs/buying.md) and the lines built after a purchase, read from vectors/buying-profile.json.

interface Vector {
  tafs: string[];
  profiles: Array<{ name: string; company: boolean; body: unknown; ok?: true; code?: string }>;
  money: Array<{ minor: number; currency: string; text: string }>;
  sent: Array<{ shop: string; fields: string[]; text: string | null }>;
  close: Array<{ input: Closing; text: string }>;
  kept_in_files: { place: string; text: string };
}

const V = JSON.parse(readFileSync(new URL("../../vectors/buying-profile.json", import.meta.url), "utf8")) as Vector;

describe("The buying profile, as the vector gives it", () => {
  for (const c of V.profiles) {
    it(c.name, () => {
      const read = () => profileOf(c.body, c.company, new Set(V.tafs));
      if (c.ok) {
        // Kept as sent: nothing dropped, nothing added.
        expect(read()).toEqual(c.body);
        return;
      }
      let code: string | undefined;
      try { read(); } catch (err) { code = err instanceof BuyingRefusal ? err.code : `not a refusal: ${String(err)}`; }
      expect(code).toBe(c.code);
    });
  }
});

describe("The lines tafs cloud builds after a purchase, never the model", () => {
  it("writes KIFF's amount in its currency's exponent", () => {
    for (const m of V.money) expect(moneyOf(m.minor, m.currency)).toBe(m.text);
    expect(() => moneyOf(12.5, "EUR")).toThrow();
    expect(() => moneyOf(-1, "EUR")).toThrow();
    // A code with no digits on ISO's list, or one not on it, is refused, never written at a guessed 2.
    for (const code of ["XAU", "XDR", "XXX", "HRK", "XYZ"]) expect(() => moneyOf(1250, code), code).toThrow(RangeError);
  });

  it("leaves out of the closing line an amount in a currency with no digits", () => {
    expect(closeLine({ mode: "b", what: "A lamp", shop: "Lumen", amount: { minor: 1250, currency: "XAU" } })).toBe("A lamp from Lumen.");
  });

  it("says which fields went to the shop, never their values, and nothing for a field that isn't the profile's", () => {
    for (const s of V.sent) expect(sentLine(s.shop, s.fields) ?? null).toBe(s.text);
  });

  it("closes a purchase in one Record line", () => {
    for (const c of V.close) expect(closeLine(c.input)).toBe(c.text);
  });

  it("says a document kept in Files with its 30 days", () => {
    expect(keptInFilesLine(V.kept_in_files.place)).toBe(V.kept_in_files.text);
  });
});

const T = "t_acme";
const NOW = new Date("2026-12-03T20:00:00Z");

interface PlanqueWorld { status?: number; body?: unknown; calls: string[] }

function world(capabilities: string[], accountKind: "company" | "personal" | null | string = "company", planque?: PlanqueWorld) {
  const clock = NOW;
  const agents = fakeAgents(() => clock);
  const coach = memoryCoach(() => clock);
  const tafs = memoryTafs();
  const me = { tenant_id: T, subject: "u_ana", api_key: false, capabilities, ...(accountKind === null ? {} : { account_kind: accountKind }) };
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      if (String(((init?.headers ?? {}) as Record<string, string>).authorization ?? "") !== "Bearer ana") return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/me")) return new Response(JSON.stringify(me), { status: 200 });
      if (planque && url.startsWith("https://planque.test/")) {
        planque.calls.push(url);
        return new Response(JSON.stringify(planque.body ?? {}), { status: planque.status ?? 200 });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
    now: () => clock, coach, kiffBase: "https://api.test",
    ...(planque ? { planqueBase: "https://planque.test" } : {}),
    events: { add: async () => undefined, list: async () => [] },
  };
  const call = async (method: string, body?: unknown, path = "/v1/me/buying") => {
    const event: HTTPEvent = {
      rawPath: path, requestContext: { http: { method } },
      headers: { authorization: "Bearer ana" }, body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  return { call, coach, deps, tafs };
}

const BILLING = ["read", "cards.manage", "members.manage", "billing.manage"];
const COMPANY_PROFILE = V.profiles.find((p) => p.ok && p.company && (p.body as { documents_to: { kind: string } }).documents_to.kind === "drive")!.body;

describe("Coach reads only whether a buying profile is kept", () => {
  it("says kept or not in tafs_state, with what to ask, and never a field of the profile", async () => {
    const { call, deps } = world(BILLING);
    const coachCall = { tenant: T, coach: "setup-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }) };
    const state = async () => (await coachTool("tafs_state", {}, coachCall, deps)) as { buying: { kept: boolean; ask?: string } };
    const before = await state();
    expect(before.buying.kept).toBe(false);
    expect(before.buying.ask).toBe(NO_ADDRESS);
    expect((await call("PUT", { profile: COMPANY_PROFILE, version: 0 })).status).toBe(200);
    const after = await state();
    expect(after.buying).toEqual({ kept: true });
    // Nothing of the profile reaches Coach: no name, email, address, VAT number or place.
    const said = JSON.stringify(after);
    for (const v of JSON.stringify(COMPANY_PROFILE).match(/"[^"]{4,}"/g)!.map((x) => JSON.parse(x) as string)) {
      if (["buyer", "name", "email", "deliver_to", "line1", "postal_code", "city", "country", "invoice", "address", "vat_number", "documents_to", "kind", "drive", "connection", "folder"].includes(v)) continue;
      expect(said, v).not.toContain(v);
    }
  });
});

describe("a run's log says how many addresses the account keeps", () => {
  // Bench 16 (21 Dec): Coach asked for an address with a profile kept, and nothing in the log said how many were kept.
  it("logs none, one or many on each read of tafs_state, never an address", async () => {
    const { call, deps } = world(BILLING);
    const coachCall = { tenant: T, coach: "setup-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }) };
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logged.push(a.map(String).join(" ")); });
    try {
      const count = async () => {
        logged.length = 0;
        await coachTool("tafs_state", {}, coachCall, deps);
        return logged.map((l) => /"event":"buying_profile_read","addresses":"(\w+)"/.exec(l)?.[1]).filter(Boolean);
      };
      expect(await count()).toEqual(["none"]);
      const base = COMPANY_PROFILE as { deliver_to: Array<Record<string, string>> };
      expect((await call("PUT", { profile: { ...base, deliver_to: [base.deliver_to[0]] }, version: 0 })).status).toBe(200);
      expect(await count()).toEqual(["one"]);
      const second = { ...base.deliver_to[0], line1: "9 quai de Bercy", postal_code: "75012" };
      expect((await call("PUT", { profile: { ...base, deliver_to: [base.deliver_to[0], second] }, version: 1 })).status).toBe(200);
      expect(await count()).toEqual(["many"]);
      expect(logged.join("\n")).not.toContain("quai de Bercy");
      expect(logged.join("\n")).not.toContain(base.deliver_to[0].line1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("Coach hears to ask where a purchase goes when none is kept, or several", () => {
  // 16: tafs cloud fills a purchase's address only where one is kept (approval.ts savedAddress), so with several the
  // person names which, once. Coach hears that by count alone, never an address.
  it("asks where in tafs_state, for this taf alone and with no address or page in it; one address asks nothing", async () => {
    const { call, deps } = world(BILLING);
    const coachCall = { tenant: T, coach: "setup-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }) };
    const state = async () => (await coachTool("tafs_state", {}, coachCall, deps)) as { buying: { kept: boolean; ask?: string } };
    const base = COMPANY_PROFILE as { deliver_to: Array<Record<string, string>> };
    const second = { ...base.deliver_to[0], line1: "9 quai de Bercy", postal_code: "75012" };
    const none = await state();
    expect(none.buying).toEqual({ kept: false, ask: NO_ADDRESS });
    // Kept somewhere it can't be read from: Coach asks all the same, and never says that none is kept.
    const down = { ...deps, coach: { ...deps.coach!, get: (key: string) => key === buyingKey(T) ? Promise.reject(new Error("busy")) : deps.coach!.get(key) } } as Deps;
    expect(((await coachTool("tafs_state", {}, coachCall, down)) as { buying: unknown }).buying).toEqual({ kept: false, ask: UNREAD_ADDRESS });
    expect(UNREAD_ADDRESS).not.toMatch(/no delivery address is kept/i);
    for (const said of [NO_ADDRESS, SEVERAL_ADDRESSES, UNREAD_ADDRESS]) {
      expect(said).toContain("ask the person where what it buys is delivered");
      expect(said).not.toMatch(/Settings|profile/);
    }
    expect((await call("PUT", { profile: { ...base, deliver_to: [base.deliver_to[0], second] }, version: 0 })).status).toBe(200);
    const several = await state();
    expect(several.buying).toEqual({ kept: true, ask: SEVERAL_ADDRESSES });
    expect(JSON.stringify(several)).not.toContain("quai de Bercy");
    expect(JSON.stringify(several)).not.toContain(base.deliver_to[0].line1);
    expect((await call("PUT", { profile: { ...base, deliver_to: [base.deliver_to[0]] }, version: 1 })).status).toBe(200);
    expect((await state()).buying).toEqual({ kept: true });
  });
});

describe("GET and PUT /v1/me/buying", () => {
  it("starts empty, at version 0", async () => {
    const r = await world(BILLING).call("GET");
    expect(r.status).toBe(200);
    expect(r.body.buying).toEqual({ version: 0 });
  });

  it("keeps a change drafted on the version it read, and refuses one drafted on an older one", async () => {
    const { call, coach } = world(BILLING);
    const put = await call("PUT", { profile: COMPANY_PROFILE, version: 0 });
    expect(put.status).toBe(200);
    expect(put.body.buying).toMatchObject({ profile: COMPANY_PROFILE, version: 1, by: "u_ana", at: NOW.toISOString() });
    expect((await call("GET")).body.buying).toEqual(put.body.buying);
    expect(await coach.get(buyingKey(T))).toEqual(put.body.buying);
    const stale = await call("PUT", { profile: COMPANY_PROFILE, version: 0 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("stale");
  });

  it("refuses a profile that isn't one, with the vector's code, and keeps nothing", async () => {
    const { call } = world(BILLING);
    const r = await call("PUT", { profile: { ...(COMPANY_PROFILE as object), documents_to: { kind: "files" } }, version: 0 });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe("documents_files_only");
    expect((await call("GET")).body.buying).toEqual({ version: 0 });
    expect((await call("PUT", { profile: COMPANY_PROFILE })).status).toBe(400);
  });

  it("never freezes: a write that fails keeps nothing, and the next change on the same version goes through", async () => {
    const { call, coach } = world(BILLING);
    const putAt = coach.putAt.bind(coach);
    coach.putAt = async () => { throw new Error("the table didn't answer"); };
    expect((await call("PUT", { profile: COMPANY_PROFILE, version: 0 })).status).toBe(500);
    coach.putAt = putAt;
    expect((await call("PUT", { profile: COMPANY_PROFILE, version: 0 })).status).toBe(200);
    expect(((await call("GET")).body.buying as { version: number }).version).toBe(1);
  });

  it("keeps two changes drafted on the same version as one: the second is stale", async () => {
    const { call } = world(BILLING);
    const [a, b] = await Promise.all([call("PUT", { profile: COMPANY_PROFILE, version: 0 }), call("PUT", { profile: COMPANY_PROFILE, version: 0 })]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it("is for whoever manages billing only: an editor neither reads nor changes it", async () => {
    const { call } = world(["read", "cards.manage"]);
    expect((await call("GET")).status).toBe(403);
    expect((await call("PUT", { profile: COMPANY_PROFILE, version: 0 })).status).toBe(403);
  });

  it("reads the account's kind from KIFF: a personal account may keep its documents in Files", async () => {
    const { call } = world(BILLING, "personal");
    const personal = V.profiles.find((p) => p.ok && !p.company && (p.body as { documents_to: { kind: string } }).documents_to.kind === "files")!.body;
    expect((await call("PUT", { profile: personal, version: 0 })).status).toBe(200);
  });

  it("keeps nothing when KIFF doesn't say whose the account is, rather than keep it under a person's rules", async () => {
    const personal = V.profiles.find((p) => p.ok && !p.company && (p.body as { documents_to: { kind: string } }).documents_to.kind === "files")!.body;
    // No kind in KIFF's answer: the owner hasn't chosen it, which only app.kiff.dev does, so trying again never helps.
    // A company's could pass as a person's Files-only profile, so it's refused with what to do (409).
    for (const kind of [null, ""]) {
      const { call } = world(BILLING, kind);
      const r = await call("PUT", { profile: personal, version: 0 });
      expect(r.status, String(kind)).toBe(409);
      expect(r.body.code).toBe("account_kind_unset");
      expect(r.body.error).toContain("choose that on app.kiff.dev");
      expect((await call("GET")).body.buying).toEqual({ version: 0 });
    }
    // A kind tafs doesn't know yet: refused as unreadable (503), and nothing kept either.
    const { call } = world(BILLING, "partnership");
    const r = await call("PUT", { profile: personal, version: 0 });
    expect(r.status).toBe(503);
    expect(r.body.code).toBeUndefined();
    expect(r.body.error).toContain("the account's kind couldn't be read");
    expect((await call("GET")).body.buying).toEqual({ version: 0 });
  });

  it("answers 503, not account_kind_unset, when KIFF's /v1/me itself fails", async () => {
    const { deps } = world(BILLING, null);
    const down = { ...deps, fetch: (async () => new Response("{}", { status: 503 })) as typeof fetch };
    const r = await handle({ rawPath: "/v1/me/buying", requestContext: { http: { method: "PUT" } }, headers: { authorization: "Bearer ana" },
      body: JSON.stringify({ profile: COMPANY_PROFILE, version: 0 }) }, down);
    expect(r.statusCode).toBeGreaterThanOrEqual(502);
    expect(JSON.parse(r.body).code).not.toBe("account_kind_unset");
  });
});

describe("The characters no field may hold", () => {
  it("is the vector's set, code point for code point, so KIFF refuses what tafs refuses", () => {
    const ranges = (V as unknown as { hidden: [string, string][] }).hidden.map(([a, b]) => [parseInt(a, 16), parseInt(b, 16)] as const);
    const listed = (cp: number) => ranges.some(([a, b]) => cp >= a && cp <= b);
    const differ: string[] = [];
    for (let cp = 0; cp <= 0x10ffff; cp++) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      if (HIDDEN.test(String.fromCodePoint(cp)) !== listed(cp)) differ.push(cp.toString(16));
    }
    expect(differ).toEqual([]);
  });
});

describe("Where a buying taf may file the shop's documents (receipt_place_unsigned)", () => {
  const profile = (documents_to: BuyingProfile["documents_to"]) => ({ ...(COMPANY_PROFILE as BuyingProfile), documents_to });
  const PAY = "browse_pay_h1";
  const upload: VendorPlace = { place: "action", grant: "grt_drive1", action: "drive_upload_file_driv", args: { folder_id: "f1" }, name: "Drive · Invoices 2026" };
  const books: VendorPlace = { place: "action", grant: "grt_books", action: "books_attach_receipt_book", args: {}, name: "Books" };
  const filer: VendorPlace = { place: "taf", taf: "taf_books", name: "Books" };
  const drive = profile({ kind: "drive", connection: "grt_drive1", folder: "Invoices 2026" });

  it("checks nothing for a taf that doesn't buy, or a person's account with no profile kept", () => {
    expect(documentsPlaceUnsigned(profile({ kind: "files" }), true, [], ["drive_upload_file_driv"])).toBeUndefined();
    expect(documentsPlaceUnsigned(undefined, true, [], ["drive_upload_file_driv"])).toBeUndefined();
    expect(documentsPlaceUnsigned(undefined, false, [], [PAY])).toBeUndefined();
  });

  it("refuses a company's buying taf with no profile kept: its documents would go to Files alone", () => {
    expect(documentsPlaceUnsigned(undefined, true, [], [PAY])).toBe("files");
  });

  it("files in the taf's own Files only on a personal account", () => {
    expect(documentsPlaceUnsigned(profile({ kind: "files" }), false, [], [PAY])).toBeUndefined();
    expect(documentsPlaceUnsigned(profile({ kind: "files" }), true, [], [PAY])).toBe("files");
  });

  it("files in a drive or an accounting app only through a place of that connection whose action its Cards grant", () => {
    const DRIVE = ["drive_upload_file_driv", "drive_list_files_driv"];
    expect(documentsPlaceUnsigned(drive, true, [upload], [PAY, "DRIVE_UPLOAD_FILE_DRIV"], DRIVE)).toBeUndefined();
    // No place, the action not on its Cards, another connection's place, or the pay itself as the place.
    expect(documentsPlaceUnsigned(drive, true, [], [PAY, "drive_upload_file_driv"], DRIVE)).toBe("drive");
    expect(documentsPlaceUnsigned(drive, true, [upload], [PAY], DRIVE)).toBe("drive");
    expect(documentsPlaceUnsigned(drive, true, [{ ...upload, grant: "grt_drive2" }], [PAY, "drive_upload_file_driv"], DRIVE)).toBe("drive");
    // A Card grants an action by name only: the place's action must be one of this connection's tools as planque
    // lists them, whatever its name looks like.
    expect(documentsPlaceUnsigned(drive, true, [{ ...upload, action: "drive_upload_file_othr" }], [PAY, "drive_upload_file_othr"], DRIVE)).toBe("drive");
    expect(documentsPlaceUnsigned(drive, true, [{ ...upload, action: "drive_upload_file_driv2" }], [PAY, "drive_upload_file_driv2"], DRIVE)).toBe("drive");
    expect(documentsPlaceUnsigned(drive, true, [upload], [PAY, "drive_upload_file_driv"])).toBe("drive");
    // planque keeps a tool's plain name until another connection holds it: one Drive connection's upload is
    // drive_upload_file, its own, though "_file" reads like a connection's four letters.
    expect(documentsPlaceUnsigned(drive, true, [{ ...upload, action: "drive_upload_file" }], [PAY, "drive_upload_file"], ["drive_upload_file"])).toBeUndefined();
    expect(documentsPlaceUnsigned(drive, true, [{ ...upload, action: "drive_upload_file" }], [PAY, "drive_upload_file"], DRIVE)).toBe("drive");
    // Two connections whose ids share four letters: each one's numbered tools are its own, by planque's list.
    expect(documentsPlaceUnsigned(drive, true, [{ ...upload, action: "drive_upload_file_driv2" }], [PAY, "drive_upload_file_driv2"], ["drive_upload_file_driv2"])).toBeUndefined();
    expect(documentsPlaceUnsigned(profile({ kind: "drive", connection: "grt_h1", folder: "x" }), true, [{ ...upload, grant: "grt_h1", action: PAY }], [PAY], [PAY])).toBe("drive");
    const app = profile({ kind: "accounting", connection: "grt_books" });
    expect(documentsPlaceUnsigned(app, true, [books], [PAY, "books_attach_receipt_book"], ["books_attach_receipt_book"])).toBeUndefined();
    expect(documentsPlaceUnsigned(app, true, [upload], [PAY, "drive_upload_file_driv"], ["books_attach_receipt_book"])).toBe("accounting");
  });

  it("hands them to another taf only when that taf is one of the version's places", () => {
    const handed = profile({ kind: "taf", taf: "taf_books" });
    expect(documentsPlaceUnsigned(handed, true, [filer], [PAY])).toBeUndefined();
    expect(documentsPlaceUnsigned(handed, true, [{ ...filer, taf: "taf_other" }], [PAY])).toBe("taf");
    expect(documentsPlaceUnsigned(handed, true, [], [PAY])).toBe("taf");
  });
});

function taf(id: string, name: string, extra: Partial<Taf> = {}): Taf {
  return { id, name, job: "custom", kiffAgent: `agent_${id}`, nameClaim: `claim_${id}`, created: NOW.toISOString(), ...extra };
}

describe("GET /v1/me/buying/places", () => {
  const PLACES = "/v1/me/buying/places";
  const accounts = () => ({
    connections: [
      // An app made for a live taf, by its grant: listed with the app's title and the taf.
      { agent: "agent_invoices", vendor: "drive.example", title: "Example Drive", kind: "provider", status: "connected", grant: "g_drive1" },
      { agent: "agent_invoices", vendor: "books.example", kind: "key", status: "connected", grant: "g_books1" },
      // Not apps: a browser and a site's sign-in can't take a document.
      { agent: "agent_invoices", vendor: "shop.example", kind: "browser", status: "connected", grant: "g_browser" },
      { agent: "agent_invoices", vendor: "shop.example", kind: "vendor_sign_in", status: "connected", grant: "g_site" },
      // No grant id, or one that isn't a token: left out, never guessed.
      { agent: "agent_invoices", vendor: "old.example", kind: "provider", status: "connected" },
      { agent: "agent_invoices", vendor: "odd.example", kind: "provider", status: "connected", grant: "g with space" },
      // The same grant twice is listed once.
      { agent: "agent_invoices", vendor: "drive.example", title: "Example Drive", kind: "provider", status: "connected", grant: "g_drive1" },
      // A taf being removed, the account's Coach, or an agent tafs cloud doesn't hold: none is a place.
      { agent: "agent_gone", vendor: "drive.example", kind: "provider", status: "connected", grant: "g_gone" },
      { agent: "agent_coach", vendor: "drive.example", kind: "provider", status: "connected", grant: "g_coach" },
      { agent: "agent_elsewhere", vendor: "drive.example", kind: "provider", status: "connected", grant: "g_elsewhere" },
    ],
  });
  async function seeded(p: PlanqueWorld, capabilities = BILLING, kind: "company" | "personal" = "company") {
    const w = world(capabilities, kind, p);
    await w.tafs.put(T, taf("invoices", "Invoices"));
    await w.tafs.put(T, taf("orders", "Orders"));
    await w.tafs.put(T, taf("gone", "Gone", { removing: true }));
    await w.tafs.put(T, taf("coach", "Coach", { job: "setup" }));
    return w;
  }

  it("lists the tafs the PUT takes, the app connections by grant, and whether the account is a company", async () => {
    const p: PlanqueWorld = { body: accounts(), calls: [] };
    const { call } = await seeded(p);
    const r = await call("GET", undefined, PLACES);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      places: {
        company: true,
        tafs: [{ id: "invoices", name: "Invoices" }, { id: "orders", name: "Orders" }],
        connections: [{ grant: "g_drive1", name: "Example Drive", taf: "invoices" }, { grant: "g_books1", name: "books.example", taf: "invoices" }],
      },
    });
    // One read of planque, with the person's own session, and nothing else: no sweep, no device sync.
    expect(p.calls).toEqual(["https://planque.test/v1/accounts/t_acme/connections"]);
    contract("buying-places", "GET /v1/me/buying/places for whoever manages billing: what Settings → Buying offers to choose from. `tafs` is exactly the set PUT /v1/me/buying takes for `documents_to: {kind: \"taf\"}`; `connections` are the account's app connections by grant id, for `drive` and `accounting`, each with the taf it was made for; absent when planque couldn't be read, `[]` when there are none; `company` is whether the account's documents must leave Files.", r.body);
  });

  it("offers every taf the PUT takes, and only those", async () => {
    const { call, tafs, deps } = await seeded({ body: accounts(), calls: [] });
    const listed = ((await call("GET", undefined, PLACES)).body.places as { tafs: Array<{ id: string }> }).tafs.map((t) => t.id);
    expect(listed).toEqual(buyingTafs(await tafs.list(T)).map((t) => t.id));
    const company = COMPANY_PROFILE as { documents_to: unknown };
    for (const t of ["invoices", "orders", "gone", "coach", "nobody"]) {
      const put = await call("PUT", { profile: { ...company, documents_to: { kind: "taf", taf: t } }, version: 0 });
      expect(put.status === 200, t).toBe(listed.includes(t));
      if (put.status === 200) await deps.coach!.remove(buyingKey(T));
    }
  });

  it("leaves the connections out when planque can't say, never answering none", async () => {
    // planque's answer to a session it shows no grant ids to is the same list without `grant`: unread, not none.
    const noIds = { connections: accounts().connections.map(({ grant: _, ...c }) => c) };
    for (const p of [{ status: 503, calls: [] }, { body: { connections: "no" }, calls: [] }, { body: {}, calls: [] }, { body: noIds, calls: [] }] as PlanqueWorld[]) {
      const r = await (await seeded(p)).call("GET", undefined, PLACES);
      expect(r.status).toBe(200);
      expect(r.body.places).toEqual({ company: true, tafs: [{ id: "invoices", name: "Invoices" }, { id: "orders", name: "Orders" }] });
    }
    const none = await (await seeded({ body: { connections: [] }, calls: [] })).call("GET", undefined, PLACES);
    expect((none.body.places as { connections: unknown[] }).connections).toEqual([]);
  });

  it("says a personal account isn't a company", async () => {
    const r = await (await seeded({ body: { connections: [] }, calls: [] }, BILLING, "personal")).call("GET", undefined, PLACES);
    expect((r.body.places as { company: boolean }).company).toBe(false);
  });

  it("is for whoever manages billing only, and reads nothing from planque for anyone else", async () => {
    const p: PlanqueWorld = { body: accounts(), calls: [] };
    const { call } = await seeded(p, ["read", "cards.manage"]);
    expect((await call("GET", undefined, PLACES)).status).toBe(403);
    expect(p.calls).toEqual([]);
    expect((await (await seeded({ body: accounts(), calls: [] })).call("PUT", {}, PLACES)).status).not.toBe(200);
  });
});
