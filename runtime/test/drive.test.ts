import { readFileSync } from "node:fs";
import { AgentsError } from "../src/cloud/agents.js";
import { describe, expect, it, vi } from "vitest";
import { type CoachCall, Rich } from "../src/cloud/coach.js";
import { askApp, CONTINUE_SAID, currentDrive, DRIVE, driveArgs, DriveError, drivePaused, driveRecaps, DriveRefusal, driveSteps, driveStream, endDrive, END_SAID, END_WHY, END_WORDS, PAUSED_SAID, pauseDrive, putResult, resultOf, resumeDrive, startDrive } from "../src/cloud/drive.js";
import { coachTool, type Deps, handle, handleStream, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { ungated, fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

/**
 * Coach drives the app (kiff/tafs#544, docs/drive.md): the person approves one request with
 * the approval key; while the drive is on, Coach's looks and steps reach their phone through
 * the drive stream and come back with the screen. It ends, and never resumes, when the owner
 * touches the app, leaves it, stops it, or it sits idle; a halt ends it too.
 */

const T = "t_acme";
const ANA = "u_ana";
const NOW = new Date("2026-11-06T00:30:00Z");
const PNG = Buffer.from("not really a png, but base64").toString("base64");

/** A clock the held call moves forward, and a phone that answers each request the stream hands it. */
function rig() {
  let clock = NOW;
  const store = memoryCoach(() => clock);
  const now = () => clock;
  let phone: ((r: { id: string; tool: string; args: Record<string, unknown> }, drive: string) => Record<string, unknown> | undefined) | undefined;
  const wait = async (ms: number) => {
    clock = new Date(clock.getTime() + ms);
    if (!phone) return;
    const d = await currentDrive(store, T, ANA, clock);
    if (!d || d.ended) return;
    for (const r of (await store.take(`${T}#drive-q#${d.id}`)) as Array<{ id: string; tool: string; args: Record<string, unknown> }>) {
      const answer = phone(r, d.id);
      if (answer) await putResult(store, T, ANA, d.id, r.id, answer, clock);
    }
  };
  return { store, now, wait, at: (d: Date) => { clock = d; }, answers: (f: typeof phone) => { phone = f; } };
}

describe("a drive, on its own", () => {
  it("starts for one request, and a second start ends the first as replaced", async () => {
    const r = rig();
    const a = await startDrive(r.store, T, ANA, "s_1", "Set up Refunds", r.now());
    expect(a).toMatchObject({ person: ANA, session: "s_1", task: "Set up Refunds" });
    const b = await startDrive(r.store, T, ANA, "s_1", "Turn off suggestions", r.now());
    expect(b.id).not.toBe(a.id);
    expect((await currentDrive(r.store, T, ANA, r.now()))?.id).toBe(b.id);
    await expect(startDrive(r.store, T, ANA, "s_1", "", r.now())).rejects.toBeInstanceOf(DriveError);
  });

  it("sends Coach's step to the phone and holds for the screen after it", async () => {
    const r = rig();
    await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    const seen: unknown[] = [];
    r.answers((req) => {
      seen.push(req);
      return { outcome: "done", line: "Tapped Run now", image: { media_type: "image/png", data: PNG }, touched: { words: "Run now", taf: "Chargebacks" } };
    });
    const a = await askApp(r.store, T, ANA, "app_act", { action: "tap", line: "Tapping Run now", at: { x: 120.4, y: 980 } }, r.now, r.wait);
    expect(seen).toMatchObject([{ tool: "app_act", args: { action: "tap", line: "Tapping Run now", at: { x: 120, y: 980 } } }]);
    expect(a).toMatchObject({ result: { outcome: "done", line: "Tapped Run now", image: { media_type: "image/png" } } });
  });

  it("answers at once when no drive is on, or it ended, and says why", async () => {
    const r = rig();
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait)).toMatchObject({ off: expect.stringContaining("no drive is on") });
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await endDrive(r.store, T, ANA, "owner_took_over", r.now(), d.id);
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait)).toMatchObject({ ended: { why: "owner_took_over" } });
  });

  it("ends a held call as soon as the owner takes over, and never resumes", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    let polls = 0;
    const wait = async (ms: number) => {
      await r.wait(ms);
      if (++polls === 3) await endDrive(r.store, T, ANA, "owner_took_over", r.now(), d.id);
    };
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, wait)).toMatchObject({ ended: { why: "owner_took_over" } });
    expect((await currentDrive(r.store, T, ANA, r.now()))?.ended?.why).toBe("owner_took_over");
    await expect(putResult(r.store, T, ANA, d.id, "rq_1", { outcome: "done", line: "late" }, r.now())).rejects.toMatchObject({ status: 409 });
  });

  it("gives up on a phone that doesn't answer in 20 seconds", async () => {
    const r = rig();
    await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    const started = r.now().getTime();
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait)).toEqual({ timedOut: true });
    expect(r.now().getTime() - started).toBeGreaterThanOrEqual(DRIVE.holdMs);
  });

  it("ends when nothing is done for 15 minutes", async () => {
    const r = rig();
    await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    r.at(new Date(NOW.getTime() + DRIVE.idleMs + 1000));
    expect((await currentDrive(r.store, T, ANA, r.now()))?.ended?.why).toBe("idle");
  });

  it("takes only another phone's answer for its own drive", async () => {
    const r = rig();
    await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await expect(putResult(r.store, T, ANA, "someone-elses", "rq_1", { outcome: "done", line: "x" }, r.now())).rejects.toMatchObject({ status: 404 });
    await expect(putResult(r.store, T, "u_bo", "x", "rq_1", { outcome: "done", line: "x" }, r.now())).rejects.toMatchObject({ status: 404 });
  });

  it("streams each request to the phone, then ended with why", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await r.store.append(`${T}#drive-q#${d.id}`, { id: "rq_1", tool: "app_look", args: {}, at: NOW.toISOString() }, new Date(NOW.getTime() + 60_000));
    const out: string[] = [];
    let polls = 0;
    for await (const chunk of driveStream(r.store, T, ANA, d.id, r.now, async (ms) => {
      await r.wait(ms);
      if (++polls === 2) await endDrive(r.store, T, ANA, "left_app", r.now(), d.id);
    })) out.push(chunk);
    expect(out[0]).toBe(`event: drive\ndata: ${JSON.stringify({ drive: d.id })}\n\n`);
    expect(out[1]).toContain("event: request");
    expect(out[1]).toContain("\"rq_1\"");
    expect(out.at(-1)).toBe(`event: ended\ndata: ${JSON.stringify({ why: "left_app", words: "The app left the screen, so Coach stopped" })}\n\n`);
  });

  it("tells the person each end in their own words, as docs/drive.md lists them, and Coach in its own", () => {
    const doc = readFileSync(new URL("../../docs/drive.md", import.meta.url), "utf8");
    for (const why of END_WHY) {
      expect(doc).toContain(`| \`${why}\` | ${END_SAID[why]} |`);
      expect(END_SAID[why]).not.toBe(END_WORDS[why]);
      expect(END_SAID[why]).not.toMatch(/\bthe owner\b/i);
    }
  });

  it("checks Coach's arguments: a point or an element, a caption, a text only for type", () => {
    expect(() => driveArgs("app_act", { action: "tap", at: { x: 1, y: 2 } })).toThrow(DriveRefusal);
    expect(() => driveArgs("app_act", { action: "tap", line: "Tapping", at: { x: 1, y: 2 }, element: "e1" })).toThrow(/not both/);
    expect(() => driveArgs("app_act", { action: "approve", line: "x" })).toThrow(/action is one of/);
    expect(() => driveArgs("app_look", { wait: "anything" })).toThrow(/wait is one of/);
    expect(driveArgs("app_act", { action: "type", line: "Typing the limit", text: "50", at: { x: 1, y: 1 } })).toEqual({ action: "type", line: "Typing the limit", text: "50" });
    expect(driveArgs("app_look", { tree: true, extra: "dropped" })).toEqual({ tree: true });
  });

  it("checks the phone's answer: an image within its size, of an image type", () => {
    expect(() => resultOf({ outcome: "maybe", line: "x" })).toThrow(DriveError);
    expect(() => resultOf({ outcome: "done", line: "x", image: { media_type: "image/gif", data: PNG } })).toThrow(/image is/);
    const big = "A".repeat(Math.ceil((DRIVE.imageMax + 10) * 4 / 3));
    expect(() => resultOf({ outcome: "done", line: "x", image: { media_type: "image/jpeg", data: big } })).toThrow(/at most/);
    expect(resultOf({ outcome: "refused", line: "That's yours to confirm", secret: "dropped" })).toEqual({ outcome: "refused", line: "That's yours to confirm" });
  });
});

// The handler: the phone's routes and Coach's tool.

const ME = { tenant_id: T, subject: ANA, api_key: false, capabilities: ["read", "cards.manage"] };
const COACH = "taf-cccc0000000000000000";

