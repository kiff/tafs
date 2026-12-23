import { afterEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "../src/cloud/agents.js";
import { SETUP_JOB } from "../src/cloud/definition-of.js";
import { handle, handleStream, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { keys as coachKeys } from "../src/cloud/coach.js";
import { givePageConsent, PAGE_CONSENT_VERSION } from "../src/cloud/consent.js";
import { maskedCodes } from "../src/cloud/page-codes.js";
import { maskSecrets } from "../src/cloud/page-secrets.js";
import { withAccess, fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const NOW = new Date("2026-12-09T06:00:00Z");
const RAE = "taf-aaaa0000000000000000";
const COACH = "taf-c0ac4000000000000000";
const PAGE = { url: "https://shop.example/orders/42", title: "Order 42", text: "Refunds within 30 days.", truncated: false };
/** A message whose code the shared masker hides by the words beside it, and a search the person typed. */
const TYPED = "Search for dune paperback. My verification code is 482193.";
/** A message with a secret the shared masker hides (a key), and no code. */
const KEYED = "Use this key: sk_live_51Habcdefghijklmnop and search for dune.";

async function world() {
  const agents = fakeAgents(() => NOW);
  const tafs = memoryTafs();
  const coach = memoryCoach(() => NOW);
  tafs.held.set(`t_acme#${RAE}`, { id: RAE, name: "Rae", job: "refunds", kiffAgent: "rae", nameClaim: "c", created: "2026-10-15T09:00:00Z" } satisfies Taf);
  tafs.held.set(`t_acme#${COACH}`, { id: COACH, name: "Coach", job: SETUP_JOB, kiffAgent: "setup-acme", nameClaim: "c", created: "2026-10-15T09:00:00Z" } satisfies Taf);
  await agents.api.putAgent("t_acme", RAE, {} as never);
  await agents.api.putAgent("t_acme", COACH, {} as never);
  agents.calls.length = 0;
  await givePageConsent(coach, "t_acme", "u_ana", PAGE_CONSENT_VERSION, NOW);
  return { agents, tafs, coach };
}
type World = Awaited<ReturnType<typeof world>>;

function deps(w: World) {
  return {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach: w.coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: withAccess((async () => new Response(JSON.stringify(ME), { status: 200 })) as typeof fetch, ["rae"]),
    now: () => NOW,
  };
}

function event(method: string, path: string, body?: unknown): HTTPEvent {
  return { rawPath: path, requestContext: { http: { method } }, headers: { Authorization: "Bearer ana" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
}

async function call(w: World, path: string, body: unknown) {
  const r = await handle(event("POST", path, body), deps(w));
  return { status: r.statusCode, body: JSON.parse(r.body) as Record<string, unknown> };
}

async function stream(w: World, taf: string, body: unknown) {
  const r = await handleStream(event("POST", `/v1/tafs/${taf}/messages/stream`, body), deps(w));
  let raw = "";
  for await (const chunk of r.body) raw += chunk;
  if (r.statusCode === 200) for await (const _ of readEvents(new Response(raw).body!)) { /* drained */ }
  return r.statusCode;
}

const masked = (typed: string) => maskedCodes(maskSecrets(typed));

afterEach(() => vi.restoreAllMocks());

describe("what a person typed goes to kiff/agents as their own words, masked, apart from the input", () => {
  // Invariant: `said` is the person's own typed words as the shared masker leaves them, never what tafs cloud sends around them
  // Category: injection
  // Attack: Coach's lines, a skill's text, the reply-language rule or the page marker in the input pass as the person's words, so a value the model types from them is read as the person's request; or a code the person gave is counted as theirs
  // Refused: `said` is taken from the typed message before anything is added, masked as page text is; a message, a stream, a steer and a message held for an approval each carry it, nothing else does
  it("a plain send: said is the typed words masked, the input carries more", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await call(w, `/v1/tafs/${COACH}/messages`, { text: TYPED, page: PAGE });
    expect(r.status).toBe(200);
    const sent = w.agents.saids.find((s) => s.run === r.body.run)!;
    expect(sent.how).toBe("start");
    expect(sent.said).toBe(masked(TYPED));
    expect(sent.said).toContain("dune paperback");
    expect(sent.said).not.toContain("482193");
    // The input has what tafs cloud adds (Coach's skills, the page marker): none of it is in said.
    expect(sent.text).not.toBe(TYPED);
    expect(sent.text.length).toBeGreaterThan(TYPED.length);
  });

  it("the stream: the same said, apart from the input", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await stream(w, COACH, { text: TYPED, page: PAGE })).toBe(200);
    const sent = w.agents.saids.at(-1)!;
    expect(sent.how).toBe("stream");
    expect(sent.said).toBe(masked(TYPED));
    expect(sent.text).not.toBe(TYPED);
  });

  it("a taf's chat, not only Coach's: said on its plain send and its stream", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await call(w, `/v1/tafs/${RAE}/messages`, { text: TYPED });
    expect(r.status).toBe(200);
    expect(w.agents.saids.find((s) => s.run === r.body.run)?.said).toBe(masked(TYPED));
    expect(await stream(w, RAE, { text: TYPED })).toBe(200);
    expect(w.agents.saids.at(-1)?.said).toBe(masked(TYPED));
  });

  it("a message written to a run at work: the steer carries said", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await call(w, `/v1/tafs/${RAE}/messages`, { text: "Find me a book." });
    w.agents.runs.find((x) => x.id === r.body.run)!.status = "RUNNING";
    const s = await call(w, `/v1/tafs/${RAE}/steer`, { run: r.body.run, text: TYPED });
    expect(s.status).toBe(200);
    const sent = w.agents.saids.at(-1)!;
    expect(sent).toMatchObject({ how: "steer", run: r.body.run, said: masked(TYPED) });
  });

  it("a message typed while an approval waits: steered into the approval's run with said", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await call(w, `/v1/tafs/${RAE}/messages`, { text: "Find me a book." });
    const run = w.agents.runs.find((x) => x.id === r.body.run)!;
    run.status = "PAUSED";
    await w.coach.put(`t_acme#${RAE}#u_ana#approval-waiting`, { session: run.session, run: run.id, component: "c1" }, new Date(NOW.getTime() + 3_600_000));
    const held = await call(w, `/v1/tafs/${RAE}/messages`, { text: TYPED, session: run.session });
    expect(held.status).toBe(200);
    expect(held.body.held).toBe("approval");
    expect(w.agents.saids.at(-1)).toMatchObject({ how: "steer", run: run.id, said: masked(TYPED) });
  });

  it("a secret the person types is masked out of said too, not only a code", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await call(w, `/v1/tafs/${RAE}/messages`, { text: KEYED });
    expect(r.status).toBe(200);
    const sent = w.agents.saids.find((s) => s.run === r.body.run)!;
    expect(sent.said).toBe(masked(KEYED));
    expect(sent.said).not.toContain("sk_live_51Habcdefghijklmnop");
    expect(sent.said).toContain("search for dune");
    expect(await stream(w, RAE, { text: KEYED })).toBe(200);
    expect(w.agents.saids.at(-1)!.said).not.toContain("sk_live_51Habcdefghijklmnop");
  });

  it("Coach's unread lines go into the input, never into said: on a send, the stream, a steer and an approval hold", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    // A line about a taf Coach hasn't read yet, queued for this person: tafs cloud adds it to the next message's input.
    const LINE = "Rae: Refunded $20 to order 42.";
    const queue = () => w.coach.put(coachKeys.notes("t_acme", "u_ana"),
      [{ at: NOW.toISOString(), taf: "Rae", taf_id: RAE, said: "Refunded $20 to order 42.", text: LINE }], new Date(NOW.getTime() + 3_600_000));
    const apart = (sent: { text: string; said?: string } | undefined) => {
      expect(sent?.text).toContain(LINE);
      expect(sent?.said).toBe(masked(TYPED));
      expect(sent?.said).not.toContain("Refunded");
    };

    await queue();
    const r = await call(w, `/v1/tafs/${COACH}/messages`, { text: TYPED });
    expect(r.status).toBe(200);
    apart(w.agents.saids.find((x) => x.run === r.body.run));

    await queue();
    expect(await stream(w, COACH, { text: TYPED })).toBe(200);
    apart(w.agents.saids.at(-1));

    const run = w.agents.runs.find((x) => x.id === r.body.run)!;
    run.status = "RUNNING";
    await queue();
    const s = await call(w, `/v1/tafs/${COACH}/steer`, { run: run.id, text: TYPED });
    expect(s.status).toBe(200);
    expect(w.agents.saids.at(-1)?.how).toBe("steer");
    apart(w.agents.saids.at(-1));

    run.status = "PAUSED";
    await w.coach.put(`t_acme#${COACH}#u_ana#approval-waiting`, { session: run.session, run: run.id, component: "c1" }, new Date(NOW.getTime() + 3_600_000));
    await queue();
    const held = await call(w, `/v1/tafs/${COACH}/messages`, { text: TYPED, session: run.session });
    expect(held.status).toBe(200);
    expect(held.body.held).toBe("approval");
    apart(w.agents.saids.at(-1));

    // The stream's own hold, the same way.
    await queue();
    const before = w.agents.saids.length;
    expect(await stream(w, COACH, { text: TYPED, session: run.session })).toBe(200);
    expect(w.agents.saids.length).toBe(before + 1);
    expect(w.agents.saids.at(-1)?.how).toBe("steer");
    apart(w.agents.saids.at(-1));
  });

  it("a blank message is refused before any run: nothing is sent, said or not", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = await call(w, `/v1/tafs/${RAE}/messages`, { text: "   \n" });
    expect(r.status).toBe(400);
    expect(w.agents.saids).toHaveLength(0);
  });
});
