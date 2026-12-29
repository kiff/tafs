import { createHmac, generateKeyPairSync, verify } from "node:crypto";
import REAL_SESSION_ENDED from "./fixtures/kiff-session-ended-alert.json" with { type: "json" };
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { AgentsError } from "../src/cloud/agents.js";
import { providerToken } from "../src/cloud/apns.js";
import { NotPausedYet, type ReadyRun } from "../src/cloud/forward.js";
import { apsFor } from "../src/cloud/levels.js";
import { briefZoneKey } from "../src/cloud/brief.js";
import { memoryCoach } from "./fakes.js";
import { FORWARD_TRIES, handle, type HTTPEvent, keepPushAudience, type Slots } from "../src/cloud/handler.js";
import { askEndedNotification, changeNotification, type Device, type PushAudience, tellChange, heldWaitsForBrief, sendNotification, tafChatNotification, watchAskNotification, watchInboxNotification, reconcileDevices, UNOWNED_DEVICE_DAYS, SESSIONLESS_DEVICE_DAYS, type Notification, type PushStore, inDirectionFor, quietFor, receiveAlert, registration, routing, signedByKIFF, silencing } from "../src/cloud/push.js";

const NOW = new Date("2026-10-15T09:00:00Z");
const T = Math.floor(NOW.getTime() / 1000);
const SECRET = "whsec_" + "a".repeat(43);
const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage", "holds.answer", "billing.manage"] };
const VIEWER = { ...ME, subject: "u_vic", capabilities: ["read"] };
const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);
const TOKEN_C = "c".repeat(64);

function sig(body: string, secret = SECRET, t = T): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

function memoryPush(): PushStore & { devices: Map<string, Device[]>; secrets: Map<string, string[]> } {
  const devices = new Map<string, Device[]>();
  const secrets = new Map<string, string[]>();
  return {
    devices, secrets,
    async get(t) { return { devices: [...(devices.get(t) ?? [])], secrets: [...(secrets.get(t) ?? [])] }; },
    async addDevice(t, d) { devices.set(t, [...(devices.get(t) ?? []).filter((x) => x.token !== d.token), d]); },
    async removeDevice(t, token) { devices.set(t, (devices.get(t) ?? []).filter((x) => x.token !== token)); },
    async addSecret(t, _id, s) { secrets.set(t, [s, ...(secrets.get(t) ?? [])]); },
  };
}

/** Claims with expiry, like the DynamoDB conditional put; `clock` is what "now" is to it. */
function memorySlots(clock: () => Date = () => NOW): Slots & { held: Map<string, Date> } {
  const held = new Map<string, Date>();
  return {
    held,
    async claim(k, until) { const h = held.get(k); if (h && h > clock()) return false; held.set(k, until); return true; },
    async keep(k, until) { held.set(k, until); },
    async release(k) { held.delete(k); },
    async held(k) { const h = held.get(k); return Boolean(h && h > clock()); },
  };
}

/** APNs that records what it was asked, answering per token. */
function fakeAPNs(answer: (token: string) => "sent" | "gone" | "failed" | "throw" = () => "sent") {
  const sent: Array<{ token: string; n: Notification }> = [];
  return {
    sent,
    send: async (d: Device, n: Notification) => {
      const a = answer(d.token);
      if (a === "throw") throw new Error("Secrets Manager is down");
      sent.push({ token: d.token, n });
      return a;
    },
  };
}

