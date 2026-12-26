import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AgentsHalt } from "../src/cloud/agents.js";
import { checkResumeStep, RESUME_STEP_TYPE } from "../src/cloud/haltstep.js";
import { haltByStep, haltedInKIFF, type KIFFHalt } from "../src/cloud/kiff.js";
import { CLOCKS_MS, settleHalt } from "../src/cloud/settlehalt.js";

/** KIFF's word of a halt, as KIFF sends it (contracts/halts.json, copied from kiff/cloud's contract/testdata). */
const cases = JSON.parse(readFileSync(new URL("../../contracts/halts.json", import.meta.url), "utf8")) as {
  step: { path: string; read_back: string; typ: string; claims: string[]; claims_for_all: string[]; body: { tenant: string; agent: string } };
  answers: Array<{ id: string; agent: string; answer: Record<string, unknown> }>;
};
const T = "ten_1", TAF = "taf-rae";
/** The case as tafs cloud reads it, through its own client. */
const kiffSays = async (id: string): Promise<KIFFHalt> => {
  const c = cases.answers.find((a) => a.id === id)!;
  return haltedInKIFF("a session", c.agent || undefined, (async () => new Response(JSON.stringify(c.answer), { status: 200 })) as typeof fetch, "https://kiff.test");
};
const at = (time: string) => `2026-12-26T${time}Z`;

/** kiff/agents' copy: when each halt was last pressed, where it's on. */
const copy = (on: { own?: string; tenant?: string }) => {
  const calls: string[] = [];
  const view = (agent?: string): AgentsHalt => ({ halted: Boolean((agent && on.own) || on.tenant), own: Boolean(agent && on.own), tenant: Boolean(on.tenant),
    ...(on.own ? { own_last_halted_at: on.own } : {}), ...(on.tenant ? { tenant_last_halted_at: on.tenant } : {}) });
  return { calls,
    halted: async (_t: string, agent?: string) => view(agent),
    resume: async (_t: string, agent?: string, before?: string) => {
      calls.push(`resume ${agent ?? "all"}`);
      const last = agent ? on.own : on.tenant;
      const lifted = last !== undefined && (!before || Date.parse(last) < Date.parse(before));
      if (lifted) { if (agent) delete on.own; else delete on.tenant; }
      return { ...view(agent), lifted };
    } };
};