function net(signed: { key?: string; window?: unknown }) {
  return (async (url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    if (String(headers.authorization ?? "") !== "Bearer ana") return new Response("{}", { status: 401 });
    if (url.endsWith("/v1/me")) return new Response(JSON.stringify(ME), { status: 200 });
    if (url.endsWith("/v1/me/device-signature")) return new Response(JSON.stringify({ signed: true, ...signed }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

async function world(signed: { key?: string; window?: unknown } = { key: "critical" }) {
  let clock = NOW;
  const agents = fakeAgents(() => clock);
  const tafs = memoryTafs();
  const taf: Taf = { id: COACH, name: "Coach", job: "setup", kiffAgent: "setup-acme", nameClaim: "c", created: "2026-11-01T09:00:00Z" };
  tafs.held.set(`${T}#${COACH}`, taf);
  await agents.api.putAgent(T, COACH, {} as never);
  agents.access.set(ANA, { cards_manage: true });
  const run = await agents.api.startRun(T, COACH, "Show me how to run Chargebacks", { requester: { kind: "member", id: ANA } });
  const stored = agents.runs.find((r) => r.id === run.id)!;
  agents.ask(stored, { type: "drive", id: "d1", text: "Run Chargebacks" });
  /** Coach's run at work, as it is while it calls a tool. */
  const working = () => { stored.status = "RUNNING"; };
  const coach = memoryCoach(() => clock);
  const events: Array<Record<string, unknown>> = [];
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: net(signed), now: () => clock, coach, kiffBase: "https://api.test",
    events: { add: async (_t, e) => { events.push(e as Record<string, unknown>); }, list: async () => [] },
    sleep: async (ms) => { clock = new Date(clock.getTime() + ms); },
  };
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const event: HTTPEvent = {
      rawPath: path, requestContext: { http: { method } },
      headers: { authorization: "Bearer ana", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
  };
  const told = () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "d1")?.result as { answer?: unknown } | undefined;
  const coachCall: CoachCall = { tenant: T, coach: "setup-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }), person: { subject: ANA, permit: "p" } };
  return { agents, deps, coach, call, told, events, coachCall, session: stored.session, working, stored };
}

const SIGNED = { "kiff-device-signature": "t=2026-11-06T00:30:00Z,v1=sig" };

describe("a drive, from the phone", () => {
  it("starts only with the approval key, and Coach's drive card hears it's on", async () => {
    const w = await world();
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ drive: { session: w.session, task: "Run Chargebacks" } });
    expect(w.told()?.answer).toBe("approved: the drive is on");
    expect(w.events).toEqual([{ kind: "drive_started", title: "Coach started driving", detail: "Run Chargebacks" }]);
  });

  // A computer's approval key is its passkey (KIFF-Passkey-Assertion): it starts a drive as the phone's fingerprint does.
  it("starts with a computer's passkey, checked by KIFF in place of a signature", async () => {
    const w = await world();
    const sent: Array<Record<string, unknown>> = [];
    const base = w.deps.fetch!;
    w.deps.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/v1/me/device-signature")) sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return base(url, init);
    }) as typeof fetch;
    const passkey = "t=2026-11-06T00:30:00Z,a=assertion";
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, { "kiff-passkey-assertion": passkey });
    expect(r.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", uri: "/v1/coach/drive", passkey });
    expect(sent[0]).not.toHaveProperty("signature");
    // Both at once: refused, and nothing more is asked of KIFF.
    const w2 = await world();
    const both = await w2.call("POST", "/v1/coach/drive", { session: w2.session, task: "Run Chargebacks", component: "d1" }, { ...SIGNED, "kiff-passkey-assertion": passkey });
    expect(both.status).toBe(400);
    expect(both.body.code).toBe("signature_twice");
    expect(await currentDrive(w2.coach, T, ANA, NOW)).toBeUndefined();
  });

  it("refuses the device key, a window's tap, and no signature: nothing starts", async () => {
    for (const signed of [{ key: "device" }, { key: "critical", window: { id: "w", open: true } }, {}]) {
      const w = await world(signed);
      const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
      expect(r.status, JSON.stringify(signed)).toBe(403);
      expect(r.body.code).toBe("critical_key_required");
      expect(await currentDrive(w.coach, T, ANA, NOW)).toBeUndefined();
      expect(w.told()).toBeUndefined();
    }
    const w = await world();
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "x" })).status).toBe(403);
  });

  it("never takes a drive card's approval as a plain answer; declining is one", async () => {
    const w = await world();
    const approve = await w.call("POST", `/v1/tafs/${COACH}/components/d1/answer`, { answer: "approved: the drive is on" });
    expect(approve.status).toBe(400);
    expect(w.told()).toBeUndefined();
    const decline = await w.call("POST", `/v1/tafs/${COACH}/components/d1/answer`, { answer: "declined" });
    expect(decline.status).toBe(200);
    expect(w.told()?.answer).toBe("declined");
  });

  /** Coach's rules, then its Agree card, in a run of the world's chat. */
  async function rulesCard(w: Awaited<ReturnType<typeof world>>) {
    const rules = await w.agents.api.startRun(T, COACH, "Set up Refunds", { requester: { kind: "member", id: ANA }, session: w.session });
    const stored = w.agents.runs.find((r) => r.id === rules.id)!;
    w.agents.ask(stored, { type: "notice", id: "n1", text: "Refunds up to €100 each.", rules: [{ tool: "refund", over: "ask" }] });
    w.agents.ask(stored, { type: "confirm", id: "agree1", agrees: "n1", text: "Do you agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change something", value: "change" }] });
    return () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "agree1")?.result as { answer?: unknown } | undefined;
  }

  it("answers no card while Coach drives, by its button or its old form; paused or stopped, the person's tap does", async () => {
    const w = await world();
    const answer = await rulesCard(w);
    const logged: unknown[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: unknown) => { logged.push(line); });
    try {
      const id = ((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).body.drive as { id: string }).id;
      for (const a of ["agree", "change"]) {
        expect(await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: a, session: w.session })).toMatchObject({ status: 409, body: { code: "drive_on" } });
      }
      expect(await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm agree1] agree", session: w.session })).toMatchObject({ status: 409, body: { code: "drive_on" } });
      expect(answer()).toBeUndefined();
      const lines = logged.map((l) => JSON.parse(String(l)) as Record<string, unknown>).filter((l) => l.event === "card_answer");
      expect(lines).toEqual([
        { event: "card_answer", type: "confirm", rules: true, via: "button", drive: true, refused: true },
        { event: "card_answer", type: "confirm", rules: true, via: "button", drive: true, refused: true },
        { event: "card_answer", type: "confirm", rules: true, via: "message", drive: true, refused: true },
      ]);
      for (const l of logged) expect(String(l)).not.toMatch(/agree1|n1|u_ana|t_acme|Refunds|Chargebacks/);
      // The person's touch pauses it: their own Agree goes through.
      await w.call("POST", "/v1/coach/drive/pause", { drive: id });
      // As the app does, the person reads the chat before their Agree: the rules are kept as served (textAgreeOff).
      await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
      expect((await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: w.session })).status).toBe(200);
      expect(answer()).toMatchObject({ answer: "agree" });
      expect(logged.map((l) => String(l)).filter((l) => l.includes("card_answer")).at(-1)).toBe(
        JSON.stringify({ event: "card_answer", type: "confirm", rules: true, via: "button", drive: false, refused: false }));
    } finally {
      log.mockRestore();
    }
  });

  // 5 Dec, the OPPO: a read-only Outlook taf's rules came as `rules: []` under an Agree, with no line to read. In a chat that
  // connects an app, that Agree is refused by tafs cloud, whatever the app draws; Change them still goes, and a taf with no
  // app agrees to `rules: []` as before.
  it("refuses an Agree to rules that list nothing in a chat that connects an app, by its button or its old form", async () => {
    const blank = async (app: "sign_in" | "planque" | "none") => {
      const w = await world();
      const run = await w.agents.api.startRun(T, COACH, "Set up Inbox summaries", { requester: { kind: "member", id: ANA }, session: w.session });
      const stored = w.agents.runs.find((r) => r.id === run.id)!;
      if (app === "sign_in") w.agents.show(stored, { type: "sign_in", id: "s1", grant: "gr_1", text: "Sign in at Outlook", answer: "signed in" });
      if (app === "planque") {
        const list = w.agents.events.get(stored.session!) ?? [];
        list.push({ session: stored.session!, run: stored.id, seq: list.length + 1, time: "2026-10-23T10:00:00Z", kind: "tool_call", body: { tool: "planque", input: { action: "request", server: "outlook" }, call_id: "c1" } });
        w.agents.events.set(stored.session!, list);
      }
      w.agents.show(stored, { type: "notice", id: "n1", text: "What Inbox summaries may do in your Outlook.", rules: [] });
      w.agents.ask(stored, { type: "confirm", id: "agree1", agrees: "n1", text: "Agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change them", value: "change" }] });
      const answer = () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "agree1")?.result as { answer?: unknown } | undefined;
      return { w, answer };
    };
    // What the apps draw is what tafs cloud takes (2.8): the conversation serves `agreeable` on the confirm, exactly as Agree
    // would answer it, so no app keeps its own copy of the rule.
    const agreeable = async (w: Awaited<ReturnType<typeof world>>) =>
      ((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id?: string; agreeable?: unknown } }>)
        .find((c) => c.component.id === "agree1")?.component.agreeable;
    for (const app of ["sign_in", "planque"] as const) {
      const { w, answer } = await blank(app);
      expect(await agreeable(w), app).toBe(false);
      expect(await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: w.session }), app).toMatchObject({ status: 409, body: { code: "rules_blank" } });
      expect(await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm agree1] agree", session: w.session }), app).toMatchObject({ status: 409, body: { code: "rules_blank" } });
      expect(answer()).toBeUndefined();
      // Change them goes: Coach shows the rules again.
      expect((await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "change", session: w.session })).status).toBe(200);
      expect(answer()).toMatchObject({ answer: "change" });
    }
    // A taf with no app: `rules: []` is agreed as before.
    const { w, answer } = await blank("none");
    expect(await agreeable(w)).toBe(true);
    expect((await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: w.session })).status).toBe(200);
    expect(answer()).toMatchObject({ answer: "agree" });
  });

  // Bench 16 (21 Dec): a pay's notice streamed as it comes carries the person's one saved address on its line, as the
  // conversation serves it and the agreement records it (agreed-text.ts): one text, whichever way it's read.
  it("streams a pay's notice with the person's one saved address on its line", async () => {
    const { buyingKey } = await import("../src/cloud/buying.js");
    const w = await world();
    const home = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
    await w.coach.put(buyingKey(T), { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: [home] } }, new Date("2099-01-01T00:00:00Z"));
    const run = await w.agents.api.startRun(T, COACH, "Buy office supplies", { requester: { kind: "member", id: ANA }, session: w.session });
    w.agents.runs.find((r) => r.id === run.id)!.status = "COMPLETED";
    const n1 = { type: "notice", id: "n1", text: "Buys office supplies; every purchase asks you first.",
      lines: [{ text: "Buys office supplies; every purchase asks you first.", tools: ["browse_pay"] }], rules: [{ tool: "browse_pay", over: "ask", ways: ["shop_system"] }] };
    w.agents.streamed.push({ event: "delta", data: { kind: "component", component: n1 } });
    const r = await handleStream({ rawPath: `/v1/tafs/${COACH}/messages/stream`, requestContext: { http: { method: "POST" } }, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ text: "Go on", session: w.session }) }, w.deps);
    let raw = "";
    for await (const chunk of r.body) raw += chunk;
    expect(r.statusCode, raw).toBe(200);
    const notice = raw.split("\n\n").filter((b) => b.startsWith("event: component")).map((b) => JSON.parse(b.split("\n").find((l) => l.startsWith("data: "))!.slice(6)) as { component: Record<string, unknown> }).find((c) => c.component.id === "n1")!.component;
    expect(String(notice.text)).toContain("Delivers to A. Martin, 1 rue de la Paix, 75002 Paris, FR.");
  });

  // The label is on the notice the moment it's drawn: a figure the person never typed says it's Coach's, with no mark of
  // Coach's on it, and what they wrote in this chat isn't. The chat's next read says the same words.
  it("streams a rules notice with whose figure each is, as the chat's read says it", async () => {
    const w = await world();
    const run = await w.agents.api.startRun(T, COACH, "Pay my suppliers, at most €500 a day", { requester: { kind: "member", id: ANA }, session: w.session });
    const stored = w.agents.runs.find((r) => r.id === run.id)!;
    stored.status = "COMPLETED";
    const n1 = { type: "notice", id: "n1", text: "Pays suppliers.", rules: [{ tool: "pay_supplier", over: "refuse", currency: "EUR", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 50000 }] }] };
    w.agents.streamed.push({ event: "delta", data: { kind: "component", component: n1 } });
    const r = await handleStream({ rawPath: `/v1/tafs/${COACH}/messages/stream`, requestContext: { http: { method: "POST" } }, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ text: "Go on", session: w.session }) }, w.deps);
    let raw = "";
    for await (const chunk of r.body) raw += chunk;
    expect(r.statusCode, raw).toBe(200);
    const streamed = raw.split("\n\n").filter((b) => b.startsWith("event: component")).map((b) => JSON.parse(b.split("\n").find((l) => l.startsWith("data: "))!.slice(6)) as { component: Record<string, unknown> }).find((c) => c.component.id === "n1")!.component;
    expect(String(streamed.text)).toContain("Coach's suggestion: Past €50 each, it's refused. Past €500 a day, it's refused.");
    w.agents.show(stored, n1);
    const read = await handle({ rawPath: `/v1/tafs/${COACH}/conversation`, requestContext: { http: { method: "GET" } }, headers: { authorization: "Bearer ana" } }, w.deps);
    const kept = (JSON.parse(read.body) as { components: Array<{ component: Record<string, unknown> }> }).components.find((c) => c.component.id === "n1")!.component;
    expect(kept.text).toBe(streamed.text);
  });

  // The stream says it as the conversation does, read from the chat as the answer will read it: an app draws the confirm
  // as it comes, and never decides it itself.
  it("streams a confirm with whether its Agree is taken", async () => {
    const streamed = async (app: "sign_in" | "none", confirm: Record<string, unknown>, notice: "stored" | "this_turn" = "stored") => {
      const w = await world();
      const run = await w.agents.api.startRun(T, COACH, "Set up Inbox summaries", { requester: { kind: "member", id: ANA }, session: w.session });
      const stored = w.agents.runs.find((r) => r.id === run.id)!;
      if (app === "sign_in") w.agents.show(stored, { type: "sign_in", id: "s1", grant: "gr_1", text: "Sign in at Outlook", answer: "signed in" });
      const n1 = { type: "notice", id: "n1", text: "List your messages, up to 200 a day", rules: [{ tool: "outlook_list_messages", over: "refuse" }] };
      if (notice === "stored") w.agents.show(stored, { ...n1, text: "What Inbox summaries may do in your Outlook.", rules: [] });
      stored.status = "COMPLETED";
      // A notice shown in the same turn: kiff/agents stores its events after it streams them, so the chat may not hold it yet.
      if (notice === "this_turn") w.agents.streamed.push({ event: "delta", data: { kind: "component", component: n1 } });
      w.agents.streamed.push({ event: "delta", data: { kind: "component", component: confirm } });
      const r = await handleStream({ rawPath: `/v1/tafs/${COACH}/messages/stream`, requestContext: { http: { method: "POST" } }, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ text: "Go on", session: w.session }) }, w.deps);
      let raw = "";
      for await (const chunk of r.body) raw += chunk;
      expect(r.statusCode, raw).toBe(200);
      const line = raw.split("\n\n").filter((b) => b.startsWith("event: component")).at(-1)!;
      return (JSON.parse(line.split("\n").find((l) => l.startsWith("data: "))!.slice(6)) as { component: Record<string, unknown> }).component;
    };
    const agree = { type: "confirm", id: "agree1", agrees: "n1", text: "Agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change them", value: "change" }] };
    expect(await streamed("sign_in", agree)).toMatchObject({ id: "agree1", agreeable: false });
    expect(await streamed("none", agree)).toMatchObject({ id: "agree1", agreeable: true });
    // Its notice shown this turn, a row a rule, not yet stored in the chat: the stream counts what it showed, never a
    // wrong `false`.
    expect(await streamed("sign_in", agree, "this_turn")).toMatchObject({ id: "agree1", agreeable: true });
    // A notice in neither: the stream says nothing, and the conversation read decides.
    expect(await streamed("sign_in", { ...agree, agrees: "n9" })).not.toHaveProperty("agreeable");
    // A confirm that asks for no Agree carries nothing; one that offers Agree under no notice is blind.
    expect(await streamed("sign_in", { type: "confirm", id: "c2", text: "Send it?", options: [{ label: "Send", value: "send" }] })).not.toHaveProperty("agreeable");
    expect(await streamed("none", { ...agree, agrees: undefined })).toMatchObject({ id: "agree1", agreeable: false });
  });

  // Which notice an Agree agrees to, one reading on both sides: the one drawn above the confirm must be whole, and so must the
  // newest showing, which is what the agreement records (rulesAgreement). A blank showing after the confirm refuses it.
  it("refuses an Agree whose notice was shown again blank after its confirm, as the agreement would record it", async () => {
    const w = await world();
    const run = await w.agents.api.startRun(T, COACH, "Set up Refunds", { requester: { kind: "member", id: ANA }, session: w.session });
    const stored = w.agents.runs.find((r) => r.id === run.id)!;
    w.agents.show(stored, { type: "sign_in", id: "s1", grant: "gr_1", text: "Sign in at Stripe", answer: "signed in" });
    w.agents.show(stored, { type: "notice", id: "n1", text: "Refund a charge: never\nSend a reply: asks you first", rules: [{ tool: "refund_charge", over: "refuse" }, { tool: "send_reply", over: "ask" }] });
    w.agents.ask(stored, { type: "confirm", id: "c1", agrees: "n1", text: "Agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change them", value: "change" }] });
    // Shown blank, as it is: without the gate lines Coach's skill adds (fakes.ts show), which would be rows of their own.
    w.agents.show(stored, ungated({ type: "notice", id: "n1", text: "Here are the rules", rules: [{ tool: "refund_charge", over: "ask" }, { tool: "send_reply", over: "ask" }] }));
    const read = (await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id?: string; agreeable?: unknown } }>;
    expect(read.find((c) => c.component.id === "c1")?.component.agreeable).toBe(false);
    expect(await w.call("POST", `/v1/tafs/${COACH}/components/c1/answer`, { answer: "agree", session: w.session })).toMatchObject({ status: 409, body: { code: "rules_blank" } });
    expect(await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm c1] agree", session: w.session })).toMatchObject({ status: 409, body: { code: "rules_blank" } });
    const answered = (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "c1")?.result;
    expect(answered).toBeUndefined();
  });

  // A notice shown again after its confirm with other rules, each drawn: the Agree above it was given to the first, so it
  // isn't taken for the second, which the agreement would record. A changed notice is agreed under its own confirm.
  it("refuses an Agree whose notice was shown again after its confirm with other rules", async () => {
    const shown = async (again: "changed" | "same") => {
      const w = await world();
      const run = await w.agents.api.startRun(T, COACH, "Set up Refunds", { requester: { kind: "member", id: ANA }, session: w.session });
      const stored = w.agents.runs.find((r) => r.id === run.id)!;
      w.agents.show(stored, { type: "sign_in", id: "s1", grant: "gr_1", text: "Sign in at Stripe", answer: "signed in" });
      const n1 = { type: "notice", id: "n1", text: "Refund a charge: never\nSend a reply: asks you first", rules: [{ tool: "refund_charge", over: "refuse" }, { tool: "send_reply", over: "ask" }] };
      w.agents.show(stored, n1);
      w.agents.ask(stored, { type: "confirm", id: "c1", agrees: "n1", text: "Agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change them", value: "change" }] });
      w.agents.show(stored, again === "same" ? n1 : { ...n1, text: "Refund a charge: asks you first\nSend a reply: asks you first", rules: [{ tool: "refund_charge", over: "ask" }, { tool: "send_reply", over: "ask" }] });
      return w;
    };
    const changed = await shown("changed");
    const read = (await changed.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id?: string; agreeable?: unknown } }>;
    expect(read.find((c) => c.component.id === "c1")?.component.agreeable).toBe(false);
    // Its own refusal, in its own words: the rules are each drawn, so "rules_blank" would be untrue.
    expect(await changed.call("POST", `/v1/tafs/${COACH}/components/c1/answer`, { answer: "agree", session: changed.session })).toMatchObject({ status: 409, body: { code: "rules_changed" } });
    expect(await changed.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm c1] agree", session: changed.session })).toMatchObject({ status: 409, body: { code: "rules_changed" } });
    // The same notice shown again: what was read above is what's recorded, and the Agree goes.
    const same = await shown("same");
    await same.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
    expect((await same.call("POST", `/v1/tafs/${COACH}/components/c1/answer`, { answer: "agree", session: same.session })).status).toBe(200);
  });

  // The apps' own rule, now tafs cloud's alone (30 Nov, no-blind-agree): an Agree under no notice, under a notice shown only
  // after it, or under a notice with no row, is blind. Served so, and refused so, in a chat with no app too.
  it("serves and refuses as blind an Agree under no notice, a notice shown after it, or a notice with no row", async () => {
    const asked = async (shape: "no_agrees" | "notice_after" | "no_row") => {
      const w = await world();
      const run = await w.agents.api.startRun(T, COACH, "Set up Inbox summaries", { requester: { kind: "member", id: ANA }, session: w.session });
      const stored = w.agents.runs.find((r) => r.id === run.id)!;
      const n1 = { type: "notice", id: "n1", text: shape === "no_row" ? " \n " : "Inbox summaries reads your messages.", rules: [] };
      if (shape === "no_row") w.agents.show(stored, n1);
      w.agents.ask(stored, { type: "confirm", id: "agree1", ...(shape === "no_agrees" ? {} : { agrees: "n1" }), text: "Agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change them", value: "change" }] });
      if (shape === "notice_after") w.agents.show(stored, n1);
      return w;
    };
    for (const shape of ["no_agrees", "notice_after", "no_row"] as const) {
      const w = await asked(shape);
      const read = (await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id?: string; agreeable?: unknown } }>;
      expect(read.find((c) => c.component.id === "agree1")?.component.agreeable, shape).toBe(false);
      expect(await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: w.session }), shape).toMatchObject({ status: 409, body: { code: "rules_blank" } });
      expect(await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm agree1] agree", session: w.session }), shape).toMatchObject({ status: 409, body: { code: "rules_blank" } });
    }
  });

  // 5 Dec, the OPPO, as it was: the rules notice held two read rules, but its rule lines never reached its text, so the
  // app drew a lead-in alone over an Agree. An Agree under a notice with fewer rows than rules is refused; one with a row
  // a rule goes. A notice the chat doesn't hold is refused, and a chat that can't be read answers 503: never through blind.
  it("refuses an Agree under a notice that doesn't draw each rule, or that the chat doesn't hold, and waits on a chat it can't read", async () => {
    const READS = [
      { tool: "outlook_list_messages", title: "Messages listed", over: "refuse", limits: [{ count: 200, window: "calendar_day" }] },
      { tool: "outlook_get_message", title: "Messages read", over: "refuse", limits: [{ count: 200, window: "calendar_day" }] },
    ];
    const shown = async (text: string | undefined) => {
      const w = await world();
      const run = await w.agents.api.startRun(T, COACH, "Set up Inbox summaries", { requester: { kind: "member", id: ANA }, session: w.session });
      const stored = w.agents.runs.find((r) => r.id === run.id)!;
      w.agents.show(stored, { type: "sign_in", id: "s1", grant: "gr_1", text: "Sign in at Outlook", answer: "signed in" });
      if (text !== undefined) w.agents.show(stored, { type: "notice", id: "n1", title: "Inbox summaries' rules", text, rules: READS });
      w.agents.ask(stored, { type: "confirm", id: "agree1", agrees: "n1", text: "Agree to these rules?", options: [{ label: "Agree", value: "agree" }, { label: "Change them", value: "change" }] });
      const answer = () => (stored.requirements ?? []).find((q) => (q.input as { id?: string }).id === "agree1")?.result as { answer?: unknown } | undefined;
      return { w, answer };
    };
    // The owner's: one row (a lead-in) over two rules.
    const agreeable = async (w: Awaited<ReturnType<typeof world>>) =>
      ((await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined)).body.components as Array<{ component: { id?: string; agreeable?: unknown } }>)
        .find((c) => c.component.id === "agree1")?.component.agreeable;
    for (const text of ["Here is what Inbox summaries may do.", undefined]) {
      const { w, answer } = await shown(text);
      expect(await agreeable(w), String(text)).toBe(false);
      expect(await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: w.session })).toMatchObject({ status: 409, body: { code: "rules_blank" } });
      expect(await w.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm agree1] agree", session: w.session })).toMatchObject({ status: 409, body: { code: "rules_blank" } });
      expect(answer()).toBeUndefined();
      expect((await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "change", session: w.session })).status).toBe(200);
    }
    // A row a rule: Agree goes.
    const drawn = await shown("List your messages, up to 200 a day (KIFF adds it)\nRead a message, up to 200 a day (KIFF adds it)");
    expect(await agreeable(drawn.w)).toBe(true);
    expect((await drawn.w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: drawn.w.session })).status).toBe(200);
    expect(drawn.answer()).toMatchObject({ answer: "agree" });
    // A chat that can't be read: 503, nothing agreed.
    const unread = await shown("List your messages\nRead a message");
    const real = unread.w.agents.api.session.bind(unread.w.agents.api);
    // Only the check's own read fails: the card is found first, as in a read that fails half-way.
    unread.w.agents.api.session = async (...a: Parameters<typeof real>) => (new Error().stack ?? "").includes("blindRulesAgree") ? Promise.reject(new Error("down")) : real(...a);
    expect(await unread.w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: unread.w.session })).toMatchObject({ status: 503, body: { code: "chat_unread" } });
    expect(unread.answer()).toBeUndefined();
  });

  it("answers a card as before with no drive, or once it stopped", async () => {
    const w = await world();
    const answer = await rulesCard(w);
    // As the app does, the person reads the chat before their Agree: the rules are kept as served (textAgreeOff).
    await w.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
    expect((await w.call("POST", `/v1/tafs/${COACH}/components/agree1/answer`, { answer: "agree", session: w.session })).status).toBe(200);
    expect(answer()).toMatchObject({ answer: "agree" });

    const w2 = await world();
    const answer2 = await rulesCard(w2);
    const id = ((await w2.call("POST", "/v1/coach/drive", { session: w2.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).body.drive as { id: string }).id;
    await w2.call("POST", "/v1/coach/drive/stop", { drive: id, why: "stopped" });
    await w2.call("GET", `/v1/tafs/${COACH}/conversation`, undefined);
    expect((await w2.call("POST", `/v1/tafs/${COACH}/messages`, { text: "[confirm agree1] agree", session: w2.session })).status).toBe(200);
    expect(answer2()).toMatchObject({ answer: "agree" });
  });

  it("stops when the owner takes over, once, and says so to Coach's next call", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    const stop = await w.call("POST", "/v1/coach/drive/stop", { drive: id, why: "owner_took_over" });
    expect(stop.body).toMatchObject({ ended: { why: "owner_took_over", words: "You took over, so Coach let you carry on" } });
    expect(w.events.at(-1)).toMatchObject({ kind: "drive_ended", detail: "the owner took over, so Coach is letting them carry on" });
    expect((await w.call("POST", "/v1/coach/drive/stop", { drive: id, why: "stopped" })).body).toMatchObject({ ended: { why: "owner_took_over" } });
    w.working();
    const a = await coachTool("app_look", {}, w.coachCall, w.deps) as Rich;
    expect(a.isError).toBe(true);
    expect(a.content[0]).toMatchObject({ type: "text", text: expect.stringContaining("the owner took over") });
    expect((await w.call("POST", "/v1/coach/drive/stop", { drive: id, why: "replaced" })).status).toBe(400);
    // Its stream doesn't open again once it's over: nothing more reaches the phone from that drive.
    const reopened = await handleStream({ rawPath: `/v1/coach/drive/${id}/stream`, requestContext: { http: { method: "GET" } }, headers: { authorization: "Bearer ana" } }, w.deps);
    expect(reopened.statusCode).toBe(409);
    const read = await w.call("GET", "/v1/coach/drive");
    expect(read.body.drive).toMatchObject({ id, ended: { why: "owner_took_over", words: "You took over, so Coach let you carry on" } });
    expect(read.body.drive).not.toHaveProperty("person");
  });
});