function kiffMe(byToken: Record<string, object>) {
  return (async (_url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    const me = byToken[token];
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
}

/** kiff/agents' alerts function, as tafs cloud hands alerts to it: what it got, or a failure. */
function fakeForward(order: string[] = []) {
  const f = {
    got: [] as Array<{ signature: string; raw: string }>,
    down: false,
    /** kiff/agents' 404 for a hold no run has paused on yet. */
    early: false,
    tries: 0,
    /** The run kiff/agents names: one the answer left ready. */
    ready: undefined as ReadyRun | undefined,
    forward: async (signature: string, raw: string) => {
      f.tries++;
      order.push("forward");
      if (f.down) throw new Error("kiff/agents answered 503");
      if (f.early) throw new NotPausedYet("kiff/agents answered 404: no run has paused on this hold yet");
      f.got.push({ signature, raw });
      return f.ready;
    },
  };
  return f;
}

/** kiff/agents as the alert path uses it: continuing a run, or refusing to (409). */
function fakeContinue(order: string[] = [], status = 202) {
  const c = {
    got: [] as string[],
    agents: {
      continueRun: async (tenant: string, agent: string, run: string) => {
        order.push("continue");
        c.got.push(`${tenant} ${agent} ${run}`);
        if (status !== 202) throw new AgentsError(status, "the run isn't paused: read it");
        return {};
      },
    },
  };
  return c;
}

function call(method: string, path: string, opts: { body?: string; query?: string; headers?: Record<string, string>; push: ReturnType<typeof memoryPush>; apns?: ReturnType<typeof fakeAPNs>; slots?: ReturnType<typeof memorySlots>; now?: Date; forward?: (s: string, r: string) => Promise<ReadyRun | void>; accounts?: Map<string, { tenant: string; secret: string }>; agents?: object; androidPush?: boolean; tafs?: Array<{ id: string; name: string; kiffAgent: string; removing?: boolean }>; fetch?: typeof fetch; coach?: ReturnType<typeof memoryCoach> }) {
  const event: HTTPEvent = { rawPath: path, rawQueryString: opts.query, requestContext: { http: { method } }, headers: opts.headers ?? {}, body: opts.body };
  const accounts = opts.accounts ?? new Map();
  return handle(event, {
    agents: opts.agents ?? new Proxy({}, { get: () => { throw new Error("alerts and phones never need kiff/agents"); } }),
    forward: opts.forward ?? (async () => undefined),
    accounts: { put: async (account: string, tenant: string, secret: string) => { accounts.set(account, { tenant, secret }); } },
    names: { claim: async () => true, release: async () => undefined },
    slots: opts.slots ?? memorySlots(),
    claims: { get: async () => undefined, put: async () => undefined, remove: async () => undefined },
    push: opts.push,
    tafs: { list: async () => opts.tafs ?? [] },
    apns: opts.apns ?? fakeAPNs(),
    ...(opts.coach ? { coach: opts.coach } : {}),
    ...(opts.androidPush === undefined ? {} : { androidPush: opts.androidPush }),
    fetch: opts.fetch ?? kiffMe({ ana: ME, viewer: VIEWER, phone: { ...ME, session_id: "ses_9" }, odd: { ...ME, session_id: "ses 9; drop" } }),
    now: () => opts.now ?? NOW,
  } as never).then((r) => ({ status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> }));
}

const held = (over: object = {}) => JSON.stringify({
  schema_version: "1", type: "decision", tenant_id: "t_acme", action: "stripe_refund", entity_id: "op_1",
  outcome: "owner_required", hold: { id: "hold_1", status: "pending", expires_at: "2026-10-15T09:10:00Z", title: "Refund a payment" },
  decided_at: "2026-10-15T09:00:00Z", event_id: "evt_1", ...over,
});

function account() {
  const push = memoryPush();
  push.secrets.set("t_acme", [SECRET]);
  push.devices.set("t_acme", [
    { token: TOKEN_A, environment: "production", subject: "u_ana", answers: true, addsTasks: true, at: "" },
    { token: TOKEN_B, environment: "sandbox", subject: "u_bo", answers: true, at: "" },
    { token: TOKEN_C, environment: "production", subject: "u_vic", answers: false, at: "" },
  ]);
  return push;
}

const alert = (body: string, push: ReturnType<typeof memoryPush>, extra: { apns?: ReturnType<typeof fakeAPNs>; slots?: ReturnType<typeof memorySlots>; signature?: string; now?: Date; forward?: ReturnType<typeof fakeForward>; accounts?: Map<string, { tenant: string; secret: string }>; agents?: object } = {}) =>
  call("POST", "/v1/kiff/alerts", { body, headers: { "KIFF-Signature": extra.signature ?? sig(body) }, push, apns: extra.apns, slots: extra.slots, now: extra.now, forward: extra.forward?.forward, accounts: extra.accounts, agents: extra.agents });

describe("KIFF's signature", () => {
  const body = held();
  it("is HMAC-SHA256 of t.body with the target's secret, within five minutes", () => {
    expect(signedByKIFF(sig(body), body, [SECRET], NOW)).toBe(true);
    expect(signedByKIFF(sig(body), body, ["whsec_other", SECRET], NOW)).toBe(true);
    expect(signedByKIFF(sig(body, "whsec_other"), body, [SECRET], NOW)).toBe(false);
    expect(signedByKIFF(sig(body), body.replace("stripe_refund", "stripe_payout"), [SECRET], NOW)).toBe(false);
    expect(signedByKIFF(sig(body, SECRET, T - 301), body, [SECRET], NOW)).toBe(false);
    expect(signedByKIFF(sig(body, SECRET, T + 301), body, [SECRET], NOW)).toBe(false);
    expect(signedByKIFF("", body, [SECRET], NOW)).toBe(false);
    expect(signedByKIFF(`t=${T},v1=zz`, body, [SECRET], NOW)).toBe(false);
    expect(signedByKIFF(sig(body), body, [], NOW)).toBe(false);
  });
});

describe("KIFF's alerts", () => {
  it("pushes a held call to the phones of people who may answer, one alert per hold, gone when it expires", async () => {
    const push = account();
    const apns = fakeAPNs();
    const r = await alert(held(), push, { apns });
    expect(r).toEqual({ status: 200, body: { sent: 2 } });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_A, TOKEN_B]);
    const n = apns.sent[0]!.n;
    expect(n.kind).toBe("alert");
    expect(n.collapseID).toBe("hold_1");
    expect(n.expiresAt?.toISOString()).toBe("2026-10-15T09:10:00.000Z");
    expect(n.payload).toMatchObject({ aps: { alert: { title: "A taf needs you", body: "Refund a payment waits for your answer. Nothing is sent until you approve." } }, open: "needs-you", hold_id: "hold_1" });
    // An interruption (kiff/tafs#210): Time Sensitive, with Approve and Refuse, and the
    // phone fills in the rest from KIFF, so the push carries no parameters.
    expect(n.payload).toEqual({
      aps: {
        alert: { title: "A taf needs you", body: "Refund a payment waits for your answer. Nothing is sent until you approve." }, "thread-id": "held", category: "hold",
        "mutable-content": 1, "content-available": 1, sound: "default", "interruption-level": "time-sensitive",
      },
      open: "needs-you", hold_id: "hold_1", expires_at: "2026-10-15T09:10:00.000Z",
      // Your brief: an alert that comes at once is urgent, with the decision it opens (Android's Urgent channel).
      brief_kind: "urgent", decision: "hold:hold_1",
    });
  });

  it("speaks each phone's language: the one its app asked in when it signed up", async () => {
    const push = account();
    push.devices.set("t_acme", push.devices.get("t_acme")!.map((d) => d.token === TOKEN_A ? { ...d, lang: "fr" } : d.token === TOKEN_B ? { ...d, lang: "xx" } : d));
    const apns = fakeAPNs();
    expect((await alert(held(), push, { apns })).body).toEqual({ sent: 2 });
    const [a, b] = apns.sent.map((s) => (s.n.payload as { aps: { alert: object } }).aps.alert);
    expect(a).toEqual({ title: "Un taf vous attend", body: "Refund a payment attend votre réponse. Rien n'est envoyé tant que vous n'approuvez pas." });
    // A language tafs cloud doesn't speak is English.
    expect(b).toEqual({ title: "A taf needs you", body: "Refund a payment waits for your answer. Nothing is sent until you approve." });
  });

  it("says a held call by its tool's title, and never by its name in KIFF", async () => {
    // KIFF's own alert, byte for byte (kiff/cloud's `TestAHeldCallsAlertIsTheOneReceiversRead`, api/internal/alert/testdata/held-alert.json).
    const sent = JSON.parse(readFileSync(new URL("./fixtures/kiff-held-alert.json", import.meta.url), "utf8"));
    const said = async (hold: object) => {
      const apns = fakeAPNs();
      const push = account();
      await alert(JSON.stringify({ ...sent, tenant_id: "t_acme", hold: { ...sent.hold, expires_at: "2026-10-15T09:10:00Z", ...hold } }), push, { apns });
      expect(JSON.stringify(apns.sent)).not.toMatch(/ab12|outlook/i);
      return (apns.sent[0]!.n.payload as { aps: { alert: { body: string } } }).aps.alert.body;
    };
    expect(await said({})).toBe("Draft an email waits for your answer. Nothing is sent until you approve.");
    // KIFF knows none, or an older KIFF sends none.
    for (const title of [undefined, "", "  ", 7]) expect(await said({ title })).toBe("A call waits for your answer. Nothing is sent until you approve.");
  });

  it("tells only the people KIFF names, never the one who asked, when it names them", async () => {
    const push = account();
    const apns = fakeAPNs();
    // Ana asked for the refund: KIFF names Bo, who may answer it, and not Ana.
    const r = await alert(held({ notify: ["u_bo"] }), push, { apns });
    expect(r).toEqual({ status: 200, body: { sent: 1 } });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_B]);
    // Naming no one tells no one.
    const none = await alert(held({ event_id: "evt_2", hold: { id: "hold_2", status: "pending" }, notify: [] }), push, { apns });
    expect(none).toEqual({ status: 200, body: { sent: 0 } });
    expect(apns.sent).toHaveLength(1);
  });

  it("hands the alert to kiff/agents as KIFF signed it, so the held run goes on", async () => {
    const push = account();
    const forward = fakeForward();
    const answered = held({ outcome: "hold_answered", hold: { id: "hold_1", status: "approved" } });
    expect((await alert(answered, push, { forward })).status).toBe(200);
    expect(forward.got).toEqual([{ signature: sig(answered), raw: answered }]);
  });

  // The owner's wait holds no push to Apple, and no sweep (kiff/tafs#138, item 32): the
  // answer goes to kiff/agents first, and the run it left ready is continued at once.
  it("hands the answer on before it pushes, and continues the run it left ready", async () => {
    const push = account();
    const order: string[] = [];
    const apns = fakeAPNs(() => { order.push("push"); return "sent"; });
    const forward = fakeForward(order);
    forward.ready = { id: "run_1", agent: "taf-1" };
    const agents = fakeContinue(order);
    const answered = held({ outcome: "hold_answered", hold: { id: "hold_1", status: "refused" } });
    expect((await alert(answered, push, { apns, forward, agents: agents.agents })).status).toBe(200);
    expect(agents.got).toEqual(["t_acme taf-1 run_1"]);
    expect(order).toEqual(["forward", "continue", "push", "push"]);
  });

  it("leaves the run to the sweep when kiff/agents names none, or when continuing it is refused", async () => {
    const push = account();
    const answered = held({ outcome: "hold_answered", hold: { id: "hold_1", status: "approved" } });
    const none = fakeContinue();
    expect((await alert(answered, push, { forward: fakeForward(), agents: none.agents })).status).toBe(200);
    expect(none.got).toEqual([]);
    for (const status of [409, 429, 503]) {
      const forward = fakeForward();
      forward.ready = { id: "run_1", agent: "taf-1" };
      const taken = fakeContinue([], status);
      expect((await alert(answered, account(), { forward, agents: taken.agents })).status).toBe(200);
      expect(taken.got).toHaveLength(1);
    }
  });

  it("still tells the phones when kiff/agents is down, then asks KIFF to send again", async () => {
    const push = account();
    const apns = fakeAPNs();
    const forward = fakeForward();
    forward.down = true;
    expect((await alert(held(), push, { apns, forward })).status).toBe(502);
    expect(apns.sent).toHaveLength(2);
  });

  it("gives kiff/agents the secret that signed the alert before handing it on, for accounts registered before kiff/agents", async () => {
    const OLD = "whsec_" + "o".repeat(43);
    const push = account();
    push.secrets.set("t_acme", [SECRET, OLD]); // newest first: this alert comes from the older target
    const accounts = new Map<string, { tenant: string; secret: string }>();
    const forward = fakeForward();
    const r = await alert(held(), push, { forward, accounts, signature: sig(held(), OLD) });
    expect(r.status).toBe(200);
    expect(accounts.get("t_acme")).toEqual({ tenant: "t_acme", secret: OLD });
    expect(forward.got).toHaveLength(1);
  });

  it("asks KIFF to send again when kiff/agents didn't get it, and tells the phones once", async () => {
    const push = account();
    const apns = fakeAPNs();
    const slots = memorySlots();
    const forward = fakeForward();
    forward.down = true;
    expect((await alert(held(), push, { apns, slots, forward })).status).toBe(502);
    forward.down = false;
    expect((await alert(held(), push, { apns, slots, forward })).body).toEqual({ duplicate: true });
    expect(apns.sent).toHaveLength(2);
    expect(forward.got).toHaveLength(1);
  });

  it("stops asking KIFF again for an alert kiff/agents keeps refusing, so the target and its pushes stay on", async () => {
    const push = account();
    const apns = fakeAPNs();
    const slots = memorySlots();
    const forward = fakeForward();
    forward.down = true;
    for (let i = 0; i < FORWARD_TRIES; i++) expect((await alert(held(), push, { apns, slots, forward })).status).toBe(502);
    expect((await alert(held(), push, { apns, slots, forward })).status).toBe(200);
    // What the give-up log says: kiff/agents was tried FORWARD_TRIES + 1 times.
    expect(forward.tries).toBe(FORWARD_TRIES + 1);
    expect(apns.sent).toHaveLength(2); // the phones were told once, on the first delivery
  });

  it("answers an early answer 409, with a warning, and tells the phones once; its retries never count as tries", async () => {
    const push = account();
    const apns = fakeAPNs();
    const slots = memorySlots();
    const forward = fakeForward();
    forward.early = true;
    const warned: string[] = [];
    const errors: string[] = [];
    const warn = console.warn, error = console.error;
    console.warn = (m: string) => { warned.push(m); };
    console.error = (m: string) => { errors.push(m); };
    try {
      for (let i = 0; i < FORWARD_TRIES + 2; i++) {
        const r = await alert(held(), push, { apns, slots, forward });
        expect(r.status).toBe(409);
      }
    } finally {
      console.warn = warn;
      console.error = error;
    }
    expect(warned.every((m) => m.includes("NotPausedYet") && !m.includes("no run has paused"))).toBe(true);
    expect(warned).toHaveLength(FORWARD_TRIES + 2);
    expect(errors).toEqual([]);
    expect(apns.sent).toHaveLength(2); // the phones were told once
    // The pause is stored: the next delivery is taken.
    forward.early = false;
    expect((await alert(held(), push, { apns, slots, forward })).body).toEqual({ duplicate: true });
    expect(forward.got).toHaveLength(1);
  });

  it("hands kiff/agents nothing KIFF didn't sign", async () => {
    const push = account();
    const forward = fakeForward();
    expect((await alert(held(), push, { forward, signature: sig(held(), "whsec_" + "b".repeat(43)) })).status).toBe(401);
    expect(forward.got).toEqual([]);
  });

  it("refuses anything KIFF didn't sign, before sending a thing", async () => {
    const push = account();
    const apns = fakeAPNs();
    expect((await alert(held(), push, { apns, signature: sig(held(), "whsec_" + "b".repeat(43)) })).status).toBe(401);
    expect((await alert(held(), push, { apns, signature: "" })).status).toBe(401);
    expect((await alert(held(), push, { apns, signature: sig(held(), SECRET, T - 3600) })).status).toBe(401);
    // Signed for one account, posted as another's: that account's secrets don't match.
    const other = held({ tenant_id: "t_other" });
    expect((await alert(other, push, { apns, signature: sig(other) })).status).toBe(401);
    expect((await alert("not json", push, { apns })).status).toBe(400);
    expect(apns.sent).toEqual([]);
  });

  it("alerts once however often KIFF retries the same event", async () => {
    const push = account();
    const apns = fakeAPNs();
    const slots = memorySlots();
    await alert(held(), push, { apns, slots });
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ duplicate: true });
    expect(apns.sent).toHaveLength(2);
  });

  it("answers 502 when no phone got it, so KIFF tries again, and then sends", async () => {
    const push = account();
    const slots = memorySlots();
    let down = true;
    const apns = fakeAPNs(() => (down ? "failed" : "sent"));
    expect((await alert(held(), push, { apns, slots })).status).toBe(502);
    down = false;
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ sent: 2 });
  });

  it("retries after the sender throws, as when the APNs key can't be read", async () => {
    const push = account();
    const slots = memorySlots();
    let down = true;
    const apns = fakeAPNs(() => (down ? "throw" : "sent"));
    expect((await alert(held(), push, { apns, slots })).status).toBe(502);
    expect(apns.sent).toEqual([]);
    down = false;
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ sent: 2 });
  });

  it("retries only the phone that failed: one that got it isn't alerted twice", async () => {
    const push = account();
    const slots = memorySlots();
    let bDown = true;
    const apns = fakeAPNs((t) => (t === TOKEN_B && bDown ? "failed" : "sent"));
    expect((await alert(held(), push, { apns, slots })).status).toBe(502);
    bDown = false;
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ sent: 1 });
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ duplicate: true });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_A, TOKEN_B, TOKEN_B]);
  });

  /** KIFF's retry queue: first try, then these waits, until a 2xx. */
  const KIFF_RETRY_WAITS_S = [60, 300, 900, 3600, 10800, 21600, 43200];

  it("keeps KIFF retrying while a run that died mid-send still holds its lease, then sends", async () => {
    const push = account();
    let now = NOW;
    const slots = memorySlots(() => now);
    // A run claimed both phones' sends at NOW and died before sending anything.
    for (const t of [TOKEN_A, TOKEN_B]) await slots.claim(`sending#t_acme#evt_1#${t}`, new Date(NOW.getTime() + 120_000));
    const apns = fakeAPNs();

    const answers: number[] = [];
    let at = NOW.getTime();
    for (const wait of KIFF_RETRY_WAITS_S) {
      at += wait * 1000;
      now = new Date(at);
      const r = await alert(held(), push, { apns, slots, now, signature: sig(held(), SECRET, Math.floor(at / 1000)) });
      answers.push(r.status);
      if (r.status < 300) { expect(r.body).toEqual({ sent: 2 }); break; }
    }
    // +1 minute: the lease still runs, so not acknowledged; +6 minutes: sent.
    expect(answers).toEqual([503, 200]);
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_A, TOKEN_B]);
  });

  it("acknowledges a repeat only once every phone has it", async () => {
    const push = account();
    const slots = memorySlots();
    const apns = fakeAPNs();
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ sent: 2 });
    expect((await alert(held(), push, { apns, slots })).body).toEqual({ duplicate: true });
    expect(apns.sent).toHaveLength(2);
  });

  it("forgets a phone Apple says is gone", async () => {
    const push = account();
    const apns = fakeAPNs((t) => (t === TOKEN_B ? "gone" : "sent"));
    expect((await alert(held(), push, { apns })).body).toEqual({ sent: 1 });
    expect(push.devices.get("t_acme")!.map((d) => d.token)).toEqual([TOKEN_A, TOKEN_C]);
  });

  it("wakes the phone silently when the call is answered, and ignores other outcomes", async () => {
    const push = account();
    const apns = fakeAPNs();
    const answered = held({ outcome: "hold_answered", event_id: "evt_2" });
    expect((await alert(answered, push, { apns })).body).toEqual({ sent: 2 });
    expect(apns.sent[0]!.n).toMatchObject({ kind: "background", payload: { aps: { "content-available": 1 }, hold_id: "hold_1", answered: true } });
    const blocked = held({ outcome: "blocked", event_id: "evt_3" });
    expect((await alert(blocked, push, { apns })).body).toEqual({ ignored: "blocked" });
    expect(apns.sent).toHaveLength(2);
  });

  it("wakes only the asking person's phones when a computer asks, with the ask's id alone, once, and never hands it to kiff/agents", async () => {
    const push = account();
    const apns = fakeAPNs();
    const forward = fakeForward();
    const slots = memorySlots();
    const ask = JSON.stringify({
      schema_version: "1", type: "kiff.ask.waiting", tenant_id: "t_acme", entity_id: "ask_1", entity_type: "ask",
      outcome: "ask_waiting", decided_at: "2026-10-15T09:00:00Z", event_id: "ask-waiting:ask_1",
      notify: ["u_bo"], ask: { id: "ask_1", phone: "dev_phone", subject: "u_bo", expires_at: "2026-10-15T09:05:00Z" },
    });
    expect((await alert(ask, push, { apns, forward, slots })).body).toMatchObject({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_B]);
    // A visible alert the person sees, waking the app as the silent push did (change, ask_id), and gone when the ask is.
    expect(apns.sent[0]!.n).toEqual({
      preference: "needs_you",
      kind: "alert",
      payload: {
        aps: { alert: { body: "Your computer asks for your approval. Open tafs to see it." }, "thread-id": "computer_ask", "content-available": 1, ...apsFor("interrupt") },
        open: "needs-you", change: "computer_ask", ask_id: "ask_1", computer_ask: "ask_1", expires_at: "2026-10-15T09:05:00.000Z",
      },
      collapseID: "ask_1",
      expiresAt: new Date("2026-10-15T09:05:00Z"),
      quietly: { kind: "background", payload: { aps: { "content-available": 1 }, change: "computer_ask", ask_id: "ask_1" } },
    });
    // It never names the request, the act or the computer.
    expect(JSON.stringify(apns.sent[0]!.n)).not.toMatch(/u_bo|dev_phone|approve-once|card-exceptions/);
    expect(forward.tries).toBe(0);
    expect((await alert(ask, push, { apns, forward, slots })).body).toEqual({ duplicate: true });
    expect(apns.sent).toHaveLength(1);
    // An ask with no id or no person tells nobody.
    const blank = JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: "ask-waiting:x", ask: { id: "", phone: "dev_phone", subject: "u_bo" } });
    expect((await alert(blank, push, { apns, forward, slots })).status).toBe(400);
    const nobody = JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: "ask-waiting:y", ask: { id: "ask_2", phone: "dev_phone" } });
    expect((await alert(nobody, push, { apns, forward, slots })).status).toBe(400);
    expect(apns.sent).toHaveLength(1);
  });

  it("still wakes a phone that shows no alerts, or turned Needs you off, when a computer asks: silently, as before", async () => {
    const push = account();
    push.devices.set("t_acme", push.devices.get("t_acme")!.map((d) => d.token === TOKEN_B ? { ...d, kinds: { needs_you: false } } : d));
    push.devices.get("t_acme")!.push({ token: TOKEN_C + "1", environment: "production", subject: "u_bo", answers: true, alerts: false, at: "" });
    const apns = fakeAPNs();
    const ask = JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: "ask-waiting:ask_1", ask: { id: "ask_1", phone: "dev_phone", subject: "u_bo" } });
    expect((await alert(ask, push, { apns })).body).toEqual({ sent: 2, quiet: 2, phone: "not_known" });
    expect(apns.sent).toHaveLength(2);
    for (const s of apns.sent) expect(s.n).toEqual({ kind: "background", payload: { aps: { "content-available": 1 }, change: "computer_ask", ask_id: "ask_1" } });
  });

  // A phone gives its address once its person turned alerts on: before, a computer's ask reaches nobody, and KIFF hears 200.
  it("says in its log how many of the person's phones a computer's ask told, none among them, and names nobody", async () => {
    const push = account();
    const ask = (subject: string, n: string) => JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: `ask-waiting:${n}`, ask: { id: n, phone: "dev_phone", subject } });
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      expect((await alert(ask("u_nobody", "ask_1"), push, { apns: fakeAPNs() })).body).toEqual({ sent: 0, quiet: 0, phone: "not_known" });
      expect((await alert(ask("u_bo", "ask_2"), push, { apns: fakeAPNs() })).body).toMatchObject({ sent: 1 });
      const none = { gone: 0, failed: 0, sending: 0, already: 0 };
      expect(logged.mock.calls.map((c) => JSON.parse(String(c[0]))).filter((l) => l.event === "ask_told")).toEqual([
        { event: "ask_told", tenant: "t_acme", phones: 0, sent: 0, quiet: 0, ...none }, { event: "ask_told", tenant: "t_acme", phones: 1, sent: 1, quiet: 0, ...none },
      ]);
    } finally {
      logged.mockRestore();
    }
  });

  it("takes a computer's ask off the phone it waited on when the computer cancels it, and tells no one else", async () => {
    const push = account();
    push.devices.get("t_acme")!.push(
      { token: TOKEN_C + "1", environment: "production", subject: "u_bo", answers: true, kiffDevice: "dev_phone", at: "" },
      { token: TOKEN_C + "2", environment: "production", subject: "u_bo", answers: true, kiffDevice: "dev_tablet", at: "" },
    );
    const apns = fakeAPNs();
    const forward = fakeForward();
    const slots = memorySlots();
    const ended = JSON.stringify({
      schema_version: "1", type: "kiff.ask.ended", tenant_id: "t_acme", entity_id: "ask_1", entity_type: "ask",
      outcome: "ask_ended", decided_at: "2026-10-15T09:01:00Z", event_id: "ask-ended:ask_1",
      notify: ["u_bo"], ask: { id: "ask_1", phone: "dev_phone", subject: "u_bo", expires_at: "2026-10-15T09:05:00Z" },
    });
    expect((await alert(ended, push, { apns, forward, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_C + "1"]);
    // Kept for an offline phone until the ask's own time ends, so its alert never outlives the cancel.
    expect(apns.sent[0]!.n).toEqual({ kind: "background", payload: { aps: { "content-available": 1 }, answered: true, computer_ask: "ask_1" }, collapseID: "ask_1", expiresAt: new Date("2026-10-15T09:05:00Z") });
    expect(forward.tries).toBe(0);
    expect((await alert(ended, push, { apns, forward, slots })).body).toEqual({ duplicate: true });
    const blank = JSON.stringify({ tenant_id: "t_acme", outcome: "ask_ended", event_id: "ask-ended:x", ask: { id: "", phone: "dev_phone", subject: "u_bo" } });
    expect((await alert(blank, push, { apns })).status).toBe(400);
  });

  it("shows no alert for a computer's ask already past its time, and only wakes the phone to read its asks", async () => {
    const push = account();
    const apns = fakeAPNs();
    const ask = (n: string, expires: string) => JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: `ask-waiting:${n}`, ask: { id: n, phone: "dev_phone", subject: "u_bo", expires_at: expires } });
    // Past (a minute ago), and at its very end (now): the silent push alone.
    for (const [n, expires] of [["ask_1", "2026-10-15T08:59:00Z"], ["ask_2", NOW.toISOString()]] as const) {
      expect((await alert(ask(n, expires), push, { apns })).body).toMatchObject({ sent: 1 });
      expect(apns.sent.at(-1)!.n).toEqual({ kind: "background", payload: { aps: { "content-available": 1 }, change: "computer_ask", ask_id: n } });
    }
    // Still open: the alert, kept until the ask's end and no later.
    expect((await alert(ask("ask_3", "2026-10-15T09:05:00Z"), push, { apns })).body).toMatchObject({ sent: 1 });
    expect(apns.sent.at(-1)!.n.kind).toBe("alert");
    expect(apns.sent.at(-1)!.n.expiresAt).toEqual(new Date("2026-10-15T09:05:00Z"));
    // Its end, once the ask's time is over: nothing kept for an offline phone.
    expect(askEndedNotification("ask_4", new Date("2026-10-15T08:59:00Z"), NOW).expiresAt).toBeUndefined();
  });

  it("tells only the phone a computer's ask waits on, once its row knows KIFF's id for it", async () => {
    const push = account();
    push.devices.get("t_acme")!.push(
      { token: TOKEN_C + "1", environment: "production", subject: "u_bo", answers: true, kiffDevice: "dev_phone", at: "" },
      { token: TOKEN_C + "2", environment: "production", subject: "u_bo", answers: true, kiffDevice: "dev_tablet", at: "" },
    );
    const apns = fakeAPNs();
    const ask = (phone: string, n: string) => JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: `ask-waiting:${n}`, ask: { id: n, phone, subject: "u_bo" } });
    // Known: only that phone.
    expect((await alert(ask("dev_phone", "ask_1"), push, { apns })).body).toMatchObject({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_C + "1"]);
    // Not known on any row: the person's phones whose id isn't known yet, never one known to be another device.
    expect((await alert(ask("dev_new", "ask_2"), push, { apns })).body).toMatchObject({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_C + "1", TOKEN_B]);
  });

  it("never tells another person's phone of an ask, even one whose row carries the asked device's id", async () => {
    const push = account();
    push.devices.get("t_acme")!.push(
      { token: TOKEN_C + "1", environment: "production", subject: "u_bo", answers: true, kiffDevice: "dev_phone", at: "" },
      { token: TOKEN_C + "3", environment: "production", subject: "u_ana", answers: true, kiffDevice: "dev_phone", at: "" },
    );
    const apns = fakeAPNs();
    const ask = JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: "ask-waiting:ask_9", ask: { id: "ask_9", phone: "dev_phone", subject: "u_bo" } });
    expect((await alert(ask, push, { apns })).body).toMatchObject({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_C + "1"]);
    // Only the other person's row carries the id: the asking person's unknown-id phone hears it, never theirs.
    push.devices.set("t_acme", push.devices.get("t_acme")!.filter((d) => d.token !== TOKEN_C + "1"));
    const again = JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: "ask-waiting:ask_10", ask: { id: "ask_10", phone: "dev_phone", subject: "u_bo" } });
    expect((await alert(again, push, { apns })).body).toEqual({ sent: 1, quiet: 0, phone: "not_known" });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_C + "1", TOKEN_B]);
  });

  it("tells a person's other phones that a request was sent on to one of theirs: two names, the day, and nothing of what was asked", async () => {
    const push = account();
    const phone = (n: string, more: Partial<Device> = {}): Device => ({ token: TOKEN_C + n, environment: "production", subject: "u_bo", answers: true, kiffDevice: `dev_${n}`, at: "", ...more });
    push.devices.set("t_acme", [phone("1"), phone("2", { lang: "de" }), phone("3", { kinds: { needs_you: false } }), phone("4", { kiffDevice: undefined }), phone("5", { subject: "u_ana" })]);
    const apns = fakeAPNs(), slots = memorySlots();
    const passed = (n: string, more: object = {}) => JSON.stringify({ tenant_id: "t_acme", outcome: "ask_passed", event_id: `ask-passed:${n}`,
      ask: { id: n, phone: "dev_1", subject: "u_bo", expires_at: "2026-10-15T09:05:00Z", computer_name: "Bo's\u202e PC\n", phone_name: "Your iPhone", phone_added_at: "2026-10-12T08:00:00Z", ...more } });
    expect((await alert(passed("ask_1"), push, { apns, slots })).body).toEqual({ sent: 3 });
    // Not the one that was picked, nor a colleague's; the one with Needs you off sees it too, since it's about their account.
    expect(apns.sent.map((s) => s.token.slice(TOKEN_C.length))).toEqual(["2", "3", "4"]);
    const n = apns.sent[1]!.n, aps = n.payload.aps as { alert: { body: string } };
    expect(aps.alert.body).toBe("A request from Bo's PC was sent to Your iPhone, added 12 October. It was picked on that computer. If that wasn't you, open tafs and sign that computer out.");
    expect((apns.sent[0]!.n.payload.aps as { alert: { body: string } }).alert.body).toContain("hinzugefügt am 12. Oktober");
    // Taken away by the request's id. No screen to open and no act: a tap opens tafs.
    expect(n).toMatchObject({ kind: "alert", payload: { computer_ask: "ask_1" }, collapseID: "ask_1", expiresAt: new Date("2026-10-15T09:05:00Z") });
    expect(Object.keys(n.payload).sort()).toEqual(["aps", "computer_ask"]);
    expect((await alert(passed("ask_1"), push, { apns, slots })).body).toEqual({ duplicate: true });
    expect((await alert(passed("ask_2", { expires_at: NOW.toISOString() }), push, { apns, slots })).body).toEqual({ ignored: "ask_passed: past its time" });
    // Nor one with nothing to say when it ends, nor one that lacks a name once it's over: refused for ever, it would cost the account its alerts.
    expect((await alert(passed("ask_3", { expires_at: undefined }), push, { apns, slots })).body).toEqual({ ignored: "ask_passed: past its time" });
    expect((await alert(passed("ask_4", { computer_name: "", expires_at: NOW.toISOString() }), push, { apns, slots })).body).toEqual({ ignored: "ask_passed: past its time" });
    for (const gone of ["phone", "computer_name", "phone_name", "phone_added_at", "subject", "id"]) expect((await alert(passed(`no_${gone}`, { [gone]: undefined }), push, { apns, slots })).status, gone).toBe(400);
    expect(apns.sent).toHaveLength(3);
    // Its end takes it off each of the person's phones, and an ordinary one's off the phone it waited on alone.
    const ended = (n: string, more: object) => JSON.stringify({ tenant_id: "t_acme", outcome: "ask_ended", event_id: `ask-ended:${n}`, ask: { id: "ask_1", phone: "dev_1", subject: "u_bo", ...more } });
    expect((await alert(ended("1", { passed: true }), push, { apns, slots })).body).toEqual({ sent: 4 });
    expect((await alert(ended("2", {}), push, { apns, slots })).body).toEqual({ sent: 1 });
  });

  it("says whether the phone that a computer's request waits on is known here, and how many were told unseen", async () => {
    const push = account();
    push.devices.set("t_acme", [{ token: TOKEN_C + "1", environment: "production", subject: "u_bo", answers: true, kiffDevice: "dev_phone", kinds: { needs_you: false }, at: "" },
      { token: TOKEN_C + "2", environment: "production", subject: "u_bo", answers: true, at: "" }]);
    const ask = (phone: string) => JSON.stringify({ tenant_id: "t_acme", outcome: "ask_waiting", event_id: `ask-waiting:${phone}`, ask: { id: phone, phone, subject: "u_bo" } });
    expect((await alert(ask("dev_phone"), push, { apns: fakeAPNs() })).body).toEqual({ sent: 1, quiet: 1, phone: "known" });
    expect((await alert(ask("dev_new"), push, { apns: fakeAPNs() })).body).toEqual({ sent: 1, quiet: 0, phone: "not_known" });
    // One phone showed it and another failed: the next try counts what's left alone, so it says no more than that.
    push.devices.set("t_acme", ["1", "2"].map((n) => ({ token: TOKEN_C + n, environment: "production" as const, subject: "u_bo", answers: true, kiffDevice: "dev_two", ...(n === "2" ? { kinds: { needs_you: false } } : {}), at: "" })));
    const slots = memorySlots(), apns = fakeAPNs(), send = apns.send;
    apns.send = async (d, n) => (d.token === TOKEN_C + "2" ? "failed" : send(d, n));
    expect((await alert(ask("dev_two"), push, { apns, slots })).status).toBe(502);
    apns.send = send;
    expect((await alert(ask("dev_two"), push, { apns, slots })).body).toEqual({ sent: 1 });
  });

  it("keeps KIFF's id for a phone, read with its own session when it registers, never the app's word, and keeps it when KIFF can't be read", async () => {
    const push = memoryPush();
    let devicesUp = true;
    const fetchKIFF = (async (url: string, init?: RequestInit) => {
      const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
      if (token !== "ana") return new Response("{}", { status: 401 });
      if (url.endsWith("/v1/me/devices")) {
        if (!devicesUp) return new Response("{}", { status: 503 });
        return new Response(JSON.stringify({ devices: [
          { id: "dev_other", this_device: false }, { id: "ses_old", this_device: true }, { id: "dev_mine", this_device: true },
        ] }), { status: 200 });
      }
      return new Response(JSON.stringify(ME), { status: 200 });
    }) as typeof fetch;
    const register = () => call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production", kiff_device: "dev_claimed" }), headers: { Authorization: "Bearer ana" }, push, fetch: fetchKIFF });
    expect((await register()).status).toBe(200);
    expect(push.devices.get("t_acme")![0]!.kiffDevice).toBe("dev_mine");
    devicesUp = false;
    expect((await register()).status).toBe(200);
    expect(push.devices.get("t_acme")![0]!.kiffDevice).toBe("dev_mine");
  });

  it("tells only the phones of people who may add tasks of a member's request, once, and never hands it to kiff/agents", async () => {
    const push = account();
    const apns = fakeAPNs();
    const forward = fakeForward();
    const slots = memorySlots();
    const request = JSON.stringify({
      schema_version: "1", type: "kiff.pack_request", tenant_id: "t_acme", action: "tafs.pack_request", entity_id: "pr_1",
      entity_type: "pack_request", outcome: "pack_requested", reasons: ["rayo", "open"], decided_at: "2026-10-15T09:00:00Z", event_id: "evt_req",
    });
    expect((await alert(request, push, { apns, forward, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_A]);
    expect(apns.sent[0]!.n).toMatchObject({ kind: "alert", payload: { open: "usage", request_id: "pr_1" } });
    expect(forward.tries).toBe(0);
    expect((await alert(request, push, { apns, forward, slots })).body).toEqual({ duplicate: true });
    expect(apns.sent).toHaveLength(1);
  });

  it("words a member's request for a raise, and its answer, apart from one for a pack", async () => {
    const push = account();
    const apns = fakeAPNs();
    const slots = memorySlots();
    const raise = JSON.stringify({
      schema_version: "1", type: "kiff.pack_request", tenant_id: "t_acme", action: "tafs.pack_request", entity_id: "pr_2",
      entity_type: "pack_request", outcome: "pack_requested", reasons: ["", "open"], decided_at: "2026-10-15T09:00:00Z", event_id: "evt_raise",
      request: { id: "pr_2", kind: "raise", status: "open", asked_by: "u_bo" },
    });
    expect((await alert(raise, push, { apns, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent[0]!.n.payload.aps.alert).toEqual({ title: "A raise asked for", body: "Someone on your account asks you to raise the spend limit. Open Plan & usage to answer." });
    const raised = JSON.stringify({
      schema_version: "1", type: "kiff.pack_request", tenant_id: "t_acme", action: "tafs.pack_request", entity_id: "pr_2",
      entity_type: "pack_request", outcome: "pack_request_answered", reasons: ["", "approved"], decided_at: "2026-10-15T09:05:00Z", event_id: "evt_raised",
      request: { id: "pr_2", kind: "raise", status: "approved", asked_by: "u_bo" },
    });
    expect((await alert(raised, push, { apns, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent[1]).toMatchObject({ token: TOKEN_B, n: { payload: { aps: { alert: { title: "Your request for a raise", body: "An admin raised the spend limit." } } } } });
  });

  it("tells only the people who manage billing of a credits warning, once each a period, loud when the tafs wait", async () => {
    const push = account();
    const apns = fakeAPNs();
    const forward = fakeForward();
    const slots = memorySlots();
    const warning = (reasons: string[], event: string) => JSON.stringify({
      schema_version: "1", type: "kiff.credits", tenant_id: "t_acme", action: "tafs.credits", entity_id: "2026-11-01T00:00:00Z",
      entity_type: "credits", outcome: "credits_warning", reasons, decided_at: "2026-11-20T09:00:00Z", event_id: event,
    });
    expect((await alert(warning(["80"], "evt_c80"), push, { apns, forward, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent[0]).toMatchObject({ token: TOKEN_A, n: { kind: "alert", payload: { aps: { alert: { title: "Credits",
      body: "Your tafs have used 80% of what this period has. Open Plan & usage to see more." }, "interruption-level": "passive" }, open: "usage" },
      collapseID: "credits-80-2026-11-01T00:00:00Z" } });
    expect(forward.tries).toBe(0);
    expect((await alert(warning(["80"], "evt_c80"), push, { apns, forward, slots })).body).toEqual({ duplicate: true });
    expect((await alert(warning(["100", "limit_reached"], "evt_c100"), push, { apns, forward, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent[1]!.n.payload.aps).toMatchObject({ alert: { title: "Your tafs are waiting", body: "Your tafs are waiting: the spend limit is reached. Open Plan & usage to raise it." },
      "interruption-level": "time-sensitive" });
    expect((await alert(warning(["100", "credits_used_up"], "evt_c100b"), push, { apns, forward, slots })).body).toEqual({ sent: 1 });
    expect(apns.sent[2]!.n.payload.aps.alert.body).toBe("Your tafs are waiting: this period's credits are used. Open Plan & usage to see what lets them go on.");
    expect((await alert(warning(["50"], "evt_c50"), push, { apns, forward, slots })).status).toBe(400);
  });

  it("offers a pack on Solo and a higher limit on Company beside the tap, by the kind KIFF names, and nothing for a kind it doesn't", async () => {
    const push = account();
    const apns = fakeAPNs();
    const slots = memorySlots();
    const warning = (reasons: string[], event: string) => JSON.stringify({
      schema_version: "1", type: "kiff.credits", tenant_id: "t_acme", action: "tafs.credits", entity_id: "2026-11-01T00:00:00Z",
      entity_type: "credits", outcome: "credits_warning", reasons, decided_at: "2026-11-20T09:00:00Z", event_id: event,
    });
    const sent = async (reasons: string[], event: string) => {
      expect((await alert(warning(reasons, event), push, { apns, slots })).body).toEqual({ sent: 1 });
      return apns.sent[apns.sent.length - 1]!.n.payload;
    };
    // KIFF sends why as "" at 80: the words are the 80% ones, with the offer.
    const solo = await sent(["80", "", "solo"], "evt_s80");
    expect(solo).toMatchObject({ aps: { category: "credits_pack", alert: { body: "Your tafs have used 80% of what this period has. Open Plan & usage to see more." } },
      open: "usage", action_open: "packs" });
    expect(await sent(["100", "credits_used_up", "solo"], "evt_s100")).toMatchObject({ aps: { category: "credits_pack" }, open: "usage", action_open: "packs", action_label: "Add a pack" });
    expect(await sent(["100", "limit_reached", "company"], "evt_c100")).toMatchObject({ aps: { category: "credits_limit" }, open: "usage", action_open: "limit", action_label: "Raise the limit" });
    // No kind (a KIFF from before), or one tafs doesn't know: only the tap, which opens Plan & usage.
    for (const [reasons, event] of [[["80"], "evt_n80"], [["80", "", "team"], "evt_t80"], [["80", "", "__proto__"], "evt_p80"], [["80", "", "toString"], "evt_ts80"]] as const) {
      const p = await sent([...reasons], event);
      expect(p.aps, event).not.toHaveProperty("category");
      expect(p, event).not.toHaveProperty("action_open");
      expect(p, event).not.toHaveProperty("action_label");
      expect(p.open).toBe("usage");
    }
    // Only the screen opens: no amount, price or link is in the alert.
    expect(JSON.stringify(solo)).not.toMatch(/€|\$|http|price|amount/i);
  });

  it("tells the people who answer when a vendor signs a taf's connection out, once, and opens that taf", async () => {
    const push = account();
    const apns = fakeAPNs();
    const forward = fakeForward();
    const slots = memorySlots();
    const out = (event: string, agent = "refunds-1") => JSON.stringify({
      schema_version: "1", type: "kiff.connection", tenant_id: "t_acme", action: "", outcome: "connection_signed_out",
      entity_type: "connection", entity_id: "grt_1", decided_at: "2026-10-15T09:00:00Z", event_id: event,
      connection: { grant: "grt_1", agent, vendor: "Stripe", reason: "refresh_refused", signed_out_at: "2026-10-15T09:00:00Z" },
    });
    const tafs = [{ id: "taf_1", name: "Refunds", kiffAgent: "refunds-1" }];
    const r = await call("POST", "/v1/kiff/alerts", { body: out("conn-out:grt_1:1"), headers: { "KIFF-Signature": sig(out("conn-out:grt_1:1")) }, push, apns, slots, forward: forward.forward, tafs });
    expect(r.body).toEqual({ sent: 2 });
    expect(apns.sent[0]!.n).toMatchObject({ kind: "alert", payload: { aps: { alert: { title: "Refunds", body: "Stripe signed Refunds out · sign in again" }, sound: "default" }, open: "taf", taf_id: "taf_1" }, collapseID: "out-grt_1" });
    // Never Time Sensitive, never the reason or the grant's tools.
    expect(apns.sent[0]!.n.payload.aps).not.toHaveProperty("interruption-level");
    expect(JSON.stringify(apns.sent[0]!.n.payload)).not.toContain("refresh_refused");
    // No run waits on it, so kiff/agents never hears of it.
    expect(forward.tries).toBe(0);
    // KIFF's resend of the same event tells nobody again.
    expect((await call("POST", "/v1/kiff/alerts", { body: out("conn-out:grt_1:1"), headers: { "KIFF-Signature": sig(out("conn-out:grt_1:1")) }, push, apns, slots, tafs })).body).toEqual({ duplicate: true });
    // An agent no taf runs (removed since): nobody to tell.
    expect((await call("POST", "/v1/kiff/alerts", { body: out("conn-out:grt_9:1", "gone-1"), headers: { "KIFF-Signature": sig(out("conn-out:grt_9:1", "gone-1")) }, push, apns, slots, tafs })).body)
      .toEqual({ ignored: "connection_signed_out: no taf runs gone-1" });
    expect(apns.sent).toHaveLength(2);
  });

  it("two sites of one connection that sign out together are two notices on the phone, and the same site's next one replaces its own", async () => {
    const apns = fakeAPNs();
    const tafs = [{ id: "taf_1", name: "Refunds", kiffAgent: "refunds-1" }];
    const push = account(), slots = memorySlots();
    const seen: (string | undefined)[] = [];
    for (const [event, vendor] of [["1", "supplier.example"], ["2", "bank.example"], ["3", "supplier.example"]] as const) {
      const body = JSON.stringify({
        schema_version: "1", type: "kiff.connection", tenant_id: "t_acme", action: "", outcome: "connection_signed_out",
        entity_type: "connection", entity_id: "grt_1", decided_at: "2026-10-15T09:00:00Z", event_id: `conn-out:grt_1:${vendor}:${event}`,
        connection: { grant: "grt_1", agent: "refunds-1", vendor, reason: "site_signed_out", signed_out_at: "2026-10-15T09:00:00Z" },
      });
      await call("POST", "/v1/kiff/alerts", { body, headers: { "KIFF-Signature": sig(body) }, push, apns, slots, tafs });
      seen.push(apns.sent.at(-1)!.n.collapseID);
    }
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen[2]).toBe(seen[0]);
    expect(seen.every((id) => id!.length <= 64)).toBe(true);
  });

  it("tells the people who answer when a taf's refund failed, its charge was also refunded outside KIFF, or a refund the owner said didn't happen went through, once each, and opens that taf", async () => {
    const push = account();
    const apns = fakeAPNs();
    const forward = fakeForward();
    const slots = memorySlots();
    const notice = (event: string, kind: string, agent = "refunds-1", call = "tc-1") => JSON.stringify({
      schema_version: "1", type: "kiff.decision", tenant_id: "t_acme", action: "issue_refund", outcome: "refund_notice",
      entity_type: "ToolCall", entity_id: call, reasons: [kind, agent], decided_at: "2026-11-12T09:00:00Z", event_id: event,
    });
    const tafs = [{ id: "taf_1", name: "Refunds", kiffAgent: "refunds-1" }];
    const post = (body: string) => call("POST", "/v1/kiff/alerts", { body, headers: { "KIFF-Signature": sig(body) }, push, apns, slots, forward: forward.forward, tafs });
    expect((await post(notice("evt_f", "refund_failed"))).body).toEqual({ sent: 2 });
    expect(apns.sent[0]!.n).toMatchObject({ kind: "alert", payload: { aps: { alert: { title: "A refund",
      body: "A refund Refunds sent failed at the payment processor. Its room on the Card came back." }, sound: "default" }, open: "taf", taf_id: "taf_1" },
      collapseID: "refund-f-tc-1" });
    expect((await post(notice("evt_t", "refunded_twice"))).body).toEqual({ sent: 2 });
    expect(apns.sent[2]!.n.payload.aps.alert.body).toBe("A charge Refunds refunded was also refunded outside KIFF. Check it before anything more is refunded.");
    expect((await post(notice("evt_n", "refund_after_no", "refunds-1", "tc-2"))).body).toEqual({ sent: 2 });
    expect(apns.sent[4]!.n).toMatchObject({ payload: { aps: { alert: { title: "A refund",
      body: "A refund Refunds sent, which you said didn't happen, went through at the payment processor. Its room on the Card is taken again. Check the request wasn't refunded twice." } } },
      collapseID: "refund-n-tc-2" });
    // No run waits on it, so kiff/agents never hears of it.
    expect(forward.tries).toBe(0);
    // KIFF's resend of the same event tells nobody again.
    expect((await post(notice("evt_f", "refund_failed"))).body).toEqual({ duplicate: true });
    // An agent no taf runs: nobody to tell. An unknown kind, or no agent: refused.
    expect((await post(notice("evt_g", "refund_failed", "gone-1"))).body).toEqual({ ignored: "refund_notice: no taf runs gone-1" });
    expect((await post(notice("evt_x", "refund_maybe"))).status).toBe(400);
    expect((await post(notice("evt_y", "refund_failed", ""))).status).toBe(400);
    expect(apns.sent).toHaveLength(6);
  });

  it("tells only the member who asked when their request is answered, and nobody when it was withdrawn", async () => {
    const push = account();
    const apns = fakeAPNs();
    const answer = (event: string, request: Record<string, unknown>) => JSON.stringify({
      schema_version: "1", type: "kiff.pack_request", tenant_id: "t_acme", action: "tafs.pack_request", entity_id: "pr_1",
      entity_type: "pack_request", outcome: "pack_request_answered", reasons: ["rayo", String(request.status)], decided_at: "2026-10-15T09:00:00Z",
      event_id: event, request: { id: "pr_1", pack: "rayo", asked_by: "u_bo", ...request },
    });
    expect((await alert(answer("evt_ok", { status: "approved" }), push, { apns })).body).toEqual({ sent: 1 });
    expect(apns.sent.map((s) => s.token)).toEqual([TOKEN_B]);
    expect(apns.sent[0]!.n).toMatchObject({ kind: "alert", payload: { aps: { alert: { body: "An admin added Rayo." } }, open: "usage", request_id: "pr_1" } });
    // Quiet (kiff/tafs#210): no sound or banner.
    expect(apns.sent[0]!.n.payload.aps).toMatchObject({ "interruption-level": "passive" });
    expect(apns.sent[0]!.n.payload.aps).not.toHaveProperty("sound");
    expect((await alert(answer("evt_no", { status: "declined", note: "  Next\nmonth " }), push, { apns })).body).toEqual({ sent: 1 });
    expect(apns.sent[1]!.n).toMatchObject({ payload: { aps: { alert: { body: "An admin declined: Next month" } } } });
    expect((await alert(answer("evt_bare", { status: "declined" }), push, { apns })).body).toEqual({ sent: 1 });
    expect(apns.sent[2]!.n).toMatchObject({ payload: { aps: { alert: { body: "An admin declined your request." } } } });
    expect((await alert(answer("evt_gone", { status: "withdrawn" }), push, { apns })).body).toEqual({ ignored: "pack_request_answered: withdrawn" });
    expect(apns.sent).toHaveLength(3);
    // An answer that doesn't say who asked tells nobody.
    expect((await alert(answer("evt_who", { status: "approved", asked_by: "" }), push, { apns })).status).toBe(400);
  });
});

describe("KIFF's alert target without a phone (kiff/tafs#206)", () => {
  const signedIn = (who: string) => ({ Authorization: `Bearer ${who}` });

  it("keeps the secret for tafs cloud and kiff/agents, with no device, and says alerts are set up", async () => {
    const push = memoryPush();
    const accounts = new Map<string, { tenant: string; secret: string }>();
    const target = { id: "at_1", signing_secret: SECRET };
    expect((await call("GET", "/v1/alerts", { headers: signedIn("ana"), push, accounts })).body).toEqual({ alerts: false });
    expect((await call("POST", "/v1/alerts", { body: JSON.stringify({ alert_target: target }), headers: signedIn("viewer"), push, accounts })).status).toBe(403);
    expect(accounts.size).toBe(0);
    expect((await call("POST", "/v1/alerts", { body: JSON.stringify({ alert_target: { id: "at_1", signing_secret: "nope" } }), headers: signedIn("ana"), push, accounts })).status).toBe(400);
    expect((await call("POST", "/v1/alerts", { body: JSON.stringify({ alert_target: target }), headers: signedIn("ana"), push, accounts })).body).toEqual({ alerts: true });
    expect(push.secrets.get("t_acme")).toEqual([SECRET]);
    expect(push.devices.get("t_acme") ?? []).toEqual([]);
    expect(accounts.get("t_acme")).toEqual({ tenant: "t_acme", secret: SECRET });
    expect((await call("GET", "/v1/alerts", { headers: signedIn("viewer"), push, accounts })).body).toEqual({ alerts: true });
    expect((await call("GET", "/v1/alerts", { push, accounts })).status).toBe(401);
  });
});

describe("a phone signing up for alerts", () => {
  const signedIn = (who: string) => ({ Authorization: `Bearer ${who}` });
  const accounts = new Map<string, { tenant: string; secret: string }>();
  const register = (who: string, body: object, push: ReturnType<typeof memoryPush>) =>
    call("POST", "/v1/push", { body: JSON.stringify(body), headers: signedIn(who), push, accounts });

  it("keeps the phone and KIFF's secret; only someone who may answer held calls hands over the secret", async () => {
    const push = memoryPush();
    const target = { id: "at_1", signing_secret: SECRET };
    expect((await register("viewer", { device_token: TOKEN_B, environment: "production", alert_target: target }, push)).status).toBe(403);
    expect(push.secrets.get("t_acme")).toBeUndefined();
    expect(accounts.size).toBe(0);
    expect((await register("viewer", { device_token: TOKEN_B, environment: "production" }, push)).body).toEqual({ device: true, answers: false, alerts: false });
    expect((await register("ana", { device_token: TOKEN_A.toUpperCase(), environment: "sandbox", alert_target: target }, push)).body).toEqual({ device: true, answers: true, alerts: true });
    // Someone who may add tasks hears of members' requests; a viewer doesn't.
    expect(push.devices.get("t_acme")!.map((d) => d.addsTasks)).toEqual([false, true]);
    expect(push.secrets.get("t_acme")).toEqual([SECRET]);
    // kiff/agents checks the same alerts with the same secret, under the account's tenant.
    expect(accounts.get("t_acme")).toEqual({ tenant: "t_acme", secret: SECRET });
    expect(push.devices.get("t_acme")!.map((d) => [d.token, d.environment, d.subject, d.answers])).toEqual([
      [TOKEN_B, "production", "u_vic", false], [TOKEN_A, "sandbox", "u_ana", true],
    ]);
  });

  it("keeps the language the app asks in, for alerts sent with no request to read it from", async () => {
    const push = memoryPush();
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production" }), headers: { ...signedIn("ana"), "accept-language": "pl-PL, en;q=0.5" }, push, accounts });
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_B, environment: "production" }), headers: signedIn("viewer"), push, accounts });
    expect(push.devices.get("t_acme")!.map((d) => [d.token, d.lang])).toEqual([[TOKEN_A, "pl"], [TOKEN_B, "en"]]);
  });

  it("gives kiff/agents the secret kept from before, when a phone registers again without one", async () => {
    const push = memoryPush();
    push.secrets.set("t_acme", [SECRET]);
    const kept = new Map<string, { tenant: string; secret: string }>();
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_B, environment: "production" }), headers: signedIn("viewer"), push, accounts: kept });
    expect(kept.size).toBe(0); // only someone who may answer hands it on
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production" }), headers: signedIn("ana"), push, accounts: kept });
    expect(kept.get("t_acme")).toEqual({ tenant: "t_acme", secret: SECRET });
  });

  it("refuses a token, environment or target that isn't one", async () => {
    const push = memoryPush();
    for (const body of [
      { device_token: "xyz", environment: "production" },
      { device_token: TOKEN_A, environment: "dev" },
      { device_token: TOKEN_A, environment: "production", alert_target: { id: "at_1", signing_secret: "nope" } },
      { device_token: TOKEN_A, environment: "production", alert_target: { id: "../x", signing_secret: SECRET } },
    ]) {
      expect((await register("ana", body, push)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call("POST", "/v1/push", { body: "{}", push })).status).toBe(401);
  });

  it("lets a person remove their own phone, and a manager any phone", async () => {
    const push = account();
    const remove = (who: string, token: string) => call("DELETE", `/v1/push/${token}`, { headers: signedIn(who), push });
    expect((await remove("viewer", TOKEN_A)).body).toEqual({ removed: false });
    expect((await remove("viewer", TOKEN_C)).body).toEqual({ removed: true });
    expect((await remove("ana", TOKEN_A)).body).toEqual({ removed: true });
    expect((await remove("ana", TOKEN_B)).body).toEqual({ removed: true });
    expect(push.devices.get("t_acme")).toEqual([]);
  });
});

describe("the APNs provider token", () => {
  it("is an ES256 JWT naming the key and the team, that the key's public half verifies", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwt = providerToken(privateKey, "KEYID12345", "TEAMID1234", NOW);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ alg: "ES256", kid: "KEYID12345" });
    expect(JSON.parse(Buffer.from(c!, "base64url").toString())).toEqual({ iss: "TEAMID1234", iat: T });
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s!, "base64url"))).toBe(true);
  });
});

