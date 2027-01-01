import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { Agents, AgentsError } from "../src/cloud/agents.js";

const URL_ = "https://abc123.lambda-url.eu-west-1.on.aws";
const NOW = new Date("2026-10-16T12:00:00Z");
const CREDS = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", sessionToken: "session-token" };

interface Sent {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

/** A kiff/agents that records what it is sent and answers with `answer`. */
function server(answer: (s: Sent) => Response = () => new Response("{}", { status: 200 })) {
  const sent: Sent[] = [];
  const doFetch = (async (input: URL | string, init?: RequestInit) => {
    const s: Sent = {
      url: new URL(String(input)),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: init?.body === undefined ? undefined : String(init.body),
    };
    sent.push(s);
    return answer(s);
  }) as typeof fetch;
  const agents = new Agents({ url: URL_, region: "eu-west-1", credentials: async () => CREDS, fetch: doFetch, now: () => NOW });
  return { agents, sent };
}

// tafs#1652: a setup's unclaimed draft with a Card is listed as being set up; a claimed one is a taf already made.
describe("the setup's unclaimed drafts", () => {
  it("asks kiff/agents for the unclaimed ones only, and drops any the answer marks claimed", async () => {
    const drafts = [{ draft_id: "d1", agent_id: "a-one", name: "One" }, { draft_id: "d2", agent_id: "a-two", name: "Two", claimed: true }];
    const { agents, sent } = server(() => new Response(JSON.stringify({ drafts }), { status: 200 }));
    expect(await agents.unclaimedDrafts("t_acme")).toEqual([{ draft_id: "d1", agent_id: "a-one", name: "One" }]);
    expect(sent[0]!.method).toBe("GET");
    expect(sent[0]!.url.pathname).toMatch(/\/drafts$/);
    expect(sent[0]!.url.searchParams.get("claimed")).toBe("false");
  });

  it("answers none from a kiff/agents without the route", async () => {
    const { agents } = server(() => new Response(JSON.stringify({ error: "not found" }), { status: 404 }));
    expect(await agents.unclaimedDrafts("t_acme")).toEqual([]);
  });
});

describe("a draft's claim", () => {
  it("asks for its apps to be connected only where it's told to, and hands on what each came to", async () => {
    const answered = { agent_id: "a-one", connect: "answered", connections: [{ grant: "g1", app: "Gmail", status: "failed" }] };
    const { agents, sent } = server(() => new Response(JSON.stringify(answered), { status: 200 }));
    await agents.claimTafDraft("t_acme", "d1", "kiff/taf-x");
    expect(await agents.claimTafDraft("t_acme", "d1", "kiff/taf-x", true)).toEqual(answered);
    expect(sent.map((s) => [s.method, s.url.pathname.replace(/^.*\/drafts/, "/drafts"), JSON.parse(s.body!)])).toEqual([
      ["POST", "/drafts/d1/claim", { key_ref: "kiff/taf-x" }],
      ["POST", "/drafts/d1/claim", { key_ref: "kiff/taf-x", connect: true }],
    ]);
  });
});

const hex = (d: string) => createHash("sha256").update(d).digest("hex");
const hmac = (k: string | Buffer, d: string) => createHmac("sha256", k).update(d).digest();
/** RFC 3986 escaping, as SigV4 wants it. */
const esc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The signature AWS computes for a request, by hand from the SigV4 spec,
 * independently of the signer: if they agree, Lambda's IAM check does too.
 */
function expectedSignature(s: Sent): string {
  const auth = s.headers.authorization ?? "";
  const signedHeaders = /SignedHeaders=([^,]+)/.exec(auth)?.[1] ?? "";
  const date = s.headers["x-amz-date"] ?? "";
  const day = date.slice(0, 8);
  const host = s.url.host;
  const headerValue = (h: string) => (h === "host" ? host : (s.headers[h] ?? "")).trim();
  // Each segment escaped once more than on the wire: twice in all.
  const path = s.url.pathname.split("/").map((seg) => esc(seg)).join("/");
  const query = [...s.url.searchParams.entries()].map(([k, v]) => `${esc(k)}=${esc(v)}`).sort().join("&");
  const canonical = [
    s.method, path, query,
    ...signedHeaders.split(";").map((h) => `${h}:${headerValue(h)}`), "",
    signedHeaders, hex(s.body ?? ""),
  ].join("\n");
  const scope = `${day}/eu-west-1/lambda/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, hex(canonical)].join("\n");
  let key: Buffer = hmac(`AWS4${CREDS.secretAccessKey}`, day);
  for (const part of ["eu-west-1", "lambda", "aws4_request"]) key = hmac(key, part);
  return hmac(key, toSign).toString("hex");
}

describe("kiff/agents client", () => {

  it("signs each request with tafs cloud's role, the tenant header included", async () => {
    const { agents, sent } = server();
    await agents.startRun("t_acme", "taf1", "What's waiting?", { session: "s1" });
    const s = sent[0]!;
    const auth = s.headers.authorization ?? "";
    expect(auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261016\/eu-west-1\/lambda\/aws4_request, /);
    const signed = (/SignedHeaders=([^,]+)/.exec(auth)?.[1] ?? "").split(";");
    // The server trusts Kiff-Tenant only because it is signed.
    expect(signed).toEqual(expect.arrayContaining(["host", "kiff-tenant", "x-amz-date", "x-amz-security-token", "content-type"]));
    expect(s.headers["kiff-tenant"]).toBe("t_acme");
    expect(s.headers["x-amz-security-token"]).toBe("session-token");
    expect(/Signature=([0-9a-f]{64})/.exec(auth)?.[1]).toBe(expectedSignature(s));
  });

  it("signs the query and an escaped path the same way AWS checks them", async () => {
    const { agents, sent } = server((s) => new Response(s.method === "GET" ? JSON.stringify({ sessions: [] }) : null, { status: s.method === "GET" ? 200 : 204 }));
    await agents.sessions("t_acme", "taf1", 5);
    await agents.forget("t_acme", "taf1", "customer prefs/acme");
    for (const s of sent) expect(/Signature=([0-9a-f]{64})/.exec(s.headers.authorization ?? "")?.[1]).toBe(expectedSignature(s));
    expect(sent[0]!.url.pathname).toBe("/sessions");
    expect(sent[0]!.url.searchParams.get("agent_id")).toBe("taf1");
    // A note's name is free text: it stays one segment, never a path.
    expect(sent[1]!.url.pathname).toBe("/agents/taf1/memories/customer%20prefs%2Facme");
  });

  it("starts runs in the background: in the session given, the requester's live chat, or a new one", async () => {
    const { agents, sent } = server(() => new Response(JSON.stringify({ id: "r1", status: "PENDING" }), { status: 202 }));
    const ana = { kind: "member" as const, id: "u_ana" };
    const run = await agents.startRun("t_acme", "taf1", "Hello", { session: "s1", requester: ana });
    expect(run.id).toBe("r1");
    expect(sent[0]!.method).toBe("POST");
    expect(sent[0]!.url.pathname).toBe("/agents/taf1/runs");
    expect(JSON.parse(sent[0]!.body ?? "")).toEqual({ input: "Hello", session_id: "s1", requester: ana, background: true });
    await agents.startRun("t_acme", "taf1", "Hello", { requester: ana, live: true });
    expect(JSON.parse(sent[1]!.body ?? "")).toEqual({ input: "Hello", requester: ana, chat: "live", background: true });
    await agents.startRun("t_acme", "taf1", "Hello");
    expect(JSON.parse(sent[2]!.body ?? "")).toEqual({ input: "Hello", background: true });
    // A new session's skills go in the start (the Coach skills design, way 1); a session that exists keeps its own.
    await agents.startRun("t_acme", "taf1", "Hello", { requester: ana, skills: ["the-mission@1"] });
    expect(JSON.parse(sent[3]!.body ?? "")).toEqual({ input: "Hello", requester: ana, skills: ["the-mission@1"], background: true });
    await agents.startRun("t_acme", "taf1", "Hello", { session: "s1", requester: ana, skills: ["the-mission@1"] });
    expect(JSON.parse(sent[4]!.body ?? "")).toEqual({ input: "Hello", session_id: "s1", requester: ana, background: true });
    // A door's request names what its run may answer with (request_outcome); without them, none go.
    await agents.startRun("t_acme", "taf1", "Hello", { outcomes: ["accepted", "declined"] });
    expect(JSON.parse(sent[5]!.body ?? "")).toEqual({ input: "Hello", outcomes: ["accepted", "declined"], background: true });
    // A page the person had open goes with its tools, always both: none named is `[]`, never left out.
    await agents.startRun("t_acme", "taf1", "Hello", { aside: "Address: https://shop.example/", asideTools: ["tafs_state"] });
    expect(JSON.parse(sent[6]!.body ?? "")).toEqual({ input: "Hello", aside: "Address: https://shop.example/", aside_tools: ["tafs_state"], background: true });
    await agents.startRun("t_acme", "taf1", "Hello", { aside: "Address: https://shop.example/" });
    expect(JSON.parse(sent[7]!.body ?? "")).toEqual({ input: "Hello", aside: "Address: https://shop.example/", aside_tools: [], background: true });
    // The taf's question a typed line answers goes by its call id, beside the one person it's from, and never without one.
    await agents.startRun("t_acme", "taf1", "She's staying.", { session: "s1", onePerson: true, answersCard: "q1" });
    expect(JSON.parse(sent[8]!.body ?? "")).toEqual({ input: "She's staying.", session_id: "s1", one_person: true, answers: "q1", background: true });
    await agents.startRun("t_acme", "taf1", "Hello", {});
    expect(JSON.parse(sent[9]!.body ?? "")).not.toHaveProperty("answers");
  });

  it("sends the person's typed words as `said`, beside the input on a start and beside the text on their own steer only", async () => {
    const { agents, sent } = server(() => new Response(JSON.stringify({ id: "r1", status: "PENDING" }), { status: 202 }));
    const ana = { kind: "member" as const, id: "u_ana" };
    await agents.startRun("t_acme", "taf1", "Coach's line.\n\nFind dune", { requester: ana, said: "Find dune" });
    expect(JSON.parse(sent[0]!.body ?? "")).toEqual({ input: "Coach's line.\n\nFind dune", requester: ana, said: "Find dune", background: true });
    await agents.startRun("t_acme", "taf1", "Hello", { requester: ana });
    expect(JSON.parse(sent[1]!.body ?? "")).not.toHaveProperty("said");
    expect(JSON.parse(sent[1]!.body ?? "")).not.toHaveProperty("one_person");
    await agents.steerRun("t_acme", "taf1", "r1", "Coach's line.\n\nAlso this", ana, undefined, "Also this");
    expect(JSON.parse(sent[2]!.body ?? "")).toEqual({ text: "Coach's line.\n\nAlso this", requester: ana, said: "Also this" });
    // tafs cloud writing as itself has no person's words to send.
    await agents.steerRun("t_acme", "taf1", "r1", "Go on.", undefined, undefined, "Go on.");
    expect(JSON.parse(sent[3]!.body ?? "")).toEqual({ text: "Go on." });
  });

  it("reads and archives a person's sessions as theirs", async () => {
    const { agents, sent } = server((s) => new Response(JSON.stringify(s.method === "GET" ? { sessions: [] } : { session: { id: "s1" } }), { status: 200 }));
    await agents.sessions("t_acme", "taf1", 5, "member:u_ana");
    await agents.archive("t_acme", "s1", true, "member:u_ana");
    await agents.archive("t_acme", "s1", false, "member:u_ana");
    expect(sent[0]!.url.searchParams.get("owner")).toBe("member:u_ana");
    expect(sent.slice(1).map((s) => `${s.method} ${s.url.pathname} ${s.url.searchParams.get("owner")}`)).toEqual([
      "POST /sessions/s1/archive member:u_ana", "POST /sessions/s1/unarchive member:u_ana",
    ]);
  });

  it("sends a card's answer as the shared fixture's body says, to the card's own path", async () => {
    // The same file is kiff/agents' server/testdata/card-answers.json, which posts these bodies.
    const fixture = JSON.parse(readFileSync(new URL("./fixtures/card-answers.json", import.meta.url), "utf8")) as
      { cases: Array<{ card: { id: string }; body: { answer: unknown; requester: { kind: "member"; id: string } } }> };
    for (const c of fixture.cases) {
      const { agents, sent } = server(() => new Response(JSON.stringify({ id: "r1" }), { status: 202 }));
      await agents.answerCard("t_acme", "taf1", "r1", c.card.id, c.body.answer, c.body.requester);
      expect([sent[0]!.method, sent[0]!.url.pathname, JSON.parse(sent[0]!.body!)]).toEqual(["POST", `/agents/taf1/runs/r1/cards/${c.card.id}/answer`, c.body]);
    }
  });

  it("sends a taf's question's answer with the chat it's answered from, and no other answer with one", async () => {
    const { agents, sent } = server(() => new Response(JSON.stringify({ id: "r1" }), { status: 202 }));
    const ana = { kind: "member" as const, id: "u_ana" };
    await agents.answerCard("t_acme", "taf1", "r1", "size", "m", ana, "s1");
    await agents.answerCard("t_acme", "taf1", "r1", "which", "yes", ana);
    expect(JSON.parse(sent[0]!.body!)).toEqual({ answer: "m", requester: ana, background: true, session_id: "s1" });
    expect(JSON.parse(sent[1]!.body!)).toEqual({ answer: "yes", requester: ana, background: true });
  });

  it("names the person on a person's content, or says the service acts, never neither nor both", async () => {
    const { agents, sent } = server((s) => new Response(JSON.stringify({ id: "r1", sessions: [], session: { id: "s1" }, events: [], memories: [], runs: [] }), { status: 200 }));
    const ana = { kind: "member" as const, id: "u_ana" };
    await agents.sessions("t_acme", "taf1", 5, "member:u_ana");
    await agents.session("t_acme", "s1", "member:u_ana");
    await agents.memories("t_acme", "taf1", "member:u_ana");
    await agents.startRun("t_acme", "taf1", "Hello", { requester: ana });
    await agents.steerRun("t_acme", "taf1", "r1", "Also this", ana);
    await agents.cancelRun("t_acme", "taf1", "r1", ana);
    await agents.forget("t_acme", "taf1", "tone", "member:u_ana");
    const person = sent.length;
    await agents.sessions("t_acme", "taf1");
    await agents.session("t_acme", "s1");
    await agents.archive("t_acme", "s1", true);
    await agents.memories("t_acme", "taf1");
    await agents.startRun("t_acme", "taf1", "Work the queue.");
    await agents.runs("t_acme", "taf1");
    await agents.getRun("t_acme", "taf1", "r1");
    await agents.steerRun("t_acme", "taf1", "r1", "Also this");
    await agents.cancelRun("t_acme", "taf1", "r1");
    await agents.continueRun("t_acme", "taf1", "r1");
    await agents.continueHeld("t_acme", "taf1", "x1");
    await agents.trial("t_acme", "taf1", "r1");
    await agents.scheduleRuns("t_acme", "taf1");
    await agents.scheduleFirings("t_acme", "taf1");
    await agents.forget("t_acme", "taf1", "tone");
    for (const [i, s] of sent.entries()) {
      const body = JSON.parse(s.body ?? "{}") as { requester?: unknown };
      const named = s.url.searchParams.has("owner") || body.requester !== undefined;
      expect([`${s.method} ${s.url.pathname}`, named, s.url.searchParams.get("as")]).toEqual([`${s.method} ${s.url.pathname}`, i < person, i < person ? null : "service"]);
    }
  });

  it("sends back only what a schedule can be written with, so a read schedule round-trips", async () => {
    const { agents, sent } = server((s) => new Response(s.body ?? "{}", { status: s.method === "POST" ? 201 : 200 }));
    const read = { tenant: "t_acme", id: "taf1", agent: "taf1", cron: "*/30 * * * *", time_zone: "Europe/Madrid", input: "Work the queue.", enabled: true, next: "2026-10-16T12:30:00Z" };
    await agents.updateSchedule("t_acme", { ...read, cron: "*/15 * * * *" });
    await agents.createSchedule("t_acme", read);
    for (const s of sent) {
      // kiff/agents decodes schedules with unknown fields refused: next is only ever its answer.
      expect(JSON.parse(s.body ?? "")).toEqual({ id: "taf1", agent: "taf1", cron: expect.any(String), time_zone: "Europe/Madrid", input: "Work the queue.", enabled: true });
    }
    expect(sent[0]!.url.pathname).toBe("/schedules/taf1");
  });

  it("keeps a check's connection to tafs cloud: kiff/agents' check has no grant and refuses one", async () => {
    const { agents, sent } = server((s) => new Response(s.body ?? "{}", { status: s.method === "POST" ? 201 : 200 }));
    const check = { tool: "list_invoices_iyjq", arguments: {}, items: "data", cursor: "created", grant: "grt_iyjqR4tNp8" };
    const s = { id: "taf1", agent: "taf1", cron: "0 9 * * 1-5", input: "Work the queue.", enabled: true, check };
    await agents.createSchedule("t_acme", s);
    await agents.updateSchedule("t_acme", s);
    for (const x of sent) expect((JSON.parse(x.body ?? "") as { check: unknown }).check).toEqual({ tool: "list_invoices_iyjq", arguments: {}, items: "data", cursor: "created" });
  });

  // A taf that waits for an answer reads where it comes, beside its work: a schedule with several lists sends them as
  // `checks`, each without its connection; one list goes as `check`, exactly as a schedule always has, for any kiff/agents.
  it("sends one list as check and several as checks, each without its connection", async () => {
    const { agents, sent } = server((s) => new Response(s.body ?? "{}", { status: s.method === "POST" ? 201 : 200 }));
    const work = { tool: "list_invoices_iyjq", arguments: {}, items: "data", cursor: "created", grant: "grt_iyjqR4tNp8" };
    const answers = { tool: "list_messages_m4ql", arguments: { folder: "inbox" }, items: "value", cursor: "receivedDateTime", grant: "grt_m4qlZ9xWb2" };
    const base = { id: "taf1", agent: "taf1", cron: "0 * * * *", input: "Work the queue.", enabled: true };
    await agents.createSchedule("t_acme", { ...base, checks: [work, answers] });
    await agents.createSchedule("t_acme", { ...base, checks: [work] });
    const [two, one] = sent.map((x) => JSON.parse(x.body ?? "") as { check?: unknown; checks?: unknown });
    expect(two).toMatchObject({ checks: [{ tool: "list_invoices_iyjq", arguments: {}, items: "data", cursor: "created" },
      { tool: "list_messages_m4ql", arguments: { folder: "inbox" }, items: "value", cursor: "receivedDateTime" }] });
    expect(two!.check).toBeUndefined();
    expect(one).toMatchObject({ check: { tool: "list_invoices_iyjq", arguments: {}, items: "data", cursor: "created" } });
    expect(one!.checks).toBeUndefined();
  });

  it("never sends an id that isn't one", async () => {
    const { agents, sent } = server();
    for (const id of ["", ".", "..", "../agents", "a/b", "a b", "x".repeat(129)]) {
      await expect(agents.getRun("t_acme", id, "r1")).rejects.toMatchObject({ status: 404 });
    }
    await expect(agents.forget("t_acme", "taf1", "..")).rejects.toMatchObject({ status: 404 });
    await expect(agents.getRun("", "taf1", "r1")).rejects.toMatchObject({ status: 401 });
    expect(sent).toHaveLength(0);
  });

  it("says what kiff/agents said, and treats gone as gone", async () => {
    const answers: Record<string, Response> = {
      "PUT /agents/taf1": new Response(JSON.stringify({ error: "registry: a run needs a cost cap" }), { status: 400 }),
      "POST /agents/taf1/runs/r1/cancel": new Response("not json", { status: 409 }),
      "GET /agents/gone": new Response(JSON.stringify({ error: "not found" }), { status: 404 }),
      "DELETE /agents/gone": new Response(JSON.stringify({ error: "not found" }), { status: 404 }),
      "DELETE /agents/taf1": new Response(null, { status: 204 }),
    };
    const { agents } = server((s) => answers[`${s.method} ${s.url.pathname}`] ?? new Response("{}", { status: 500 }));
    const err = await agents.putAgent("t_acme", "taf1", {} as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AgentsError);
    expect(err).toMatchObject({ status: 400, message: "registry: a run needs a cost cap" });
    await expect(agents.cancelRun("t_acme", "taf1", "r1")).rejects.toMatchObject({ status: 409, message: "kiff/agents answered 409" });
    // The day's ceiling for making tafs, and whether only other runs hold what's left of it.
    for (const running of [true, false]) {
      const paused = server(() => new Response(JSON.stringify({ error: "making_paused", message: "paused", ...(running ? { running } : {}) }), { status: 409 }));
      await expect(paused.agents.cancelRun("t_acme", "taf1", "r1")).rejects.toMatchObject({ status: 409, code: "making_paused", running });
    }
    expect(await agents.getAgent("t_acme", "gone")).toBeUndefined();
    await expect(agents.deleteAgent("t_acme", "gone")).resolves.toBeUndefined();
    await expect(agents.deleteAgent("t_acme", "taf1")).resolves.toBeUndefined();
  });

  it("ends a trial with its counts alone, whatever else KIFF's trial carries", async () => {
    const { agents, sent } = server(() => new Response(JSON.stringify({ ended: { why: "installed" } }), { status: 200 }));
    const fromKIFF = { status: "ended", endedBy: "install", calls: 2, held: 1, refused: 0 };
    await agents.endTrial("t1", "payouts", "installed", fromKIFF);
    expect(JSON.parse(sent[0]!.body!)).toEqual({ why: "installed", calls: 2, held: 1, refused: 0 });
  });

  it("keeps a taf's key with kiff/agents: the key alone in the body, the tenant signed, and 404 means it keeps none yet", async () => {
    const { agents, sent } = server(() => new Response(null, { status: 204 }));
    expect(await agents.putKey("t1", "taf_1", "kiff_key_x")).toBe(true);
    expect(await agents.removeKey("t1", "taf_1")).toBe(true);
    expect(sent.map((s) => `${s.method} ${s.url.pathname}`)).toEqual(["PUT /tenant/keys/kiff/taf_1", "DELETE /tenant/keys/kiff/taf_1"]);
    expect(JSON.parse(sent[0].body ?? "")).toEqual({ key: "kiff_key_x" });
    expect(sent[1].body).toBeUndefined();
    for (const s of sent) {
      expect(s.headers["kiff-tenant"]).toBe("t1");
      expect((/SignedHeaders=([^,]+)/.exec(s.headers.authorization ?? "")?.[1] ?? "").split(";")).toContain("kiff-tenant");
    }

    const off = server(() => new Response(JSON.stringify({ code: "not_found", message: "not found" }), { status: 404 }));
    expect(await off.agents.putKey("t1", "taf_1", "kiff_key_x")).toBe(false);
    expect(await off.agents.removeKey("t1", "taf_1")).toBe(false);

    const down = server(() => new Response(JSON.stringify({ code: "internal", message: "internal error" }), { status: 500 }));
    const err = await down.agents.putKey("t1", "taf_1", "kiff_key_secret").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AgentsError);
    expect(String((err as Error).message)).not.toContain("kiff_key_secret");
    await expect(down.agents.removeKey("t1", "taf_1")).rejects.toBeInstanceOf(AgentsError);
  });

  it("keeps a tenant's alert secret with kiff/agents: the secret alone in the body, the tenant signed, and 404 means it keeps none yet", async () => {
    const { agents, sent } = server(() => new Response(null, { status: 204 }));
    expect(await agents.putAlertSecret("t1", "whsec_x")).toBe(true);
    expect(sent.map((s) => `${s.method} ${s.url.pathname}`)).toEqual(["PUT /tenant/alert-secret"]);
    expect(JSON.parse(sent[0].body ?? "")).toEqual({ secret: "whsec_x" });
    expect(sent[0].headers["kiff-tenant"]).toBe("t1");
    expect((/SignedHeaders=([^,]+)/.exec(sent[0].headers.authorization ?? "")?.[1] ?? "").split(";")).toContain("kiff-tenant");

    const off = server(() => new Response(JSON.stringify({ code: "not_found", message: "not found" }), { status: 404 }));
    expect(await off.agents.putAlertSecret("t1", "whsec_x")).toBe(false);

    const down = server(() => new Response(JSON.stringify({ code: "internal", message: "internal error" }), { status: 500 }));
    const err = await down.agents.putAlertSecret("t1", "whsec_secret").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AgentsError);
    expect(String((err as Error).message)).not.toContain("whsec_secret");
  });

  it("reads an account's paused runs to their end, a page after another, and says when it stopped before it", async () => {
    // Two pages, the second with none of its runs waiting on that tool and more behind it, then the last.
    const pages: Record<string, unknown> = { "": { runs: [{ id: "r1" }], next: "1700.r1" }, "1700.r1": { runs: [], next: "1600.r9" }, "1600.r9": { runs: [{ id: "r2" }] } };
    const { agents, sent } = server((s) => new Response(JSON.stringify(pages[s.url.searchParams.get("after") ?? ""]), { status: 200 }));
    expect(await agents.pausedRuns("t1", "your_step")).toEqual({ runs: [{ id: "r1" }, { id: "r2" }], whole: true });
    expect(sent.map((s) => s.url.searchParams.get("after"))).toEqual([null, "1700.r1", "1600.r9"]);
    for (const s of sent) expect(Object.fromEntries(s.url.searchParams)).toMatchObject({ limit: "100", tool: "your_step", as: "service" });
    // A page that fails fails the list: a part of it is never given for the whole.
    const broken = server((s) => (s.url.searchParams.get("after") ? new Response("{}", { status: 503 }) : new Response(JSON.stringify(pages[""]), { status: 200 })));
    await expect(broken.agents.pausedRuns("t1")).rejects.toMatchObject({ status: 503 });
    // It never reads without end, and what it left is said.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const endless = server((s) => new Response(JSON.stringify({ runs: [{ id: `r${s.url.searchParams.get("after") ?? 0}` }], next: String(Number(s.url.searchParams.get("after") ?? 0) + 1) }), { status: 200 }));
    const cut = await endless.agents.pausedRuns("t1");
    expect(cut).toMatchObject({ whole: false });
    expect(cut.runs).toHaveLength(20);
    expect(endless.sent).toHaveLength(20);
    expect(warn.mock.calls.map((c) => JSON.parse(String(c[0])))).toEqual([{ event: "paused_runs_cut", tenant: "t1", read: 20 }]);
    warn.mockRestore();
  });

  it("reads what a list of agents is drawn from, fifty in an ask, until none is left", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `a${i}`);
    // The first answer has no room for its last two agents, and one of the account's isn't an agent any more.
    let full = true;
    const { agents, sent } = server((s) => {
      const asked = s.url.searchParams.get("agents")!.split(",");
      const rest = full && asked.length === 50 ? asked.slice(48) : [];
      full = full && !rest.length;
      return new Response(JSON.stringify({ agents: asked.filter((a) => !rest.includes(a) && a !== "a55").map((agent) => ({ agent, runs: [{ id: `r-${agent}` }], unread: agent === "a3" ? ["firings"] : undefined })), rest }), { status: 200 });
    });
    const got = await agents.overview("t1", ids, { runs: 20, firings: 10 });
    expect(sent.map((s) => s.url.searchParams.get("agents")!.split(",").length).sort()).toEqual([10, 2, 50]);
    for (const s of sent) {
      expect(s.url.pathname).toMatch(/\/overview$/);
      expect(Object.fromEntries(s.url.searchParams)).toMatchObject({ runs: "20", firings: "10", as: "service" });
    }
    expect([...got.keys()].sort()).toEqual([...ids].sort());
    expect(got.get("a49")).toMatchObject({ runs: [{ id: "r-a49" }] });
    expect(got.get("a3")!.unread).toEqual(["firings"]);
    // One that no answer held is unread whole, and never an agent with nothing.
    expect(got.get("a55")).toEqual({ unread: ["runs", "versions", "trial", "halt", "schedule", "firings", "last_job"] });
  });

  it("leaves the agents of an ask that failed unread, keeps the others, and never asks for ever", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const ids = Array.from({ length: 51 }, (_, i) => `a${i}`);
      const { agents } = server((s) => s.url.searchParams.get("agents") === "a50"
        ? new Response(JSON.stringify({ code: "internal", message: "internal error" }), { status: 500 })
        : new Response(JSON.stringify({ agents: ids.slice(0, 50).map((agent) => ({ agent, runs: [] })) }), { status: 200 }));
      const got = await agents.overview("t1", ids, { runs: 20, firings: 20 });
      expect(got.get("a0")).toEqual({ runs: [] });
      expect(got.get("a50")!.unread).toContain("runs");
      expect(said.mock.calls.map((c) => JSON.parse(String(c[0])))).toEqual([{ event: "overview_not_read", tenant: "t1", agents: 1, status: 500 }]);
      const stuck = server((s) => new Response(JSON.stringify({ agents: [], rest: s.url.searchParams.get("agents")!.split(",") }), { status: 200 }));
      expect((await stuck.agents.overview("t1", ["a1", "a2"], { runs: 20, firings: 20 })).get("a1")!.unread).toContain("halt");
      expect(stuck.sent).toHaveLength(1);
      // Nor does it wait for ever: an ask that isn't answered leaves its own agents unread, and what came in is kept.
      said.mockClear();
      const silent = server((s) => s.url.searchParams.get("agents") === "a50" ? new Promise<Response>(() => {})
        : new Response(JSON.stringify({ agents: ids.slice(0, 50).map((agent) => ({ agent, runs: [] })) }), { status: 200 }));
      const waited = await silent.agents.overview("t1", ids, { runs: 20, firings: 20, ms: 50 });
      expect([waited.get("a0"), waited.get("a50")!.unread!.includes("runs")]).toEqual([{ runs: [] }, true]);
      expect(said.mock.calls.map((c) => JSON.parse(String(c[0])))).toEqual([{ event: "overview_not_read", tenant: "t1", agents: 1, status: 504 }]);
    } finally {
      said.mockRestore();
    }
  });

  it("is only ever called over https", () => {
    expect(() => new Agents({ url: "http://abc123.lambda-url.eu-west-1.on.aws", region: "eu-west-1", credentials: async () => CREDS })).toThrow(/https/);
  });
});
