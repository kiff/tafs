import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectError, isQonto, listApps, QONTO_NOT_OFFERED, qontoOffered, startApp } from "../src/cloud/connect.js";
import { qontoLine } from "../src/cloud/connections.js";
import { CONNECTS_TODAY, connectsFor, connectsToday } from "../src/cloud/recipes.js";

/*
 * Qonto at launch is offered to the owner's account only (TAFS_QONTO_ACCOUNTS): any other account isn't shown it to
 * start, can't start it, isn't offered its recipes, and Coach is told it isn't available, so customers match payouts
 * from a statement they upload instead. planque refuses it too; this is what tafs shows.
 */

const OWNER = "t_owner";
const CUSTOMER = "t_customer";
const PLANQUE = "https://planque.example";

function catalog(entries: unknown[]) {
  const asked: string[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${String(url)}`);
    if (String(url).includes("/grants")) return new Response(JSON.stringify({ grant: { id: "g_1" } }), { status: 200 });
    return new Response(JSON.stringify({ entries }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchFn, asked };
}
const QONTO = { entry: "qonto@1", vendor: "Qonto", title: "Qonto invoicing: reads", how: "oauth", state: "available" };
const STRIPE = { entry: "stripe@1", vendor: "Stripe", title: "Stripe", how: "oauth", state: "available" };

describe("Qonto, offered to the owner's account only", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is offered as before while unset, to no account when off, and to the listed accounts only", () => {
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", "");
    expect(qontoOffered(CUSTOMER)).toBe(true);
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", "off");
    expect([qontoOffered(OWNER), qontoOffered(CUSTOMER)]).toEqual([false, false]);
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", ` ${OWNER} ; t_test `);
    expect([qontoOffered(OWNER), qontoOffered("t_test"), qontoOffered(CUSTOMER), qontoOffered(undefined)]).toEqual([true, true, false, false]);
  });

  it("knows Qonto by its vendor or its entry's slug, and nothing else", () => {
    expect([isQonto("qonto@1"), isQonto("connector:pd:qonto"), isQonto("x@1", "Qonto"), isQonto("x", "q onto")]).toEqual([true, true, true, true]);
    expect([isQonto("qontobank@1"), isQonto("stripe@1", "Stripe")]).toEqual([false, false]);
    // planque's catalog's own entries for Qonto (deploy/catalog.json), with no vendor beside them, as startApp gets them.
    expect(["qonto-key@1", "qonto-key@2", "qonto-sandbox@1"].map((e) => isQonto(e))).toEqual([true, true, true]);
    expect(["qontobank-key@1", "my-qonto@1", "quonto@1"].map((e) => isQonto(e))).toEqual([false, false, false]);
  });

  it("isn't listed to start on another account, but one it has already stays listed, to see and remove", async () => {
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", OWNER);
    const had = { ...QONTO, state: "connected", grant: "g_old" };
    const { fetchFn } = catalog([QONTO, STRIPE]);
    expect((await listApps(fetchFn, PLANQUE, OWNER, "tok", "")).apps.map((a) => a.vendor)).toEqual(["Stripe", "Qonto"]);
    expect((await listApps(fetchFn, PLANQUE, CUSTOMER, "tok", "")).apps.map((a) => a.vendor)).toEqual(["Stripe"]);
    const kept = catalog([had, STRIPE]);
    expect((await listApps(kept.fetchFn, PLANQUE, CUSTOMER, "tok", "")).apps.map((a) => [a.vendor, a.state])).toEqual([["Qonto", "connected"], ["Stripe", "available"]]);
  });

  it("isn't started on another account: refused before planque is asked", async () => {
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", OWNER);
    const { fetchFn, asked } = catalog([]);
    await expect(startApp(fetchFn, PLANQUE, CUSTOMER, "tok", "qonto@1", "refunds-x")).rejects.toEqual(new ConnectError(400, QONTO_NOT_OFFERED));
    // A direct start of the catalog's real entries is refused there too, before planque is asked.
    for (const entry of ["qonto-key@1", "qonto-key@2", "qonto-sandbox@1"]) {
      await expect(startApp(fetchFn, PLANQUE, CUSTOMER, "tok", entry, "refunds-x"), entry).rejects.toEqual(new ConnectError(400, QONTO_NOT_OFFERED));
    }
    expect(asked).toEqual([]);
    expect(await startApp(fetchFn, PLANQUE, OWNER, "tok", "qonto@1", "refunds-x")).toEqual({ grant: { id: "g_1" } });
    expect(await startApp(fetchFn, PLANQUE, CUSTOMER, "tok", "stripe@1", "refunds-x")).toEqual({ grant: { id: "g_1" } });
  });

  it("offers its recipes only where it's offered", () => {
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", OWNER);
    const payouts = { connections: [["qonto"], ["stripe"]] };
    expect(connectsToday(payouts, connectsFor(CONNECTS_TODAY, OWNER))).toBe(true);
    expect(connectsToday(payouts, connectsFor(CONNECTS_TODAY, CUSTOMER))).toBe(false);
    expect(connectsToday({ connections: [["stripe"]] }, connectsFor(CONNECTS_TODAY, CUSTOMER))).toBe(true);
  });

  it("tells Coach it isn't available, and how payouts are matched instead; nothing where it's offered", () => {
    expect(qontoLine(true)).toEqual([]);
    const [line] = qontoLine(false);
    expect(line).toMatch(/^- Qonto: not available on this account yet: never propose it or a sign-in to it\./);
    expect(line).toContain("the owner exports a statement from their bank and attaches it in the taf's chat; the taf reads only that file.");
  });
});