describe("Sound for alerts, off on a phone", () => {
  const signedIn = (who: string) => ({ Authorization: `Bearer ${who}` });
  const accounts = new Map<string, { tenant: string; secret: string }>();
  const register = (body: object, push: ReturnType<typeof memoryPush>) =>
    call("POST", "/v1/push", { body: JSON.stringify(body), headers: signedIn("ana"), push, accounts });
  const hold: Notification = {
    kind: "alert",
    payload: { aps: { alert: { title: "A taf needs you", body: "Refund waits for your answer. Nothing is sent until you approve." }, category: "hold", sound: "default", "interruption-level": "time-sensitive" }, open: "needs-you" },
  };
  const phone = (silent: boolean): Device => ({ token: TOKEN_A, environment: "production", subject: "ana", answers: true, silent, at: NOW.toISOString() });

  it("is kept with the phone, and turned on again by the next registration that says so", async () => {
    const push = memoryPush();
    await register({ device_token: TOKEN_A, environment: "production", sound: false }, push);
    expect(push.devices.get("t_acme")!.map((d) => d.silent)).toEqual([true]);
    await register({ device_token: TOKEN_A, environment: "production", sound: true }, push);
    expect(push.devices.get("t_acme")!.map((d) => d.silent)).toEqual([false]);
    // An app from before the setting says nothing: its alerts sound, as they did.
    await register({ device_token: TOKEN_A, environment: "production" }, push);
    expect(push.devices.get("t_acme")!.map((d) => d.silent)).toEqual([false]);
    expect((await register({ device_token: TOKEN_A, environment: "production", sound: "off" }, push)).status).toBe(400);
  });

  it("delivers each alert quietly: no sound, banner or Time Sensitive, the rest as sent", () => {
    const quiet = quietFor(phone(true), hold);
    expect(quiet.payload.aps).toEqual({ alert: hold.payload.aps && (hold.payload.aps as Record<string, unknown>).alert, category: "hold", "interruption-level": "passive" });
    expect(quiet.payload.open).toBe("needs-you");
    // A phone with sound on, and a background push, are untouched.
    expect(quietFor(phone(false), hold)).toBe(hold);
    const wake: Notification = { kind: "background", payload: { aps: { "content-available": 1 } } };
    expect(quietFor(phone(true), wake)).toBe(wake);
  });

  it("is applied to every push the sender sends", async () => {
    const sent: Notification[] = [];
    const sender = silencing({ async send(_d, n) { sent.push(n); return "sent"; } });
    await sender.send(phone(true), hold);
    await sender.send(phone(false), hold);
    expect(sent.map((n) => (n.payload.aps as Record<string, unknown>)["interruption-level"])).toEqual(["passive", "time-sensitive"]);
    expect(sent.map((n) => (n.payload.aps as Record<string, unknown>).sound)).toEqual([undefined, "default"]);
  });
});

