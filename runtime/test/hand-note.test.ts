import { describe, expect, it, vi } from "vitest";
import { handle, HAND_NOTE, type Deps, type HTTPEvent } from "../src/cloud/handler.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { forwardHand, handsAddress, type HandOutcome } from "../src/cloud/forward.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

/**
 * planque's signed note that a hand-over in the person's Chrome was answered (done, skipped, or planque's own clock ran
 * out), handed to kiff/agents unread. kiff/agents checks planque's signature, the label, the fields, the time, the
 * tenant, the run and its pause; tafs cloud only carries the bytes and continues the run kiff/agents names. Synthetic
 * notes and signatures: none is a real one.
 */

const NOW = new Date("2026-12-09T21:00:00Z");
// planque's shape: a raw 64-byte P-256 r‖s, base64url without padding, 86 characters.
const SIG = "synthetic-signature_" + "A".repeat(66);
// A note as planque would send it, with a byte past ASCII, so a re-encoding would show.
const NOTE = '{"answer":"done","at":"2026-12-09T20:59:58Z","hand":"h_1","run":"run_1","tenant":"t_acme","x":"é"}';

const answering = (status: number, sent: Array<{ url: string; init?: RequestInit }> = [], body = "{}") =>
  (async (url: string, init?: RequestInit) => { sent.push({ url, init }); return new Response(body, { status }); }) as unknown as typeof fetch;

describe("handing planque's note to kiff/agents", () => {
  it("sends its bytes and its signature exactly as planque sent them", async () => {
    const sent: Array<{ url: string; init?: RequestInit }> = [];
    const bytes = new TextEncoder().encode(NOTE);
    await forwardHand(answering(200, sent), "https://alerts.example/planque/hands", SIG, bytes);
    expect(sent[0]!.url).toBe("https://alerts.example/planque/hands");
    expect(Buffer.from(sent[0]!.init?.body as Uint8Array).equals(Buffer.from(bytes))).toBe(true);
    const headers = sent[0]!.init?.headers as Record<string, string>;
    expect(headers["planque-signature"]).toBe(SIG);
    expect(headers["kiff-signature"]).toBeUndefined();
  });

  it("continues only a run kiff/agents names with its account, never one read from the note", async () => {
    const named = answering(200, [], '{"run":{"id":"run_1","agent":"taf-1","tenant":"t_acme"}}');
    await expect(forwardHand(named, "https://a.example/h", SIG, new Uint8Array())).resolves.toEqual({ kind: "taken", ready: { id: "run_1", agent: "taf-1", tenant: "t_acme" } });
    for (const body of ["", "{}", '{"run":{"id":"run_1","agent":"taf-1"}}', '{"run":{"id":"run_1","agent":"taf-1","tenant":7}}', "not json"]) {
      await expect(forwardHand(answering(200, [], body), "https://a.example/h", SIG, new Uint8Array())).resolves.toEqual({ kind: "taken" });
    }
  });

  it("hands notes on only to an https address, so a note and its signature never go out in the clear", () => {
    expect(handsAddress("https://agents.example/hands")).toBe("https://agents.example/hands");
    for (const url of [undefined, "", "http://agents.example/hands", "agents.example/hands", "ftp://agents.example/hands", "not a url"]) {
      expect(handsAddress(url)).toBeUndefined();
    }
  });

  it("tells an early note apart, takes any other 4xx as final by its code, and fails on a 5xx", async () => {
    await expect(forwardHand(answering(404, [], "no run has paused on this hold yet\n"), "https://a.example/h", SIG, new Uint8Array())).resolves.toEqual({ kind: "early" });
    await expect(forwardHand(answering(404, [], "no such route"), "https://a.example/h", SIG, new Uint8Array())).resolves.toEqual({ kind: "refused", status: 404 });
    await expect(forwardHand(answering(401, [], '{"error":"hand_signature"}'), "https://a.example/h", SIG, new Uint8Array())).resolves.toEqual({ kind: "refused", status: 401, code: "hand_signature" });
    // A code that isn't a typed code is never passed on: it could quote the note.
    await expect(forwardHand(answering(400, [], '{"error":"run run_1 is not paused"}'), "https://a.example/h", SIG, new Uint8Array())).resolves.toEqual({ kind: "refused", status: 400 });
    await expect(forwardHand(answering(503), "https://a.example/h", SIG, new Uint8Array())).rejects.toThrow(/503/);
  });

  it("never follows a redirect: the note and its signature stay with kiff/agents' address, and planque sends it again", async () => {
    const sent: Array<{ url: string; init?: RequestInit }> = [];
    await forwardHand(answering(200, sent), "https://a.example/h", SIG, new Uint8Array());
    expect(sent[0]!.init?.redirect).toBe("manual");
    for (const status of [301, 302, 303, 307, 308]) {
      await expect(forwardHand(answering(status), "https://a.example/h", SIG, new Uint8Array())).rejects.toThrow(/redirect/);
    }
    // Node's own fetch, against two local servers: the first answers 307 to the second, which must never be asked.
    const reached: string[] = [];
    const elsewhere = createServer((req, res) => { reached.push(String(req.headers["planque-signature"])); res.end("{}"); });
    await new Promise<void>((ok) => elsewhere.listen(0, "127.0.0.1", ok));
    const to = `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}/h`;
    const agents = createServer((_req, res) => { res.writeHead(307, { location: to }); res.end(); });
    await new Promise<void>((ok) => agents.listen(0, "127.0.0.1", ok));
    try {
      await expect(forwardHand(fetch, `http://127.0.0.1:${(agents.address() as AddressInfo).port}/h`, SIG, new TextEncoder().encode(NOTE))).rejects.toThrow(/redirect/);
      expect(reached).toEqual([]);
    } finally {
      await Promise.all([agents, elsewhere].map((s) => new Promise((ok) => s.close(ok))));
    }
  });
});

