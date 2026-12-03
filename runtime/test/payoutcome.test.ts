import { describe, expect, it } from "vitest";
import type { PayView, Run } from "../src/cloud/agents.js";
import { type Deps, sweepPays, type Taf } from "../src/cloud/handler.js";
import { ownerWords } from "../src/cloud/improve.js";
import { PAY_FIRST_MS, PAY_LAST_MS, PAY_READ_WINDOW_MS, payInput, payLine, payLineIn, paysOf, payStep, readsNow, shopOf, shownPayLine } from "../src/cloud/payoutcome.js";
import { memoryCoach } from "./fakes.js";

const MIN = 60_000;
const view = (v: Partial<PayView>): PayView => ({ proposal: "inv_1", status: "sending", asked: false, ...v });

describe("a pay's outcome: when it's read, and what's said", () => {
  it("reads once in the +4 window and once in the +16 one, never between or after", () => {
    const at = (m: number) => readsNow(m * MIN);
    expect([0, 3.9, 4, 8.9, 9, 15.9, 16, 20.9, 21, 60].map(at)).toEqual([false, false, true, true, false, false, true, true, false, false]);
    expect(PAY_FIRST_MS + PAY_READ_WINDOW_MS).toBeLessThan(PAY_LAST_MS);
  });

  it("says done and not bought with a push, KIFF's question and look without one, and waits on sending before +16", () => {
    const early = 5 * MIN, late = 17 * MIN;
    expect(payStep(undefined, late)).toEqual({ act: false });
    expect(payStep(view({ status: "done", money: "captured" }), early)).toEqual({ act: true, line: "captured", push: true });
    expect(payStep(view({ status: "done", money: "authorized" }), early)).toEqual({ act: true, line: "authorized", push: true });
    expect(payStep(view({ status: "done", money: "differs" }), early)).toEqual({ act: true, line: "differs", push: true });
    expect(payStep(view({ status: "done" }), early)).toEqual({ act: true, line: "bought", push: true });
    expect(payStep(view({ status: "refused_by_tool" }), early)).toEqual({ act: true, line: "not_bought", push: true });
    expect(payStep(view({ status: "unknown", asked: true }), early)).toEqual({ act: true, line: "asked", push: false });
    expect(payStep(view({ status: "unknown" }), early)).toEqual({ act: false });
    expect(payStep(view({ status: "unknown" }), late)).toEqual({ act: true, line: "look", push: false });
    expect(payStep(view({ status: "sending" }), early)).toEqual({ act: false });
    expect(payStep(view({ status: "sending" }), late)).toEqual({ act: true, line: "look", push: false });
  });

  it("takes a run's checkout pays by their invocation, and no other call", () => {
    const run = { done: [
      { tool: "browse_pay", invocation: "inv_1", input: { url: "https://www.shop.example/checkout" } },
      { tool: "browse_pay_k3f9", invocation: "inv_2", input: {} },
      { tool: "browse_pay" },
      { tool: "refund_charge", invocation: "inv_3" },
    ] } as unknown as Run;
    expect(paysOf(run).map((p) => p.proposal)).toEqual(["inv_1", "inv_2"]);
    expect(shopOf({ url: "https://www.Shop.example/checkout?x=1" })).toBe("shop.example");
    expect(shopOf({ url: "not a url" })).toBeUndefined();
    expect(shopOf(undefined)).toBeUndefined();
    expect(payLine("not_bought", undefined, "en")).toBe("Not bought: the shop didn't take the order.");
    expect(payLine("captured", "shop.example", "en")).toContain("Bought: shop.example took the order");
  });

  it("carries the fixed line in the turn's input, hidden from the chat, and shows it whenever the turn's words lack it", () => {
    const line = payLine("differs", "shop.example", "en");
    const input = payInput("inv_1", line);
    expect(payLineIn(input)).toBe(line);
    expect(payLineIn(`The owner says: ${input}`)).toBeUndefined();
    expect(payLineIn("[kiff pay outcome inv_1] no line here")).toBeUndefined();
    expect(ownerWords(input)).toBe("");
    expect(input).not.toMatch(/[€$£]|\d+[.,]\d\d/);
    expect(shownPayLine(`${line} I can open the Record for you.`, line)).toBe(`${line} I can open the Record for you.`);
    expect(shownPayLine("All good, it went through!", line)).toBe(line);
  });
});

const T = "t_acme";
const RAE = "taf-aaaa0000000000000000";
const NOW = new Date("2026-12-03T15:00:00Z");