describe("an Android phone's alerts", () => {
  const signedIn = (who: string) => ({ Authorization: `Bearer ${who}` });
  const FCM_TOKEN = "dXyZ1_abC:APA91bHqLz-9fWk0Qe3mNoPQrStUvWxYz0123456789AbCdEfGhIjKlMnOpQrStUvWxYz";
  const register = (who: string, body: object, push: ReturnType<typeof memoryPush>, extra: { androidPush?: boolean } = {}) =>
    call("POST", "/v1/push", { body: JSON.stringify(body), headers: signedIn(who), push, ...extra });

  it("is registered with its Firebase token as it was written, and an iPhone is registered as before", async () => {
    const push = memoryPush();
    const target = { id: "at_1", signing_secret: SECRET };
    expect((await register("ana", { device_token: FCM_TOKEN, platform: "android", environment: "production", sound: false, alert_target: target }, push)).body)
      .toEqual({ device: true, answers: true, alerts: true });
    expect((await register("viewer", { device_token: TOKEN_B, environment: "production" }, push)).status).toBe(200);
    expect(push.devices.get("t_acme")!.map((d) => [d.token, d.platform, d.environment, d.subject, d.silent])).toEqual([
      [FCM_TOKEN, "android", "production", "u_ana", true],
      [TOKEN_B, "ios", "production", "u_vic", false],
    ]);
    // The environment may be left out: an Android phone has only the one.
    expect((await register("ana", { device_token: FCM_TOKEN, platform: "android" }, push)).status).toBe(200);
  });

  it("is refused for a token, platform or environment that isn't one", async () => {
    const push = memoryPush();
    for (const body of [
      { device_token: "short", platform: "android", environment: "production" },
      { device_token: "has spaces in it that no token has", platform: "android", environment: "production" },
      { device_token: FCM_TOKEN, platform: "android", environment: "sandbox" },
      { device_token: FCM_TOKEN, platform: "windows", environment: "production" },
      { device_token: FCM_TOKEN, environment: "production" }, // an iPhone's token is hex
      { device_token: TOKEN_A, platform: "android", sound: "off" },
    ]) {
      expect((await register("ana", body, push)).status, JSON.stringify(body)).toBe(400);
    }
    expect(push.devices.get("t_acme") ?? []).toEqual([]);
  });

  it("is refused where Google push isn't set up, and an iPhone still is not", async () => {
    const push = memoryPush();
    const refused = await register("ana", { device_token: FCM_TOKEN, platform: "android" }, push, { androidPush: false });
    expect(refused.status).toBe(503);
    expect(push.devices.get("t_acme") ?? []).toEqual([]);
    expect((await register("ana", { device_token: TOKEN_A, environment: "production" }, push, { androidPush: false })).status).toBe(200);
    expect((await register("ana", { device_token: FCM_TOKEN, platform: "android" }, push, { androidPush: true })).status).toBe(200);
  });

  it("stops when its owner says so: the token comes percent-encoded and keeps its case", async () => {
    const push = memoryPush();
    await register("ana", { device_token: FCM_TOKEN, platform: "android" }, push);
    await register("ana", { device_token: TOKEN_A, environment: "production" }, push);
    const remove = (who: string, token: string) => call("DELETE", `/v1/push/${token}`, { headers: signedIn(who), push });
    expect((await remove("ana", encodeURIComponent(FCM_TOKEN.toLowerCase()))).body, "another case is another token").toEqual({ removed: false });
    expect((await remove("viewer", encodeURIComponent(FCM_TOKEN))).body, "not the viewer's").toEqual({ removed: false });
    expect((await remove("ana", encodeURIComponent(FCM_TOKEN))).body).toEqual({ removed: true });
    // An iPhone's hex is lower case whichever case it is written in.
    expect((await remove("ana", TOKEN_A.toUpperCase())).body).toEqual({ removed: true });
    expect(push.devices.get("t_acme")).toEqual([]);
  });

  it("is alerted through Google while an iPhone of the same account is alerted through Apple", async () => {
    const push = memoryPush();
    push.secrets.set("t_acme", [SECRET]);
    push.devices.set("t_acme", [
      { token: TOKEN_A, platform: "ios", environment: "production", subject: "u_ana", answers: true, at: "" },
      { token: FCM_TOKEN, platform: "android", environment: "production", subject: "u_ana", answers: true, at: "" },
      // A phone registered before Android had no platform: an iPhone.
      { token: TOKEN_B, environment: "sandbox", subject: "u_bo", answers: true, at: "" },
    ]);
    const ios = fakeAPNs();
    const android = fakeAPNs();
    const r = await alert(held(), push, { apns: routing({ ios, android }) });
    expect(r).toEqual({ status: 200, body: { sent: 3 } });
    expect(ios.sent.map((s) => s.token)).toEqual([TOKEN_A, TOKEN_B]);
    expect(android.sent.map((s) => s.token)).toEqual([FCM_TOKEN]);
    // Each service gets the same notification: Google's is made from it.
    expect(android.sent[0]!.n).toEqual(ios.sent[0]!.n);
  });

  it("is never alerted where there is no Google sender, so KIFF tries again", async () => {
    const push = memoryPush();
    push.secrets.set("t_acme", [SECRET]);
    push.devices.set("t_acme", [{ token: FCM_TOKEN, platform: "android", environment: "production", subject: "u_ana", answers: true, at: "" }]);
    const r = await alert(held(), push, { apns: routing({ ios: fakeAPNs() }) });
    expect(r.status).toBe(502);
  });

  it("is forgotten when Google says its token is gone", async () => {
    const push = memoryPush();
    push.secrets.set("t_acme", [SECRET]);
    push.devices.set("t_acme", [{ token: FCM_TOKEN, platform: "android", environment: "production", subject: "u_ana", answers: true, at: "" }]);
    const android = fakeAPNs(() => "gone");
    await alert(held(), push, { apns: routing({ ios: fakeAPNs(), android }) });
    expect(push.devices.get("t_acme")).toEqual([]);
  });

  it("validates a registration the way the handler does", () => {
    expect(registration({ device_token: FCM_TOKEN, platform: "android" })).toEqual({ token: FCM_TOKEN, platform: "android", environment: "production", silent: false });
    expect(registration({ device_token: TOKEN_A.toUpperCase(), environment: "sandbox" })).toEqual({ token: TOKEN_A, platform: "ios", environment: "sandbox", silent: false });
  });

  // A member who left, or whose role dropped, kept their device's alert rights from registration: checked against KIFF's
  // people now, their device goes, or takes what their role may do now.
  it("reconciles the account's devices with its people as KIFF lists them now", () => {
    const d = (token: string, subject: string, answers: boolean, addsTasks = false, manages = false): Device =>
      ({ token, environment: "production", subject, answers, addsTasks, manages, at: "" });
    const devices = [d("t_ana", "u_ana", true, true, true), d("t_bo", "u_bo", true), d("t_cy", "u_cy", true), d("t_dee", "u_dee", false), d("t_eve", "u_eve", true),
      // A recent row registered without a person: left as it is.
      { token: "t_old", environment: "production", answers: true, at: new Date().toISOString() } as unknown as Device];
    const { remove, update } = reconcileDevices(devices, [
      { subject: "u_ana", status: "active", capabilities: ["holds.answer", "billing.manage", "cards.manage"] },
      // Bo is now a viewer: no more held calls.
      { subject: "u_bo", status: "active", capabilities: ["read"] },
      // Cy was suspended; Eve isn't listed at all (removed).
      { subject: "u_cy", status: "suspended", capabilities: ["holds.answer"] },
      // Dee became an approver: their device was registered without held calls, and isn't widened.
      { subject: "u_dee", status: "active", capabilities: ["holds.answer"] },
    ]);
    expect(remove.sort()).toEqual(["t_cy", "t_eve"]);
    expect(update).toEqual([{ ...devices[1], answers: false, addsTasks: false, manages: false }]);
    // Ana's role lost Cards: her device keeps the rest.
    expect(reconcileDevices([devices[0]!], [{ subject: "u_ana", status: "active", capabilities: ["holds.answer", "billing.manage"] }]))
      .toEqual({ remove: [], update: [{ ...devices[0], manages: false }] });
    // Nothing changes for an account whose people are as its devices say.
    expect(reconcileDevices([devices[0]!], [{ subject: "u_ana", status: "active", capabilities: ["holds.answer", "billing.manage", "cards.manage"] }])).toEqual({ remove: [], update: [] });
  });

  it("drops a device row without a person once it's older than 30 days or undated, and never narrows a member listed without capabilities", () => {
    const now = new Date("2026-11-24T12:00:00Z");
    const unowned = (token: string, at: string) => ({ token, environment: "production", answers: true, at }) as unknown as Device;
    const rows = [unowned("t_old", "2026-10-20T12:00:00Z"), unowned("t_recent", "2026-11-10T12:00:00Z"), unowned("t_undated", "")];
    // Undated: only the oldest rows carry no date, so it goes too.
    expect(reconcileDevices(rows, [], now)).toEqual({ remove: ["t_old", "t_undated"], update: [] });
    expect(UNOWNED_DEVICE_DAYS).toBe(30);
    const ana: Device = { token: "t_ana", environment: "production", subject: "u_ana", answers: true, manages: true, at: "" };
    const bo: Device = { token: "t_bo", environment: "production", subject: "u_bo", answers: true, at: "" };
    // Without a list of capabilities Ana keeps what she has; Bo, no longer active, still goes.
    expect(reconcileDevices([ana, bo], [{ subject: "u_ana", status: "active" }, { subject: "u_bo", status: "removed" }], now)).toEqual({ remove: ["t_bo"], update: [] });
  });

  // "Sign out anyway" (contracts/flows/sign-out.json): the alerts couldn't be taken back, KIFF ended the session, and the
  // phone kept the account's alerts, since its person is still a member. A row now names its session, and KIFF's signed
  // session_ended removes exactly that session's rows: the account, the person and the session must all match.
  it("takes KIFF's session_ended exactly as KIFF sends it", async () => {
    const push = account();
    push.devices.set("t_acme", [{ token: TOKEN_A, environment: "production", subject: "u_ana", answers: true, at: "2026-10-15T09:00:00Z", session: "ses_1" }]);
    const body = JSON.stringify(REAL_SESSION_ENDED);
    const r = await call("POST", "/v1/kiff/alerts", { body, headers: { "KIFF-Signature": sig(body) }, push });
    expect(r.body).toEqual({ removed: 1 });
    expect(push.devices.get("t_acme") ?? []).toEqual([]);
  });

  it("removes only the rows of a session KIFF says ended, never another person's with the same session id", async () => {
    const push = account();
    const row = (token: string, subject: string, session?: string): Device =>
      ({ token, environment: "production", subject, answers: true, at: "2026-10-15T09:00:00Z", ...(session ? { session } : {}) });
    push.devices.set("t_acme", [row(TOKEN_A, "u_ana", "ses_1"), row(TOKEN_B, "u_ana", "ses_2"), row("t_bo", "u_bo", "ses_1"), row("t_old", "u_ana")]);
    const tokens = () => (push.devices.get("t_acme") ?? []).map((d) => d.token);
    // KIFF's own body (cloud api/internal/alert dispatcher.go buildPayload, kiff.session.ended), with the session swapped in.
    const ended = (session: unknown, tenant = "t_acme") => JSON.stringify({ ...REAL_SESSION_ENDED, tenant_id: tenant, session });
    const send = (body: string, signature = sig(body)) => call("POST", "/v1/kiff/alerts", { body, headers: { "KIFF-Signature": signature }, push });
    // Unsigned, or signed with another secret: refused, nothing removed.
    expect((await send(ended({ id: "ses_1", subject: "u_ana" }), "t=1,v1=00")).status).toBe(401);
    expect(tokens()).toEqual([TOKEN_A, TOKEN_B, "t_bo", "t_old"]);
    // Naming neither its id nor its person: refused.
    expect((await send(ended({ id: "ses_1" }))).status).toBe(400);
    expect((await send(ended({ subject: "u_ana" }))).status).toBe(400);
    // Ana's session 1 ended: her row from it goes; her other phone, Bo's row with the same session id, and her row that
    // names no session all stay.
    const r = await send(ended({ id: "ses_1", subject: "u_ana" }));
    expect(r.body).toEqual({ removed: 1 });
    expect(tokens()).toEqual([TOKEN_B, "t_bo", "t_old"]);
    // Sent again: nothing left to remove, and nothing else moves.
    expect((await send(ended({ id: "ses_1", subject: "u_ana" }))).body).toEqual({ removed: 0 });
    expect(tokens()).toEqual([TOKEN_B, "t_bo", "t_old"]);
  });

  // The session a row names is KIFF's own (`session_id` in /v1/me), kept as KIFF gives it: never one that isn't an id.
  it("keeps the session a phone registered from, as KIFF names it, and replaces it when the phone registers again", async () => {
    const push = account();
    const accounts = new Map();
    const rowOf = () => (push.devices.get("t_acme") ?? []).find((d) => d.token === TOKEN_A);
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production" }), headers: signedIn("phone"), push, accounts });
    expect(rowOf()?.session).toBe("ses_9");
    // A session id that isn't one KIFF would give: not kept, and the row names no session.
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production" }), headers: signedIn("odd"), push, accounts });
    expect(rowOf()).not.toHaveProperty("session");
    // A KIFF that names no session yet: the row names none, as before.
    await call("POST", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production" }), headers: signedIn("ana"), push, accounts });
    expect(rowOf()).not.toHaveProperty("session");
  });

  it("drops a person's row that names no session once it hasn't registered in 90 days, and keeps one with a session", () => {
    expect(SESSIONLESS_DEVICE_DAYS).toBe(90);
    const now = new Date("2026-12-07T12:00:00Z");
    const row = (token: string, at: string, session?: string): Device => ({ token, environment: "production", subject: "u_ana", answers: true, at, ...(session ? { session } : {}) });
    const rows = [row("t_stale", "2026-09-01T12:00:00Z"), row("t_recent", "2026-11-30T12:00:00Z"), row("t_session", "2026-09-01T12:00:00Z", "ses_1"), row("t_undated", "")];
    expect(reconcileDevices(rows, [{ subject: "u_ana", status: "active", capabilities: ["holds.answer"] }], now)).toEqual({ remove: ["t_stale"], update: [] });
  });

  // macOS 12's own app (kiff/tafs-macos): an APNs token as an iPhone's, kept as `macos` so it's sent on the Mac's topic.
  it("takes a Mac's registration as an iPhone's, kept as macos", async () => {
    expect(registration({ device_token: TOKEN_A.toUpperCase(), platform: "macos", environment: "production", sound: false }))
      .toEqual({ token: TOKEN_A, platform: "macos", environment: "production", silent: true });
    expect(() => registration({ device_token: FCM_TOKEN, platform: "macos", environment: "production" })).toThrow("in hex");
    expect(() => registration({ device_token: TOKEN_A, platform: "macos" })).toThrow("sandbox or production");
    expect(() => registration({ device_token: TOKEN_A, platform: "windows", environment: "production" })).toThrow("ios, macos or android");
    const push = memoryPush();
    const r = await call("POST", "/v1/push", { push, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ device_token: TOKEN_A, platform: "macos", environment: "sandbox" }) });
    expect(r.status).toBeLessThan(300);
    expect(push.devices.get("t_acme")?.[0]).toMatchObject({ token: TOKEN_A, platform: "macos", environment: "sandbox" });
  });

  it("sends a Mac's alert through Apple, never Google", async () => {
    const push = memoryPush();
    push.secrets.set("t_acme", [SECRET]);
    push.devices.set("t_acme", [{ token: TOKEN_A, platform: "macos", environment: "production", subject: "u_ana", answers: true, at: "" }]);
    const sent: string[] = [];
    const ios = fakeAPNs(() => { sent.push("apple"); return "sent"; });
    const android = fakeAPNs(() => { sent.push("google"); return "sent"; });
    await alert(held(), push, { apns: routing({ ios, android }) });
    expect(sent).toEqual(["apple"]);
  });
});