describe("Coach's drive tools", () => {
  it("answer with the app's line and the screen as an image; a retry gets the words only", async () => {
    const w = await world();
    w.working();
    const d = await startDrive(w.coach, T, ANA, w.session, "Run Chargebacks", NOW);
    w.deps.sleep = async () => {
      for (const req of (await w.coach.take(`${T}#drive-q#${d.id}`)) as Array<{ id: string }>) {
        await w.call("POST", `/v1/coach/drive/${d.id}/results/${req.id}`, { outcome: "done", line: "Tapped Run now", image: { media_type: "image/png", data: PNG }, touched: { words: "Run now", taf: "Chargebacks" } });
      }
    };
    const a = await coachTool("app_act", { action: "tap", line: "Tapping Run now", at: { x: 10, y: 20 } }, w.coachCall, w.deps) as Rich;
    expect(a).toBeInstanceOf(Rich);
    expect(a.content).toEqual([{ type: "text", text: "Tapped Run now" }, { type: "image", data: PNG, mimeType: "image/png" }]);
    expect(a.kept).not.toContain(PNG);
    expect(w.events).toEqual([{ kind: "drive_step", title: "Coach: Tapping Run now", detail: "Run now · Chargebacks", name: "Chargebacks" }]);
  });

  it("pass on the app's refusal of a confirming control, as a refusal", async () => {
    const w = await world();
    w.working();
    const d = await startDrive(w.coach, T, ANA, w.session, "Approve it", NOW);
    w.deps.sleep = async () => {
      for (const req of (await w.coach.take(`${T}#drive-q#${d.id}`)) as Array<{ id: string }>) {
        await w.call("POST", `/v1/coach/drive/${d.id}/results/${req.id}`, { outcome: "refused", line: "That's yours to confirm" });
      }
    };
    const a = await coachTool("app_act", { action: "tap", line: "Tapping Approve", at: { x: 10, y: 20 } }, w.coachCall, w.deps) as Rich;
    expect(a.isError).toBe(true);
    expect(a.content[0]).toMatchObject({ text: "Refused by the app: That's yours to confirm. Nothing was done." });
    expect(w.events).toEqual([]);
  });

  it("are a person's: refused in Coach's own name, and ended by a halt", async () => {
    const w = await world();
    const { person: _p, ...asCoach } = w.coachCall;
    expect((await coachTool("app_look", {}, asCoach, w.deps) as Rich).content[0]).toMatchObject({ text: expect.stringContaining("A drive is a person's") });
    w.working();
    await startDrive(w.coach, T, ANA, w.session, "Run Chargebacks", NOW);
    await w.agents.api.halt(T);
    const a = await coachTool("app_look", {}, w.coachCall, w.deps) as Rich;
    expect(a.content[0]).toMatchObject({ text: expect.stringContaining("the account is halted") });
    expect((await currentDrive(w.coach, T, ANA, NOW))?.ended?.why).toBe("halted");
  });

  it("end the drive with done, and the record says how many steps it took", async () => {
    const w = await world();
    w.working();
    const d = await startDrive(w.coach, T, ANA, w.session, "Run Chargebacks", NOW);
    w.deps.sleep = async () => {
      for (const req of (await w.coach.take(`${T}#drive-q#${d.id}`)) as Array<{ id: string }>) {
        await w.call("POST", `/v1/coach/drive/${d.id}/results/${req.id}`, { outcome: "done", line: "Done" });
      }
    };
    await coachTool("app_act", { action: "done", line: "Done" }, w.coachCall, w.deps);
    expect((await currentDrive(w.coach, T, ANA, NOW))?.ended?.why).toBe("done");
    expect(w.events.at(-1)).toMatchObject({ kind: "drive_ended", title: "Coach finished driving" });
  });
});