function world(outcome?: (signature: string, body: Uint8Array) => Promise<HandOutcome>) {
  const agents = fakeAgents(() => NOW);
  const continued: string[] = [];
  agents.api.continueRun = (async (tenant: string, agent: string, run: string) => { continued.push(`${tenant} ${agent} ${run}`); return {} as never; }) as typeof agents.api.continueRun;
  const handed: Array<{ signature: string; body: Buffer }> = [];
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: memoryTafs(), names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => { throw new Error("KIFF's forward is never used for planque's note"); },
    fetch: (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch, now: () => NOW, coach: memoryCoach(() => NOW),
    planqueBase: "https://planque.test", kiffBase: "https://api.test",
    ...(outcome ? { forwardHand: async (signature: string, body: Uint8Array) => { handed.push({ signature, body: Buffer.from(body) }); return outcome(signature, body); } } : {}),
  };
  const call = async (body: string | Buffer, headers: Record<string, string> = { "planque-signature": SIG }, base64 = false) => {
    const event: HTTPEvent = {
      rawPath: "/v1/planque/hands", requestContext: { http: { method: "POST" } }, headers,
      body: base64 ? Buffer.from(body).toString("base64") : String(body), ...(base64 ? { isBase64Encoded: true } : {}),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) as Record<string, unknown> : {} };
  };
  return { call, handed, continued };
}

