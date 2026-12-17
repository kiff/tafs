import { describe, expect, it, vi } from "vitest";
import { AgentsError } from "../src/cloud/agents.js";
import { handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { jobKey, jobKiffKey } from "../src/cloud/data-export.js";
import { contract } from "./contract.js";
import { fakeAgents, memoryCoach, memoryAccounts, memoryArchived, memoryClaims, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

const NOW = new Date("2026-10-16T12:00:00Z");
const PEOPLE = {
  ana: { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] },
  bo: { tenant_id: "t_acme", subject: "u_bo", api_key: false, capabilities: ["read", "cards.manage"] },
  key: { tenant_id: "t_acme", subject: "u_ana", api_key: true, agent_id: "rae", capabilities: ["read"] },
  cara: { tenant_id: "t_acme", subject: "u_cara", api_key: false, capabilities: ["read", "cards.manage", "account.export"] },
  // cara on her phone: KIFF's device_session, whose session KIFF gives the whole account's export only with the device's
  // signature (its PhoneSignedRules).
  caraPhone: { tenant_id: "t_acme", subject: "u_cara", api_key: false, capabilities: ["read", "cards.manage", "account.export"], device_session: true, approval_mode: "key", device_id: "dev_cara" },
  // ana on her phone: a device session without account.export.
  anaPhone: { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"], device_session: true, approval_mode: "key", device_id: "dev_ana" },
};
const ANA = { requester: { kind: "member" as const, id: "u_ana" } };
const BO = { requester: { kind: "member" as const, id: "u_bo" } };
const RAE = "taf-aaaa0000000000000000";
const COACH = "taf-cccc0000000000000000";

function kiff() {
  return (async (url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    const me = PEOPLE[token as keyof typeof PEOPLE];
    if (me && String(url).endsWith("/v1/me/access")) return new Response(JSON.stringify({ agents: {} }), { status: 200 });
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
}

function world() {
  const agents = fakeAgents(() => NOW);
  const tafs = memoryTafs();
  for (const [id, name, job] of [[RAE, "Rae", "refunds"], [COACH, "Setup", "setup"]] as const) {
    const taf: Taf = { id, name, job, kiffAgent: name.toLowerCase(), nameClaim: "c", created: "2026-10-15T09:00:00Z" };
    tafs.held.set(`t_acme#${id}`, taf);
    void agents.api.putAgent("t_acme", id, {} as never);
  }
  void agents.api.createSchedule("t_acme", { id: RAE, agent: RAE, cron: "*/30 * * * *", input: "Work the refund queue.", enabled: true });
  return { agents, tafs };
}
type World = ReturnType<typeof world>;

async function exportAs(w: World, token: string) {
  const event: HTTPEvent = { rawPath: "/v1/me/chats/export", requestContext: { http: { method: "GET" } }, headers: { Authorization: `Bearer ${token}` } };
  const r = await handle(event, {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: kiff(),
    now: () => NOW,
  });
  return { status: r.statusCode, body: JSON.parse(r.body) };
}

describe("a person exports their own chats", () => {
  it("has their own chats, Coach's too, and their own notes, never another person's or the taf's job runs", async () => {
    const w = world();
    const mine = await w.agents.api.startRun("t_acme", RAE, "Why was order 7 held?", ANA);
    w.agents.say(mine, "It was over the Card's $50.");
    const coach = await w.agents.api.startRun("t_acme", COACH, "Set up refunds", ANA);
    w.agents.say(coach, "Your taf is set up.");
    const bos = await w.agents.api.startRun("t_acme", RAE, "Bo's private question", BO);
    w.agents.say(bos, "Bo's private answer.");
    const job = await w.agents.api.trigger("t_acme", RAE);
    w.agents.say(job, "Refunded 3 orders.");
    w.agents.notes.set(`t_acme|${RAE}`, [
      { agent: RAE, scope: "member:u_ana", name: "tone", text: "Ana likes short answers.", updated: "2026-10-16T10:00:00Z" },
      { agent: RAE, scope: "member:u_bo", name: "bo", text: "Bo's note.", updated: "2026-10-16T10:00:00Z" },
      { agent: RAE, name: "policy", text: "A shared note.", updated: "2026-10-16T10:00:00Z" },
    ]);

    const r = await exportAs(w, "ana");
    expect(r.status).toBe(200);
    const byName = Object.fromEntries(r.body.tafs.map((t: { name: string }) => [t.name, t]));
    expect(Object.keys(byName).sort()).toEqual(["Coach", "Rae"]);
    const rae = byName.Rae;
    expect(rae.chats).toHaveLength(1);
    expect(rae.chats[0].messages.map((m: { from: string; text: string }) => [m.from, m.text])).toEqual([
      ["owner", "Why was order 7 held?"], ["taf", "It was over the Card's $50."],
    ]);
    expect(rae.notes).toEqual([{ name: "tone", text: "Ana likes short answers.", updated: "2026-10-16T10:00:00.000Z" }]);
    expect(byName.Coach.chats[0].messages.at(-1).text).toBe("Your taf is set up.");
    const all = JSON.stringify(r.body);
    for (const never of ["Bo's private", "Bo's note", "A shared note", "Refunded 3 orders"]) expect(all).not.toContain(never);
    expect(r.body.readable).toContain("# Rae");
    expect(r.body.readable).toContain("You:\nWhy was order 7 held?");
    expect(r.body.readable).toContain("Ana likes short answers.");
  });

  it("says so when there's nothing to export", async () => {
    const r = await exportAs(world(), "bo");
    expect(r.status).toBe(200);
    expect(r.body.tafs).toEqual([]);
    expect(r.body.readable).toContain("You have no chats or notes in tafs.");
  });

  it("has every chat, past 100, and newer job runs never hide an older chat", async () => {
    const w = world();
    const at = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
    for (let i = 0; i < 101; i++) {
      w.agents.sessions.push({ id: `chat-${i}`, tenant: "t_acme", agent: RAE, kind: "chat", owner: "member:u_ana", started: at(10_000 + i), updated: at(10_000 + i) });
    }
    for (let i = 0; i < 150; i++) {
      w.agents.sessions.push({ id: `run-${i}`, tenant: "t_acme", agent: RAE, kind: "run", started: at(i), updated: at(i) });
    }
    const r = await exportAs(w, "ana");
    expect(r.status).toBe(200);
    expect(r.body.tafs.find((t: { name: string }) => t.name === "Rae").chats).toHaveLength(101);
  });

  it("fails instead of leaving a chat out when one can't be read", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Why was order 7 held?", ANA);
    w.agents.say(chat, "It was over the Card's $50.");
    w.agents.api.session = async () => { throw new AgentsError(500, "busy"); };
    const r = await exportAs(w, "ana");
    expect(r.status).toBeGreaterThanOrEqual(500);
  });

  it("needs a signed-in person", async () => {
    expect((await exportAs(world(), "nobody")).status).toBe(401);
  });
});

describe("Download my data: the routes", () => {
  async function call(w: World, token: string, method: "GET" | "POST", extra: { dataExport?: boolean; body?: string; lang?: string; fetch?: typeof fetch } = {}) {
    const invoked: unknown[] = [];
    const exportDownload = async (tenant: string, subject: string, id: string) => ({ url: `https://s3.example/${tenant}/${subject}/${id}`, url_expires: new Date(NOW.getTime() + 60_000).toISOString() });
    const createExport = async () => ({ export: { id: "exp_1" }, upload: { url: "https://s3.example/put" } });
    const event: HTTPEvent = { rawPath: "/v1/me/data-export", requestContext: { http: { method } }, headers: { Authorization: `Bearer ${token}`, ...(extra.lang ? { "Accept-Language": extra.lang } : {}) }, ...(extra.body ? { body: extra.body } : {}) };
    const r = await handle(event, {
      agents: { ...w.agents.api, createExport, exportDownload } as never, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
      names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(),
      push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
      apns: { send: async () => "sent" as const }, forward: async () => undefined, fetch: extra.fetch ?? kiff(), now: () => NOW,
      coach: store, ...(extra.dataExport === false ? {} : { dataExport: { invoke: async (p) => { invoked.push(p); } } }),
    });
    return { status: r.statusCode, body: JSON.parse(r.body), invoked };
  }
  let store = memoryCoach(() => NOW);

  it("is 404 data_export_off until it's turned on", async () => {
    store = memoryCoach(() => NOW);
    const r = await call(world(), "ana", "POST", { dataExport: false });
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body)).toContain("data_export_off");
  });

  it("keeps the job for the session's own person, whatever the request carries, and answers only them", async () => {
    store = memoryCoach(() => NOW);
    const w = world();
    const tapped = await call(w, "ana", "POST", { body: JSON.stringify({ subject: "u_bo", tenant: "t_other", data_export_job: { tenant: "t_acme", id: "x" } }) });
    expect(tapped.status).toBe(200);
    expect(tapped.body).toMatchObject({ status: "preparing" });
    expect(tapped.invoked).toHaveLength(1);
    const kept = await store.get("t_acme#data-export#u_ana") as { subject: string; tenant: string };
    expect(kept).toMatchObject({ subject: "u_ana", tenant: "t_acme" });
    expect(await store.get("t_acme#data-export#u_bo")).toBeUndefined();
    expect((await call(w, "bo", "GET")).body).toEqual({ status: "none" });
    expect((await call(w, "ana", "GET")).body).toMatchObject({ status: "preparing" });
  });

  it("records the language of the tap for README.txt, from the app's Accept-Language, and English with none", async () => {
    store = memoryCoach(() => NOW);
    expect((await call(world(), "ana", "POST", { lang: "ja-JP,ja;q=0.9" })).status).toBe(200);
    expect(await store.get("t_acme#data-export#u_ana")).toMatchObject({ lang: "ja" });
    store = memoryCoach(() => NOW);
    expect((await call(world(), "ana", "POST")).status).toBe(200);
    expect(await store.get("t_acme#data-export#u_ana")).toMatchObject({ lang: "en" });
  });

  // contracts/data-export.json: every answer an app's row draws from, as the routes give them. The apps' tests read it, so
  // a changed status or field fails there, not first on a phone.
  it("answers the apps' row as contracts/data-export.json has it: off, none, preparing, ready and failed", async () => {
    const w = world();
    store = memoryCoach(() => NOW);
    const off = await call(w, "ana", "GET", { dataExport: false });
    const none = await call(w, "ana", "GET");
    const preparing = await call(w, "ana", "POST", { body: JSON.stringify({}) });
    const kept = await store.get(jobKey("t_acme", "u_ana")) as { version: number };
    await store.put(jobKey("t_acme", "u_ana"), { ...kept, status: "ready", export: "exp_1", size: 48_213_504, version: kept.version + 1 }, new Date(NOW.getTime() + 24 * 3600_000));
    const ready = await call(w, "ana", "GET");
    await store.put(jobKey("t_acme", "u_ana"), { ...kept, status: "failed", failed: "read", version: kept.version + 2 }, new Date(NOW.getTime() + 24 * 3600_000));
    const failed = await call(w, "ana", "GET");
    expect([off.status, none.status, preparing.status, ready.status, failed.status]).toEqual([404, 200, 200, 200, 200]);
    expect(ready.body).toMatchObject({ status: "ready", size: 48_213_504, url: expect.stringMatching(/^https:\/\//), expires: expect.any(String) });
    contract("data-export", "Download my data, as the routes answer an app's row. `off`: 404 `data_export_off`, where tafs cloud offers none (the app keeps Export my chats). `none`: GET before any tap, or once the download's 24 hours are over. `preparing`: POST /v1/me/data-export (the tap: `{planque_signatures: {mine, account?}, kiff_signature?}`, each planque one a `Planque-Device-Signature` by the device key over planque's own GET of `…/export/mine` and, for `account.export` only, `…/export`; `kiff_signature`, for `account.export` only, a `KIFF-Device-Signature` by the device key over KIFF's `GET /v1/me/export`, which tafs cloud passes to KIFF on that read alone), and GET while the job runs. `ready`: `size` in bytes, `url` a minute's link only this session gets, read again before each Save or Share, and `expires` that link's end. `failed`: the job couldn't make the zip; a new tap starts again. Any other status reads as `none`.",
      { off: { status: off.status, body: off.body }, none: { status: none.status, body: none.body }, preparing: { status: preparing.status, body: preparing.body },
        ready: { status: ready.status, body: ready.body }, failed: { status: failed.status, body: failed.body } });
  });

  it("reads KIFF's part at the tap with the person's own session, the account's only for account.export, and keeps no session", async () => {
    const seen: Array<{ path: string; auth: string; redirect?: string }> = [];
    const watched = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path.startsWith("/v1/me/export")) seen.push({ path, auth: String((init?.headers as Record<string, string>).authorization), redirect: init?.redirect });
      if (path === "/v1/me/export/mine") return new Response('{"schema_version":"kiff.export.mine.v1","answers":[]}', { status: 200 });
      if (path === "/v1/me/export") return new Response('{"schema_version":"kiff.export.v1"}', { status: 200 });
      return kiff()(url, init);
    }) as typeof fetch;
    for (const [who, subject, paths] of [["ana", "u_ana", ["/v1/me/export/mine"]], ["cara", "u_cara", ["/v1/me/export/mine", "/v1/me/export"]]] as const) {
      store = memoryCoach(() => NOW);
      seen.length = 0;
      const tapped = await call(world(), who, "POST", { fetch: watched });
      expect(tapped.status).toBe(200);
      expect(seen.map((s) => s.path)).toEqual(paths);
      expect(seen.every((s) => s.auth === `Bearer ${who}` && s.redirect === "manual")).toBe(true);
      const job = await store.get(jobKey("t_acme", subject)) as { id: string; kiff?: boolean };
      expect(job.kiff).toBe(true);
      const kept = await store.get(jobKiffKey("t_acme", job.id)) as Record<string, unknown>;
      expect(kept).toMatchObject({ subject, leftOut: [] });
      expect(Object.keys(kept).sort()).toEqual(paths.length === 2 ? ["account", "leftOut", "mine", "subject"] : ["leftOut", "mine", "subject"]);
      // Neither record holds the session.
      expect(JSON.stringify([job, kept])).not.toContain(`Bearer`);
      expect(JSON.stringify(job)).not.toContain(`"${who}"`);
    }
  });

  it("asks KIFF only for the person's own part from an app's session, and keeps why the account's isn't there", async () => {
    const seen: string[] = [];
    const watched = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path.startsWith("/v1/me/export")) seen.push(path);
      if (path === "/v1/me/export/mine") return new Response('{"schema_version":"kiff.export.mine.v1","answers":[]}', { status: 200 });
      if (path === "/v1/me/export") return new Response('{"error":"phone_session_forbidden"}', { status: 403 });
      return kiff()(url, init);
    }) as typeof fetch;
    store = memoryCoach(() => NOW);
    expect((await call(world(), "caraPhone", "POST", { fetch: watched })).status).toBe(200);
    expect(seen).toEqual(["/v1/me/export/mine"]);
    const job = await store.get(jobKey("t_acme", "u_cara")) as { id: string };
    expect(await store.get(jobKiffKey("t_acme", job.id))).toMatchObject({ subject: "u_cara", leftOut: ["kiff_account_in_kiff"] });
  });

  it("asks KIFF for the whole account's from an app's session only with the device's signature, passed on as it came", async () => {
    const signature = "t=2026-12-14T08:00:00Z,v1=c2lnbmVk";
    const seen: Array<{ path: string; sig?: string; redirect?: string }> = [];
    let accountAnswer = 200;
    const watched = (async (url: string, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path.startsWith("/v1/me/export")) seen.push({ path, sig: (init?.headers as Record<string, string>)["kiff-device-signature"], redirect: init?.redirect });
      if (path === "/v1/me/export/mine") return new Response('{"schema_version":"kiff.export.mine.v1","answers":[]}', { status: 200 });
      if (path === "/v1/me/export") return accountAnswer === 200 ? new Response('{"schema_version":"kiff.export.v1"}', { status: 200 })
        : new Response('{"error":"signature_required"}', { status: accountAnswer });
      return kiff()(url, init);
    }) as typeof fetch;

    // Signed: KIFF is asked for the account's at exactly the path signed, with the device's signature; the person's own
    // part goes unsigned, as before.
    store = memoryCoach(() => NOW);
    expect((await call(world(), "caraPhone", "POST", { fetch: watched, body: JSON.stringify({ kiff_signature: signature }) })).status).toBe(200);
    // Never followed: a redirect would take the session and the one-use signature along.
    expect(seen).toEqual([{ path: "/v1/me/export/mine", sig: undefined, redirect: "manual" }, { path: "/v1/me/export", sig: signature, redirect: "manual" }]);
    let job = await store.get(jobKey("t_acme", "u_cara")) as { id: string };
    let kept = await store.get(jobKiffKey("t_acme", job.id)) as Record<string, unknown>;
    expect(kept).toMatchObject({ subject: "u_cara", leftOut: [] });
    expect(Object.keys(kept).sort()).toEqual(["account", "leftOut", "mine", "subject"]);
    // The signature is used for the read and kept nowhere.
    expect(JSON.stringify([job, kept])).not.toContain("c2lnbmVk");

    // KIFF refuses it: the account's is left out with KIFF's code, never claimed as read.
    store = memoryCoach(() => NOW);
    seen.length = 0;
    accountAnswer = 403;
    const logged = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      expect((await call(world(), "caraPhone", "POST", { fetch: watched, body: JSON.stringify({ kiff_signature: signature }) })).status).toBe(200);
      // The log line says why the part is missing (KIFF's status), never with the signature.
      const lines = logged.mock.calls.map((c) => String(c[0]));
      expect(lines.some((l) => l.includes('"data_export_kiff"') && l.includes("403"))).toBe(true);
      expect(lines.some((l) => l.includes("c2lnbmVk"))).toBe(false);
    } finally { logged.mockRestore(); }
    job = await store.get(jobKey("t_acme", "u_cara")) as { id: string };
    kept = await store.get(jobKiffKey("t_acme", job.id)) as Record<string, unknown>;
    expect(kept).toMatchObject({ leftOut: ["kiff_account_unread"] });
    expect(kept.account).toBeUndefined();

    // A web session's tap never sends it on: KIFF branches on the header being there, so only a device's read carries it.
    store = memoryCoach(() => NOW);
    seen.length = 0;
    accountAnswer = 200;
    expect((await call(world(), "cara", "POST", { fetch: watched, body: JSON.stringify({ kiff_signature: signature }) })).status).toBe(200);
    expect(seen).toEqual([{ path: "/v1/me/export/mine", sig: undefined, redirect: "manual" }, { path: "/v1/me/export", sig: undefined, redirect: "manual" }]);

    // A device session without account.export never asks for the whole account's, signed or not: only its own part, unsigned.
    store = memoryCoach(() => NOW);
    seen.length = 0;
    expect((await call(world(), "anaPhone", "POST", { fetch: watched, body: JSON.stringify({ kiff_signature: signature }) })).status).toBe(200);
    expect(seen).toEqual([{ path: "/v1/me/export/mine", sig: undefined, redirect: "manual" }]);

    // A malformed one is dropped: the account's isn't asked for, as with none.
    store = memoryCoach(() => NOW);
    seen.length = 0;
    expect((await call(world(), "caraPhone", "POST", { fetch: watched, body: JSON.stringify({ kiff_signature: "not a signature\n" }) })).status).toBe(200);
    expect(seen.map((s) => s.path)).toEqual(["/v1/me/export/mine"]);
    job = await store.get(jobKey("t_acme", "u_cara")) as { id: string };
    expect(await store.get(jobKiffKey("t_acme", job.id))).toMatchObject({ leftOut: ["kiff_account_in_kiff"] });
  });

  it("doesn't read KIFF again for a tap while a download is being made", async () => {
    store = memoryCoach(() => NOW);
    let reads = 0;
    const counted = (async (url: string, init?: RequestInit) => {
      if (new URL(String(url)).pathname === "/v1/me/export/mine") reads++;
      return kiff()(url, init);
    }) as typeof fetch;
    const w = world();
    expect((await call(w, "ana", "POST", { fetch: counted })).body).toMatchObject({ status: "preparing" });
    expect((await call(w, "ana", "POST", { fetch: counted })).body).toMatchObject({ status: "preparing" });
    expect(reads).toBe(1);
  });

  it("never answers an agent key, even one naming the person: only a person's own session", async () => {
    store = memoryCoach(() => NOW);
    const w = world();
    for (const method of ["POST", "GET"] as const) {
      const r = await call(w, "key", method);
      expect(r.status, method).toBe(403);
      expect(r.invoked).toEqual([]);
    }
    expect(await store.get("t_acme#data-export#u_ana")).toBeUndefined();
  });
});