// Negative cases on #554.
describe("a drive's end holds, and its record is the app's", () => {
  it("N1: an end that lands while Coach's call is being sent stays an end", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    // The owner's stop lands just after the call read the drive: the call's own writes never touch the drive record.
    const store = { ...r.store, async put(key: string, value: unknown, at: Date) {
      if (key.startsWith(`${T}#drive-last#`)) await endDrive(r.store, T, ANA, "owner_took_over", r.now(), d.id);
      return r.store.put(key, value, at);
    } };
    expect(await askApp(store, T, ANA, "app_look", {}, r.now, r.wait)).toMatchObject({ ended: { why: "owner_took_over" } });
    expect((await currentDrive(r.store, T, ANA, r.now()))?.ended?.why).toBe("owner_took_over");
  });

  it("N2: an end that lands while the phone's answer is being kept stays an end", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await askApp(r.store, T, ANA, "app_look", {}, r.now, async (ms) => { await r.wait(ms); });
    await r.store.put(`${T}#drive-rq#${d.id}#rq_2`, { tool: "app_look" }, new Date(NOW.getTime() + 60_000));
    const store = { ...r.store, async put(key: string, value: unknown, at: Date) {
      if (key.startsWith(`${T}#drive-r#`)) await endDrive(r.store, T, ANA, "owner_took_over", r.now(), d.id);
      return r.store.put(key, value, at);
    } };
    await putResult(store, T, ANA, d.id, "rq_2", { outcome: "done", line: "Looked" }, r.now());
    expect((await currentDrive(r.store, T, ANA, r.now()))?.ended?.why).toBe("owner_took_over");
  });

  it("N3: a step the app did after the 20-second hold is still in the record", async () => {
    const w = await world();
    w.working();
    const d = await startDrive(w.coach, T, ANA, w.session, "Run Chargebacks", NOW);
    const a = await coachTool("app_act", { action: "tap", line: "Tapping Run now", at: { x: 10, y: 20 } }, w.coachCall, w.deps) as Rich;
    expect(a.content[0]).toMatchObject({ text: expect.stringContaining("didn't answer in 20 seconds") });
    const [req] = (await w.coach.take(`${T}#drive-q#${d.id}`)) as Array<{ id: string }>;
    const late = await w.call("POST", `/v1/coach/drive/${d.id}/results/${req!.id}`, { outcome: "done", line: "Tapped Run now", touched: { words: "Run now", taf: "Chargebacks" } });
    expect(late.status).toBe(200);
    expect((await w.call("GET", "/v1/coach/drive")).body.steps).toMatchObject([{ line: "Tapping Run now", touched: { words: "Run now", taf: "Chargebacks" } }]);
    expect(w.events.at(-1)).toMatchObject({ kind: "drive_step", title: "Coach: Tapping Run now" });
  });

  it("N4: a start for a drive card that isn't there starts nothing", async () => {
    const w = await world();
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "nope" }, SIGNED);
    expect(r.status).toBe(404);
    expect(await currentDrive(w.coach, T, ANA, NOW)).toBeUndefined();
    expect(w.events).toEqual([]);
  });

  // Found by a planted fault (7 Dec): the same start sent again (a retry after a timeout, or a second tap) answered 409 only
  // after it had started a new drive and ended the first as replaced. A card that no longer waits starts nothing.
  it("N5: a start for a drive card already answered starts nothing, and the first drive stays", async () => {
    const w = await world();
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).status).toBe(200);
    const first = await currentDrive(w.coach, T, ANA, NOW);
    const again = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(again).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    expect((await currentDrive(w.coach, T, ANA, NOW))?.id).toBe(first!.id);
    expect((await currentDrive(w.coach, T, ANA, NOW))?.ended).toBeUndefined();
    expect(w.events.filter((e) => e.kind === "drive_started")).toHaveLength(1);
  });

  // The drive start's card check, each case a plant caught (test hour 3): a run that ended, another card's answer, a card
  // shown again after an answer, and the race where kiff/agents refuses the answer after the check passed.
  it("D8: a start whose run can't be read starts nothing and asks again; a run kiff/agents no longer has is ended", async () => {
    const w = await world();
    const read = w.agents.api.getRun.bind(w.agents.api);
    w.agents.api.getRun = (async () => { throw new AgentsError(503, "unavailable"); }) as typeof read;
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(r).toMatchObject({ status: 503, body: { code: "run_unread" } });
    expect(await currentDrive(w.coach, T, ANA, NOW)).toBeUndefined();
    expect(w.events).toEqual([]);
    w.agents.api.getRun = (async () => { throw new AgentsError(404, "no such run"); }) as typeof read;
    const gone = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(gone).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    expect(w.events).toEqual([]);
    // Read again, it answers: the card waits, and the start goes through.
    w.agents.api.getRun = read;
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).status).toBe(200);
  });

  it.each(["COMPLETED", "ERROR", "CANCELLED"] as const)("D2: a start for a drive card whose run has ended (%s) starts nothing", async (status) => {
    const w = await world();
    w.stored.status = status;
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(r).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    expect(await currentDrive(w.coach, T, ANA, NOW)).toBeUndefined();
    expect(w.events).toEqual([]);
  });

  it("D3: another card's answer never stops this card's start", async () => {
    const w = await world();
    // Another card on the same run, answered after d1 was shown: d1 still waits.
    w.agents.ask(w.stored, { type: "confirm", id: "c2", text: "Go on?", options: [{ label: "Yes", value: "yes" }] });
    await w.agents.api.answerCard(T, COACH, w.stored.id, "c2", "yes", { kind: "member", id: ANA });
    w.stored.status = "PAUSED";
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(r.status).toBe(200);
    expect(w.events.filter((e) => e.kind === "drive_started")).toHaveLength(1);
  });

  it("D4: a drive card shown again after its answer starts again", async () => {
    const w = await world();
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).status).toBe(200);
    // Coach shows the same card again, after the first was answered: it waits, so a start for it goes through.
    w.agents.ask(w.stored, { type: "drive", id: "d1", text: "Run Chargebacks again" });
    const again = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED);
    expect(again.status).toBe(200);
    expect(w.events.filter((e) => e.kind === "drive_started")).toHaveLength(2);
  });

  it("D5: a card shown again and answered again doesn't start a third time", async () => {
    const w = await world();
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).status).toBe(200);
    w.agents.ask(w.stored, { type: "drive", id: "d1", text: "Run Chargebacks again" });
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED)).status).toBe(200);
    // Its latest answer came after its latest showing: the card no longer waits.
    const third = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED);
    expect(third).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    expect(w.events.filter((e) => e.kind === "drive_started")).toHaveLength(2);
  });

  /** The chat's events as kiff/agents might hand them back in another order: the check reads them by seq, never by place. */
  const reversed = (w: Awaited<ReturnType<typeof world>>) => {
    const read = w.agents.api.session.bind(w.agents.api);
    w.agents.api.session = (async (...a: Parameters<typeof read>) => { const r = await read(...a); return r && { ...r, events: [...r.events].reverse() }; }) as typeof read;
  };

  it("D4r: shown again after its answer, it starts again whatever order the chat's events come back in", async () => {
    const w = await world();
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).status).toBe(200);
    w.agents.ask(w.stored, { type: "drive", id: "d1", text: "Run Chargebacks again" });
    reversed(w);
    const again = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED);
    expect(again.status).toBe(200);
  });

  it("D5r: shown again and answered again, it doesn't start a third time whatever order the chat's events come back in", async () => {
    const w = await world();
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED)).status).toBe(200);
    w.agents.ask(w.stored, { type: "drive", id: "d1", text: "Run Chargebacks again" });
    expect((await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED)).status).toBe(200);
    reversed(w);
    const third = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED);
    expect(third).toMatchObject({ status: 409, body: { code: "card_not_waiting" } });
    expect(w.events.filter((e) => e.kind === "drive_started")).toHaveLength(2);
  });

  it("D6: the same card id answered on an earlier run never stops a newer run's showing", async () => {
    const w = await world();
    // A newer run in the same chat shows d1 while the first run's d1 still waits; then the first run's d1 is answered.
    const next = await w.agents.api.startRun(T, COACH, "Run it again", { session: w.session, requester: { kind: "member", id: ANA } });
    const newer = w.agents.runs.find((r) => r.id === next.id)!;
    w.agents.ask(newer, { type: "drive", id: "d1", text: "Run Chargebacks again" });
    w.stored.status = "PAUSED";
    await w.agents.api.answerCard(T, COACH, w.stored.id, "d1", "approved: the drive is on", { kind: "member", id: ANA });
    newer.status = "PAUSED";
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks again", component: "d1" }, SIGNED);
    expect(r.status).toBe(200);
    expect(w.events.filter((e) => e.kind === "drive_started")).toHaveLength(1);
  });

  it("D7: two chats showing the same card at the same time: the chat read first keeps it, whatever the other's order", async () => {
    const w = await world();
    // Both chats with Coach show the confirm q1 at the same time (the clock doesn't move). Chats are read newest first, so
    // the second chat's q1 is found first; the first chat shows it after another card, so its q1's seq is the higher. seq
    // counts within a chat and never orders two chats.
    const card = { type: "confirm", id: "q1", text: "Go on?", options: [{ label: "Yes", value: "yes" }] };
    w.agents.ask(w.stored, { type: "confirm", id: "c9", text: "Which one?", options: [{ label: "This", value: "this" }] });
    w.agents.ask(w.stored, card);
    const next = await w.agents.api.startRun(T, COACH, "Another job", { requester: { kind: "member", id: ANA } });
    const newer = w.agents.runs.find((r) => r.id === next.id)!;
    expect(newer.session).not.toBe(w.session);
    w.agents.ask(newer, card);
    w.stored.status = "PAUSED";
    newer.status = "PAUSED";
    // An answer that names no chat: the card is the one in the chat read first, the newer one.
    const r = await w.call("POST", `/v1/tafs/${COACH}/components/q1/answer`, { answer: "yes" });
    expect(r, JSON.stringify(r.body)).toMatchObject({ status: 200 });
    const q1 = (run: typeof newer) => (run.requirements ?? []).find((q) => (q.input as { id?: string }).id === "q1");
    expect([q1(newer)?.answered !== undefined, q1(w.stored)?.answered !== undefined]).toEqual([true, false]);
  });

  it("the race: a card answered between the check and Coach's answer is refused by its code", async () => {
    const w = await world();
    // kiff/agents holds the card answered, with no answered event in the chat yet: the check passes, Coach's answer doesn't.
    const q = (w.stored.requirements ?? []).find((x) => (x.input as { id?: string }).id === "d1")!;
    q.answered = NOW.toISOString();
    const r = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks", component: "d1" }, SIGNED);
    expect(r).toMatchObject({ status: 409, body: { code: "card_not_waiting", error: "the card doesn't wait for an answer any more: read the conversation" } });
  });

  it("an answer for a request this drive never sent is refused", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await expect(putResult(r.store, T, ANA, d.id, "made_up", { outcome: "done", line: "x" }, r.now())).rejects.toMatchObject({ status: 404 });
  });

  it("only the chat that approved the drive drives: another chat of the same person is refused", async () => {
    const w = await world();
    await startDrive(w.coach, T, ANA, "another-chat", "Run Chargebacks", NOW);
    w.working();
    const a = await coachTool("app_look", {}, w.coachCall, w.deps) as Rich;
    expect(a.content[0]).toMatchObject({ text: expect.stringContaining("approved in another chat") });
    expect(await w.coach.get(`${T}#drive-q#${(await currentDrive(w.coach, T, ANA, NOW))!.id}`)).toBeUndefined();
  });
});