describe("POST /v1/planque/hands", () => {
  it("is 404 where kiff/agents' path for it isn't set", async () => {
    expect((await world().call(NOTE)).status).toBe(404);
  });

  it("hands the note on unread, its bytes and signature unchanged, and continues the run kiff/agents names, at once", async () => {
    const w = world(async () => ({ kind: "taken", ready: { id: "run_1", agent: "taf-1", tenant: "t_acme" } }));
    const r = await w.call(NOTE);
    expect(r).toEqual({ status: 200, body: { handed_on: true } });
    expect(w.handed).toHaveLength(1);
    expect(w.handed[0]!.signature).toBe(SIG);
    expect(w.handed[0]!.body.equals(Buffer.from(NOTE, "utf8"))).toBe(true);
    expect(w.continued).toEqual(["t_acme taf-1 run_1"]);
    // A base64 body (API Gateway's binary) is handed on as the same bytes.
    const b = world(async () => ({ kind: "taken" }));
    const raw = Buffer.concat([Buffer.from(NOTE, "utf8"), Buffer.from([0xff])]);
    expect((await b.call(raw, undefined, true)).status).toBe(200);
    expect(b.handed[0]!.body.equals(raw)).toBe(true);
    expect(b.continued).toEqual([]);
  });

  it("never reads the note: a note naming another account or run continues only what kiff/agents names", async () => {
    const lying = '{"answer":"done","at":"2026-12-09T20:59:58Z","hand":"h_1","run":"run_bo","tenant":"t_other"}';
    const w = world(async () => ({ kind: "taken", ready: { id: "run_1", agent: "taf-1", tenant: "t_acme" } }));
    expect((await w.call(lying)).status).toBe(200);
    expect(w.continued).toEqual(["t_acme taf-1 run_1"]);
    // Not even a body that isn't JSON is refused here: whether it's a note is kiff/agents' check.
    const n = world(async () => ({ kind: "refused", status: 400, code: "hand_shape" }));
    expect(await n.call("not json")).toEqual({ status: 400, body: { error: "kiff/agents refused the note", code: "hand_shape" } });
    expect(n.handed).toHaveLength(1);
  });

  it("refuses any signature not of planque's shape before handing anything on, so junk never costs kiff/agents a call", async () => {
    expect(SIG).toHaveLength(HAND_NOTE.signature);
    // planque's own: the shared vector, made with stepkey.SignBody under a test-only key, is let through.
    const vector = world(async () => ({ kind: "taken" }));
    expect((await vector.call('{"answer":"done","at":"2026-12-09T20:30:00Z","hand":"hnd_4kq7","run":"run_9f2c","tenant":"t1"}',
      { "planque-signature": "JdvHiR03rOFwgl_lRUvRsVCZs7-6QG1LTpxN_Cwa8F4wiJV1D39iLrHqczwtVwtB54bfCw7aViqlkmskewDT9Q" })).status).toBe(200);
    expect(vector.handed).toHaveLength(1);
    expect(Buffer.from(SIG, "base64url")).toHaveLength(64);
    const w = world(async () => ({ kind: "taken" }));
    const off = [{}, { "planque-signature": "" }, { "planque-signature": SIG.slice(1) }, { "planque-signature": SIG + "A" },
      // standard base64 with padding, DER as KMS returns it, spaces and control characters
      { "planque-signature": SIG.slice(0, 84) + "==" }, { "planque-signature": SIG.slice(0, 85) + "+" }, { "planque-signature": "MEUCIQ" + "A".repeat(90) },
      { "planque-signature": SIG.slice(0, 85) + " " }, { "planque-signature": SIG.slice(0, 85) + "\u0000" }, { "kiff-signature": SIG }];
    for (const headers of off) {
      expect((await w.call(NOTE, headers)).status).toBe(401);
    }
    expect(w.handed).toHaveLength(0);
  });

  it("refuses an empty note or one past its size cap, before handing anything on", async () => {
    const w = world(async () => ({ kind: "taken" }));
    expect((await w.call("")).status).toBe(400);
    expect((await w.call("x".repeat(HAND_NOTE.bytes + 1))).status).toBe(413);
    expect((await w.call("é".repeat(HAND_NOTE.bytes / 2 + 1))).status).toBe(413);
    expect(w.handed).toHaveLength(0);
    expect((await w.call("x".repeat(HAND_NOTE.bytes))).status).toBe(200);
  });

  it("answers an early note 409, a refused one by kiff/agents' status and code, and a failed hand-on 502, continuing nothing", async () => {
    const early = world(async () => ({ kind: "early" }));
    expect(await early.call(NOTE)).toEqual({ status: 409, body: { error: "no run has paused on this hand-over yet; send it again", code: "hand_early" } });
    // kiff/agents' 409 is final (another run is paused on that hand-over): never the 409 planque sends again on.
    const other = world(async () => ({ kind: "refused", status: 409, code: "hand_other_run" }));
    expect(await other.call(NOTE)).toEqual({ status: 422, body: { error: "kiff/agents refused the note", code: "hand_other_run" } });
    const stale = world(async () => ({ kind: "refused", status: 401, code: "hand_stale" }));
    expect(await stale.call(NOTE)).toEqual({ status: 401, body: { error: "kiff/agents refused the note", code: "hand_stale" } });
    const down = world(async () => { throw new Error("kiff/agents answered 503"); });
    expect((await down.call(NOTE)).status).toBe(502);
    for (const w of [early, other, stale, down]) expect(w.continued).toEqual([]);
  });

  it("logs its outcome and code only, never the note, its ids or its signature", async () => {
    const logs = vi.spyOn(console, "log");
    const errors = vi.spyOn(console, "error");
    await world(async () => ({ kind: "taken", ready: { id: "run_1", agent: "taf-1", tenant: "t_acme" } })).call(NOTE);
    await world(async () => ({ kind: "refused", status: 401, code: "hand_stale" })).call(NOTE);
    await world(async () => { throw new Error("kiff/agents answered 503"); }).call(NOTE);
    const lines = [...logs.mock.calls, ...errors.mock.calls].map((c) => c.map(String).join(" "));
    logs.mockRestore();
    errors.mockRestore();
    expect(lines.filter((l) => l.includes("hand_note"))).toEqual([
      JSON.stringify({ event: "hand_note", outcome: "taken", ready: true }),
      JSON.stringify({ event: "hand_note", outcome: "refused", status: 401, code: "hand_stale" }),
    ]);
    for (const l of lines) for (const secret of [SIG, "run_1", "t_acme", "h_1", "taf-1"]) expect(l).not.toContain(secret);
  });
});