describe("phone alert choices and unregistering", () => {
  it("keeps kinds on a token refresh and never borrows another person's choices", async () => {
    const push = memoryPush();
    await call("POST", "/v1/push", { push, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ device_token: TOKEN_A, environment: "sandbox", kinds: { answered: false } }) });
    await call("POST", "/v1/push", { push, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ device_token: TOKEN_A, environment: "sandbox" }) });
    expect(push.devices.get("t_acme")?.[0]?.kinds?.answered).toBe(false);
    const read = await call("GET", "/v1/push", { push, headers: { authorization: "Bearer ana" }, query: `device_token=${TOKEN_A}` });
    expect(read.body.enabled).toBe(true);
    expect((read.body.kinds as Array<{ id: string; enabled: boolean }>).find((k) => k.id === "answered")?.enabled).toBe(false);
    const other = await call("GET", "/v1/push", { push, headers: { authorization: "Bearer viewer" }, query: `device_token=${TOKEN_A}` });
    expect(other.body.enabled).toBe(false);
  });
  it("removes only this person's phone and keeps the account's alert secret", async () => {
    const push = memoryPush(); push.secrets.set("t_acme", [SECRET]);
    await call("POST", "/v1/push", { push, headers: { authorization: "Bearer ana" }, body: JSON.stringify({ device_token: TOKEN_A, environment: "sandbox" }) });
    const body = JSON.stringify({ device_token: TOKEN_A, environment: "sandbox" });
    expect((await call("DELETE", "/v1/push", { push, headers: { authorization: "Bearer viewer" }, body })).body.removed).toBe(false);
    expect((await call("DELETE", "/v1/push", { push, headers: { authorization: "Bearer ana" }, body })).body.removed).toBe(true);
    expect(push.devices.get("t_acme")).toHaveLength(0); expect(push.secrets.get("t_acme")).toEqual([SECRET]);
    expect((await call("DELETE", "/v1/push", { push, headers: { authorization: "Bearer ana" }, body })).body.removed).toBe(false);
  });
});