// Review points on #554.
describe("a request Coach gave up on never runs, and done always ends", () => {
  it("the stream never sends a request Coach has given up on, and gives the app the time left to start the others", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    const until = new Date(NOW.getTime() + 60_000);
    await r.store.append(`${T}#drive-q#${d.id}`, { id: "stale", tool: "app_act", args: {}, at: new Date(NOW.getTime() - DRIVE.holdMs).toISOString() }, until);
    await r.store.append(`${T}#drive-q#${d.id}`, { id: "nearly", tool: "app_act", args: {}, at: new Date(NOW.getTime() - DRIVE.holdMs + 1_000).toISOString() }, until);
    await r.store.append(`${T}#drive-q#${d.id}`, { id: "fresh", tool: "app_act", args: {}, at: new Date(NOW.getTime() - 5_000).toISOString() }, until);
    const out: string[] = [];
    let polls = 0;
    for await (const chunk of driveStream(r.store, T, ANA, d.id, r.now, async (ms) => {
      await r.wait(ms);
      if (++polls === 1) await endDrive(r.store, T, ANA, "stopped", r.now(), d.id);
    })) out.push(chunk);
    const sent = out.filter((c) => c.startsWith("event: request")).map((c) => JSON.parse(c.split("data: ")[1]!) as { id: string; start_within_ms: number });
    expect(sent.map((x) => x.id)).toEqual(["fresh"]);
    expect(sent[0]!.start_within_ms).toBe(DRIVE.holdMs - 5_000 - 2_000);
  });

  it("Coach's done ends the drive even when the app refuses it or doesn't answer", async () => {
    const w = await world();
    w.working();
    const d = await startDrive(w.coach, T, ANA, w.session, "Run Chargebacks", NOW);
    await coachTool("app_act", { action: "done", line: "Done" }, w.coachCall, w.deps);
    expect((await currentDrive(w.coach, T, ANA, NOW))).toMatchObject({ id: d.id, ended: { why: "done" } });
    expect(w.events.filter((e) => e.kind === "drive_ended")).toHaveLength(1);
  });

  it("a start without a card names one of the person's own chats with Coach", async () => {
    const w = await world();
    const r = await w.call("POST", "/v1/coach/drive", { session: "not-theirs", task: "Run Chargebacks" }, SIGNED);
    expect(r.status).toBe(404);
    expect(await currentDrive(w.coach, T, ANA, NOW)).toBeUndefined();
  });
});

