import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AgentsError, type PayView, type Run } from "../src/cloud/agents.js";
import { type Deps, sweepPays, type Taf } from "../src/cloud/handler.js";
import { ownerWords } from "../src/cloud/improve.js";
import { PAY_ENDED, PAY_ENDED_CHANGED, PAY_FIRST_MS, PAY_LAST_MS, PAY_LINE_KINDS, PAY_LINES, PAY_LOOK_MS, PAY_PAID_LINES, paidLine, payInput, payKeys, payLine, payLineIn, payProposalIn, paysOf, paySource, payStep, payViewOf, readsNow, shopOf } from "../src/cloud/payoutcome.js";
import { FULL_LANGUAGES, LANGUAGES } from "../src/cloud/words/index.js";
import { memoryCoach, runSourceOK } from "./fakes.js";

const MIN = 60_000;
const view = (v: Partial<PayView>): PayView => ({ proposal: "inv_1", status: "sending", asked: false, ...v });

describe("a pay's outcome: when it's read, and what's said", () => {
  it("reads every sweep from +4 minutes for a day, so a missed sweep loses nothing", () => {
    const at = (m: number) => readsNow(m * MIN);
    expect([0, 3.9, 4, 9, 16, 21, 60, 23 * 60, 24 * 60, 30 * 60].map(at)).toEqual([false, false, true, true, true, true, true, true, false, false]);
    expect(PAY_FIRST_MS).toBeLessThan(PAY_LOOK_MS);
    expect(PAY_LOOK_MS).toBeLessThan(PAY_LAST_MS);
  });

  it("says captured, differs and not bought as final, authorized and no money word as bought, both with a push, and the rest as interim", () => {
    const early = 5 * MIN, late = 17 * MIN;
    const final = (line: string, push = true) => ({ act: true, line, push, slot: "final" });
    const bought = (line: string) => ({ act: true, line, push: true, slot: "bought" });
    const interim = (line: string) => ({ act: true, line, push: false, slot: "interim" });
    expect(payStep(view({ status: "done", money: "captured" }), early)).toEqual(final("captured"));
    expect(payStep(view({ status: "done", money: "differs" }), early)).toEqual(final("differs"));
    expect(payStep(view({ status: "refused_by_tool" }), early)).toEqual(final("not_bought"));
    // Authorized is before the shop captures, and an over-capture can only come then: it's said, and the reads go on.
    expect(payStep(view({ status: "done", money: "authorized" }), early)).toEqual(bought("authorized"));
    expect(payStep(view({ status: "done" }), early)).toEqual(bought("bought"));
    expect(payStep(view({ status: "unknown", asked: true }), early)).toEqual(interim("asked"));
    // No settled word: nothing before +16, then look in the Record, whatever the read gave (a failed read included).
    for (const v of [view({ status: "unknown" }), view({ status: "sending" }), undefined]) {
      expect(payStep(v, early)).toEqual({ act: false });
      expect(payStep(v, late)).toEqual(interim("look"));
    }
    // After "Bought": captured settles it with no second push, differs is still said with its push, and nothing interim is.
    expect(payStep(view({ status: "done", money: "captured" }), late, true)).toEqual(final("settled", false));
    expect(payStep(view({ status: "done", money: "differs" }), late, true)).toEqual(final("differs"));
    for (const v of [view({ status: "done", money: "authorized" }), view({ status: "done" }), view({ status: "unknown", asked: true }), view({ status: "sending" }), undefined]) {
      expect(payStep(v, late, true)).toEqual({ act: false });
    }
    // A word that isn't KIFF's reads as no word, so a later change upstream never reaches the owner as a broken line.
    for (const v of [{ status: "settled" }, { status: "done", money: "refunded" }, { status: 3 }, null]) {
      expect(payViewOf(v as unknown as PayView)).toBeUndefined();
      expect(payStep(v as unknown as PayView, early)).toEqual({ act: false });
      expect(payStep(v as unknown as PayView, late)).toEqual(interim("look"));
    }
  });

  it("says why a pay bought nothing only from a step on the list, on a refused pay, and words it from the code", () => {
    const final = (line: string) => ({ act: true, line, push: true, slot: "final" });
    // The checkout wasn't the one approved by the time of the pay: its own line.
    for (const ended of ["checkout_changed", "checkout_differs"]) {
      expect(payViewOf(view({ status: "refused_by_tool", ended }))?.ended).toBe(ended);
      expect(payStep(view({ status: "refused_by_tool", ended }), 5 * MIN)).toEqual(final("not_bought_changed"));
    }
    // Any other step, none, or anything that isn't a step: the line that's true for every reason.
    for (const ended of [undefined, "card_unread", "fill", "address", "issuer_check", "not_used_in_time", "Declined: 4242 4242 4242 4242",
      "checkout_changed\n", " checkout_changed", "CHECKOUT_CHANGED", "x".repeat(10_000), 7]) {
      const v = payViewOf(view({ status: "refused_by_tool", ended: ended as string }));
      expect(v?.status).toBe("refused_by_tool");
      if (typeof ended === "string" && ["card_unread", "fill", "address"].includes(ended)) expect(v?.ended).toBe(ended);
      else expect(v).not.toHaveProperty("ended");
      expect(payStep(view({ status: "refused_by_tool", ended: ended as string }), 5 * MIN)).toEqual(final("not_bought"));
    }
    // A step on any other status is dropped, and the word stands as KIFF gave it.
    for (const v of [view({ status: "done", money: "captured", ended: "checkout_changed" }), view({ status: "unknown", asked: true, ended: "fill" }),
      view({ status: "sending", ended: "checkout_changed" })]) {
      expect(payViewOf(v)).toBeDefined();
      expect(payViewOf(v)).not.toHaveProperty("ended");
    }
    expect(payStep(view({ status: "done", money: "captured", ended: "checkout_changed" }), 5 * MIN)).toEqual(final("captured"));
    // The list is KIFF's and planque's, 27 steps; the changed line takes two of them.
    expect(PAY_ENDED.size).toBe(27);
    expect([...PAY_ENDED_CHANGED].every((s) => PAY_ENDED.has(s))).toBe(true);
    // No line says the shop refused: it may never have been asked.
    for (const k of ["not_bought", "not_bought_changed"] as const) expect(payLine(k, "shop.example", "en")).not.toMatch(/take|took|refus/);
  });

  it("keeps the steps of the shared list, contracts/pay-ended.json, and drops each value it lists as dropped", () => {
    // KIFF's list, copied byte for byte: planque, KIFF, kiff/agents and tafs cloud each hold theirs equal to it.
    const shared = JSON.parse(readFileSync(new URL("../../contracts/pay-ended.json", import.meta.url), "utf8")) as { steps: string[]; dropped: string[] };
    expect([...PAY_ENDED].sort()).toEqual([...shared.steps].sort());
    expect(new Set(shared.steps).size).toBe(shared.steps.length);
    expect([...PAY_ENDED_CHANGED].every((s) => shared.steps.includes(s))).toBe(true);
    for (const step of shared.steps) expect(payViewOf(view({ status: "refused_by_tool", ended: step }))?.ended).toBe(step);
    for (const ended of shared.dropped) {
      const v = payViewOf(view({ status: "refused_by_tool", ended }));
      expect(v?.status, JSON.stringify(ended)).toBe("refused_by_tool");
      expect(v, JSON.stringify(ended)).not.toHaveProperty("ended");
    }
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
    expect(payLine("not_bought", undefined, "en")).toBe("Not bought: nothing was paid to the shop.");
    expect(payLine("not_bought_changed", "shop.example", "en")).toBe("Not bought: the checkout at shop.example changed before the pay, so nothing was paid.");
    expect(payLine("captured", "shop.example", "en")).toContain("Bought: shop.example took the order");
  });

  it("has its own nine lines in every language tafs speaks, each naming the shop once, and the words for an unnamed one", () => {
    // A partial language too: nobody is told in English whether their purchase went through.
    const kinds = PAY_LINE_KINDS;
    for (const lang of LANGUAGES) {
      const own = PAY_LINES[lang];
      expect(own, lang).toBeDefined();
      expect(Object.keys(own!.lines).sort(), lang).toEqual([...kinds].sort());
      expect(own!.theShop.trim(), lang).not.toBe("");
      for (const k of kinds) {
        const line = payLine(k, "shop.example", lang);
        expect(line.split("shop.example").length - 1, `${lang} ${k}`).toBe(1);
        if (lang !== "en") expect(line, `${lang} ${k}`).not.toBe(payLine(k, "shop.example", "en"));
        expect(payLine(k, undefined, lang), `${lang} ${k}`).toContain(own!.theShop);
        expect(payLineIn(payInput("inv_1", line)), `${lang} ${k}`).toBe(line);
      }
      // A shop's name is put in as it is, never read as a pattern.
      expect(payLine("bought", "$&.example", lang)).toContain("$&.example");
    }
  });

  it("says in no language that the shop didn't take the order: every not_bought line is reworded", () => {
    const before = JSON.parse(readFileSync(new URL("./fixtures/pay-not-bought-before.json", import.meta.url), "utf8")) as { not_bought: Record<string, string> };
    for (const lang of FULL_LANGUAGES) {
      if (lang === "en") continue;
      const was = before.not_bought[lang];
      expect(was, lang).toBeDefined();
      expect(payLine("not_bought", "shop.example", lang), lang).not.toBe(was!.replace("{s}", "shop.example"));
    }
  });

  it("carries the fixed line in the turn's input, hidden from the chat, and shows it whenever the turn's words lack it", () => {
    const line = payLine("differs", "shop.example", "en");
    const input = payInput("inv_1", line);
    expect(payLineIn(input)).toBe(line);
    expect(payLineIn(`The owner says: ${input}`)).toBeUndefined();
    expect(payLineIn("[kiff pay outcome inv_1] no line here")).toBeUndefined();
    expect(payProposalIn(input)).toBe("inv_1");
    expect(payProposalIn("[kiff pay outcome ] x")).toBeUndefined();
    expect(payProposalIn("[kiff pay outcome a b] x")).toBeUndefined();
    // ownerWords leaves it as it is: only the chat view hides it, and only for a turn the sweep started.
    expect(ownerWords(input)).toBe(input);
    expect(input).not.toMatch(/[€$£]|\d+[.,]\d\d/);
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
  const startFails: Error[] = [];
  const pushed: unknown[] = [];
  /** The silent word to the open screens that this taf changed. */
  const quiet: Array<{ token: string; payload: unknown }> = [];
  const phones: Array<{ token: string; subject?: string; answers: boolean }> = [{ token: "a".repeat(64), answers: true }];
  const listed: string[] = [];
  const recent = { runs: [run] as Run[] };
  const coach = memoryCoach(() => NOW);
  const deps = {
    now: () => NOW,
    coach,
    tafs: { tenants: async () => [T], list: async () => [taf] },
    agents: {
      runs: async (_t: string, a: string) => { listed.push(a); return recent.runs; },
      getRun: async (_t: string, _a: string, id: string) => { if (id !== run.id) throw new Error("no such run"); return run; },
      payOf: async (_t: string, _a: string, _r: string, p: string) => {
        read.push(p);
        const v = pays.get(p);
        if (v instanceof Error) throw v;
        return v;
      },
      halted: async () => ({ halted: o.halted ?? false }),
      startRun: async (_t: string, _a: string, input: string, at: unknown) => {
        const err = startFails.shift();
        if (err) throw err;
        // As kiff/agents takes a run start: a source outside its rule is 400, and nothing starts.
        const { source, dedupKey } = at as { source?: string; dedupKey?: string };
        if (source !== undefined && (!dedupKey || !runSourceOK(source))) throw new AgentsError(400, "the source is 1 to 64 of a-z, 0-9, '.', '_' and '-'");
        started.push({ input, at });
        return { id: "run_2" };
      },
    },
    push: { get: async () => ({ devices: phones, secrets: [] }), removeDevice: async () => undefined },
    apns: { send: async (d: { token: string }, n: { kind?: string; payload: unknown }) => { if (n.kind === "background") quiet.push({ token: d.token, payload: n.payload }); else pushed.push(n); return "sent" as const; } },
  } as unknown as Deps;
  const at = (m: number) => { Object.assign(run, { updated: new Date(NOW.getTime() - m * MIN).toISOString() }); };
  return { deps, pays, read, started, startFails, pushed, quiet, phones, run, coach, at, taf, listed, recent };
}

describe("the pays sweep", () => {
  it("passes by a taf that waits for its Start: no pay is read and nothing is said in its chat", async () => {
    const w = sweepWorld({ taf: { waits: true } });
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toEqual([]);
    expect([w.read, w.started, w.pushed]).toEqual([[], [], []]);
  });

  it("says what was paid, the shop and the sum, in the chat alone, where KIFF says it whole beside a captured pay", async () => {
    const paid = { amount: 250, scale: 2, currency: "EUR", shop: "Test Pens" };
    const w = sweepWorld({ taf: { ownerLang: "de" } });
    w.pays.set("inv_1", { ...view({ status: "done", money: "captured" }), paid });
    expect((await sweepPays(w.deps)).map((s) => s.line)).toEqual(["captured"]);
    expect(payLineIn(w.started[0]!.input)).toBe("Gekauft: \u2068Test Pens\u2069 hat die Bestellung angenommen, und die Zahlung ist durchgegangen. Betrag: 2,50\u00a0€.");
    // The push names neither: it's the same as with no paid at all.
    const body = JSON.stringify(w.pushed);
    expect(body).not.toContain("Test Pens");
    expect(body).not.toMatch(/2,50|2\.50|€/);
  });

  it("says today's line where KIFF's paid isn't whole, and never what was paid beside a pay only authorized", async () => {
    const half = sweepWorld();
    half.pays.set("inv_1", { ...view({ status: "done", money: "captured" }), paid: { amount: 250, scale: 2, currency: "EUR", shop: "" } });
    await sweepPays(half.deps);
    expect(payLineIn(half.started[0]!.input)).toBe(payLine("captured", "shop.example", "en"));
    const auth = sweepWorld();
    auth.pays.set("inv_1", { ...view({ status: "done", money: "authorized" }), paid: { amount: 250, scale: 2, currency: "EUR", shop: "Test Pens" } });
    expect((await sweepPays(auth.deps)).map((s) => s.line)).toEqual(["authorized"]);
    expect(payLineIn(auth.started[0]!.input)).toBe(payLine("authorized", "shop.example", "en"));
    expect(payViewOf({ ...view({ status: "done", money: "authorized" }), paid: { amount: 1, scale: 0, currency: "EUR", shop: "x" } })?.paid).toBeUndefined();
  });

  it("tells the open screens of whoever the run was for that the line stands in its chat, and nobody else's", async () => {
    const w = sweepWorld();
    Object.assign(w.run, { requester: { kind: "member", id: "u_ana" } });
    w.phones.splice(0, 1, { token: "ana-1", subject: "u_ana", answers: true }, { token: "ana-2", subject: "u_ana", answers: true }, { token: "bo", subject: "u_bo", answers: true });
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toMatchObject([{ said: true }]);
    const word = { aps: { "content-available": 1 }, change: "taf", taf_id: RAE };
    expect(w.quiet).toEqual([{ token: "ana-1", payload: word }, { token: "ana-2", payload: word }]);
    // Said once: the next sweep tells nothing.
    await sweepPays(w.deps);
    expect(w.quiet).toHaveLength(2);
  });

  it("says a done pay once, in its own chat with no tool, with a push that names no amount and no shop", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toEqual([{ tenant: T, taf: RAE, proposal: "inv_1", line: "captured", push: true, said: true }]);
    expect(w.read).toEqual(["inv_1"]);
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.at).toEqual({ session: "ses_1", noTools: true, dedupKey: `${paySource("inv_1")}:final`, source: paySource("inv_1") });
    expect(payLineIn(w.started[0]!.input)).toBe(payLine("captured", "shop.example", "en"));
    expect(w.pushed).toHaveLength(1);
    const body = JSON.stringify(w.pushed[0]);
    expect(body).toContain("A payment's outcome is in.");
    expect(body).not.toContain("shop.example");
    // The next sweep: settled, so it isn't read again.
    expect(await sweepPays(w.deps)).toEqual([]);
    expect(w.started).toHaveLength(1);
    expect(w.read).toEqual(["inv_1"]);
  });

  it("keeps reading past a missed window, says look once from +16, then the settled outcome once, with its push", async () => {
    const w = sweepWorld({ ended: 5 });
    w.pays.set("inv_1", view({ status: "sending" }));
    expect(await sweepPays(w.deps)).toEqual([]);
    // A missed sweep at +16 loses nothing: at +40, still sending, look is said once with no push.
    w.at(40);
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["look", false]]);
    w.at(45);
    expect(await sweepPays(w.deps)).toEqual([]);
    // Settled two hours on: said, with its push, and the reads stop.
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    w.at(120);
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["captured", true]]);
    expect(w.started.map((s) => payLineIn(s.input))).toEqual([payLine("look", "shop.example", "en"), payLine("captured", "shop.example", "en")]);
    expect(w.pushed).toHaveLength(1);
    const reads = w.read.length;
    w.at(125);
    await sweepPays(w.deps);
    expect(w.read).toHaveLength(reads);
    // A day on, nothing is read at all.
    const old = sweepWorld({ ended: 24 * 60 + 1 });
    old.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(old.deps)).toEqual([]);
    expect(old.read).toEqual([]);
  });

  it("frees the claim and pushes nothing when the turn doesn't start, so the next sweep says it", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "refused_by_tool" }));
    w.startFails.push(new Error("kiff/agents is down"));
    expect(await sweepPays(w.deps)).toEqual([]);
    expect(w.pushed).toEqual([]);
    expect(await w.coach.get(payKeys.settled(T, "inv_1"))).toBeUndefined();
    expect((await sweepPays(w.deps)).map((s) => s.line)).toEqual(["not_bought"]);
    expect(w.started).toHaveLength(1);
    expect(w.pushed).toHaveLength(1);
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

  it("records nothing before +16 when the read fails or KIFF has no word, so the next read tries again", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", new Error("kiff is down"));
    expect(await sweepPays(w.deps)).toEqual([]);
    w.pays.delete("inv_1");
    expect(await sweepPays(w.deps)).toEqual([]);
    w.pays.set("inv_1", view({ status: "done", money: "authorized" }));
    expect((await sweepPays(w.deps)).map((s) => s.line)).toEqual(["authorized"]);
  });

  it("says look at +16 when the read fails or KIFF has no word, with no push", async () => {
    const w = sweepWorld({ ended: 17 });
    w.pays.set("inv_1", new Error("kiff is down"));
    expect(await sweepPays(w.deps)).toEqual([{ tenant: T, taf: RAE, proposal: "inv_1", line: "look", push: false, said: true }]);
    expect(w.pushed).toEqual([]);
  });

  it("says KIFF asked the owner with no push of its own", async () => {
    const w = sweepWorld();
    w.pays.set("inv_1", view({ status: "unknown", asked: true }));
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["asked", false]]);
    expect(w.pushed).toEqual([]);
  });

  it("reads nothing before +4, after a day, or for a run still going", async () => {
    for (const w of [sweepWorld({ ended: 2 }), sweepWorld({ ended: 24 * 60 + 5 }), sweepWorld({ status: "RUNNING" })]) {
      w.pays.set("inv_1", view({ status: "done", money: "captured" }));
      expect(await sweepPays(w.deps)).toEqual([]);
      expect(w.read).toEqual([]);
    }
  });

  it("says a pay's outcome to a paused taf", async () => {
    const w = sweepWorld({ taf: { paused: true } as Partial<Taf> });
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect((await sweepPays(w.deps)).map((s) => s.line)).toEqual(["captured"]);
    expect(w.started).toHaveLength(1);
    expect(w.pushed).toHaveLength(1);
  });

  it("keeps a pay open by its run, so a pay tool removed since, or a busy taf's older run, still hears it", async () => {
    // First seen before its first read: kept open by the run's id.
    const w = sweepWorld({ ended: 2 });
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toEqual([]);
    expect(w.read).toEqual([]);
    // The pay tool is removed, and the run has left the taf's last 20: it's read by its id.
    w.taf.tools = ["search"];
    w.recent.runs = [];
    w.at(6);
    expect((await sweepPays(w.deps)).map((s) => s.line)).toEqual(["captured"]);
    expect(w.listed).toHaveLength(1);
    expect(w.pushed).toHaveLength(1);
  });

  it("writes nothing back after a failed read of the open pays, so a pay outside the last 20 runs is still read", async () => {
    const w = sweepWorld({ ended: 2 });
    const openKey = payKeys.open(T, RAE);
    const ended = w.run.updated;
    await w.coach.put(openKey, [{ run: "run_1", ended }], new Date(NOW.getTime() + 3600_000));
    // run_1 has left the taf's last 20 runs, and a new paying run is in them.
    const fresh = { ...w.run, id: "run_3", updated: new Date(NOW.getTime() - MIN).toISOString(),
      done: [{ tool: "browse_pay", invocation: "inv_3", input: { url: "https://shop.example/pay" } }] } as unknown as Run;
    w.recent.runs = [fresh];
    const agents = (w.deps as unknown as { agents: { getRun: (t: string, a: string, id: string) => Promise<Run> } }).agents;
    agents.getRun = async (_t, _a, id) => { if (id === "run_1") return w.run; if (id === "run_3") return fresh; throw new Error("no such run"); };
    const get = w.coach.get.bind(w.coach);
    let fails = 1;
    w.coach.get = (async (key: string) => { if (key === openKey && fails-- > 0) throw new Error("store is down"); return get(key); }) as typeof w.coach.get;
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toEqual([]);
    // The stored list is as it was: the failed read wrote nothing back.
    expect(await get(openKey)).toEqual([{ run: "run_1", ended }]);
    // The next sweep reads the old pay by its id, and notes the new one.
    w.at(6);
    expect((await sweepPays(w.deps)).map((s) => [s.proposal, s.line])).toEqual([["inv_1", "captured"]]);
    expect(await get(openKey)).toEqual([{ run: "run_1", ended }, { run: "run_3", ended: fresh.updated }]);
  });

  it("writes the open pays back pruned, so a busy taf's list never grows past a day's pays", async () => {
    const w = sweepWorld({ ended: 2 });
    const stale = Array.from({ length: 50 }, (_, i) => ({ run: `run_old_${i}`, ended: new Date(NOW.getTime() - (25 * 60 + i) * MIN).toISOString() }));
    await w.coach.put(payKeys.open(T, RAE), stale, new Date(NOW.getTime() + 3600_000));
    await sweepPays(w.deps);
    expect(await w.coach.get(payKeys.open(T, RAE))).toEqual([{ run: "run_1", ended: w.run.updated }]);
    // A day on, the pay leaves the list, and an empty list is removed.
    w.at(24 * 60 + 10);
    await w.coach.put(payKeys.open(T, RAE), [{ run: "run_1", ended: w.run.updated }], new Date(NOW.getTime() + 3600_000));
    await sweepPays(w.deps);
    expect(await w.coach.get(payKeys.open(T, RAE))).toBeUndefined();
  });

  it("lists no runs for a taf with no checkout pay tool and no open pay", async () => {
    const w = sweepWorld({ taf: { tools: ["search"] } });
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(w.deps)).toEqual([]);
    expect(w.listed).toEqual([]);
    expect(w.read).toEqual([]);
  });

  it("says an authorized pay as bought with its push, keeps reading, and says a later over-capture to check, with its push", async () => {
    const w = sweepWorld({ ended: 5 });
    w.pays.set("inv_1", view({ status: "done", money: "authorized" }));
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["authorized", true]]);
    // Still authorized, then a failed read past +16: nothing more is said, and nothing says "can't tell yet" after "Bought".
    w.at(10);
    expect(await sweepPays(w.deps)).toEqual([]);
    w.pays.set("inv_1", new Error("kiff is down"));
    w.at(20);
    expect(await sweepPays(w.deps)).toEqual([]);
    // The shop captures more than was authorized: said, with its push, and the reads stop.
    w.pays.set("inv_1", view({ status: "done", money: "differs" }));
    w.at(40);
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["differs", true]]);
    expect(w.started.map((s) => (s.at as { dedupKey: string }).dedupKey)).toEqual([`${paySource("inv_1")}:bought`, `${paySource("inv_1")}:final`]);
    expect(w.pushed).toHaveLength(2);
    expect(JSON.stringify(w.pushed[1])).toContain("Check a payment.");
    const reads = w.read.length;
    w.at(45);
    expect(await sweepPays(w.deps)).toEqual([]);
    expect(w.read).toHaveLength(reads);
  });

  it("says an authorized pay captured later as settled, with no second push", async () => {
    const w = sweepWorld({ ended: 5 });
    w.pays.set("inv_1", view({ status: "done", money: "authorized" }));
    await sweepPays(w.deps);
    w.pays.set("inv_1", view({ status: "done", money: "captured" }));
    w.at(90);
    expect((await sweepPays(w.deps)).map((s) => [s.line, s.push])).toEqual([["settled", false]]);
    expect(payLineIn(w.started[1]!.input)).toBe("The payment went through: shop.example received it. Its amount is in the Record.");
    expect(w.pushed).toHaveLength(1);
    expect(await w.coach.get(payKeys.settled(T, "inv_1"))).toBe(true);
  });

  it("pushes a halted taf's settled outcome with no turn, says nothing interim, and does nothing for a removed taf", async () => {
    const halted = sweepWorld({ halted: true });
    halted.pays.set("inv_1", view({ status: "unknown", asked: true }));
    expect(await sweepPays(halted.deps)).toEqual([]);
    halted.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(halted.deps)).toEqual([{ tenant: T, taf: RAE, proposal: "inv_1", line: "captured", push: true, said: false }]);
    expect(halted.started).toEqual([]);
    expect(halted.pushed).toHaveLength(1);
    // Authorized, on a halted taf: pushed alone, and a later capture settles it with nothing more.
    const h2 = sweepWorld({ halted: true });
    h2.pays.set("inv_1", view({ status: "done", money: "authorized" }));
    expect((await sweepPays(h2.deps)).map((s) => [s.line, s.said])).toEqual([["authorized", false]]);
    h2.pays.set("inv_1", view({ status: "done", money: "captured" }));
    h2.at(30);
    expect((await sweepPays(h2.deps)).map((s) => [s.line, s.said])).toEqual([["settled", false]]);
    expect(h2.started).toEqual([]);
    expect(h2.pushed).toHaveLength(1);
    const removed = sweepWorld({ taf: { removing: true } as Partial<Taf> });
    removed.pays.set("inv_1", view({ status: "done", money: "captured" }));
    expect(await sweepPays(removed.deps)).toEqual([]);
    expect(removed.read).toEqual([]);
  });
});