// Your brief (design v2.1 §7): only the truly urgent alert at once. A held call that can wait for the next brief goes
// in it, for every account (the owner's choice, 17 Dec).
describe("a held call that can wait for the brief", () => {
  const at = new Date("2026-10-15T09:00:00Z"); // 11:00 in Paris (summer): the next brief is 18:00 Paris, 16:00 UTC.
  it("fails closed: waits only when the brief's times are known, it expires at or after the next brief, and KIFF says it may wait", () => {
    const later = { id: "h", expires_at: "2026-10-16T09:00:00Z", money_out: false, can_wait: true };
    expect(heldWaitsForBrief(later, "Europe/Paris", at)).toBe(true);
    expect(heldWaitsForBrief({ ...later, expires_at: "2026-10-15T16:00:00Z" }, "Europe/Paris", at)).toBe(true);
    // Expires before the next brief: urgent, at once.
    expect(heldWaitsForBrief({ ...later, expires_at: "2026-10-15T15:59:00Z" }, "Europe/Paris", at)).toBe(false);
    // A message to a customer moves no money but is time-sensitive (can_wait false): at once.
    expect(heldWaitsForBrief({ ...later, can_wait: false }, "Europe/Paris", at)).toBe(false);
    // Money going out: at once, even if can_wait were ever said with it.
    expect(heldWaitsForBrief({ ...later, money_out: true }, "Europe/Paris", at)).toBe(false);
    // KIFF doesn't say (today's alert, no fields), or says it oddly: at once.
    expect(heldWaitsForBrief({ id: "h", expires_at: "2026-10-16T09:00:00Z" }, "Europe/Paris", at)).toBe(false);
    expect(heldWaitsForBrief({ id: "h", expires_at: "2026-10-16T09:00:00Z", money_out: false }, "Europe/Paris", at)).toBe(false);
    expect(heldWaitsForBrief({ ...later, can_wait: "true" }, "Europe/Paris", at)).toBe(false);
    // Not known: at once, never missed on a guess.
    expect(heldWaitsForBrief(later, undefined, at)).toBe(false);
    expect(heldWaitsForBrief({ id: "h", can_wait: true }, "Europe/Paris", at)).toBe(false);
    expect(heldWaitsForBrief({ ...later, expires_at: "soon" }, "Europe/Paris", at)).toBe(false);
    expect(heldWaitsForBrief(null, "Europe/Paris", at)).toBe(false);
  });

  it("shows no alert for a held call already past its time: it can't be answered, and no phone shows it late", async () => {
    const push = account();
    const apns = fakeAPNs();
    // A minute past, and at its very end: nothing to the phones.
    for (const [n, expires] of [["evt_p1", "2026-10-15T08:59:00Z"], ["evt_p2", NOW.toISOString()]] as const) {
      const body = held({ event_id: n, hold: { id: `hold_${n}`, status: "pending", expires_at: expires } });
      expect((await alert(body, push, { apns })).body).toEqual({ ignored: "owner_required: past its time" });
    }
    expect(apns.sent).toEqual([]);
    // Still open: the alert, as always. Its answer, even past the time, still goes, so a phone that showed it drops it.
    expect((await alert(held(), push, { apns })).body).toEqual({ sent: 2 });
    const late = held({ outcome: "hold_answered", event_id: "evt_p3", hold: { id: "hold_1", status: "approved", expires_at: "2026-10-15T08:59:00Z" } });
    expect((await alert(late, push, { apns })).body).toEqual({ sent: 2 });
  });

  it("sends no alert for a held call that waits, answers KIFF 200, and still sends its answer's background push", async () => {
    const push = account();
    const sent: string[] = [];
    const keys = new Map<string, number>();
    const deps = {
      push, apns: { send: async (d: Device, n: Notification) => { sent.push(`${d.token}:${n.kind}`); return "sent" as const; } },
      claim: async (k: string, until: Date) => (keys.has(k) ? false : (keys.set(k, until.getTime()), true)),
      held: async (k: string) => keys.has(k), keep: async (k: string, until: Date) => { keys.set(k, until.getTime()); }, release: async (k: string) => { keys.delete(k); },
      now: NOW,
    };
    const body = held();
    const waits = await receiveAlert(sig(body), body, { ...deps, heldWaits: async () => true });
    expect(waits).toEqual({ waiting_for_brief: "hold_1" });
    expect(sent).toEqual([]);
    // Without the switch (or false), at once, as always.
    expect(await receiveAlert(sig(body), body, { ...deps, heldWaits: async () => false })).toEqual({ sent: 2 });
    // The brief's times can't be read (the check throws): at once, never held back on a failed read.
    const unread = held({ event_id: "evt_unread", hold: { id: "hold_unread", status: "pending" } });
    expect(await receiveAlert(sig(unread), unread, { ...deps, heldWaits: async () => { throw new Error("brief times unread"); } })).toEqual({ sent: 2 });
    // Its answer still reaches the phones, so one that showed it drops it.
    const answered = held({ outcome: "hold_answered", event_id: "evt_2" });
    sent.length = 0;
    await receiveAlert(sig(answered), answered, { ...deps, heldWaits: async () => true });
    expect(sent.every((x) => x.endsWith(":background"))).toBe(true);
    expect(sent.length).toBeGreaterThan(0);
  });

  it("is on for every account through KIFF's alert route, with no setting: only the brief's times decide", async () => {
    const was = process.env.TAFS_BRIEF_HELD_WAIT;
    delete process.env.TAFS_BRIEF_HELD_WAIT;
    try {
      const coach = memoryCoach(() => NOW);
      // Expires after the next brief, and KIFF says it may wait.
      const body = held({ hold: { id: "hold_1", status: "pending", expires_at: "2026-10-17T09:00:00Z", can_wait: true } });
      const apns = fakeAPNs();
      // The account's brief times never read: at once, as ever.
      expect((await call("POST", "/v1/kiff/alerts", { body, headers: { "KIFF-Signature": sig(body) }, push: account(), apns, coach })).body).not.toHaveProperty("waiting_for_brief");
      await coach.put(briefZoneKey("t_acme"), { zone: "Europe/Paris" }, new Date("2027-01-01"));
      const again = held({ event_id: "evt_9", hold: { id: "hold_9", status: "pending", expires_at: "2026-10-17T09:00:00Z", can_wait: true } });
      expect((await call("POST", "/v1/kiff/alerts", { body: again, headers: { "KIFF-Signature": sig(again) }, push: account(), apns, coach })).body).toEqual({ waiting_for_brief: "hold_9" });
    } finally {
      if (was !== undefined) process.env.TAFS_BRIEF_HELD_WAIT = was;
    }
  });
});