// Invariant: only a resume that KIFF took a signature for, later than the halt, starts a taf again
// Category: authority
// Attack: a halt pressed while KIFF was away reads "running" and is lifted on a session alone; a resume's message comes after a
// second halt; KIFF doesn't answer; or an account that's being deleted starts to run on a resume signed meanwhile
// Refused: each of them stays halted
describe("a halt settled by its one keeper", () => {
  const settle = (agents: ReturnType<typeof copy>, kiff: KIFFHalt | undefined, more: Partial<Parameters<typeof settleHalt>[0]> = {}) => settleHalt({ tenant: T, taf: TAF, kiff, agents, ...more });

  it("lifts it by a resume later than its last press, once", async () => {
    const agents = copy({ own: at("06:00:00") });
    const kiff = await kiffSays("resumed");
    expect(await settle(agents, kiff)).toMatchObject({ lifted: true, runtime: { halted: false } });
    // The phone, the computer and KIFF each say it: the second finds nothing to lift, and tells nothing.
    expect(await settle(agents, kiff)).toMatchObject({ lifted: false, runtime: { halted: false } });
    expect(agents.calls).toEqual([`resume ${TAF}`]);
  });

  it("stays halted by a press after the resume, or too near it to tell", async () => {
    const kiff = await kiffSays("resumed"); // at 06:30:00
    for (const last of ["06:40:00", "06:30:00", "06:29:59"]) {
      const agents = copy({ own: at(last) });
      expect((await settle(agents, kiff)).lifted, last).toBe(false);
      expect(agents.calls, last).toEqual([]);
    }
    expect((await settle(copy({ own: new Date(Date.parse(at("06:30:00")) - CLOCKS_MS - 1).toISOString() }), kiff)).lifted).toBe(true);
  });

  it("stays halted by a press between the read and the resume, since the resume says its hour", async () => {
    const kiff = await kiffSays("resumed"); // at 06:30:00
    const on = { own: at("06:00:00") };
    const agents = copy(on);
    const read = agents.halted;
    // Pressed again as soon as the copy was read, too near the resume to tell which came first.
    agents.halted = async (t, agent) => { const was = await read(t, agent); on.own = at("06:29:59"); return was; };
    expect(await settle(agents, kiff)).toMatchObject({ lifted: false, runtime: { halted: true } });
    expect(agents.calls).toEqual([`resume ${TAF}`]);
  });

  it("lifts nothing on KIFF's silence, on a halt it holds, or on \"running\" with no resume", async () => {
    for (const kiff of [undefined, await kiffSays("halted by itself"), await kiffSays("halted, and planque hasn't said so yet"), await kiffSays("never halted")]) {
      const agents = copy({ own: at("06:00:00") });
      expect(await settle(agents, kiff)).toMatchObject({ lifted: false, runtime: { halted: true } });
      expect(agents.calls).toEqual([]);
    }
  });

  it("brings a halt that KIFF never held to it, by somebody who may halt, and by nobody else", async () => {
    let brought = 0;
    const bring = async () => { brought++; return kiffSays("halted by itself"); };
    expect((await settle(copy({ own: at("06:00:00") }), await kiffSays("never halted"))).brought).toBeUndefined();
    const s = await settle(copy({ own: at("06:00:00") }), await kiffSays("never halted"), { bring });
    expect([s.lifted, s.brought?.own, brought]).toEqual([false, true, 1]);
    // One KIFF holds, one it says nothing of, and one it resumed aren't brought.
    for (const kiff of [undefined, await kiffSays("halted by itself"), await kiffSays("resumed")]) await settle(copy({ own: at("06:00:00") }), kiff, { bring });
    expect(brought).toBe(1);
  });

  it("keeps a taf's own halt when all are resumed, and the account's when one is", async () => {
    const all = await kiffSays("all resumed, and it stays halted by itself");
    expect((await settle(copy({ own: at("06:00:00"), tenant: at("06:10:00") }), all)).lifted).toBe(false);
    const account = copy({ own: at("06:00:00"), tenant: at("06:10:00") });
    expect((await settle(account, await kiffSays("the account, resumed"), { taf: undefined })).lifted).toBe(true);
    expect(account.calls).toEqual(["resume all"]);
    expect((await settle(copy({ tenant: at("06:00:00") }), await kiffSays("resumed"), { taf: undefined })).lifted).toBe(false);
  });

  it("never lifts tafs cloud's own stop of an account being deleted, and notes what the person signed", async () => {
    const kiff = await kiffSays("the account, resumed"); // at 06:30:00
    const run = async (more: Partial<Parameters<typeof settleHalt>[0]>) => {
      const agents = copy({ tenant: at("06:00:00") });
      const s = await settle(agents, kiff, { taf: undefined, ...more });
      expect([s.lifted, agents.calls]).toEqual([false, []]);
    };
    // Deleted in the app.
    await run({ deletions: { get: async () => ({}) } });
    // Deleted from KIFF's dashboard: the person's own halt from before it ends in the record alone, by a later resume alone.
    const record = (halted_at: string, was_halted: boolean) => {
      const h = { tenant: T, at: at(halted_at), was_halted };
      return { h, deletionHalts: { get: async () => h, put: async () => undefined, resumed: async () => { h.was_halted = false; }, remove: async () => undefined } };
    };
    for (const [when, was, after] of [["06:00:00", true, false], ["06:40:00", true, true], ["06:00:00", false, false]] as const) {
      const r = record(when, was);
      await run({ deletionHalts: r.deletionHalts });
      expect(r.h.was_halted, `${when} ${was}`).toBe(after);
    }
    // Neither can be read: nothing is lifted.
    const down = { get: async () => { throw new Error("down"); } };
    const agents = copy({ tenant: at("06:00:00") });
    await expect(settle(agents, kiff, { taf: undefined, deletions: down })).rejects.toThrow();
    await expect(settle(agents, kiff, { taf: undefined, deletionHalts: { ...record("06:00:00", true).deletionHalts, ...down } })).rejects.toThrow();
    expect(agents.calls).toEqual([]);
  });
});