/** A taf that can pay a checkout, one ended run with one checkout pay, and a KIFF answer per proposal. */
function sweepWorld(o: { ended?: number; status?: string; taf?: Partial<Taf>; halted?: boolean } = {}) {
  const taf: Taf = { id: RAE, name: "Rae", job: "buying", kiffAgent: "rae", nameClaim: "c", created: "2026-11-01T09:00:00Z", tools: ["browse_pay"], ...o.taf };
  const run = {
    id: "run_1", agent: RAE, session: "ses_1", status: o.status ?? "COMPLETED", trigger: "", cost_micro_usd: 0, turns: 1, created: NOW.toISOString(),
    updated: new Date(NOW.getTime() - (o.ended ?? 5) * MIN).toISOString(),
    done: [{ tool: "browse_pay", invocation: "inv_1", input: { url: "https://shop.example/pay" } }, { tool: "search", invocation: "inv_9" }],
  } as unknown as Run;
  const pays = new Map<string, PayView | Error>();
  const read: string[] = [];
  const started: Array<{ input: string; at: unknown }> = [];
  const pushed: unknown[] = [];
  const coach = memoryCoach(() => NOW);
  const deps = {
    now: () => NOW,
    coach,
    tafs: { tenants: async () => [T], list: async () => [taf] },
    agents: {
      runs: async () => [run],
      payOf: async (_t: string, _a: string, _r: string, p: string) => {
        read.push(p);
        const v = pays.get(p);
        if (v instanceof Error) throw v;
        return v;
      },
      halted: async () => ({ halted: o.halted ?? false }),
      startRun: async (_t: string, _a: string, input: string, at: unknown) => { started.push({ input, at }); return { id: "run_2" }; },
    },
    push: { get: async () => ({ devices: [{ token: "a".repeat(64), answers: true }], secrets: [] }), removeDevice: async () => undefined },
    apns: { send: async (_d: unknown, n: unknown) => { pushed.push(n); return "sent" as const; } },
  } as unknown as Deps;
  return { deps, pays, read, started, pushed, run, coach };
}

describe("the pays sweep", () => {
  it("says a done pay once, in its own chat with no tool, with a push that names no amount and no shop", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toEqual([{ tenant: T, taf: RAE, proposal: "inv_1", line: "captured", push: true }]);
    expect(w.read).toEqual(["inv_1"]);
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.at).toEqual({ session: "ses_1", noTools: true, dedupKey: "pay:inv_1", source: "pay:inv_1" });
    expect(payLineIn(w.started[0]!.input)).toBe(payLine("captured", "shop.example", "en"));
    expect(w.pushed).toHaveLength(1);
    const body = JSON.stringify(w.pushed[0]);
    expect(body).toContain("A payment's outcome is in.");
    expect(body).not.toContain("shop.example");
    // The next sweep in the same window, or two at once: "outcome seen" is claimed once.
    expect(await sweepPays(w.deps)).toEqual([]);
    expect(w.started).toHaveLength(1);
  });

  it("says a payment that differs from what was authorized as one to check, never as gone through", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "done", money: "differs" }));
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["differs", true]]);
    const said = payLineIn(w.started[0]!.input)!;
    expect(said).toMatch(/^Check this payment: shop\.example took a payment that doesn't match what was authorized on the card\./);
    expect(said).not.toContain("went through");
    expect(said).not.toMatch(/^Bought/);
    expect(JSON.stringify(w.pushed[0])).toContain("Check a payment.");
  });

  it("says a done pay with no money word as bought, and nothing about the money", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "done" }));
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["bought", true]]);
    expect(payLineIn(w.started[0]!.input)).toBe("Bought: shop.example took the order. Look in the Record for its payment.");
    expect(JSON.stringify(w.pushed[0])).toContain("A payment's outcome is in.");
  });

  it("acts once when two sweeps read the same pay at once", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "refused_by_tool" }));
    const [a, b] = await Promise.all([sweepPays(w.deps), sweepPays(w.deps)]);
    expect(a.length + b.length).toBe(1);
    expect(w.started).toHaveLength(1);
    expect(w.pushed).toHaveLength(1);
  });

  it("records nothing when the read fails or KIFF has no word, so the next read tries again", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", new Error("kiff is down"));
    expect(await sweepPays(w.deps)).toEqual([]);
    w.pays.delete("inv_1");
    expect(await sweepPays(w.deps)).toEqual([]);
    w.pays.set("inv_1", view({ status: "done", money: "authorized" }));
    expect((await sweepPays(w.deps)).map((s) => s.line)).toEqual(["authorized"]);
  });

  it("waits on a pay still sending at +4, and at +16 says look, with no push", async () => {
    const w = sweepWorld({ ended: 5 });
    w.pays.set("inv_1", view({ status: "sending" }));
    expect(await sweepPays(w.deps)).toEqual([]);
    const late = sweepWorld({ ended: 17 });
    late.pays.set("inv_1", view({ status: "sending" }));
    expect(await sweepPays(late.deps)).toEqual([{ tenant: T, taf: RAE, proposal: "inv_1", line: "look", push: false }]);
    expect(late.pushed).toEqual([]);
    expect(late.started).toHaveLength(1);
  });

  it("says KIFF asked the owner with no push of its own", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "unknown", asked: true }));
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["asked", false]]);
    expect(w.pushed).toEqual([]);
  });

  it("reads nothing outside the windows, for a run still going, or for a taf that can't pay a checkout", async () => {
    for (const w of [sweepWorld({ ended: 2 }), sweepWorld({ ended: 10 }), sweepWorld({ ended: 30 }), sweepWorld({ status: "RUNNING" }), sweepWorld({ taf: { tools: ["search"] } })]) {
      w.pays.set("inv_1", view({ status: "done", money: "captured" }));
      expect(await sweepPays(w.deps)).toEqual([]);
      expect(w.read).toEqual([]);
    }
  });

  it("does nothing for a removed, paused or halted taf", async () => {
    for (const w of [sweepWorld({ taf: { removing: true } as Partial<Taf> }), sweepWorld({ taf: { paused: true } as Partial<Taf> }), sweepWorld({ halted: true })]) {
      w.pays.set("inv_1", view({ status: "done", money: "captured" }));
      expect(await sweepPays(w.deps)).toEqual([]);
      expect(w.started).toEqual([]);
      expect(w.pushed).toEqual([]);
    }
  });
});