describe("a phone registered for background pushes only (alerts: false)", () => {
  const signedIn = (who: string) => ({ Authorization: `Bearer ${who}` });
  const register = (who: string, body: object, push: ReturnType<typeof memoryPush>) =>
    call("POST", "/v1/push", { body: JSON.stringify(body), headers: signedIn(who), push });

  it("is kept as the person's own phone, shows as alerts off, goes back with a plain sign-up, and is removed like any", async () => {
    const push = memoryPush();
    expect((await register("ana", { device_token: TOKEN_A, environment: "production", alerts: false }, push)).status).toBe(200);
    expect(push.devices.get("t_acme")!.map((d) => [d.token, d.subject, d.alerts])).toEqual([[TOKEN_A, "u_ana", false]]);
    const read = await call("GET", "/v1/push", { headers: { ...signedIn("ana"), "tafs-device-token": TOKEN_A }, push });
    expect(read.body).toMatchObject({ enabled: false, background_only: true });
    // The phone turns alerts on: a sign-up without the flag shows alerts again.
    await register("ana", { device_token: TOKEN_A, environment: "production" }, push);
    expect(push.devices.get("t_acme")![0]!.alerts).toBeUndefined();
    expect((await call("GET", "/v1/push", { headers: { ...signedIn("ana"), "tafs-device-token": TOKEN_A }, push })).body).toMatchObject({ enabled: true });
    expect((await call("GET", "/v1/push", { headers: { ...signedIn("ana"), "tafs-device-token": TOKEN_A }, push })).body.background_only).toBeUndefined();
    // Sign-out removes it, whatever its flag.
    await register("ana", { device_token: TOKEN_A, environment: "production", alerts: false }, push);
    expect((await call("DELETE", "/v1/push", { body: JSON.stringify({ device_token: TOKEN_A, environment: "production" }), headers: signedIn("ana"), push })).body).toEqual({ removed: true });
    expect(push.devices.get("t_acme")).toEqual([]);
  });

  it("refuses a flag that isn't a boolean, and KIFF's alert target beside it", async () => {
    const push = memoryPush();
    for (const body of [
      { device_token: TOKEN_A, environment: "production", alerts: "no" },
      { device_token: TOKEN_A, environment: "production", alerts: false, alert_target: { id: "at_1", signing_secret: SECRET } },
    ]) {
      expect((await register("ana", body, push)).status, JSON.stringify(body)).toBe(400);
    }
    expect(push.devices.get("t_acme")).toBeUndefined();
  });

  it("gets no held call's alert, while a phone with alerts does", async () => {
    const push = account();
    push.devices.set("t_acme", push.devices.get("t_acme")!.map((d) => d.token === TOKEN_A ? { ...d, alerts: false as const } : d));
    const apns = fakeAPNs();
    const r = await alert(held(), push, { apns });
    expect(r.status).toBe(200);
    expect(apns.sent.map((x) => x.token)).toEqual([TOKEN_B]);
  });

  it("gets every silent push, and no visible alert of any kind, through the one place every send goes", async () => {
    const apns = fakeAPNs();
    const device: Device = { token: TOKEN_A, environment: "production", subject: "u_ana", answers: true, alerts: false, at: "" };
    const silent = [tafChatNotification("taf_1"), watchAskNotification("wa_1"), watchInboxNotification(), changeNotification("taf", "taf_1"), changeNotification("halted")];
    for (const n of silent) expect(await sendNotification(apns, device, n)).toBe("sent");
    expect(apns.sent.map((x) => x.n)).toEqual(silent);
    // A visible alert, with a kind or without, never leaves.
    apns.sent.length = 0;
    const visible: Notification[] = [
      { kind: "alert", payload: { aps: { alert: { title: "A taf needs you", body: "…" } } } },
      { kind: "alert", preference: "urgent", payload: { aps: { alert: { title: "Stopped", body: "…" } } } },
    ];
    for (const n of visible) expect(await sendNotification(apns, device, n)).toBe("sent");
    expect(apns.sent).toEqual([]);
  });

  it("is told only ids and a change kind: a silent push carries no words", () => {
    for (const n of [tafChatNotification("taf_1"), watchAskNotification("wa_1"), watchInboxNotification(), ...(["taf", "halted", "resumed", "knock", "watch_ask"] as const).map((c) => changeNotification(c, "taf_1"))]) {
      expect(n.kind).toBe("background");
      const aps = n.payload.aps as Record<string, unknown>;
      expect(aps.alert).toBeUndefined();
      for (const k of ["body", "title", "name", "text", "words"]) expect(n.payload[k], k).toBeUndefined();
    }
  });

  // Invariant: no alert reaches a phone except through sendNotification, so its rule is the only one needed. The sends
  // to a push service sit in push.ts alone: sendNotification itself, the router's two (Apple's, Google's) it calls, and
  // tellChange's silent changes.
  it("has no send to a push service outside push.ts' four", () => {
    const root = new URL("../src/cloud/", import.meta.url);
    const files = (dir: URL): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(new URL(`${e.name}/`, dir)) : e.name.endsWith(".ts") ? [new URL(e.name, dir).pathname] : []);
    const sends = files(root).flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((line, i) =>
      /\b(apns|sender|senders\.(ios|android))\.send\(/.test(line) ? [`${f.slice(root.pathname.length)}:${i + 1}`] : []));
    expect(sends.map((s) => s.split(":")[0])).toEqual(["push.ts", "push.ts", "push.ts", "push.ts"]);
  });

  // An open computer has no push: whoever tells the phones moves its mark, or it says nothing of what they were told.
  it("is reached outside push.ts by nobody who doesn't move the open computers' mark first", () => {
    const root = new URL("../src/cloud/", import.meta.url);
    const files = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(new URL(`${e.name}/`, dir)) : e.name.endsWith(".ts") && e.name !== "push.ts" ? [new URL(e.name, dir)] : []);
    const tellers = files(root).flatMap((f) => readFileSync(f, "utf8").split(/^(?=(?:export )?(?:async )?function )/m).filter((body) => body.includes("sendNotification(")).map((body) => {
      const name = /function (\w+)/.exec(body)?.[1] ?? "?", mark = body.search(/phonesToTell\(|markChanged\(/);
      return { name, marks: mark >= 0 && mark < body.indexOf("sendNotification(") };
    }));
    expect(tellers.map((t) => t.name).sort()).toEqual(["noteManagers", "sweepBriefs", "tellAnswerers", "tellOwner", "tellPersonsPhones", "tellPhones"]);
    expect(tellers.filter((t) => !t.marks)).toEqual([]);
  });
});

