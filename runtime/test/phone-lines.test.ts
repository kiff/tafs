import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "../src/cloud/jcs.js";
import { offerNumbers, PHONE_OFFER_MINUTES, PhoneLineError, type PhoneLines, servePhoneMCP } from "../src/cloud/doors/phone.js";
import { doorKeys } from "../src/cloud/doors/model.js";
import { changeDoors, doorsOf } from "../src/cloud/doors/doors.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryDoorStore, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";
import { type Deps, handle, type HTTPEvent, numberCleared, type Taf } from "../src/cloud/handler.js";

// The phone door's claim relay (design §0b): KIFF decides each claim and release and signs it; tafs cloud checks the
// signature, the replay and the tenant, then makes the Connect call. Each condition of the Security read has its test here.

const ISSUER = "https://kiff.test";
const AUD = "https://tafs.test/v1/doors/phone/mcp";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const keys = async (kid: string) => {
  if (kid !== "k1") throw new Error("unknown key");
  return publicKey;
};
const NOW = new Date("2026-12-16T04:00:00Z");
const NUMBER = "+5716011234";
const CLAIM = { country: "CO", type: "local", number: NUMBER, credits: 2000 };

let jti = 0;
let ops = 0;
function permit(tool: string, args: Record<string, unknown>, over: { tenant?: string; sub?: string; op?: string; approval?: string | null; hold?: string | null; aud?: string; exp?: number; key?: typeof privateKey } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(NOW.getTime() / 1000);
  const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
  const approval = over.approval === undefined ? "appr_1" : over.approval;
  const hold = over.hold === undefined ? (tool === "phone_number_claim" ? "hold_1" : null) : over.hold;
  const c = enc({
    iss: ISSUER, aud: over.aud ?? AUD, sub: over.sub ?? "agt_desk", iat, exp: over.exp ?? iat + 60, jti: `jti_${++jti}`,
    authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: over.tenant ?? "t_desk", tool, args_sha256: sha256(args),
      op: over.op ?? (args.op as string), ...(approval ? { approval } : {}), ...(hold ? { hold } : {}) }],
  });
  return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), over.key ?? privateKey).toString("base64url")}`;
}

function world(opts: { claim?: () => Promise<string>; attach?: () => Promise<void>; release?: () => Promise<void> } = {}) {
  const calls: string[] = [];
  const lines: PhoneLines = {
    search: async (country, type) => { calls.push(`search ${country} ${type}`); return country === "CO" ? [NUMBER, "+5716015678"] : []; },
    claim: async (number, token) => { calls.push(`claim ${number} ${token}`); return opts.claim ? opts.claim() : "line_1"; },
    attach: async (id) => { calls.push(`attach ${id}`); if (opts.attach) await opts.attach(); },
    release: async (id, token) => { calls.push(`release ${id} ${token}`); if (opts.release) await opts.release(); },
  };
  const store = memoryCoach(() => NOW);
  const doors = memoryDoorStore(() => NOW);
  const tafs: Record<string, Record<string, string>> = { t_desk: { agt_desk: "taf-desk" }, t_other: { agt_other: "taf-other" } };
  const cfg = {
    audience: AUD, issuer: ISSUER, keys, store, doors, lines, now: () => NOW,
    tafOf: async (tenant: string, agent: string) => tafs[tenant]?.[agent],
  };
  const call = async (tool: string, args: Record<string, unknown>, token = permit(tool, args)) => {
    const r = await servePhoneMCP(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }), { "kiff-permit": token }, cfg);
    return (r.body as { result: { content: Array<{ text: string }>; isError: boolean } }).result;
  };
  const claim = (over: Partial<typeof CLAIM> = {}) => ({ ...CLAIM, ...over, op: `op_${++ops}` });
  return { calls, cfg, call, claim, doors, store };
}

// A copy of the door list as one account filed it, to plant the same door under another account.
let copied: unknown[] = [];
function doorsOfSync(_w: unknown, _tenant: string) {
  return copied as never[];
}

async function offered(w: ReturnType<typeof world>, tenant = "t_desk") {
  return offerNumbers(w.cfg, tenant, "CO", "local");
}

describe("the phone door's claim relay: only KIFF reaches it (condition 1)", () => {
  it("claims nothing on an unsigned, wrongly signed, expired, other-audience or changed-arguments call", async () => {
    const w = world();
    await offered(w);
    const args = w.claim();
    const tries = [
      "",
      permit("phone_number_claim", args, { key: other.privateKey }),
      permit("phone_number_claim", args, { exp: Math.floor(NOW.getTime() / 1000) - 120 }),
      permit("phone_number_claim", args, { aud: "https://tafs.test/v1/doors/mcp" }),
      permit("phone_number_claim", { ...args, number: "+5716015678" }),
    ];
    for (const token of tries) {
      const r = await w.call("phone_number_claim", args, token);
      expect(r.isError).toBe(true);
      expect(r.content[0]!.text).toMatch(/Nothing was claimed/);
    }
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });

  it("takes the tenant from the permit alone, never from the arguments", async () => {
    const w = world();
    await offered(w);
    const r = await w.call("phone_number_claim", { ...w.claim(), tenant: "t_other" } as Record<string, unknown>);
    expect(r.isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });
});

describe("the phone door's claim relay: one approval, one claim (condition 2)", () => {
  it("claims once with the operation as Connect's client token, files the door, and a replayed permit claims and charges nothing twice", async () => {
    const w = world();
    await offered(w);
    const args = w.claim();
    const token = permit("phone_number_claim", args);
    const r = await w.call("phone_number_claim", args, token);
    expect(r.isError).toBe(false);
    expect(w.calls).toContain(`claim ${NUMBER} ${args.op}`);
    expect(w.calls).toContain("attach line_1");
    const doors = await doorsOf(w.doors, "t_desk", "taf-desk");
    expect(doors).toEqual([expect.objectContaining({ kind: "phone", app: "phone", open: true, address: NUMBER, route: `phone:${NUMBER}`, lineID: "line_1" })]);
    expect(await w.doors.get(doorKeys.route(`phone:${NUMBER}`))).toEqual({ tenant: "t_desk", taf: "taf-desk", door: "phone" });
    // The same permit again: the same answer, and Connect isn't called twice.
    expect(await w.call("phone_number_claim", args, token)).toEqual(r);
    // A new permit for the same operation: the operation's answer, kept.
    expect(await w.call("phone_number_claim", args)).toEqual(r);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toHaveLength(1);
  });

  it("claims once when the same operation comes twice at the same moment", async () => {
    let free: () => void = () => undefined;
    const slow = new Promise<void>((r) => { free = r; });
    const w = world({ claim: async () => { await slow; return "line_1"; } });
    await offered(w);
    const args = w.claim();
    const first = w.call("phone_number_claim", args);
    const second = w.call("phone_number_claim", args);
    await new Promise((r) => setTimeout(r, 10));
    free();
    const answers = await Promise.all([first, second]);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toHaveLength(1);
    expect(answers.filter((r) => !r.isError)).toHaveLength(1);
  });

  it("releases another tenant's number never, even when the other tenant's taf has the same id", async () => {
    const w = world();
    await offered(w);
    await w.call("phone_number_claim", w.claim());
    // The other account's taf shares the id: only the route's account stands between them.
    w.cfg.tafOf = async (tenant: string, agent: string) => ({ t_desk: { agt_desk: "taf-desk" }, t_other: { agt_other: "taf-desk" } } as Record<string, Record<string, string>>)[tenant]?.[agent];
    copied = await doorsOf(w.doors, "t_desk", "taf-desk");
    await changeDoors(w.doors, "t_other", "taf-desk", () => doorsOfSync(w, "t_desk"));
    const theirs = { number: NUMBER, op: `op_${++ops}` };
    expect((await w.call("phone_number_release", theirs, permit("phone_number_release", theirs, { tenant: "t_other", sub: "agt_other" }))).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("release"))).toEqual([]);
  });

  it("logs a claim done by its account and operation alone, never the number, so KIFF's warning on a lost answer joins it", async () => {
    const w = world();
    await offered(w);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((s: unknown) => { lines.push(String(s)); });
    const args = w.claim();
    try {
      await w.call("phone_number_claim", args);
    } finally {
      spy.mockRestore();
    }
    expect(lines.map((l) => JSON.parse(l))).toContainEqual({ event: "phone_claimed", tenant: "t_desk", op: args.op });
    expect(lines.join("\n")).not.toContain("6011234");
  });

  it("claims only on an approval and a hold KIFF named: no hold, no claim", async () => {
    const w = world();
    await offered(w);
    const a = w.claim();
    expect((await w.call("phone_number_claim", a, permit("phone_number_claim", a, { hold: null }))).isError).toBe(true);
    const b = w.claim();
    expect((await w.call("phone_number_claim", b, permit("phone_number_claim", b, { approval: null }))).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });

  it("refuses a call whose operation isn't the permit's", async () => {
    const w = world();
    await offered(w);
    const a = w.claim();
    const r = await w.call("phone_number_claim", a, permit("phone_number_claim", a, { op: "op_else" }));
    expect(r.isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });
});

describe("the phone door's claim relay: a tenant touches only its own numbers (condition 3)", () => {
  it("claims only a number the search offered this tenant, while the offer stands", async () => {
    const w = world();
    // Never offered.
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(true);
    // Offered to another tenant.
    await offered(w, "t_other");
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(true);
    // Offered here, but as another type.
    await offered(w);
    expect((await w.call("phone_number_claim", w.claim({ type: "toll_free", credits: 5000 }))).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(false);
  });

  it("forgets an offer after its time", async () => {
    let now = NOW;
    const w = world();
    w.cfg.now = () => now;
    await offered(w);
    now = new Date(NOW.getTime() + (PHONE_OFFER_MINUTES + 1) * 60_000);
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });

  it("releases only a number filed as this tenant's door, refusing another tenant's or one tafs cloud doesn't hold before Connect is called", async () => {
    const w = world();
    await offered(w);
    await w.call("phone_number_claim", w.claim());
    const mine = { number: NUMBER, op: `op_${++ops}` };
    const theirs = { number: NUMBER, op: `op_${++ops}` };
    expect((await w.call("phone_number_release", theirs, permit("phone_number_release", theirs, { tenant: "t_other", sub: "agt_other" }))).isError).toBe(true);
    const unheld = { number: "+5716015678", op: `op_${++ops}` };
    expect((await w.call("phone_number_release", unheld)).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("release"))).toEqual([]);
    const r = await w.call("phone_number_release", mine);
    expect(r.isError).toBe(false);
    expect(w.calls).toContain(`release line_1 ${mine.op}`);
    expect(await doorsOf(w.doors, "t_desk", "taf-desk")).toEqual([]);
    expect(await w.doors.get(doorKeys.route(`phone:${NUMBER}`))).toBeUndefined();
  });

  // A number's greeting names the business. Every release clears it, whether or not the door's record has one (a greeting set
  // by hand, or a clear that failed, leaves none on the record), and a claim clears it first, so a number given back and
  // claimed again never says another business's greeting.
  it("clears a released number's greeting, with or without one on the door's record", async () => {
    const w = world();
    const cleared: string[] = [];
    Object.assign(w.cfg, { unGreet: async (number: string) => { cleared.push(number); } });
    await offered(w);
    await w.call("phone_number_claim", w.claim());
    cleared.length = 0;
    await changeDoors(w.doors, "t_desk", "taf-desk", (doors) => doors.map((d) => ({ ...d, greeting: { opening: "Hola, Acme.", language: "es-US" } })));
    expect((await w.call("phone_number_release", { number: NUMBER, op: `op_${++ops}` })).isError).toBe(false);
    expect(cleared).toEqual([NUMBER]);
    const bare = world();
    const none: string[] = [];
    Object.assign(bare.cfg, { unGreet: async (number: string) => { none.push(number); } });
    await offered(bare);
    await bare.call("phone_number_claim", bare.claim());
    none.length = 0;
    expect((await bare.call("phone_number_release", { number: NUMBER, op: `op_${++ops}` })).isError).toBe(false);
    expect(none).toEqual([NUMBER]);
  });

  // tafs cloud's clear (handler.ts, numberCleared) is the greeting and the live words both, at chutchut: a claim and a
  // give-back each clear the two, and a claim whose live words couldn't be cleared is given back, never filed.
  it("clears a number's greeting and live words on a claim and a give-back, and gives back a claim whose live clear fails", async () => {
    const sent: string[] = [];
    const chutchut = (liveFails = false) => numberCleared({
      greet: async (number, g) => { sent.push(`greet ${number} ${g}`); },
      live: async (number, words) => { if (liveFails) throw new Error("chutchut down"); sent.push(`live ${number} ${words}`); },
    });
    const w = world();
    Object.assign(w.cfg, { unGreet: chutchut() });
    await offered(w);
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(false);
    expect(sent).toEqual([`greet ${NUMBER} null`, `live ${NUMBER} null`]);
    sent.length = 0;
    expect((await w.call("phone_number_release", { number: NUMBER, op: `op_${++ops}` })).isError).toBe(false);
    expect(sent).toEqual([`greet ${NUMBER} null`, `live ${NUMBER} null`]);

    const f = world();
    Object.assign(f.cfg, { unGreet: chutchut(true) });
    await offered(f);
    const a = f.claim();
    expect((await f.call("phone_number_claim", a)).isError).toBe(true);
    expect(f.calls).toContain(`release line_1 ${a.op}-undo`);
    expect(f.calls.some((c) => c.startsWith("attach"))).toBe(false);
    expect((await doorsOf(f.doors, "t_desk", "taf-desk")).some((d) => d.kind === "phone")).toBe(false);
  });

  it("clears a claimed number's greeting before it's attached, and a claim whose clear fails is given back and never filed", async () => {
    const w = world();
    const order: string[] = [];
    Object.assign(w.cfg, { unGreet: async (number: string) => { order.push(`clear ${number}`); } });
    const attach = w.cfg.lines.attach.bind(w.cfg.lines);
    w.cfg.lines.attach = async (id: string) => { order.push(`attach ${id}`); await attach(id); };
    await offered(w);
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(false);
    expect(order).toEqual([`clear ${NUMBER}`, "attach line_1"]);

    const f = world();
    Object.assign(f.cfg, { unGreet: async () => { throw new Error("chutchut down"); } });
    await offered(f);
    const a = f.claim();
    const r = await f.call("phone_number_claim", a);
    expect(r.isError).toBe(true);
    expect(f.calls).toContain(`release line_1 ${a.op}-undo`);
    expect(f.calls.some((c) => c.startsWith("attach"))).toBe(false);
    expect((await doorsOf(f.doors, "t_desk", "taf-desk")).some((d) => d.kind === "phone")).toBe(false);
    expect(await f.doors.get(doorKeys.route(`phone:${NUMBER}`))).toBeUndefined();
  });

  it("claims nothing for an agent that's no taf of the permit's account", async () => {
    const w = world();
    await offered(w);
    const a = w.claim();
    expect((await w.call("phone_number_claim", a, permit("phone_number_claim", a, { sub: "agt_other" }))).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });

  it("refuses a number that's a door already", async () => {
    const w = world();
    await offered(w);
    await changeDoors(w.doors, "t_desk", "taf-desk", (d) => [...d]);
    await w.doors.put(doorKeys.route(`phone:${NUMBER}`), { tenant: "t_other", taf: "taf-other", door: "phone" });
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(true);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });
});

describe("the phone door's claim relay: the money is KIFF's (condition 4, with cloud#695's hold)", () => {
  it("refuses a claim whose month in credits is missing, 0, or not a whole number", async () => {
    const w = world();
    await offered(w);
    for (const credits of [undefined, 0, -2000, 2000.5, "2000"]) {
      const a = { ...w.claim(), credits } as Record<string, unknown>;
      if (credits === undefined) delete a.credits;
      expect((await w.call("phone_number_claim", a)).isError).toBe(true);
    }
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });

  it("answers a refusal when Connect refuses, so KIFF releases the hold, and files no door", async () => {
    const w = world({ claim: async () => { throw new PhoneLineError("refused", "not available"); } });
    await offered(w);
    const r = await w.call("phone_number_claim", w.claim());
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/Nothing was claimed/);
    expect(await doorsOf(w.doors, "t_desk", "taf-desk")).toEqual([]);
  });

  it("releases a number it couldn't attach to the door's flow, and answers a refusal", async () => {
    const w = world({ attach: async () => { throw new PhoneLineError("failed", "flow"); } });
    await offered(w);
    const a = w.claim();
    const r = await w.call("phone_number_claim", a);
    expect(r.isError).toBe(true);
    expect(w.calls).toContain(`release line_1 ${a.op}-undo`);
    expect(await doorsOf(w.doors, "t_desk", "taf-desk")).toEqual([]);
  });
});

describe("the phone door's claim relay: what a failed claim leaves behind", () => {
  it("refuses a second number for a taf that has a phone door, before Connect is called", async () => {
    const w = world();
    await offered(w);
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(false);
    const r = await w.call("phone_number_claim", w.claim({ number: "+5716015678" }));
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/release it first/);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toHaveLength(1);
    expect(await doorsOf(w.doors, "t_desk", "taf-desk")).toEqual([expect.objectContaining({ address: NUMBER, lineID: "line_1" })]);
  });

  it("claims one number when one taf's two claims come at the same moment, and leaves nothing of the other", async () => {
    let free: () => void = () => undefined;
    const slow = new Promise<void>((r) => { free = r; });
    let n = 0;
    const w = world({ claim: async () => { const id = `line_${++n}`; await slow; return id; } });
    await offered(w);
    const first = w.call("phone_number_claim", w.claim());
    const second = w.call("phone_number_claim", w.claim({ number: "+5716015678" }));
    await new Promise((r) => setTimeout(r, 10));
    free();
    const answers = await Promise.all([first, second]);
    expect(answers.filter((r) => !r.isError)).toHaveLength(1);
    expect(answers.find((r) => r.isError)!.content[0]!.text).toMatch(/already claiming|phone door/);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toHaveLength(1);
    const doors = await doorsOf(w.doors, "t_desk", "taf-desk");
    expect(doors).toHaveLength(1);
    const other = doors[0]!.address === NUMBER ? "+5716015678" : NUMBER;
    expect(await w.doors.get(doorKeys.route(`phone:${other}`))).toBeUndefined();
    // The claim key goes once the claim is done: a later claim reads the door, not a claim under way.
    const again = await w.call("phone_number_claim", w.claim({ number: other }));
    expect(again.content[0]!.text).toMatch(/release it first/);
  });

  it("files no second phone door even when two claims got past the claim key, and gives the later number back", async () => {
    let free: () => void = () => undefined;
    const slow = new Promise<void>((r) => { free = r; });
    let n = 0;
    const w = world({ claim: async () => { const id = `line_${++n}`; await slow; return id; } });
    await offered(w);
    // As if the claim key weren't there: both claims pass it, and both read no door yet.
    const create = w.doors.create;
    w.doors.create = async (k, v, at) => (k.includes("#phone#claiming#") ? true : create(k, v, at));
    const first = w.call("phone_number_claim", w.claim());
    const second = w.call("phone_number_claim", w.claim({ number: "+5716015678" }));
    await new Promise((r) => setTimeout(r, 10));
    free();
    const answers = await Promise.all([first, second]);
    expect(answers.filter((r) => !r.isError)).toHaveLength(1);
    const doors = await doorsOf(w.doors, "t_desk", "taf-desk");
    expect(doors).toHaveLength(1);
    const lost = doors[0]!.lineID === "line_1" ? "line_2" : "line_1";
    expect(w.calls.some((c) => c.startsWith(`release ${lost} `) && c.endsWith("-undo"))).toBe(true);
    const other = doors[0]!.address === NUMBER ? "+5716015678" : NUMBER;
    expect(await w.doors.get(doorKeys.route(`phone:${other}`))).toBeUndefined();
  });

  it("leaves no route behind when the door can't be filed, so the number can be claimed again", async () => {
    const w = world();
    await offered(w);
    const swap = w.doors.swap;
    w.doors.swap = async () => false;
    const put = w.doors.put;
    w.doors.put = async (k, v, at) => { if (k.includes("#doors#") || k.endsWith("doors")) throw new Error("store down"); return put(k, v, at); };
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(true);
    w.doors.swap = swap;
    w.doors.put = put;
    expect(await w.doors.get(doorKeys.route(`phone:${NUMBER}`))).toBeUndefined();
    expect((await w.call("phone_number_claim", w.claim())).isError).toBe(false);
  });

  it("logs a number it couldn't give back, by account and operation alone, for the alarm", async () => {
    const w = world({ attach: async () => { throw new PhoneLineError("failed", "flow"); }, release: async () => { throw new PhoneLineError("denied", "AccessDeniedException"); } });
    await offered(w);
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((s: unknown) => { lines.push(String(s)); });
    const args = w.claim();
    try {
      expect((await w.call("phone_number_claim", args)).isError).toBe(true);
    } finally {
      spy.mockRestore();
    }
    expect(lines.map((l) => JSON.parse(l))).toContainEqual({ event: "phone_left_claimed", tenant: "t_desk", op: args.op });
    expect(lines.join("\n")).not.toContain("6011234");
  });
});

describe("the phone door's claim relay: a release Connect denies fails closed (the role holds no release yet)", () => {
  it("keeps the number filed as the tenant's door and says the release waits for a person", async () => {
    const w = world({ release: async () => { throw new PhoneLineError("denied", "AccessDeniedException"); } });
    await offered(w);
    await w.call("phone_number_claim", w.claim());
    const r = await w.call("phone_number_release", { number: NUMBER, op: `op_${++ops}` });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/waits for a person/);
    expect(await doorsOf(w.doors, "t_desk", "taf-desk")).toEqual([expect.objectContaining({ address: NUMBER, lineID: "line_1" })]);
    expect(await w.doors.get(doorKeys.route(`phone:${NUMBER}`))).toEqual({ tenant: "t_desk", taf: "taf-desk", door: "phone" });
  });
});

describe("the phone door's claim relay: words never pick a number (condition 6)", () => {
  it("takes the number only from the signed arguments, in one E.164 shape, never rewritten", async () => {
    const w = world();
    await offered(w);
    for (const number of ["57 601 1234", "+57-601-1234", "tel:+5716011234", "+5716011234 ", "+05716011234"]) {
      expect((await w.call("phone_number_claim", w.claim({ number }))).isError).toBe(true);
    }
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });
});

describe("the phone door's search", () => {
  it("offers Connect's free numbers for a country and type, at most ten, and only for CO and EC lines KIFF prices", async () => {
    const w = world();
    expect(await offerNumbers(w.cfg, "t_desk", "CO", "local")).toEqual([NUMBER, "+5716015678"]);
    await expect(offerNumbers(w.cfg, "t_desk", "US", "local")).rejects.toThrow(/no phone line/);
    await expect(offerNumbers(w.cfg, "t_desk", "EC", "toll_free")).rejects.toThrow(/no phone line/);
  });
});

describe("the phone door's claim relay, through tafs cloud (POST /v1/doors/phone/mcp)", () => {
  // The relay serves only the accounts TAFS_PHONE_TENANTS names (phone-connect.ts phoneLinesOn).
  beforeEach(() => { process.env.TAFS_PHONE_TENANTS = "t_desk"; });
  afterEach(() => { delete process.env.TAFS_PHONE_TENANTS; });
  const HOST = "tafs.test";
  function handlerWorld(phone = true) {
    const w = world();
    const tafs = memoryTafs();
    tafs.held.set("t_desk#taf-desk", { id: "taf-desk", name: "Desk", job: "custom", kiffAgent: "agt_desk", nameClaim: "c1", created: "2026-12-15T09:00:00Z" } as Taf);
    const deps = {
      agents: fakeAgents().api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
      removals: memoryRemovals(), archived: memoryArchived(), coach: w.store, permitKeys: keys, kiffBase: ISSUER, now: () => NOW,
      controlTransport: async () => "control-transport-0123456789",
      doors: { store: w.doors, secrets: { get: async () => undefined, put: async () => undefined, remove: async () => undefined },
        config: async () => ({ publicURL: `https://${HOST}`, secretsPrefix: "", ...(phone ? { phone: w.cfg.lines } : {}) }) },
    } as unknown as Deps;
    const raw = async (args: Record<string, unknown>, extra: Record<string, string>) => {
      const token = permit("phone_number_claim", args, { aud: `https://${HOST}/v1/doors/phone/mcp` });
      const r = await handle({ rawPath: "/v1/doors/phone/mcp", requestContext: { http: { method: "POST" } }, headers: { host: HOST, ...extra, "kiff-permit": token },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "phone_number_claim", arguments: args } }) } as HTTPEvent, deps);
      const body = JSON.parse(r.body || "{}") as { error?: string; result?: { isError: boolean; content: Array<{ text: string }> } };
      return { status: r.statusCode, body, result: body.result };
    };
    return { w, raw };
  }
  const transport = { "KIFF-Control-Transport": "control-transport-0123456789" };

  it("refuses a permit of an account TAFS_PHONE_TENANTS doesn't name, and claims nothing", async () => {
    process.env.TAFS_PHONE_TENANTS = "t_other";
    const { w, raw } = handlerWorld();
    await offered(w);
    const r = await raw(w.claim(), transport);
    expect(JSON.stringify(r.body)).toContain("phone lines aren't offered for this account");
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });

  it("is reached only through KIFF's gateway: a valid permit without its control transport claims nothing", async () => {
    const { w, raw } = handlerWorld();
    await offered(w);
    for (const extra of [{}, { "kiff-control-transport": "control-transport-0123456788" }]) {
      const r = await raw(w.claim(), extra);
      expect(r.status).toBe(401);
    }
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
    const ok = await raw(w.claim(), transport);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.result?.isError, ok.result?.content[0]?.text).toBe(false);
    expect(await doorsOf(w.doors, "t_desk", "taf-desk")).toEqual([expect.objectContaining({ kind: "phone", address: NUMBER })]);
  });

  it("answers nothing where the doors secret names no phone settings", async () => {
    const { w, raw } = handlerWorld(false);
    await offered(w);
    expect((await raw(w.claim(), transport)).status).toBe(404);
    expect(w.calls.filter((c) => c.startsWith("claim"))).toEqual([]);
  });
});