// kiff/agents names the chat on Coach's calls (SESSION_ARG): exact, with no need of the runs at work.
describe("a drive's chat, named on the call", () => {
  it("lets the drive's own chat drive, and refuses another, without reading the runs", async () => {
    const w = await world();
    const d = await startDrive(w.coach, T, ANA, w.session, "Run Chargebacks", NOW);
    w.deps.sleep = async () => {
      for (const req of (await w.coach.take(`${T}#drive-q#${d.id}`)) as Array<{ id: string }>) {
        await w.call("POST", `/v1/coach/drive/${d.id}/results/${req.id}`, { outcome: "done", line: "Looked" });
      }
    };
    // Coach's run isn't at work in the fake (it's paused on its card): the named chat is enough.
    const own = await coachTool("app_look", {}, { ...w.coachCall, session: w.session }, w.deps) as Rich;
    expect(own.content[0]).toMatchObject({ text: "Looked" });
    const other = await coachTool("app_look", {}, { ...w.coachCall, session: "another-chat" }, w.deps) as Rich;
    expect(other).toMatchObject({ isError: true });
    expect(other.content[0]).toMatchObject({ text: expect.stringContaining("approved in another chat") });
  });
});

// kiff/tafs#568: a drive's end is a message in Coach's chat, from tafs cloud's record, and a step is recorded once.
describe("a drive's end in Coach's chat", () => {
  it("records a step again under the same caption once, where it ended", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Open Versions", r.now());
    const act = async (id: string, line: string, words: string) => {
      await r.store.put(`${T}#drive-rq#${d.id}#${id}`, { tool: "app_act", action: "tap", line }, new Date(NOW.getTime() + 60_000));
      await putResult(r.store, T, ANA, d.id, id, { outcome: "done", line: `Tapped ${words}`, touched: { words } }, r.now());
    };
    // "Looking for Versions" in Setup, then in Card (the owner's phone, 6 Nov): one line, which keeps both touches.
    await act("rq1", "Looking for Versions", "Setup");
    await act("rq2", "Looking for Versions", "Card");
    await act("rq2b", "Looking for Versions", "Card");
    await act("rq3", "Opening Versions", "Versions");
    const steps = await driveSteps(r.store, T, d.id);
    expect(steps.map((x) => x.line)).toEqual(["Looking for Versions", "Opening Versions"]);
    expect(steps[0]!.touched?.words).toBe("Setup, Card");
    // The same caption after another step is a step of its own.
    await act("rq4", "Looking for Versions", "Settings");
    expect((await driveSteps(r.store, T, d.id)).map((x) => x.line)).toEqual(["Looking for Versions", "Opening Versions", "Looking for Versions"]);
  });

  it("keeps the end once, with the request, why and the steps, and Coach's thread shows it at its time", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    await w.coach.put(`${T}#drive-rq#${id}#rq1`, { tool: "app_act", action: "tap", line: "Opening Chargebacks" }, new Date(NOW.getTime() + 60_000));
    await w.call("POST", `/v1/coach/drive/${id}/results/rq1`, { outcome: "done", line: "Tapped Chargebacks", touched: { words: "Chargebacks" } });
    await w.call("POST", "/v1/coach/drive/stop", { drive: id, why: "owner_took_over" });
    // A second end changes nothing, and writes no second recap.
    await w.call("POST", "/v1/coach/drive/stop", { drive: id, why: "stopped" });
    const recaps = await driveRecaps(w.coach, T, w.session);
    expect(recaps).toHaveLength(1);
    expect(recaps[0]).toMatchObject({ id, session: w.session, task: "Run Chargebacks", why: "owner_took_over", words: "You took over, so Coach let you carry on",
      steps: [{ line: "Opening Chargebacks", touched: { words: "Chargebacks" } }], at: NOW.toISOString() });
    // Another chat of the same person has none.
    expect(await driveRecaps(w.coach, T, "s_other")).toEqual([]);
    const thread = await w.call("GET", `/v1/tafs/${COACH}/conversation`);
    const items = thread.body.items as Array<{ type: string; card?: { component: { type?: string } }; drive?: Record<string, unknown> }>;
    const card = items.findIndex((i) => i.type === "card" && i.card?.component.type === "drive");
    const end = items.findIndex((i) => i.type === "drive");
    expect(card).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(card);
    expect(items[end]!.drive).toMatchObject({ id, why: "owner_took_over", words: "You took over, so Coach let you carry on", task: "Run Chargebacks" });
  });
});