// Invariant: KIFF's step is for one account, one agent, this server and a minute
// Category: authn
// Attack: another account's or agent's step, one for another server, an old one, or a deletion's, has a taf started
// Refused: each, before anything is read
describe("KIFF's step that somebody resumed", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const now = new Date(at("06:30:01"));
  const want = { audience: `https://tafs.test${cases.step.path}`, issuer: "https://kiff.test", keys: async () => publicKey, now };
  const step = (o: { typ?: string; tenant?: string; agent?: string; aud?: string; iat?: number; life?: number } = {}) => {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const iat = o.iat ?? now.getTime() / 1000 - 1;
    const claims = { iss: want.issuer, aud: o.aud ?? want.audience, iat, exp: iat + (o.life ?? 60), jti: "j1", tenant: o.tenant ?? T, ...(o.agent === "" ? {} : { agent: o.agent ?? "agt_1" }) };
    const body = `${enc({ alg: "Ed25519", typ: o.typ ?? cases.step.typ, kid: "k1" })}.${enc(claims)}`;
    return { token: `${body}.${sign(null, Buffer.from(body), privateKey).toString("base64url")}`, claims };
  };

  it("takes KIFF's own, of one agent or of all, and refuses every other", async () => {
    expect(RESUME_STEP_TYPE).toBe(cases.step.typ);
    expect(Object.keys(step().claims).sort()).toEqual(cases.step.claims);
    expect(Object.keys(step({ agent: "" }).claims).sort()).toEqual(cases.step.claims_for_all);
    await expect(checkResumeStep(step().token, T, "agt_1", want)).resolves.toEqual({ id: "j1" });
    await expect(checkResumeStep(step({ agent: "" }).token, T, "", want)).resolves.toEqual({ id: "j1" });
    const refused: Record<string, Promise<unknown>> = {
      "another account": checkResumeStep(step({ tenant: "ten_2" }).token, T, "agt_1", want),
      "another agent": checkResumeStep(step({ agent: "agt_2" }).token, T, "agt_1", want),
      "one agent's for all": checkResumeStep(step().token, T, "", want),
      "all's for one agent": checkResumeStep(step({ agent: "" }).token, T, "agt_1", want),
      "another server": checkResumeStep(step({ aud: "https://tafs.test/v1/kiff-deletion" }).token, T, "agt_1", want),
      "an old one": checkResumeStep(step({ iat: now.getTime() / 1000 - 200 }).token, T, "agt_1", want),
      "a long one": checkResumeStep(step({ life: 600 }).token, T, "agt_1", want),
      "a deletion's": checkResumeStep(step({ typ: "kiff-deletion-step+jwt" }).token, T, "agt_1", want),
      "none": checkResumeStep(undefined, T, "agt_1", want),
    };
    for (const [why, p] of Object.entries(refused)) await expect(p, why).rejects.toMatchObject({ status: 401, code: "bad_step" });
  });

  it("reads the halt back at KIFF's own address, with the step", async () => {
    const asked: string[] = [];
    const net = (async (url: string, init?: RequestInit) => {
      asked.push(`${new URL(String(url)).pathname} ${new Headers(init?.headers).get("authorization")}`);
      return new Response(JSON.stringify(cases.answers.find((a) => a.id === "resumed")!.answer), { status: 200 });
    }) as typeof fetch;
    expect((await haltByStep("the-step", T, net, "https://kiff.test")).own_resumed_at).toBe(at("06:30:00"));
    expect(asked).toEqual([`${cases.step.read_back.replace("{tenant}", T)} Bearer the-step`]);
    await expect(haltByStep("the-step", T, (async () => new Response("{}", { status: 503 })) as typeof fetch, "https://kiff.test")).rejects.toThrow();
  });
});