describe("a captured pay's lines with what was paid", () => {
  it("every language with pay lines has both, each its own line with the amount for the Record's sentence", () => {
    for (const [lang, own] of Object.entries(PAY_LINES)) {
      const paid = PAY_PAID_LINES[lang as keyof typeof PAY_PAID_LINES];
      expect(paid, lang).toBeDefined();
      for (const kind of ["captured", "settled"] as const) {
        const line = paid![kind];
        expect(line.split("{s}").length - 1, `${lang} ${kind} {s}`).toBe(1);
        expect(line.split("{a}").length - 1, `${lang} ${kind} {a}`).toBe(1);
        // The line of today up to a sentence's end, word for word: only the last sentence, where the amount is said, changes.
        const today = own!.lines[kind]("{s}");
        let i = 0;
        while (i < line.length && line[i] === today[i]) i++;
        const kept = line.slice(0, i).trimEnd();
        expect(/[.:。։।។۔]$|[\p{L}\p{M}]$/u.test(kept) && i > line.length / 2, `${lang} ${kind}: ${line}`).toBe(true);
        expect(line.length - i, `${lang} ${kind}: one short sentence`).toBeLessThan(24);
      }
    }
  });
});

describe("paidLine: what was paid, said in the person's language", () => {
  const paid = { amount: 250, scale: 2, currency: "EUR", shop: "Test Pens" };
  it("names the shop set apart in its direction and the amount as the language writes money", () => {
    expect(paidLine("en", "captured", paid)).toBe("Bought: \u2068Test Pens\u2069 took the order, and the payment went through. Amount: €2.50.");
    expect(paidLine("de", "settled", paid)).toBe("Zahlung durchgegangen: \u2068Test Pens\u2069 hat sie erhalten. Betrag: 2,50\u00a0€.");
  });
  it("says the sum paid with KIFF's decimals, never the format's own: forints, yen and dinars as KIFF counts them", () => {
    const at = (amount: number, scale: number, currency: string) => paidLine("en", "captured", { amount, scale, currency, shop: "Test Pens" })!;
    // KIFF counts forints in hundredths; the format would round them away (1,251).
    expect(at(125050, 2, "HUF")).toContain("Amount: HUF\u00a01,250.50.");
    expect(at(1250, 0, "JPY")).toContain("Amount: ¥1,250.");
    expect(at(1250, 3, "KWD")).toContain("Amount: KWD\u00a01.250.");
  });

  it("keeps a shop's full stop inside its isolate in Hebrew", () => {
    const line = paidLine("he", "captured", { ...paid, shop: "Pens & Co." })!;
    expect(line).toContain("\u2068Pens & Co.\u2069");
    expect(line.split("\u2068").length - 1).toBe(1);
  });
  it("says nothing where KIFF's word can't be said whole, so today's line stands", () => {
    for (const bad of [undefined, { ...paid, shop: " " }, { ...paid, shop: "Pens\u2069 & Co" }, { ...paid, shop: "Pens\u200b" }, { ...paid, shop: "Pens\nCo" }, { ...paid, currency: "eur" }, { ...paid, amount: -1 }, { ...paid, amount: 0 }, { ...paid, amount: 2.5 }, { ...paid, scale: 9 }]) {
      expect(paidLine("en", "captured", bad as never), JSON.stringify(bad)).toBeUndefined();
    }
  });
  it("a language without its own lines reads English's", () => {
    expect(paidLine("dv" as never, "captured", paid)).toMatch(/^Bought: /);
  });
});
