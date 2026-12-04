import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HIDDEN } from "../src/cloud/brand.js";
import { type BuyingProfile, BuyingRefusal, buyingKey, closeLine, type Closing, documentsPlaceUnsigned, keptInFilesLine, moneyOf, profileOf, sentLine } from "../src/cloud/buying.js";
import type { VendorPlace } from "../src/cloud/places.js";
import { coachTool, type Deps, handle, type HTTPEvent } from "../src/cloud/handler.js";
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

function world(capabilities: string[], accountKind: "company" | "personal" = "company") {
  const clock = NOW;
  const agents = fakeAgents(() => clock);
  const coach = memoryCoach(() => clock);
  const tafs = memoryTafs();
  const me = { tenant_id: T, subject: "u_ana", api_key: false, capabilities, account_kind: accountKind };
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: (async (url: string, init?: RequestInit) => {
      if (String(((init?.headers ?? {}) as Record<string, string>).authorization ?? "") !== "Bearer ana") return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/me")) return new Response(JSON.stringify(me), { status: 200 });
      return new Response("{}", { status: 404 });
    }) as typeof fetch,
    now: () => clock, coach, kiffBase: "https://api.test",
    events: { add: async () => undefined, list: async () => [] },
  };
  const call = async (method: string, body?: unknown) => {
    const event: HTTPEvent = {
      rawPath: "/v1/me/buying", requestContext: { http: { method } },
      headers: { authorization: "Bearer ana" }, body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  return { call, coach, deps };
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
    expect(before.buying.ask).toMatch(/^Before drafting a taf that buys, ask for the buying profile/);
    expect(before.buying.ask).toContain("Settings → Buying");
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

  it("checks nothing for a taf that doesn't buy, or an account with no profile kept", () => {
    expect(documentsPlaceUnsigned(profile({ kind: "files" }), true, [], ["drive_upload_file_driv"])).toBeUndefined();
    expect(documentsPlaceUnsigned(undefined, true, [], [PAY])).toBeUndefined();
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