describe("a touch pauses the drive (docs/drive.md, When the person touches the app)", () => {
  it("sends nothing while paused, drops what waited, and counts Coach's calls in the pause", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await r.store.append(`${T}#drive-q#${d.id}`, { id: "rq_old", tool: "app_look", args: {}, at: NOW.toISOString() }, new Date(NOW.getTime() + 60_000));
    await pauseDrive(r.store, T, ANA, d.id, r.now());
    expect(await drivePaused(r.store, T, d.id)).toBe(NOW.toISOString());
    expect(await r.store.take(`${T}#drive-q#${d.id}`)).toEqual([]);
    const seen: unknown[] = [];
    r.answers((req) => { seen.push(req); return { outcome: "done", line: "Looked" }; });
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait)).toEqual({ paused: NOW.toISOString(), calls: 1, drive: d.id });
    expect(await askApp(r.store, T, ANA, "app_act", { action: "tap", line: "Tapping Run now", at: { x: 1, y: 2 } }, r.now, r.wait)).toEqual({ paused: NOW.toISOString(), calls: 2, drive: d.id });
    expect(seen).toEqual([]);
  });

  it("a request the phone refused for the person's touch is the pause's once the pause lands, so the run waits", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    let answered = false;
    r.answers(() => { answered = true; return { outcome: "refused", line: "En pause" }; });
    // The app's pause reaches tafs cloud a moment after its refusal did.
    const wait = async (ms: number) => {
      await r.wait(ms);
      if (answered && !(await drivePaused(r.store, T, d.id))) await pauseDrive(r.store, T, ANA, d.id, r.now());
    };
    expect(await askApp(r.store, T, ANA, "app_act", { action: "tap", line: "Tapping Run now", at: { x: 1, y: 2 } }, r.now, wait))
      .toMatchObject({ paused: expect.any(String), calls: 1, drive: d.id });
  });

  it("a refusal with a screen is the step's own, and one with none stays a refusal when no pause comes", async () => {
    const r = rig();
    await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    r.answers(() => ({ outcome: "refused", line: "That's yours to confirm", image: { media_type: "image/png", data: PNG } }));
    const start = r.now().getTime();
    expect(await askApp(r.store, T, ANA, "app_act", { action: "tap", line: "Tapping Pay", at: { x: 1, y: 2 } }, r.now, r.wait))
      .toMatchObject({ result: { outcome: "refused", line: "That's yours to confirm" } });
    // A refusal with a screen didn't wait for a pause.
    expect(r.now().getTime() - start).toBeLessThan(DRIVE.pauseGraceMs);
    r.answers(() => ({ outcome: "refused", line: "Paused" }));
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait)).toMatchObject({ result: { outcome: "refused", line: "Paused" } });
  });

  it("after Continue, refuses an act until Coach has looked, then lets it act", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await pauseDrive(r.store, T, ANA, d.id, r.now());
    await resumeDrive(r.store, T, ANA, d.id, r.now());
    expect(await drivePaused(r.store, T, d.id)).toBeUndefined();
    const seen: string[] = [];
    r.answers((req) => { seen.push(req.tool); return { outcome: "done", line: req.tool === "app_look" ? "Looked" : "Tapped Run now" }; });
    const act = { action: "tap", line: "Tapping Run now", at: { x: 1, y: 2 } };
    expect(await askApp(r.store, T, ANA, "app_act", act, r.now, r.wait)).toEqual({ lookFirst: true });
    expect(seen).toEqual([]);
    expect(await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait)).toMatchObject({ result: { line: "Looked" } });
    expect(await askApp(r.store, T, ANA, "app_act", act, r.now, r.wait)).toMatchObject({ result: { line: "Tapped Run now" } });
    expect(seen).toEqual(["app_look", "app_act"]);
  });

  it("a second pause or a Continue with no pause changes nothing; only the drive's person, and only that drive", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await pauseDrive(r.store, T, ANA, d.id, r.now());
    r.at(new Date(NOW.getTime() + 5_000));
    await pauseDrive(r.store, T, ANA, d.id, r.now());
    expect(await drivePaused(r.store, T, d.id)).toBe(NOW.toISOString());
    await resumeDrive(r.store, T, ANA, d.id, r.now());
    await resumeDrive(r.store, T, ANA, d.id, r.now());
    expect(await r.store.get(`${T}#drive-look#${d.id}`)).toBeTruthy();
    await expect(pauseDrive(r.store, T, "u_bo", d.id, r.now())).rejects.toMatchObject({ status: 404 });
    await expect(resumeDrive(r.store, T, ANA, "another", r.now())).rejects.toMatchObject({ status: 404 });
  });

  it("a call already waiting when the pause lands is told the person has the app, not that the phone didn't answer", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    let polls = 0;
    const wait = async (ms: number) => {
      await r.wait(ms);
      if (++polls === 2) await pauseDrive(r.store, T, ANA, d.id, r.now());
    };
    const started = r.now().getTime();
    const a = await askApp(r.store, T, ANA, "app_look", {}, r.now, wait);
    expect(a).toMatchObject({ calls: 1 });
    expect("paused" in a).toBe(true);
    expect(r.now().getTime() - started).toBeLessThan(DRIVE.holdMs);
  });

  it("a pause counts as nothing done: 15 minutes paused ends the drive as idle", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await pauseDrive(r.store, T, ANA, d.id, r.now());
    r.at(new Date(NOW.getTime() + 60_000));
    await askApp(r.store, T, ANA, "app_look", {}, r.now, r.wait);
    r.at(new Date(NOW.getTime() + DRIVE.idleMs + 1000));
    expect((await currentDrive(r.store, T, ANA, r.now()))?.ended?.why).toBe("idle");
  });

  it("the stream ends a drive at once when the account is halted, paused or not", async () => {
    const r = rig();
    const d = await startDrive(r.store, T, ANA, "s_1", "Run Chargebacks", r.now());
    await pauseDrive(r.store, T, ANA, d.id, r.now());
    const out: string[] = [];
    for await (const c of driveStream(r.store, T, ANA, d.id, r.now, r.wait, "en", async () => true)) out.push(c);
    expect(out.at(-1)).toContain("event: ended");
    expect(out.at(-1)).toContain('"why":"halted"');
    expect((await currentDrive(r.store, T, ANA, r.now()))?.ended?.why).toBe("halted");
  });

  it("from the phone: pause and resume are the drive's person's, the read says paused, and Continue starts Coach's turn", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    expect((await w.call("POST", "/v1/coach/drive/pause", { drive: "not-it" })).status).toBe(404);
    const pause = await w.call("POST", "/v1/coach/drive/pause", { drive: id });
    expect(pause.status).toBe(200);
    expect(pause.body).toEqual({ paused: NOW.toISOString() });
    expect((await w.call("GET", "/v1/coach/drive")).body.drive).toMatchObject({ id, paused: NOW.toISOString() });

    // Coach's first call parks its run on the drive's wait; nothing goes to the phone.
    w.working();
    const first = await coachTool("app_look", {}, w.coachCall, w.deps) as Rich;
    expect(first.isError).toBe(false);
    expect(first.content[0]).toMatchObject({ text: `${PAUSED_SAID} Nothing was sent.` });
    expect(first.structured).toEqual({ pending: true, timeout_s: 900, wait_for: { grant: "coach-drive", event: "drive.continue", key: `${T}:${id}`, words: "The person is using the app" } });
    expect(w.stored.status).toBe("RUNNING");
    // A second call in the same pause (the gateway didn't park the run): tafs cloud ends Coach's turn itself.
    const second = await coachTool("app_look", {}, w.coachCall, w.deps) as Rich;
    expect(second.content[0]).toMatchObject({ text: expect.stringContaining("tafs ended this turn") });
    expect(w.stored.status).toBe("CANCELLED");

    // Continue: Coach's next turn starts in the drive's chat, told to look first.
    const resume = await w.call("POST", "/v1/coach/drive/resume", { drive: id });
    expect(resume.status).toBe(200);
    expect(resume.body).toMatchObject({ resumed: true, coach: { session: w.session } });
    const next = w.agents.runs.at(-1)!;
    expect(next.session).toBe(w.session);
    const said = (await w.agents.api.session(T, w.session)).events.filter((e) => e.kind === "owner_message").at(-1)?.body as { text?: string } | undefined;
    expect(said?.text).toContain(CONTINUE_SAID);
    expect((await w.call("GET", "/v1/coach/drive")).body.drive).not.toHaveProperty("paused");
    expect((await w.call("POST", "/v1/coach/drive/resume", { drive: id })).body).toEqual({ resumed: false });
  });

  it("Continue while Coach's turn is still at work goes to that turn", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    await w.call("POST", "/v1/coach/drive/pause", { drive: id });
    w.working();
    const runs = w.agents.runs.length;
    const resume = await w.call("POST", "/v1/coach/drive/resume", { drive: id });
    expect(resume.body).toMatchObject({ resumed: true, coach: { run: w.stored.id } });
    expect(w.stored.steering?.at(-1)?.text).toBe(CONTINUE_SAID);
    expect(w.agents.runs.length).toBe(runs);
  });

  it("Continue on a halted account ends the drive as halted instead", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    await w.call("POST", "/v1/coach/drive/pause", { drive: id });
    await w.agents.api.halt(T);
    const resume = await w.call("POST", "/v1/coach/drive/resume", { drive: id });
    expect(resume.body).toMatchObject({ resumed: false, ended: { why: "halted" } });
    expect(w.events.at(-1)).toMatchObject({ kind: "drive_ended", detail: END_WORDS.halted });
  });
});

