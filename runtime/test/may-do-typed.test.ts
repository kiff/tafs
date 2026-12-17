import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "../src/cloud/agents.js";
import { isAccountItem } from "../src/cloud/account.js";
import { handle, handleStream, type HTTPEvent, SETUP_JOB, type Taf, TYPED, typedKey } from "../src/cloud/handler.js";
import { givePageConsent, PAGE_CONSENT_VERSION } from "../src/cloud/consent.js";
import { typedMark } from "../src/cloud/may-do.js";
import { maskedCodes } from "../src/cloud/page-codes.js";
import { maskSecrets } from "../src/cloud/page-secrets.js";
import { removalSig, signsRemovals, withAccess, fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

/**
 * The mark tafs cloud keeps for each message the person typed (the run and a hash of its masked `said`), so a card's
 * "What this taf may do" counts only their typed words: never the words, never logged or sent, and gone with the chat,
 * the taf and the account.
 */

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage", "account.delete"] };
const NOW = new Date("2026-12-09T06:00:00Z");
const RAE = "taf-aaaa0000000000000000";
const COACH = "taf-c0ac4000000000000000";
const TYPED_TEXT = "Find a USB-C cable for my laptop. My verification code is 482193.";
/** tafs cloud's marks key, as its one secret's `may_do_marks` part would hold one. */
const KEY = "test-may-do-marks-key-0123456789abcdef";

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
  return { agents, tafs, coach, erased: [] as string[], key: KEY as string | undefined };
}
type World = Awaited<ReturnType<typeof world>>;

function deps(w: World) {
  return {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(), coach: w.coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: signsRemovals(withAccess((async () => new Response(JSON.stringify(ME), { status: 200 })) as typeof fetch, ["rae"])),
    now: () => NOW,
    marksKey: async () => w.key,
    // As production erases the account's own items: every key under its prefixes (lambda.ts, account.ts).
    accountData: { erase: async (tenant: string) => { for (const k of [...w.coach.held.keys()]) if (isAccountItem(k, tenant)) w.coach.held.delete(k); w.erased.push(tenant); } },
  };
}

