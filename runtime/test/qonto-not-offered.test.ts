import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectError, isQonto, listApps, QONTO_NOT_OFFERED, startApp } from "../src/cloud/connect.js";
import { bankLine } from "../src/cloud/connections.js";
import { CONNECTS_TODAY, connectsFor, connectsToday } from "../src/cloud/recipes.js";

/*
 * Qonto is offered to no account: tafs offers no bank connection. No account is shown it to
 * start, none can start it, no recipe needs it, and Coach is told it isn't available. A Qonto connection an account
 * already has stays listed, so the owner can see and remove it. planque refuses it too; this is what tafs shows.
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

describe("Qonto, offered to no account", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("knows Qonto by its vendor or its entry's slug, and nothing else", () => {
    expect([isQonto("qonto@1"), isQonto("connector:pd:qonto"), isQonto("x@1", "Qonto"), isQonto("x", "q onto")]).toEqual([true, true, true, true]);
    expect([isQonto("qontobank@1"), isQonto("stripe@1", "Stripe")]).toEqual([false, false]);
    // planque's catalog's own entries for Qonto (deploy/catalog.json), with no vendor beside them, as startApp gets them.
    expect(["qonto-key@1", "qonto-key@2", "qonto-sandbox@1"].map((e) => isQonto(e))).toEqual([true, true, true]);
    expect(["qontobank-key@1", "my-qonto@1", "quonto@1"].map((e) => isQonto(e))).toEqual([false, false, false]);
  });

  it("isn't listed to start on any account, whatever the old setting says, but one it has already stays listed, to see and remove", async () => {
    const had = { ...QONTO, state: "connected", grant: "g_old" };
    const { fetchFn } = catalog([QONTO, STRIPE]);
    // The setting that once offered it to listed accounts, or to all while unset, offers it to none.
    for (const v of ["", OWNER, "off"]) {
      vi.stubEnv("TAFS_QONTO_ACCOUNTS", v);
      for (const account of [OWNER, CUSTOMER]) expect((await listApps(fetchFn, PLANQUE, account, "tok", "")).apps.map((a) => a.vendor), `${v} ${account}`).toEqual(["Stripe"]);
    }
    // Known by its vendor too: an entry whose slug doesn't say Qonto, with Qonto as its vendor, isn't listed to start either.
    const byVendor = catalog([{ ...QONTO, entry: "invoices-key@1" }, STRIPE]);
    expect((await listApps(byVendor.fetchFn, PLANQUE, OWNER, "tok", "")).apps.map((a) => a.entry)).toEqual(["stripe@1"]);
    const kept = catalog([had, STRIPE]);
    expect((await listApps(kept.fetchFn, PLANQUE, OWNER, "tok", "")).apps.map((a) => [a.vendor, a.state])).toEqual([["Qonto", "connected"], ["Stripe", "available"]]);
  });

  it("isn't started on any account: refused before planque is asked", async () => {
    vi.stubEnv("TAFS_QONTO_ACCOUNTS", OWNER);
    const { fetchFn, asked } = catalog([]);
    for (const account of [OWNER, CUSTOMER]) {
      await expect(startApp(fetchFn, PLANQUE, account, "tok", "qonto@1", "refunds-x")).rejects.toEqual(new ConnectError(400, QONTO_NOT_OFFERED));
      // A direct start of the catalog's real entries is refused too, before planque is asked.
      for (const entry of ["qonto-key@1", "qonto-key@2", "qonto-sandbox@1"]) {
        await expect(startApp(fetchFn, PLANQUE, account, "tok", entry, "refunds-x"), entry).rejects.toEqual(new ConnectError(400, QONTO_NOT_OFFERED));
      }
    }
    expect(asked).toEqual([]);
    expect(QONTO_NOT_OFFERED).toBe("Qonto isn't available on tafs");
    expect(await startApp(fetchFn, PLANQUE, CUSTOMER, "tok", "stripe@1", "refunds-x")).toEqual({ grant: { id: "g_1" } });
  });

  it("is needed by no recipe it would offer, even where planque's catalog marks it proved", () => {
    const needsQonto = { connections: [["qonto"], ["stripe"]] };
    expect(CONNECTS_TODAY.has("qonto")).toBe(false);
    expect(connectsToday(needsQonto, connectsFor(CONNECTS_TODAY))).toBe(false);
    expect(connectsToday(needsQonto, connectsFor(new Set([...CONNECTS_TODAY, "qonto"])))).toBe(false);
    expect(connectsToday({ connections: [["stripe"]] }, connectsFor(CONNECTS_TODAY))).toBe(true);
  });

  it("tells Coach it isn't available, nor a bank's data in its place", () => {
    const line = bankLine().join(" ");
    expect(line).toContain("(Qonto, Wise): tafs connects to none, so never propose one, a sign-in to it, or its transactions or a statement in its place.");
    expect(line).not.toContain("exports a statement");
    // Asked for one, it says what's so (24 Dec: "another bank that tafs supports", and that a statement can't be read).
    expect(line).toContain("say plainly that tafs connects to none of them, never that it takes another.");
    expect(line).toContain("A file they put in the chat themselves is read as any other: never say it can't be.");
  });
});