describe("a paused drive parks Coach's run (the gateway's coach-drive wait)", () => {
  /** Coach's run as kiff/agents keeps it once the gateway parked it on the drive's wait. */
  const park = (w: Awaited<ReturnType<typeof world>>, drive: string) => {
    w.stored.status = "PAUSED";
    w.stored.requirements = [...(w.stored.requirements ?? []), { call_id: "call-look", tool: "app_look", input: {}, operation: "", expires: "2026-11-06T01:00:00Z", kind: "event",
      wait: { grant: "coach-drive", event: "drive.continue", key: `${T}:${drive}`, words: "The person is using the app" } }];
  };

  it("Continue answers the parked run's wait, and starts no new turn", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    await w.call("POST", "/v1/coach/drive/pause", { drive: id });
    park(w, id);
    const runs = w.agents.runs.length;
    const resume = await w.call("POST", "/v1/coach/drive/resume", { drive: id });
    expect(resume.body).toEqual({ resumed: true, coach: { run: w.stored.id, session: w.session } });
    const answered = w.stored.requirements!.find((q) => q.call_id === "call-look")!;
    expect(answered.answered).toBeTruthy();
    expect(answered.result).toEqual({ drive: "continued", words: CONTINUE_SAID });
    expect(w.agents.runs.length).toBe(runs);
  });

  it("a stop, or another drive starting, answers the wait with the end", async () => {
    const w = await world();
    const a = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const first = (a.body.drive as { id: string }).id;
    await w.call("POST", "/v1/coach/drive/pause", { drive: first });
    park(w, first);
    await w.call("POST", "/v1/coach/drive/stop", { drive: first, why: "stopped" });
    expect(w.stored.requirements!.find((q) => q.call_id === "call-look")!.result).toEqual({ drive: "ended", why: "stopped", words: END_WORDS.stopped });

    const w2 = await world();
    const b = await w2.call("POST", "/v1/coach/drive", { session: w2.session, task: "Run Chargebacks" }, SIGNED);
    const old = (b.body.drive as { id: string }).id;
    await w2.call("POST", "/v1/coach/drive/pause", { drive: old });
    park(w2, old);
    await w2.call("POST", "/v1/coach/drive", { session: w2.session, task: "Turn off suggestions" }, SIGNED);
    expect(w2.stored.requirements!.find((q) => q.call_id === "call-look")!.result).toEqual({ drive: "ended", why: "replaced", words: END_WORDS.replaced });
  });

  it("only the wait for this drive is answered: another drive's, or another key, stays", async () => {
    const w = await world();
    const started = await w.call("POST", "/v1/coach/drive", { session: w.session, task: "Run Chargebacks" }, SIGNED);
    const id = (started.body.drive as { id: string }).id;
    await w.call("POST", "/v1/coach/drive/pause", { drive: id });
    park(w, "another-drive");
    const resume = await w.call("POST", "/v1/coach/drive/resume", { drive: id });
    expect(w.stored.requirements!.find((q) => q.call_id === "call-look")!.answered).toBeFalsy();
    // No parked run of this drive: Continue starts Coach's next turn instead.
    expect(resume.body).toMatchObject({ resumed: true, coach: { session: w.session } });
  });
});