function event(method: string, path: string, body?: unknown): HTTPEvent {
  return { rawPath: path, requestContext: { http: { method } }, headers: { Authorization: "Bearer ana", ...removalSig(method, path) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
}

async function call(w: World, method: string, path: string, body?: unknown) {
  const r = await handle(event(method, path, body), deps(w));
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
const marks = async (w: World, taf: string) => ((await w.coach.get(typedKey("t_acme", taf))) as { marks?: Array<{ person: string; session: string; run: string; mark: string; at: string }> } | undefined)?.marks ?? [];

afterEach(() => vi.restoreAllMocks());

describe("a message the person typed is marked, never kept, and its mark goes with the chat, the taf and the account", () => {
  // Invariant: only a message the person typed (sent with its said) has a mark, and a mark holds no words, is never
  // logged or sent, and never outlives its chat, its taf or its account
  // Category: privacy
  // Attack: a line tafs cloud starts itself passes as typed words for a card's block; or the mark keeps the person's
  // words, or a code they typed, past the chat that holds them
  // Refused: the mark is a hash of the masked words with its run; removed with the chat, the taf and the account
  it("marks each send that carries said, on a send, the stream, a steer and an approval hold, with a hash of the masked words", async () => {
    const w = await world();
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const mark = typedMark(masked(TYPED_TEXT), KEY, "t_acme");
    const sent = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: TYPED_TEXT });
    expect(sent.status).toBe(200);
    expect(await stream(w, RAE, { text: TYPED_TEXT })).toBe(200);
    const streamed = w.agents.saids.at(-1)!.run;
    const run = w.agents.runs.find((x) => x.id === sent.body.run)!;
    run.status = "RUNNING";
    expect((await call(w, "POST", `/v1/tafs/${RAE}/steer`, { run: run.id, text: TYPED_TEXT })).status).toBe(200);
    run.status = "PAUSED";
    await w.coach.put(`t_acme#${RAE}#u_ana#approval-waiting`, { session: run.session, run: run.id, component: "c1" }, new Date(NOW.getTime() + 3_600_000));
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: TYPED_TEXT, session: run.session })).body.held).toBe("approval");
    const kept = await marks(w, RAE);
    expect(kept.map((m) => m.run)).toEqual([run.id, streamed, run.id, run.id]);
    expect(kept.every((m) => m.mark === mark && m.person === "u_ana" && m.session !== "")).toBe(true);
    // Never the words, nor the code they typed, kept or logged; the mark itself is never logged either.
    const stored = JSON.stringify(w.coach.held.get(typedKey("t_acme", RAE))).toLowerCase();
    for (const word of ["usb-c", "cable", "laptop", "verification"]) expect(stored).not.toContain(word);
    expect(mark).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toContain("482193");
    const logged = logs.mock.calls.map((c) => c.map(String).join(" "));
    expect(logged.some((l) => l.includes(mark) || l.includes(KEY) || l.includes("may_do_marks"))).toBe(false);
    expect(stored).not.toContain(KEY.toLowerCase());
    // Nothing of it goes to kiff/agents beside said itself.
    expect(JSON.stringify(w.agents.saids)).not.toContain(mark);
  });

  it("is keyed: never the words' plain hash, another account's key never makes the same mark, and with no key none is kept", async () => {
    const said = masked(TYPED_TEXT);
    const mark = typedMark(said, KEY, "t_acme");
    expect(mark).toMatch(/^[0-9a-f]{64}$/);
    expect(typedMark(`  ${said.toUpperCase()} `, KEY, "t_acme")).toBe(mark);
    expect(mark).not.toBe(createHash("sha256").update(said.toLowerCase()).digest("hex"));
    expect(typedMark(said, "another-key-0123456789abcdef0123456789", "t_acme")).not.toBe(mark);
    expect(typedMark(said, KEY, "t_other")).not.toBe(mark);
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    w.key = undefined;
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: TYPED_TEXT })).status).toBe(200);
    expect(w.coach.held.has(typedKey("t_acme", RAE))).toBe(false);
  });

  it("counts for TYPED.keptMs from its send, and its item ends TYPED.keptMs after the taf's latest send", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: TYPED_TEXT });
    const item = w.coach.held.get(typedKey("t_acme", RAE))!;
    expect(item.until).toBe(NOW.getTime() + TYPED.keptMs);
    // A mark past its time is dropped as the next goes in, and never counted before that (typedMarks).
    const old = { person: "u_ana", session: "s0", run: "run_old", mark: "0".repeat(64), at: new Date(NOW.getTime() - TYPED.keptMs).toISOString() };
    await w.coach.put(typedKey("t_acme", RAE), { marks: [old, ...((item.value as { marks: unknown[] }).marks)] }, new Date(item.until));
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: "One more cable, a short one please." });
    expect((await marks(w, RAE)).some((m) => m.run === "run_old")).toBe(false);
    expect(JSON.stringify(w.coach.held.get(typedKey("t_acme", RAE)))).not.toContain("run_old");
  });

  it("goes with its chat, and the taf's other chats keep theirs", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const one = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: TYPED_TEXT });
    const two = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: "Another cable please, a long one.", new_chat: true });
    for (const r of w.agents.runs) r.status = "COMPLETED";
    expect(one.body.session).not.toBe(two.body.session);
    expect((await marks(w, RAE)).map((m) => m.session)).toEqual([one.body.session, two.body.session]);
    const del = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${String(one.body.session)}`);
    expect(del.status).toBe(200);
    expect((await marks(w, RAE)).map((m) => m.session)).toEqual([two.body.session]);
    const last = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${String(two.body.session)}`);
    expect(last.status).toBe(200);
    expect(w.coach.held.has(typedKey("t_acme", RAE))).toBe(false);
  });

  it("goes with its taf, and with the account", async () => {
    const w = await world();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { text: TYPED_TEXT });
    await call(w, "POST", `/v1/tafs/${COACH}/messages`, { text: TYPED_TEXT });
    for (const r of w.agents.runs) r.status = "COMPLETED";
    expect(isAccountItem(typedKey("t_acme", RAE), "t_acme")).toBe(true);
    expect((await call(w, "DELETE", `/v1/tafs/${RAE}`)).status).toBe(200);
    expect(w.coach.held.has(typedKey("t_acme", RAE))).toBe(false);
    expect(w.coach.held.has(typedKey("t_acme", COACH))).toBe(true);
    const gone = await call(w, "POST", "/v1/account/delete");
    expect(gone.body.done).toBe(true);
    expect([...w.coach.held.keys()].some((k) => k.includes("#typed#"))).toBe(false);
  });
});