describe("an alert on a right-to-left Apple device", () => {
  const apple = (lang: string, platform: Device["platform"] = "ios"): Device => ({ token: "ab", platform, environment: "production", subject: "u", answers: true, lang, at: "2026-12-06T00:00:00Z" });
  const alert = (title: string, body: string, subtitle?: string): Notification => ({
    kind: "alert", payload: { aps: { alert: { title, body, ...(subtitle === undefined ? {} : { subtitle }) }, sound: "default" }, open: "needs-you" },
  });
  const fields = (n: Notification) => (n.payload.aps as { alert: Record<string, string> }).alert;

  it("starts each line that has a right-to-left letter with U+200F in ar, he and ur, so iOS lays it out right to left", () => {
    for (const lang of ["ar", "he", "ur"]) {
      const out = inDirectionFor(apple(lang), alert("taf בהמתנה", "Invoice-bot: موافقة", "Refunds!"));
      // A line with no right-to-left letter (a taf's English name alone) is left as it is, so its "!" stays at the end.
      expect(fields(out), lang).toEqual({ title: "\u200ftaf בהמתנה", body: "\u200fInvoice-bot: موافقة", subtitle: "Refunds!" });
      // Nothing else in the push changes.
      expect((out.payload.aps as Record<string, unknown>).sound).toBe("default");
      expect(out.payload.open).toBe("needs-you");
    }
    // A Mac takes the same alert.
    expect(fields(inDirectionFor(apple("he", "macos"), alert("taf עובד", "x"))).title).toBe("\u200ftaf עובד");
    // An alert written as one string.
    const plain: Notification = { kind: "alert", payload: { aps: { alert: "taf بانتظارك" } } };
    expect((inDirectionFor(apple("ar"), plain).payload.aps as Record<string, unknown>).alert).toBe("\u200ftaf بانتظارك");
  });

  it("replaces the marks a line already opens with, never doubles them, keeps an isolate whole and leaves an empty line empty", () => {
    const out = inDirectionFor(apple("ar"), alert("\u200f\u200etaf بانتظارك", "\u2066Refunds\u2069 بانتظارك", ""));
    expect(fields(out)).toEqual({ title: "\u200ftaf بانتظارك", body: "\u200f\u2066Refunds\u2069 بانتظارك", subtitle: "" });
    expect(fields(inDirectionFor(apple("ar"), out))).toEqual(fields(out));
  });

  it("keeps a leading U+200E on a paragraph the rule doesn't mark, and drops a leading U+200F or U+061C there", () => {
    // Figures alone: the U+200E is what keeps "10:30 – 11:00" in that order on a right-to-left phone.
    const out = inDirectionFor(apple("ar"), alert("\u200e10:30 – 11:00", "\u200f\u200eRefunds!\n\u061cRefunds!", "\u200e\u200fموافقة"));
    expect(fields(out)).toEqual({ title: "\u200e10:30 – 11:00", body: "\u200eRefunds!\nRefunds!", subtitle: "\u200fموافقة" });
    expect(fields(inDirectionFor(apple("ar"), out))).toEqual(fields(out));
  });

  it("leaves a left-to-right language, an Android phone, a background push and a phone with no language as they are", () => {
    const n = alert("taf بانتظارك", "body");
    for (const d of [apple("en"), apple("fr"), apple("ar", "android"), { ...apple("ar"), lang: undefined }, apple("fa")]) expect(inDirectionFor(d, n)).toBe(n);
    const wake: Notification = { kind: "background", payload: { aps: { "content-available": 1 } } };
    expect(inDirectionFor(apple("ar"), wake)).toBe(wake);
  });

  it("is applied to every push the sender sends, after a quiet phone's sound is taken out", async () => {
    const sent: Notification[] = [];
    const sender = silencing({ async send(_d, n) { sent.push(n); return "sent"; } });
    await sender.send({ ...apple("ur"), silent: true }, alert("taf کام کر رہا ہے", "x"));
    await sender.send(apple("en"), alert("taf کام کر رہا ہے", "x"));
    expect(sent.map((n) => fields(n).title)).toEqual(["\u200ftaf کام کر رہا ہے", "taf کام کر رہا ہے"]);
    expect((sent[0]!.payload.aps as Record<string, unknown>).sound).toBeUndefined();
  });
});

describe("a change push names a taf only to the phones whose person may see it", () => {
  const phone = (subject: string): Device => ({ token: `t_${subject}`, environment: "production", subject, answers: true, at: "" });
  const devices = [phone("u_ana"), phone("u_bo"), phone("u_cy")];
  const store: PushStore = { get: async () => ({ devices, secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined };
  // Ana may see Rae; Bo's audience is kept without Rae; Cy's isn't kept.
  const audiences: Record<string, string[]> = { u_ana: ["rae"], u_bo: ["max"] };
  const audience: PushAudience = {
    agentOf: async (_t, taf) => (taf === "taf-rae" ? "rae" : undefined),
    audience: async (_t, subject) => audiences[subject],
    changed: async () => undefined,
  };
  const sent = () => {
    const out: Array<{ to: string; payload: Record<string, unknown> }> = [];
    return { out, apns: { send: async (d: Device, n: Notification) => { out.push({ to: d.subject, payload: n.payload as Record<string, unknown> }); return "sent" as const; } } };
  };
  let n = 0;
  const tenant = () => `t_push_${++n}`; // tellChange tells one change a few seconds apart at most, per account

  it("gives the taf to who may see it, nothing to who may not, and the change without its taf to one with no audience kept", async () => {
    const s = sent();
    await tellChange(tenant(), "taf", "taf-rae", { push: store, apns: s.apns, pushAudience: audience });
    expect(s.out.map((o) => [o.to, o.payload.taf_id])).toEqual([["u_ana", "taf-rae"], ["u_cy", undefined]]);
    expect(s.out.every((o) => o.payload.change === "taf")).toBe(true);
  });

  it("tells every phone, as before, a change of the account's own taf (none of KIFF's agents), or with no audience to read", async () => {
    const coach = sent();
    await tellChange(tenant(), "taf", "taf-coach", { push: store, apns: coach.apns, pushAudience: audience });
    expect(coach.out.map((o) => [o.to, o.payload.taf_id])).toEqual([["u_ana", "taf-coach"], ["u_bo", "taf-coach"], ["u_cy", "taf-coach"]]);
    const none = sent();
    await tellChange(tenant(), "halted", undefined, { push: store, apns: none.apns, pushAudience: audience });
    expect(none.out.map((o) => o.to)).toEqual(["u_ana", "u_bo", "u_cy"]);
  });

  it("gives a taf that can't be read to no phone: every one gets the change without its taf", async () => {
    const s = sent();
    await tellChange(tenant(), "taf", "taf-rae", { push: store, apns: s.apns, pushAudience: { ...audience, agentOf: async () => { throw new Error("store down"); } } });
    expect(s.out.map((o) => [o.to, o.payload.taf_id])).toEqual([["u_ana", undefined], ["u_bo", undefined], ["u_cy", undefined]]);
  });

  it("reads each phone's own person's audience: another person's never counts for it", async () => {
    const s = sent();
    const asked: string[] = [];
    await tellChange(tenant(), "knock", "taf-rae", { push: store, apns: s.apns, pushAudience: { ...audience, audience: async (t, subject) => { asked.push(subject); return audience.audience(t, subject); } } });
    expect(asked.sort()).toEqual(["u_ana", "u_bo", "u_cy"]);
    expect(s.out.find((o) => o.to === "u_bo")).toBeUndefined();
  });
});

describe("a person's push audience is kept only from their own session", () => {
  const access = new Map([["rae", { use: true, oversee: false, manage: false }], ["max", { use: false, oversee: false, manage: false }]]);
  const person = { tenantID: "t_a", subject: "u_ana", apiKey: false, agentID: "" } as never;
  it("keeps the agents a person may see, under their own subject", async () => {
    const kept = new Map<string, unknown>();
    const coach = { get: async (k: string) => kept.get(k), put: async (k: string, v: unknown) => { kept.set(k, v); } } as never;
    await keepPushAudience(person, access, { coach } as never);
    expect((kept.get("push-audience#t_a#u_ana") as { agents: string[] }).agents).toEqual(["rae"]);
  });
  it("never from an agent's key, whose answer is the agent's", async () => {
    for (const me of [{ tenantID: "t_a", subject: "k_1", apiKey: true, agentID: "rae" }, { tenantID: "t_a", subject: "k_2", apiKey: false, agentID: "rae" }, { tenantID: "t_a", subject: "k_3", apiKey: true, agentID: "" }]) {
      const kept = new Map<string, unknown>();
      const coach = { get: async (k: string) => kept.get(k), put: async (k: string, v: unknown) => { kept.set(k, v); } } as never;
      await keepPushAudience(me as never, access, { coach } as never);
      expect([me.subject, kept.size]).toEqual([me.subject, 0]);
    }
  });
});
