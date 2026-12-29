import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { AgentsError } from "../src/cloud/agents.js";
import { CHAT, chatTitle, forgetOwnCredits, handle, HELD_FULL_WORDS, type HTTPEvent, knobCardOf, MEMORY, NOT_SENT_WORDS, oldFormCard, RESUMED_SINCE, type Taf } from "../src/cloud/handler.js";
import { stepWhyKey } from "../src/cloud/steps.js";
import { keys as coachKeys } from "../src/cloud/coach.js";
import { driveKeys } from "../src/cloud/drive.js";
import { ownerWords } from "../src/cloud/improve.js";
import { payInput, payLine, paySource } from "../src/cloud/payoutcome.js";
import { withReplyLanguage, wordsIn } from "../src/cloud/words/index.js";
import { contract } from "./contract.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const VIEWER = { ...ME, capabilities: ["read"] };
const APPROVER = { ...ME, subject: "u_bo", capabilities: ["read", "holds.answer"] };
/** An editor Rae is shared with, who didn't make it: KIFF says they use it, not manage it. */
const EDITOR = { ...ME, subject: "u_cy", capabilities: ["read", "cards.manage"] };
const NOW = new Date("2026-10-16T12:00:00Z");
/** Ana as kiff/agents knows her: the requester of her runs, and her chats' owner. */
const ANA = { requester: { kind: "member" as const, id: "u_ana" } };
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const RAE = "taf-aaaa0000000000000000";
const MAX = "taf-bbbb0000000000000000";

function kiff(byToken: Record<string, object>) {
  return (async (url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    const me = byToken[token] as { capabilities?: string[] } | undefined;
    if (me && String(url).endsWith("/v1/me/access")) {
      // Everyone here uses Rae; whoever may manage Cards manages it (Ana made it).
      const manage = me.capabilities?.includes("cards.manage") === true && token !== "editor";
      return new Response(JSON.stringify({ agents: { rae: { use: true, oversee: false, manage } } }), { status: 200 });
    }
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
}

/** Rae (t_acme) and Max (t_other) on kiff/agents, with the clock at NOW unless a test moves it. */
function world() {
  let clock = NOW;
  const agents = fakeAgents(() => clock);
  const tafs = memoryTafs();
  for (const [tenant, id, name] of [["t_acme", RAE, "Rae"], ["t_other", MAX, "Max"]] as const) {
    const taf: Taf = { id, name, job: "refunds", kiffAgent: name.toLowerCase(), nameClaim: "c", created: "2026-10-15T09:00:00Z" };
    tafs.held.set(`${tenant}#${id}`, taf);
    void agents.api.putAgent(tenant, id, {} as never);
    void agents.api.createSchedule(tenant, { id, agent: id, cron: "*/30 * * * *", input: "Work the refund queue.", enabled: true });
  }
  agents.calls.length = 0;
  return { agents, tafs, slots: memorySlots(), archived: memoryArchived(), coach: memoryCoach(() => clock), at: (d: Date) => { clock = d; } };
}
type World = ReturnType<typeof world>;

async function call(w: World, method: string, path: string, opts: { token?: string; body?: unknown; fetch?: typeof fetch; headers?: Record<string, string>; now?: Date; told?: string[]; planqueBase?: string } = {}) {
  const event: HTTPEvent = {
    rawPath: path,
    requestContext: { http: { method } },
    headers: { ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  };
  const r = await handle(event, {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs,
    names: memoryNames(), slots: w.slots, claims: memoryClaims(), removals: memoryRemovals(), archived: w.archived, coach: w.coach,
    // With `told`, tafs is open on Ana's phone, on Bo's and on a colleague's, and each word that a taf changed is kept there.
    push: { get: async () => ({ devices: opts.told ? ["u_ana", "u_bo", "u_cy"].map((subject) => ({ token: subject, environment: "production" as const, subject, answers: true, at: "" })) : [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async (d, n) => { opts.told?.push(`${d.token} ${n.payload.change} ${n.payload.taf_id}`); return "sent" as const; } },
    forward: async () => undefined,
    fetch: opts.fetch ?? kiff({ ana: ME, viewer: VIEWER, approver: APPROVER, editor: EDITOR }),
    now: () => opts.now ?? NOW,
    ...(opts.planqueBase ? { planqueBase: opts.planqueBase } : {}),
  });
  return { status: r.statusCode, body: JSON.parse(r.body) };
}

/** A job run of Rae's at `at`: the schedule's instruction, then the taf's report. */
async function jobRun(w: World, at: Date, report: string) {
  w.at(at);
  const run = await w.agents.api.trigger("t_acme", RAE);
  w.agents.say(run, report, new Date(at.getTime() + 60_000).toISOString());
  return run;
}

describe("conversation", () => {
  // 30 Nov: a chat quiet for half an hour opened a new one with none of the earlier messages, and the taf had lost the shop's
  // page the person had given. kiff/agents now carries the quiet chat's last turns (kiff/agents#727); the thread says so,
  // first in the new chat, in tafs cloud's words.
  it("starts a chat that follows on from a quiet one with tafs cloud's line, and no other chat", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 2 * 3600_000));
    const first = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Buy pens at https://shop.example/pens" } });
    expect(first.body.new_session).toBe(true);
    w.at(NOW);
    const next = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Buy again" } });
    expect(next.body.new_session).toBe(true);
    expect(next.body.session).not.toBe(first.body.session);
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const shown = r.body.messages.map((m: { from: string; kind: string; text: string; session: string; note?: boolean }) => [m.from, m.kind, m.text, m.session === next.body.session, m.note ?? false]);
    expect(shown).toEqual([
      ["owner", "message", "Buy pens at https://shop.example/pens", false, false],
      ["taf", "continued", "Continued after a break: the taf can still see the last messages above.", true, true],
      ["owner", "message", "Buy again", true, false],
    ]);
    const marker = r.body.messages[1];
    expect(marker).toMatchObject({ id: `continued.${next.body.session}`, from: "taf", kind: "continued", session: next.body.session });
    expect(marker.at <= r.body.messages[2].at).toBe(true);
    // In the reader's language, as tafs cloud words it.
    const fr = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", headers: { "accept-language": "fr" } });
    expect(fr.body.messages[1].text).toBe("Reprise après une pause : le taf voit toujours les derniers messages ci-dessus.");
    // Going on in that chat adds no second line; a chat after one put away has none.
    w.agents.sessions.find((x) => x.id === next.body.session)!.archived = true;
    w.at(new Date(NOW.getTime() + 60_000));
    const fresh = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Hello" } });
    expect(fresh.body.new_session).toBe(true);
    w.agents.sessions.find((x) => x.id === next.body.session)!.archived = false;
    const after = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(after.body.messages.filter((m: { kind: string }) => m.kind === "continued").map((m: { session: string }) => m.session)).toEqual([next.body.session]);
  });

  // A server of ours was down at the job's hour and past the hour it may begin late in: nobody had run it, and its chat said nothing.
  it("says in the taf's chat that tafs couldn't start a job, once for each, and nothing of one that came late", async () => {
    const w = world();
    await jobRun(w, new Date(NOW.getTime() - 26 * 3600_000), "Two refunds.");
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = (await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Any news?" } })).body.session as string;
    w.at(NOW);
    const ago = (hours: number) => new Date(NOW.getTime() - hours * 3600_000).toISOString();
    const lost = { outcome: "skipped_missed", reason: "not_begun" };
    w.agents.firings.set(`t_acme|${RAE}`, [
      { due: ago(3), at: ago(2), ...lost },
      { due: ago(5), at: ago(4), outcome: "skipped_missed" },
      { due: ago(6), at: ago(6), outcome: "skipped_busy" },
      { due: ago(50), at: ago(49), ...lost },
      { due: ago(24 * 8), at: ago(24 * 8 - 1), ...lost },
    ]);
    const thread = async (lang = "en") => (await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", headers: { "accept-language": lang } })).body;
    const read = await thread();
    const shown = read.messages.filter((m: { note?: boolean }) => m.note);
    const page = (await call(w, "GET", `/v1/tafs/${RAE}/work`, { token: "ana" })).body.skipped as { due: string; words: string }[];
    const words = (due: string) => page.find((s) => s.due === due)!.words;
    expect(words(ago(3))).toMatch(/^Skipped .* run: tafs couldn't start it at its hour, and later was too late$/);
    expect(shown).toEqual([
      { id: `not-begun.${Date.parse(ago(50))}`, at: ago(49), from: "taf", kind: "message", text: words(ago(50)), session: chat, note: true },
      { id: `not-begun.${Date.parse(ago(3))}`, at: ago(2), from: "taf", kind: "message", text: words(ago(3)), session: chat, note: true },
    ]);
    // At its own time among the rest, in both forms of the thread.
    expect(read.messages.map((m: { at: string }) => m.at)).toEqual(read.messages.map((m: { at: string }) => m.at).sort());
    expect(read.messages.findIndex((m: { text: string }) => m.text === "Two refunds.")).toBe(2);
    expect(read.items.filter((i: { message?: { note?: boolean } }) => i.message?.note).map((i: { message: { id: string } }) => i.message.id)).toEqual(shown.map((m: { id: string }) => m.id));
    expect((await thread("de")).messages.at(-2).text).toMatch(/^Lauf .* übersprungen: tafs konnte ihn nicht rechtzeitig starten/);
    // One chat of it is that chat alone.
    const one = await call(w, "GET", `/v1/tafs/${RAE}/conversation/${chat}`, { token: "ana" });
    expect(one.body.messages.map((m: { text: string }) => m.text)).toEqual(["Any news?"]);
    // Not read, or not in time, the chat is whole without it.
    for (const scheduleFirings of [async () => { throw new Error("kiff/agents is down"); }, () => new Promise<never>(() => {})]) {
      w.agents.api.scheduleFirings = scheduleFirings;
      expect((await thread()).messages.map((m: { text: string }) => m.text)).toEqual(read.messages.filter((m: { note?: boolean }) => !m.note).map((m: { text: string }) => m.text));
    }
  });

  it("reads the taf's runs and chats, oldest first, with each run's instruction marked", async () => {
    const w = world();
    const run = await jobRun(w, new Date(NOW.getTime() - 3 * 3600_000), "Refunded 3 orders.");
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Why was order 7 held?", ANA);
    w.agents.say(chat, "It was over the Card's $50.");
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.messages.map((m: { from: string; kind: string; text: string }) => [m.from, m.kind, m.text])).toEqual([
      ["owner", "kickoff", "Work the refund queue."],
      ["taf", "message", "Refunded 3 orders."],
      ["owner", "message", "Why was order 7 held?"],
      ["taf", "message", "It was over the Card's $50."],
    ]);
    expect(r.body.messages[0].session).toBe(run.session);
  });

  it("keeps how long the taf worked on a run, on its first message, and the tools it called, by name only (kiff/tafs#285)", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund the last order", ANA);
    const list = w.agents.events.get(chat.session)!;
    const at = (s: number) => new Date(NOW.getTime() - 3600_000 + s * 1000).toISOString();
    const usage = (s: number, waited: object[]) =>
      list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: at(s), kind: "usage", body: { cost_micro_usd: 1, timing: { ms: 900, waited } } });
    usage(2, []);
    usage(7, [{ tool: "get_order", ms: 300, is_error: true, input_hash: "o42" }]);
    usage(12, [{ tool: "get_order", ms: 200, input_hash: "o42" }, { tool: "create_refund", ms: 900, result_bytes: 40 }]);
    w.agents.say(chat, "Refunded $20.", at(12));
    w.agents.say(chat, "Anything else?", at(14));
    // Why the first try failed, as the stream kept it (stream.test.ts): the thread says it on that step.
    await w.coach.put(stepWhyKey("t_acme", chat.id), [{ call: "c1", tool: "get_order", why: "The order wasn't found." }], new Date(NOW.getTime() + 3600_000));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const [, refunded, after] = r.body.messages;
    expect(refunded.text).toBe("Refunded $20.");
    // The whole run, on its first message, where the app's work block sat (the 845 test): from
    // the owner's message to the run's last words. A failed step says `failed` and why (gap 9).
    // The order look-up failed once and was retried: the owner sees the retry's outcome, not the failure.
    expect(refunded.work).toEqual({ ms: 14_000, steps: [{ tool: "get_order" }, { tool: "create_refund" }] });
    expect(after.work).toBeUndefined(); // the run's work is shown once
    expect(JSON.stringify(r.body)).not.toContain("result_bytes");
  });

  it("says a connection the server refused on its message, with the reason and what to do next, even when a later read folds the step", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Get my unused labels refunded", ANA);
    const list = w.agents.events.get(chat.session)!;
    const at = (s: number) => new Date(NOW.getTime() - 3600_000 + s * 1000).toISOString();
    list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: at(9), kind: "usage", body: { cost_micro_usd: 1, timing: { ms: 900, waited: [
      { tool: "planque", ms: 300, is_error: true, input_hash: "a" }, { tool: "planque", ms: 200, input_hash: "b" },
    ] } } });
    w.agents.say(chat, "Shippo's sign-in isn't set up here. I can connect it with its key.", at(12));
    const next = "Next: ask Coach to connect Shippo with its key instead, or to use another app.";
    await w.coach.put(stepWhyKey("t_acme", chat.id), [{ call: "c1", tool: "planque", why: "Coach couldn't connect Shippo yet", refusal: "managed sign-in isn't set up for this app",
      refused: { vendor: "Shippo", reason: "Why: managed sign-in isn't set up for this app", next } }], new Date(NOW.getTime() + 3600_000));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const said = r.body.messages.find((m: { from: string }) => m.from === "taf");
    expect(said.refused).toEqual({ words: "Coach couldn't connect Shippo yet", why: "Why: managed sign-in isn't set up for this app", next });
    // The catalog read went through after it: the refused step folds away, the message still says it once.
    expect(said.work.steps).toEqual([{ tool: "planque", words: expect.any(String) }]);
    expect(JSON.stringify(said.work)).not.toContain("refused");
    // Connected since in the same run: nothing is said.
    await w.coach.put(stepWhyKey("t_acme", chat.id), [{ call: "c1", tool: "planque", why: "Coach couldn't connect Shippo yet",
      refused: { vendor: "Shippo", next }, resolved: true }], new Date(NOW.getTime() + 3600_000));
    const again = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(again.body.messages.find((m: { from: string }) => m.from === "taf").refused).toBeUndefined();
    // Connected in a later turn of the same chat (21 Nov, the emulator's Calendar): the earlier run's refusal is past too.
    // One connected before that run started isn't.
    await w.coach.put(stepWhyKey("t_acme", chat.id), [{ call: "c1", tool: "planque", why: "Coach couldn't connect Shippo yet",
      refused: { vendor: "Shippo", reason: "Why: managed sign-in isn't set up for this app", next } }], new Date(NOW.getTime() + 3600_000));
    const connectedAt = async (iso: string) => {
      await w.coach.put(`t_acme#coach-connected#${chat.session}`, [{ vendor: "Shippo", at: iso }], new Date(NOW.getTime() + 3600_000));
      const read = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
      return read.body.messages.find((m: { from: string }) => m.from === "taf").refused;
    };
    expect(await connectedAt(at(-60))).toEqual({ words: "Coach couldn't connect Shippo yet", why: "Why: managed sign-in isn't set up for this app", next });
    expect(await connectedAt(at(600))).toBeUndefined();
  });

  it("gives each step its words: KIFF's title for a tool through KIFF, an own tool's by what it does, none for a tool nothing names", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund the last charge", ANA);
    const list = w.agents.events.get(chat.session)!;
    const at = (s: number) => new Date(NOW.getTime() - 3600_000 + s * 1000).toISOString();
    list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: at(9), kind: "usage", body: { cost_micro_usd: 1, timing: { ms: 900, waited: [
      { tool: "list_charges_ijkp", ms: 300 }, { tool: "memory", ms: 20 }, { tool: "get_charge_ijkp", ms: 200, is_error: true },
    ] } } });
    w.agents.say(chat, "Refunded €3.", at(12));
    const people = kiff({ ana: ME });
    let mandatesRead = 0;
    const withCards = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/v1/me/mandates")) {
        mandatesRead++;
        return new Response(JSON.stringify({ mandates: [
          { id: "m1", subject: "rae", active: true, grants: [{ action: "list_charges_ijkp", title: "List your charges" }, { action: "get_charge_ijkp", title: null }] },
          { id: "m2", subject: "someone-else", active: true, grants: [{ action: "memory", title: "Not Rae's" }] },
        ] }), { status: 200 });
      }
      return people(url, init);
    }) as typeof fetch;
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", fetch: withCards });
    expect(r.body.messages[1].work.steps).toEqual([
      { tool: "list_charges_ijkp", words: "List your charges" },
      { tool: "memory", words: "Going through its notes" },
      { tool: "get_charge_ijkp", error: true, failed: true }, // no reason was kept: only that it failed
    ]);
    // Read again soon after: the titles are kept, not asked of KIFF on every read.
    await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", fetch: withCards });
    expect(mandatesRead).toBe(1);
  });

  it("shows the thread when KIFF can't say its tools' titles: the steps just have no words", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund it", ANA);
    const list = w.agents.events.get(chat.session)!;
    list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: new Date(NOW.getTime() - 3590_000).toISOString(), kind: "usage", body: { cost_micro_usd: 1, timing: { ms: 900, waited: [{ tool: "list_charges_ijkp", ms: 300 }] } } });
    w.agents.say(chat, "Done.", new Date(NOW.getTime() - 3589_000).toISOString());
    const people = kiff({ ana: ME });
    const down = (async (url: string, init?: RequestInit) =>
      String(url).endsWith("/v1/me/mandates") ? new Response(JSON.stringify({ error: "down" }), { status: 503 }) : people(url, init)) as typeof fetch;
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", fetch: down });
    expect(r.status).toBe(200);
    expect(r.body.messages[1].work.steps).toEqual([{ tool: "list_charges_ijkp" }]);
  });

  it("splits a run's work at a held call the owner answered: each part on its own message, without the wait (the 859 test)", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund T-5005", ANA);
    const list = w.agents.events.get(chat.session)!;
    const at = (s: number) => new Date(NOW.getTime() - 3600_000 + s * 1000).toISOString();
    const usage = (s: number, ms: number, waited: object[]) =>
      list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: at(s), kind: "usage", body: { cost_micro_usd: 1, timing: { ms, waited } } });
    usage(3, 2000, []);
    usage(10, 3000, [{ tool: "list_charges", ms: 400 }]);
    usage(18, 3000, [{ tool: "get_charge", ms: 300 }]);
    w.agents.say(chat, "Refunding $120 waits for your approval.", at(22));
    // Paused on the held refund; the owner approved 52 s later and the run went on.
    usage(76, 2000, []);
    usage(80, 1000, [{ tool: "get_charge", ms: 200 }]);
    w.agents.say(chat, "Refunded $120.", at(81));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const [, asked, done] = r.body.messages;
    expect(asked.work).toEqual({ ms: 22_000, steps: [{ tool: "list_charges" }, { tool: "get_charge" }] });
    expect(done.work).toEqual({ ms: 7_000, steps: [{ tool: "get_charge" }] });
  });

  it("keeps a part that wrote nothing with the next, less the wait between them", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund T-5005", ANA);
    const list = w.agents.events.get(chat.session)!;
    const at = (s: number) => new Date(NOW.getTime() - 3600_000 + s * 1000).toISOString();
    const usage = (s: number, ms: number, waited: object[]) =>
      list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: at(s), kind: "usage", body: { cost_micro_usd: 1, timing: { ms, waited } } });
    usage(3, 2000, []);
    usage(10, 3000, [{ tool: "list_charges", ms: 400 }]); // then a held call, with no words
    usage(70, 2000, []);
    usage(75, 1000, [{ tool: "get_charge", ms: 200 }]);
    w.agents.say(chat, "Refunded $120.", at(76));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.messages[1].work).toEqual({ ms: 10_000 + 8_000, steps: [{ tool: "list_charges" }, { tool: "get_charge" }] });
  });

  it("splits a run where kiff/agents marks the turn resumed, and shows a call refused back unmade as not made", async () => {
    const w = world();
    const base = RESUMED_SINCE + 3600_000;
    w.at(new Date(base));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund T-5005", ANA);
    const list = w.agents.events.get(chat.session)!;
    const at = (s: number) => new Date(base + s * 1000).toISOString();
    const usage = (s: number, ms: number, timing: object) =>
      list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: at(s), kind: "usage", body: { cost_micro_usd: 1, timing: { ms, ...timing } } });
    usage(3, 2000, { waited: [] });
    usage(10, 3000, { waited: [{ tool: "create_refund", ms: 0, is_error: true, not_made: true }, { tool: "get_charge", ms: 300 }] });
    usage(14, 1000, { waited: [] }); // no calls waited on, yet not resumed: the same part
    w.agents.say(chat, "Refunding $120 waits for your approval.", at(22));
    // The owner approved; the first turn after it waited on the held call, and is marked.
    usage(76, 2000, { resumed: true, waited: [{ tool: "create_refund", ms: 900 }] });
    w.agents.say(chat, "Refunded $120.", at(81));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const [, asked, done] = r.body.messages;
    expect(asked.work).toEqual({ ms: 22_000, steps: [{ tool: "create_refund", not_made: true }, { tool: "get_charge" }] });
    expect(done.work).toEqual({ ms: 7_000, steps: [{ tool: "create_refund" }] });
  });

  it("reads only the latest five runs", async () => {
    const w = world();
    for (let i = 0; i < 7; i++) await jobRun(w, new Date(NOW.getTime() - (10 - i) * 3600_000), `report ${i}`);
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const reports = r.body.messages.filter((m: { from: string }) => m.from === "taf").map((m: { text: string }) => m.text);
    expect(reports).toEqual(["report 2", "report 3", "report 4", "report 5", "report 6"]);
  });

  it("caps the thread to its newest messages", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "first", ANA);
    for (let i = 0; i < CHAT.maxThread + 20; i++) w.agents.say(chat, `answer ${i}`, new Date(NOW.getTime() - 3600_000 + (i + 1) * 1000).toISOString());
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.messages).toHaveLength(CHAT.maxThread);
    expect(r.body.messages.at(-1).text).toBe(`answer ${CHAT.maxThread + 19}`);
  });

  it("keeps a run parked while the person has the app as at work, and one held for the owner as not", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 60_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Drive the app for me", ANA);
    const run = chat as { status: string; requirements?: unknown[] };
    run.status = "PAUSED";
    run.requirements = [{ call_id: "c1", tool: "app_look", input: {}, kind: "event", wait: { grant: "coach-drive", event: "drive.continue", key: "t_acme:d1" } }];
    let r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toEqual({ session: chat.session, run: chat.id, parked: true });
    // Held for the owner's approval as well: that has its own card, so the chat isn't "thinking".
    run.requirements = [...run.requirements, { call_id: "c2", tool: "refund", input: {}, kind: "hold", exception: "exc_1" }];
    r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toBeNull();
    // Continue answered the wait: nothing open, so it isn't parked any more.
    run.requirements = [{ call_id: "c1", tool: "app_look", input: {}, kind: "event", answered: NOW.toISOString(), wait: { grant: "coach-drive", event: "drive.continue", key: "t_acme:d1" } }];
    r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toBeNull();
  });

  it("says a run is at work while its answer isn't in the thread that's served, whenever it ended", async () => {
    // The run answers and ends in the middle of one read of its chat: after the nth time the chat is read.
    const endsAfter = async (path: (session: string) => string, nth: number, end: (w: ReturnType<typeof world>, chat: { id: string; session: string }) => void) => {
      const w = world();
      w.at(new Date(NOW.getTime() - 60_000));
      const chat = await w.agents.api.startRun("t_acme", RAE, "What's still unpaid?", ANA);
      const real = w.agents.api.session.bind(w.agents.api);
      const runs = w.agents.api.getRun.bind(w.agents.api);
      // What's read stays as it was read, as over the network.
      w.agents.api.getRun = async (...a: Parameters<typeof runs>) => structuredClone(await runs(...a));
      let reads = 0;
      w.agents.api.session = async (...a: Parameters<typeof real>) => {
        const got = structuredClone(await real(...a));
        if (a[1] === chat.session && ++reads === nth) end(w, chat);
        return got;
      };
      const read = () => call(w, "GET", path(chat.session), { token: "ana" });
      const first = await read();
      await read(); // a read that needs fewer than nth sees the end here
      return { chat, first, next: await read() };
    };
    const has = (r: { body: { messages: Array<{ text: string }> } }) => r.body.messages.some((m) => m.text === "Two invoices.");
    for (const path of [() => `/v1/tafs/${RAE}/conversation`, (s: string) => `/v1/tafs/${RAE}/conversation/${s}`]) {
      for (const [status, stop] of [["COMPLETED"], ["COMPLETED", "turn_cap"], ["PAUSED"], ["ERROR"]]) {
        const without: number[] = [];
        for (const nth of [1, 2, 3]) {
          const { chat, first, next } = await endsAfter(path, nth, (w, c) => {
            w.agents.say(c as never, "Two invoices.");
            Object.assign(c, { status, ...(stop ? { stop } : {}) });
          });
          if (!has(first)) {
            without.push(nth);
            // What it came to isn't said before its answer is there.
            expect({ nth, status, working: first.body.working, stopped: first.body.stopped, failed: first.body.failed, ended: first.body.ended })
              .toEqual({ nth, status, working: { session: chat.session, run: chat.id } });
          }
          expect(has(next)).toBe(true);
          expect(next.body.working).toBeNull();
        }
        expect(without.length).toBeGreaterThan(1);
      }
    }
  });

  it("says a run is at work that began and ended while its chat was being read", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 60_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "What's still unpaid?", ANA);
    w.agents.say(chat, "Two invoices.");
    (chat as { status: string }).status = "COMPLETED";
    const real = w.agents.api.session.bind(w.agents.api);
    let second: { id: string } | undefined;
    w.agents.api.session = async (...a: Parameters<typeof real>) => {
      const got = structuredClone(await real(...a));
      if (!second) {
        second = await w.agents.api.startRun("t_acme", RAE, "And who owes them?", { ...ANA, session: chat.session } as typeof ANA);
        w.agents.say(second as never, "Lumen and Aster.");
        (second as { status?: string }).status = "COMPLETED";
      }
      return got;
    };
    const first = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(first.body.messages.map((m: { text: string }) => m.text)).not.toContain("Lumen and Aster.");
    expect(first.body.working).toEqual({ session: chat.session, run: second!.id });
    const next = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(next.body.messages.map((m: { text: string }) => m.text)).toContain("Lumen and Aster.");
    expect(next.body.working).toBeNull();
  });

  it("says whether the taf is at work in its latest chat, for the app's thinking and Stop", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 60_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Why was order 7 held?", ANA);
    let r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toEqual({ session: chat.session, run: chat.id });
    w.agents.say(chat, "It was over the Card's $50.");
    (chat as { status: string }).status = "COMPLETED";
    r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toBeNull();
    // kiff/agents not answering about the run reads as not working; the thread still loads.
    (chat as { status: string }).status = "RUNNING";
    w.agents.fail.set("getRun", new Error("down"));
    r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.working).toBeNull();
  });

  it("says when the latest run stopped at a cap, for the app to word", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund every charge this month", ANA);
    Object.assign(w.agents.runs.find((r) => r.id === chat.id)!, { status: "COMPLETED", stop: "cost_cap" });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.capped).toEqual({ run: chat.id, stop: "cost_cap" });
    Object.assign(w.agents.runs.find((r) => r.id === chat.id)!, { stop: "answered" });
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" })).body.capped).toBeUndefined();
  });

  it("says when the latest run stopped without finishing, whichever way, and keeps capped for the caps alone", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund every charge this month", ANA);
    const thread = async () => (await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" })).body;
    for (const stop of ["turn_cap", "cost_cap", "max_token", "refused"]) {
      Object.assign(w.agents.runs.find((r) => r.id === chat.id)!, { status: "COMPLETED", stop });
      const b = await thread();
      expect(b.stopped, stop).toEqual({ run: chat.id, stop });
      expect(b.capped, stop).toEqual(stop.endsWith("_cap") ? { run: chat.id, stop } : undefined);
    }
    // One that answered, or a stop this code doesn't know, has no line to close with.
    for (const stop of ["answered", "something_new"]) {
      Object.assign(w.agents.runs.find((r) => r.id === chat.id)!, { stop });
      expect((await thread()).stopped, stop).toBeUndefined();
    }
  });

  it("says what the owner wrote to the latest run that it hasn't read, while it goes and once it's over", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 60_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    await w.agents.api.steerRun("t_acme", RAE, chat.id, "only the €20 one");
    await w.agents.api.steerRun("t_acme", RAE, chat.id, "and say when it's done");
    const run = w.agents.runs.find((x) => x.id === chat.id)!;
    run.steering![0]!.taken = true;
    run.steering![1]!.at = "2026-10-16T11:59:00.123456789Z"; // as kiff/agents writes it
    let r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toEqual({ session: chat.session, run: chat.id });
    expect(r.body.steering).toEqual({ run: chat.id, status: "PENDING", untaken: [{ text: "and say when it's done", at: "2026-10-16T11:59:00.123Z" }] });
    (run as { status: string }).status = "CANCELLED";
    r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.working).toBeNull();
    expect(r.body.steering).toMatchObject({ status: "CANCELLED", untaken: [{ text: "and say when it's done" }] });
    run.steering![1]!.taken = true;
    r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.steering).toBeNull();
  });

  it("answers another account's taf like a missing one", async () => {
    const w = world();
    expect((await call(w, "GET", `/v1/tafs/${MAX}/conversation`, { token: "ana" })).status).toBe(404);
  });
});

describe("changing a taf", () => {
  it("takes managing that taf in KIFF's answer: an editor changes only the tafs they made, and chats with the rest", async () => {
    const w = world();
    for (const [method, path, body] of [
      ["POST", `/v1/tafs/${RAE}/pause`, undefined],
      ["POST", `/v1/tafs/${RAE}/versions`, { instructions: "x" }],
      ["DELETE", `/v1/tafs/${RAE}/memory/tone`, undefined],
      ["DELETE", `/v1/tafs/${RAE}`, undefined],
    ] as const) {
      const r = await call(w, method, path, { token: "editor", ...(body ? { body } : {}) });
      expect([path, r.status]).toEqual([path, 403]);
    }
    expect(w.agents.calls).toEqual([]);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/pause`, { token: "ana" })).status).toBe(200);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "editor", body: { text: "hi" } })).status).toBe(200);
  });
});

describe("messages", () => {
  it("takes 1 to 2000 characters, from anyone the taf is shared with, whatever their role", async () => {
    const w = world();
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: " " } })).status).toBe(400);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "x".repeat(2001) } })).status).toBe(400);
    expect(w.agents.calls).toEqual([]);
    // A viewer chats too: KIFF's run grant, not their role, says whether the taf is theirs to use.
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "viewer", body: { text: "hi" } })).status).toBe(200);
  });

  it("carries the person's run grant from KIFF, and stops when KIFF says the taf isn't theirs", async () => {
    const w = world();
    let answer: { status: number; body: object } = { status: 200, body: { grant: "krg_u_ana", subject: "u_ana", agent: "rae" } };
    const asked: string[] = [];
    const me = kiff({ ana: ME });
    const fetchFor = (async (url: string, init?: RequestInit) => {
      if (!url.endsWith("/v1/me/run-grants")) return me(url, init);
      asked.push(String(init?.body));
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    }) as typeof fetch;
    // Ana's grant for Rae's KIFF agent goes on her run: kiff/agents takes her from it.
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund 42" }, fetch: fetchFor })).status).toBe(200);
    expect(asked).toEqual([JSON.stringify({ agent: "rae" })]);
    expect(w.agents.runs.at(-1)!.requester).toEqual(ANA.requester);
    // KIFF says the taf isn't shared with her: nothing starts.
    answer = { status: 403, body: { error: "no_access", need: "use" } };
    const runs = w.agents.runs.length;
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund 43", new_chat: true }, fetch: fetchFor });
    expect(r.status).toBe(403);
    expect(w.agents.runs.length).toBe(runs);
    // KIFF gives none for another reason (not yet able to): the run goes as before.
    answer = { status: 404, body: { error: "not found" } };
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Refund 44", new_chat: true }, fetch: fetchFor })).status).toBe(200);
  });

  it("goes into the latest chat while it was active in the last 30 minutes", async () => {
    const w = world();
    w.at(new Date(minutesAgo(20)));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Hello", ANA);
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "And order 9?" } });
    expect(r.body).toMatchObject({ session: chat.session, new_session: false });
    expect(w.agents.runs[0]!.requester).toEqual(ANA.requester);
    // The sent message's id is the one the thread gives it.
    expect(r.body.message).toEqual({ id: `${r.body.run}.in`, at: expect.any(String) });
    const thread = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(thread.body.messages.map((m: { id: string }) => m.id)).toContain(r.body.message.id);
  });

  it("starts a new chat when the latest is older, even after a newer job run", async () => {
    const w = world();
    w.at(new Date(minutesAgo(45)));
    await w.agents.api.startRun("t_acme", RAE, "Hello", ANA);
    await jobRun(w, new Date(minutesAgo(5)), "Refunded 1 order.");
    w.agents.calls.length = 0;
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "What did you just do?" } });
    expect(r.body.new_session).toBe(true);
    expect(w.agents.calls).toEqual([`startRun ${RAE} live`]);
  });

  it("never goes on in another person's chat, nor opens one by its id", async () => {
    const w = world();
    w.at(new Date(minutesAgo(5)));
    const bos = await w.agents.api.startRun("t_acme", RAE, "Bo's question", { requester: { kind: "member", id: "u_bo" } });
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Still there?" } });
    expect(r.body.new_session).toBe(true);
    expect(r.body.session).not.toBe(bos.session);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "hi", session: bos.session } })).status).toBe(404);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${bos.session}`, { token: "ana" })).status).toBe(404);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/chats/${bos.session}/archive`, { token: "ana" })).status).toBe(404);
    const listed = await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" });
    expect(listed.body.chats.map((c: { session: string }) => c.session)).toEqual([r.body.session]);
    const thread = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(thread.body.messages.map((m: { text: string }) => m.text)).not.toContain("Bo's question");
  });

  it("shows the person's own chat in the thread however many other people chat with the taf", async () => {
    const w = world();
    w.at(new Date(minutesAgo(120)));
    await w.agents.api.startRun("t_acme", RAE, "Ana's question", ANA);
    for (let i = 0; i < CHAT.sessionsScanned + 5; i++) {
      w.at(new Date(minutesAgo(100 - i)));
      await w.agents.api.startRun("t_acme", RAE, `others ${i}`, { requester: { kind: "member", id: `u_${i}` } });
    }
    const thread = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(thread.body.messages.map((m: { text: string }) => m.text)).toEqual(["Ana's question"]);
  });

  it("passes on kiff/agents' refusal of an eleventh message in ten minutes, however many chats they start", async () => {
    const w = world();
    for (let i = 0; i < 10; i++) {
      expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: `m${i}` } })).status).toBe(200);
    }
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "one more", new_chat: true } });
    expect(r.status).toBe(429);
    expect(r.body.error).toMatch(/10 messages in 10 minutes/);
  });

  it("says the runtime didn't answer when kiff/agents is down", async () => {
    const w = world();
    w.agents.fail.set("startRun", new Error("connect ETIMEDOUT"));
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "hi" } });
    expect(r.status).toBe(502);
    expect(r.body.error).not.toContain("ETIMEDOUT");
  });
});

describe("memory", () => {
  it("lists the taf's notes, newest first", async () => {
    const w = world();
    w.agents.notes.set(`t_acme|${RAE}`, [
      { agent: RAE, name: "acme", text: "Ask before refunding Acme.", updated: "2026-10-15T09:00:00.123456789Z" },
      { agent: RAE, name: "tone", text: "Short replies.", updated: "2026-10-16T09:00:00Z" },
    ]);
    const r = await call(w, "GET", `/v1/tafs/${RAE}/memory`, { token: "ana" });
    expect(r.body.notes).toEqual([
      { id: "tone", path: "tone", content: "Short replies.", updated_at: "2026-10-16T09:00:00.000Z", scope: "shared" },
      { id: "acme", path: "acme", content: "Ask before refunding Acme.", updated_at: "2026-10-15T09:00:00.123Z", scope: "shared" },
    ]);
  });

  it("shows the person the shared notes and their own, never another person's, and forgets their own apart", async () => {
    const w = world();
    w.agents.notes.set(`t_acme|${RAE}`, [
      { agent: RAE, name: "tone", text: "Short replies.", updated: "2026-10-16T09:00:00Z" },
      { agent: RAE, scope: "member:u_ana", name: "tone", text: "Ana likes bullet points.", updated: "2026-10-16T10:00:00Z" },
      { agent: RAE, scope: "member:u_bo", name: "bo", text: "Bo's own.", updated: "2026-10-16T11:00:00Z" },
    ]);
    const r = await call(w, "GET", `/v1/tafs/${RAE}/memory`, { token: "ana" });
    expect(r.body.notes.map((n: { id: string; scope: string }) => [n.id, n.scope])).toEqual([["@tone", "mine"], ["tone", "shared"]]);
    expect((await call(w, "DELETE", `/v1/tafs/${RAE}/memory/%40tone`, { token: "ana" })).body).toEqual({ forgotten: "@tone" });
    expect(w.agents.calls).toContain(`forget ${RAE} member:u_ana tone`);
    expect(w.agents.notes.get(`t_acme|${RAE}`)!.map((n) => n.text)).toEqual(["Short replies.", "Bo's own."]);
  });

  it("shows the newest notes when there are more than it shows", async () => {
    const w = world();
    w.agents.notes.set(`t_acme|${RAE}`, Array.from({ length: MEMORY.shown + 5 }, (_, i) => ({
      agent: RAE, name: `n${i}`, text: "x", updated: new Date(Date.UTC(2026, 9, 1) + i * 60_000).toISOString(),
    })));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/memory`, { token: "ana" });
    expect(r.body.notes).toHaveLength(MEMORY.shown);
    expect(r.body.notes[0].id).toBe(`n${MEMORY.shown + 4}`);
  });

  it("forgets a note by its name, as the app escapes it, for someone who can manage Cards", async () => {
    const w = world();
    w.agents.notes.set(`t_acme|${RAE}`, [{ agent: RAE, name: "customer prefs/acme", text: "x", updated: "2026-10-16T09:00:00Z" }]);
    expect((await call(w, "DELETE", `/v1/tafs/${RAE}/memory/customer%20prefs%2Facme`, { token: "viewer" })).status).toBe(403);
    const r = await call(w, "DELETE", `/v1/tafs/${RAE}/memory/customer%20prefs%2Facme`, { token: "ana" });
    expect(r.body).toEqual({ forgotten: "customer prefs/acme" });
    expect(w.agents.notes.get(`t_acme|${RAE}`)).toEqual([]);
  });

  it("can't forget another account's note", async () => {
    const w = world();
    expect((await call(w, "DELETE", `/v1/tafs/${MAX}/memory/acme`, { token: "ana" })).status).toBe(404);
    expect(w.agents.calls).toEqual([]);
  });
});

describe("components (kiff/agents#91)", () => {
  it("returns what the agent showed next to the messages, in order, the messages unchanged", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    w.agents.show(chat, { type: "steps", id: "plan", steps: [{ label: "Sign in to Stripe", status: "active" }] }, minutesAgo(59));
    w.agents.say(chat, "Here's the plan.", minutesAgo(58));
    w.agents.show(chat, { type: "approval", id: "connect-stripe", grant: "grt_1" }, minutesAgo(57));
    w.agents.show(chat, { type: "steps", id: "plan", steps: [{ label: "Sign in to Stripe", status: "done" }] }, minutesAgo(56));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.messages.map((m: { text: string }) => m.text)).toEqual(["Connect my Stripe", "Here's the plan."]);
    expect(r.body.components.map((c: { component: { id: string } }) => c.component.id)).toEqual(["plan", "connect-stripe", "plan"]);
    expect(r.body.components[0]).toMatchObject({ session: chat.session, run: chat.id });
    expect(r.body.components[2].component.steps[0].status).toBe("done");
  });

  it("marks an approval card whose connection tafs cloud saw connected, so it never repeats the connection's text", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Connect my bank", ANA);
    w.agents.show(chat, { type: "approval", id: "connect", grant: "g_q" }, minutesAgo(59));
    w.agents.show(chat, { type: "approval", id: "card", grant: "g_q", draft: "drf_1" }, minutesAgo(58));
    w.agents.show(chat, { type: "approval", id: "other", grant: "g_other" }, minutesAgo(57));
    await w.coach.put("t_acme#connected#g_q", { vendor: "GitHub", read_only: true }, new Date(NOW.getTime() + 86400_000));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", headers: { "Accept-Language": "fr" } });
    const cards = r.body.components.map((c: { component: Record<string, unknown> }) => c.component);
    // Not that it only reads, though the note says so: that was so at an earlier yes, and nothing here read the connection.
    expect(cards[0].connection).toEqual({ done: true, words: "GitHub est connecté" });
    expect(cards[1]).toMatchObject({ draft: "drf_1", connection: { done: true } });
    expect(cards[2].connection).toBeUndefined();
  });

  // 30 Nov, a test purchase: a note kept before planque named a browser grant by its sites said "<worker host> is
  // connected" on every later card. A note naming a cloud's host is never drawn: the card keeps its own words.
  it("never draws a connected note that names a cloud's host", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Buy the cheapest pens", ANA);
    w.agents.show(chat, { type: "approval", id: "card", grant: "g_b", draft: "drf_1" }, minutesAgo(58));
    await w.coach.put("t_acme#connected#g_b", { vendor: "abc123.lambda-url.eu-west-1.on.aws", read_only: false }, new Date(NOW.getTime() + 86400_000));
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.components[0].component.connection).toBeUndefined();
  });

  it("a taf that shows nothing has no components", async () => {
    const w = world();
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(r.body.components).toEqual([]);
  });
});

describe("stop", () => {
  it("cancels the session's latest run, once; one already over stays as it ended", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    w.agents.calls.length = 0;
    const r = await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: chat.session } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ stopped: true, run: chat.id, status: "CANCELLED" });
    expect(w.agents.calls).toEqual([`cancelRun ${RAE} ${chat.id}`]);
    const again = await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: chat.session } });
    expect(again.body).toEqual({ stopped: false });
  });

  it("needs the right to manage Cards, a session, and one of this taf's", async () => {
    const w = world();
    const mine = await w.agents.api.startRun("t_acme", RAE, "hi", ANA);
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "viewer", body: { session: mine.session } })).status).toBe(403);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: {} })).status).toBe(400);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: theirs.session } })).status).toBe(404);
    expect(w.agents.runs.find((x) => x.id === theirs.id)?.status).toBe("PENDING");
    // Another taf's session on the same account is not this taf's to stop.
    const other = "taf-cccc0000000000000000";
    await w.agents.api.putAgent("t_acme", other, {} as never);
    const sibling = await w.agents.api.startRun("t_acme", other, "hi", ANA);
    w.agents.calls.length = 0;
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: sibling.session } })).status).toBe(404);
    expect(w.agents.calls.filter((c) => c.startsWith("cancelRun"))).toEqual([]);
    expect(w.agents.runs.find((x) => x.id === sibling.id)?.status).toBe("PENDING");
  });
});

describe("steer", () => {
  it("writes to the run at work, which reads it at its next step", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    w.agents.calls.length = 0;
    const r = await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: chat.id, text: "  only the €20 one  " } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ run: chat.id, status: "PENDING" });
    expect(w.agents.calls).toEqual([`steerRun ${RAE} ${chat.id}`]);
    expect(w.agents.runs.find((x) => x.id === chat.id)?.steering?.map((m) => m.text)).toEqual(["only the €20 one"]);
  });

  it("never writes to another person's run", async () => {
    const w = world();
    const bos = await w.agents.api.startRun("t_acme", RAE, "Work the queue", { requester: { kind: "member", id: "u_bo" } });
    expect((await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: bos.id, text: "stop that" } })).status).toBe(404);
    expect(w.agents.runs.find((x) => x.id === bos.id)?.steering).toBeUndefined();
    // Nor stops it: Bo's session isn't Ana's to read, and kiff/agents refuses his run to her.
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: bos.session } })).status).toBe(404);
    expect(w.agents.runs.find((x) => x.id === bos.id)?.status).toBe("PENDING");
  });

  it("says a run that ended is over, so the app sends it as a new message", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "hi", ANA);
    (w.agents.runs.find((x) => x.id === chat.id) as { status: string }).status = "COMPLETED";
    const r = await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: chat.id, text: "and the other one" } });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("send it as a new message");
  });

  it("needs a run, a message, and one of this taf's runs; it is part of a person's chat, whatever their role", async () => {
    const w = world();
    const mine = await w.agents.api.startRun("t_acme", RAE, "hi", ANA);
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "viewer", body: { run: mine.id, text: "x" } })).status).toBe(200);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { text: "x" } })).status).toBe(400);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: mine.id, text: " " } })).status).toBe(400);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: theirs.id, text: "x" } })).status).toBe(404);
    expect(w.agents.runs.find((x) => x.id === theirs.id)?.steering).toBeUndefined();
  });
});

describe("steer with hold: tafs cloud holds what the run doesn't take (docs/chat.md)", () => {
  const steer = (w: ReturnType<typeof world>, run: string, text: string, now?: Date) =>
    call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run, text, hold: true }, now });
  const conversation = (w: ReturnType<typeof world>) => call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
  /** One chat of the thread, as the app reads it when it's open. */
  const chatRead = (w: ReturnType<typeof world>, session: string) => call(w, "GET", `/v1/tafs/${RAE}/conversation/${session}`, { token: "ana" });
  const full = () => new AgentsError(409, "the run holds as many messages as it takes while it goes", undefined, "steering_full");
  const status = (w: ReturnType<typeof world>, id: string, to: string) => { (w.agents.runs.find((x) => x.id === id) as { status: string }).status = to; };
  /** The newest run, and the last message in a chat, as the fake keeps them. */
  const newest = (w: ReturnType<typeof world>) => w.agents.runs[0]!;
  /** What kiff/agents was handed last in a chat, as the person wrote it: each message also carries the reply-language line. */
  const handed = (w: ReturnType<typeof world>, session: string) => (w.agents.events.get(session)?.at(-1)?.body as { text?: string } | undefined)?.text;
  const lastSaid = (w: ReturnType<typeof world>, session: string) => { const t = handed(w, session); return t === undefined ? t : ownerWords(t); };
  const started = (w: ReturnType<typeof world>) => w.agents.calls.filter((x) => x.startsWith("startRun"));
  /** The runs of one chat, as kiff/agents keeps them. */
  const runsIn = (w: ReturnType<typeof world>, session: string) => w.agents.runs.filter((x) => x.session === session);

  // A run that waits for its owner's yes reads nothing until it goes on, and the chat is neither at work nor over: an app that
  // reads a chat only while its run is at work would show the message, and never the answer that comes after the yes.
  it("says what the owner wrote to a run that waits for their approval, which hasn't read it", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 60_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Refund the last order", ANA);
    Object.assign(w.agents.runs.find((x) => x.id === chat.id)!, { status: "PAUSED", requirements: [{ call_id: "c1", tool: "refund", input: {}, kind: "hold", exception: "exc_1" }] });
    w.at(NOW);
    expect((await steer(w, chat.id, "And tell them it's on its way")).status).toBe(200);
    const { body } = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(body.working).toBeNull();
    expect(body.steering).toEqual({ run: chat.id, status: "PAUSED", untaken: [{ text: "And tell them it's on its way", at: expect.any(String) }] });
    contract("conversation-waiting-unread", "GET /v1/tafs/{id}/conversation while its run waits for its owner's approval and hasn't read what they wrote meanwhile: `steering` with the run PAUSED and the message in `untaken`, and `working` null. The answer comes once the run goes on, so an app goes on reading this chat.", body);
  });

  it("sends a message the run didn't take as the next message at once, when the run is over", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    status(w, chat.id, "COMPLETED");
    w.agents.calls.length = 0;
    const r = await steer(w, chat.id, "  and the other one  ");
    expect(r.status).toBe(202);
    const next = newest(w);
    expect(r.body).toEqual({ sent: { run: next.id, session: chat.session } });
    expect(started(w)).toEqual([`startRun ${RAE} ${chat.session}`]);
    expect(lastSaid(w, chat.session)).toBe("and the other one");
    // The next message says the reply-language rule too: the person may switch language mid-chat.
    expect(handed(w, chat.session)).toBe(withReplyLanguage("and the other one", "en", { told: "en" }));
    expect((await conversation(w)).body.steering?.held).toBeUndefined();
  });

  it("tells a taf that waits for its Start that it hasn't started, in every message, and no other taf", async () => {
    const START = "[tafs start] The person hasn't started you yet";
    for (const waits of [true, false]) {
      const w = world();
      if (waits) w.tafs.held.set(`t_acme#${RAE}`, { ...w.tafs.held.get(`t_acme#${RAE}`)!, waits: true });
      const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
      status(w, chat.id, "COMPLETED");
      expect((await steer(w, chat.id, "and the other one")).status).toBe(202);
      expect(handed(w, chat.session)!.includes(START)).toBe(waits);
      expect(lastSaid(w, chat.session)).toBe("and the other one");
    }
  });

  it("sends the next message with the taf's own credit use when KIFF's period is read", async () => {
    forgetOwnCredits();
    const w = world();
    const base = kiff({ ana: ME, viewer: VIEWER, approver: APPROVER, editor: EDITOR });
    const credits = { period: { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" }, current: true, credits: 40, runs: 3, setup: { credits: 0, runs: 0 }, free: {},
      by_agent: [{ agent: "rae", runtime_agent: RAE, credits: 40, runs: 3 }] };
    const withCredits = (async (url: string, init?: RequestInit) =>
      String(url).includes("/v1/me/usage/credits") ? new Response(JSON.stringify(credits), { status: 200 }) : base(url, init)) as unknown as typeof fetch;
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    status(w, chat.id, "COMPLETED");
    const r = await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: chat.id, text: "how many credits so far?", hold: true }, fetch: withCredits });
    expect(r.status).toBe(202);
    expect(handed(w, chat.session)).toContain("[tafs usage] Your own credit use, as tafs cloud counts it: 40 credits over 3 runs this period");
    expect(lastSaid(w, chat.session)).toBe("how many credits so far?");
    forgetOwnCredits();
  });

  it("holds a message while the run is full, joins a second, and sends both once the run is over", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    w.agents.calls.length = 0;
    w.agents.fail.set("steerRun", full());
    let r = await steer(w, chat.id, "only the €20 one");
    expect(r.status).toBe(202);
    expect(r.body.held).toMatchObject({ text: "only the €20 one" });
    w.agents.fail.set("steerRun", full());
    r = await steer(w, chat.id, "and say when it's done");
    expect(r.body.held).toMatchObject({ text: "only the €20 one\n\nand say when it's done" });
    // While the run works, it waits, and the thread says so.
    let c = await conversation(w);
    expect(c.body.working).toEqual({ session: chat.session, run: chat.id });
    expect(c.body.steering).toMatchObject({ run: chat.id, held: { text: "only the €20 one\n\nand say when it's done" } });
    expect(started(w)).toEqual([]);
    // Once it's over, the next read sends it, once, as the person's next message in that chat.
    status(w, chat.id, "COMPLETED");
    const [a, b] = await Promise.all([conversation(w), conversation(w)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(started(w)).toEqual([`startRun ${RAE} ${chat.session}`]);
    expect(lastSaid(w, chat.session)).toBe("only the €20 one\n\nand say when it's done");
    c = await conversation(w);
    expect(c.body.steering?.held).toBeUndefined();
  });

  it("sends what a run never read as the next message, once it's over", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const r = await steer(w, chat.id, "only the €20 one");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ run: chat.id, status: "PENDING" });
    status(w, chat.id, "COMPLETED");
    w.agents.calls.length = 0;
    const c = await conversation(w);
    expect(started(w)).toEqual([`startRun ${RAE} ${chat.session}`]);
    expect(lastSaid(w, chat.session)).toBe("only the €20 one");
    expect(c.body.steering?.untaken ?? []).toEqual([]);
    // Dealt with once: another read sends nothing more.
    await conversation(w);
    expect(started(w)).toHaveLength(1);
  });

  it("doesn't send what a stopped run never read, nor what waited for it: the thread says why", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    expect((await steer(w, chat.id, "only the €20 one")).status).toBe(200);
    w.agents.fail.set("steerRun", full());
    expect((await steer(w, chat.id, "and say when it's done")).status).toBe(202);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: chat.session } })).body.stopped).toBe(true);
    w.agents.calls.length = 0;
    const c = await conversation(w);
    expect(started(w)).toEqual([]);
    expect(c.body.steering).toMatchObject({
      run: chat.id, status: "CANCELLED", untaken: [],
      not_sent: [
        { text: "only the €20 one", why: "You stopped it before it read this." },
        { text: "and say when it's done", why: "You stopped it before it read this." },
      ],
    });
    expect(c.body.steering.held).toBeUndefined();
  });

  it("keeps a held message when the send fails, and sends it on a later read", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    w.agents.fail.set("steerRun", full());
    await steer(w, chat.id, "only the €20 one");
    status(w, chat.id, "COMPLETED");
    w.agents.fail.set("startRun", new AgentsError(429, "too many messages"));
    let c = await conversation(w);
    expect(c.status).toBe(200);
    expect(c.body.steering?.held).toMatchObject({ text: "only the €20 one" });
    c = await conversation(w);
    expect(lastSaid(w, chat.session)).toBe("only the €20 one");
    expect(c.body.steering?.held).toBeUndefined();
  });

  it("keeps what waits per chat: each chat's held words go into that chat only, once its own run is over", async () => {
    const w = world();
    const a = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const b = await w.agents.api.startRun("t_acme", RAE, "Draft the replies", ANA);
    expect(a.session).not.toBe(b.session);
    w.agents.fail.set("steerRun", full());
    expect((await steer(w, a.id, "for the queue")).body.held).toMatchObject({ text: "for the queue" });
    w.agents.fail.set("steerRun", full());
    expect((await steer(w, b.id, "for the replies")).body.held).toMatchObject({ text: "for the replies" });
    // B's run is over, A's still works: only B's words go, into B.
    status(w, b.id, "COMPLETED");
    w.agents.calls.length = 0;
    await conversation(w);
    expect(started(w)).toEqual([`startRun ${RAE} ${b.session}`]);
    expect(lastSaid(w, b.session)).toBe("for the replies");
    expect(lastSaid(w, a.session)).toBe("Work the queue");
    expect((await chatRead(w, a.session)).body.steering).toMatchObject({ run: a.id, held: { text: "for the queue" } });
    // A's run is over: a read of B's chat settles B's only; A's goes on a read of A's chat.
    status(w, a.id, "COMPLETED");
    status(w, newest(w).id, "COMPLETED");
    w.agents.calls.length = 0;
    await chatRead(w, b.session);
    expect(started(w)).toEqual([]);
    const read = await chatRead(w, a.session);
    expect(started(w)).toEqual([`startRun ${RAE} ${a.session}`]);
    expect(lastSaid(w, a.session)).toBe("for the queue");
    expect(read.body.steering?.held).toBeUndefined();
  });

  it("deals with every chat written to with hold: steering A then B still sends what A's run never read", async () => {
    const w = world();
    const a = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const b = await w.agents.api.startRun("t_acme", RAE, "Draft the replies", ANA);
    expect((await steer(w, a.id, "only the €20 one")).status).toBe(200);
    expect((await steer(w, b.id, "sign them Ana")).status).toBe(200);
    status(w, a.id, "COMPLETED");
    w.agents.calls.length = 0;
    await conversation(w);
    expect(started(w)).toEqual([`startRun ${RAE} ${a.session}`]);
    expect(lastSaid(w, a.session)).toBe("only the €20 one");
    // B's run still works: its unread message waits for it.
    expect(lastSaid(w, b.session)).toBe("Draft the replies");
    status(w, b.id, "COMPLETED");
    w.agents.calls.length = 0;
    await conversation(w);
    expect(started(w)).toEqual([`startRun ${RAE} ${b.session}`]);
    expect(lastSaid(w, b.session)).toBe("sign them Ana");
  });

  it("sends what each chat's run never read into that chat only, when both are over at a read of one", async () => {
    const w = world();
    const a = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const b = await w.agents.api.startRun("t_acme", RAE, "Draft the replies", ANA);
    expect((await steer(w, a.id, "only the €20 one")).status).toBe(200);
    expect((await steer(w, b.id, "sign them Ana")).status).toBe(200);
    status(w, a.id, "COMPLETED");
    status(w, b.id, "COMPLETED");
    w.agents.calls.length = 0;
    await chatRead(w, b.session);
    expect(started(w)).toEqual([`startRun ${RAE} ${b.session}`]);
    expect(lastSaid(w, b.session)).toBe("sign them Ana");
    await chatRead(w, a.session);
    expect(started(w)).toEqual([`startRun ${RAE} ${b.session}`, `startRun ${RAE} ${a.session}`]);
    expect(lastSaid(w, a.session)).toBe("only the €20 one");
  });

  it("sends a chat's next message once: one written while it goes waits for that answer", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    w.agents.fail.set("steerRun", full());
    await steer(w, chat.id, "only the €20 one");
    status(w, chat.id, "COMPLETED");
    // kiff/agents takes a moment to start the next run: the person writes again meanwhile.
    const start = w.agents.api.startRun;
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    let waiting = 0;
    w.agents.api.startRun = async (...args: Parameters<typeof start>) => { waiting++; await gate; return start(...args); };
    const read = chatRead(w, chat.session);
    while (waiting === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    const r = await steer(w, chat.id, "and say when it's done");
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ held: { text: "and say when it's done", at: NOW.toISOString() } });
    open();
    await read;
    w.agents.api.startRun = start;
    expect(waiting).toBe(1);
    expect(runsIn(w, chat.session)).toHaveLength(2);
    expect(lastSaid(w, chat.session)).toBe("only the €20 one");
    // That answer over, the second goes.
    status(w, newest(w).id, "COMPLETED");
    await chatRead(w, chat.session);
    expect(runsIn(w, chat.session)).toHaveLength(3);
    expect(lastSaid(w, chat.session)).toBe("and say when it's done");
  });

  it("keeps a run of the chat that's still at work: what it never reads goes once it's over", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    expect((await steer(w, chat.id, "only the €20 one")).status).toBe(200);
    status(w, chat.id, "COMPLETED");
    // As this read finds the run over, the person starts the next one and writes to it: the read is from just before.
    const session = w.agents.api.session;
    let steered: number | undefined;
    w.agents.api.session = async (...args: Parameters<typeof session>) => {
      const read = await session(...args);
      const before = { ...read, events: [...read.events] };
      if (steered === undefined) {
        steered = 0;
        const next = await w.agents.api.startRun("t_acme", RAE, "And the refunds", { ...ANA, session: chat.session });
        steered = (await steer(w, next.id, "skip the €5 ones")).status;
      }
      return before;
    };
    await chatRead(w, chat.session);
    w.agents.api.session = session;
    expect(steered).toBe(200);
    expect(lastSaid(w, chat.session)).toBe("only the €20 one");
    // Every run of the chat over: what the next one never read goes too.
    for (const r of runsIn(w, chat.session)) status(w, r.id, "COMPLETED");
    await chatRead(w, chat.session);
    expect(lastSaid(w, chat.session)).toBe("skip the €5 ones");
  });

  it("keeps a chat's next message claimed once it went: a read from before the send sends nothing", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    w.agents.fail.set("steerRun", full());
    await steer(w, chat.id, "only the €20 one");
    status(w, chat.id, "COMPLETED");
    // This read finds the run over, then waits: another read sends meanwhile, and the person writes again.
    const session = w.agents.api.session;
    let meanwhile: { said?: string; held?: unknown } | undefined;
    w.agents.api.session = async (...args: Parameters<typeof session>) => {
      const read = await session(...args);
      if (meanwhile) return read;
      meanwhile = {};
      const before = { ...read, events: [...read.events] };
      await chatRead(w, chat.session);
      meanwhile.said = lastSaid(w, chat.session);
      meanwhile.held = (await steer(w, chat.id, "and say when it's done")).body;
      return before;
    };
    await chatRead(w, chat.session);
    w.agents.api.session = session;
    expect(meanwhile).toEqual({ said: "only the €20 one", held: { held: { text: "and say when it's done", at: NOW.toISOString() } } });
    expect(runsIn(w, chat.session)).toHaveLength(2);
    expect((await chatRead(w, chat.session)).body.steering?.held).toMatchObject({ text: "and say when it's done" });
  });

  it("sends what a run never read once when the first send fails: the retry doesn't repeat it", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    expect((await steer(w, chat.id, "only the €20 one")).status).toBe(200);
    status(w, chat.id, "COMPLETED");
    w.agents.fail.set("startRun", new AgentsError(429, "too many messages"));
    let c = await conversation(w);
    expect(c.status).toBe(200);
    expect(runsIn(w, chat.session)).toHaveLength(1);
    // It waits, shown once: as held, no longer as unread.
    expect(c.body.steering).toMatchObject({ run: chat.id, untaken: [], held: { text: "only the €20 one" } });
    c = await conversation(w);
    expect(runsIn(w, chat.session)).toHaveLength(2);
    expect(lastSaid(w, chat.session)).toBe("only the €20 one");
    expect(c.body.steering?.held).toBeUndefined();
    status(w, newest(w).id, "COMPLETED");
    await conversation(w);
    expect(runsIn(w, chat.session)).toHaveLength(2);
  });

  it("refuses, whole and with words, a message that would make what waits more than one message: nothing is cut", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const first = "a".repeat(1500), second = "b".repeat(1500);
    w.agents.fail.set("steerRun", full());
    expect((await steer(w, chat.id, first)).body.held).toMatchObject({ text: first });
    w.agents.fail.set("steerRun", full());
    const r = await steer(w, chat.id, second);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: HELD_FULL_WORDS, code: "held_full", held: { text: first } });
    expect(HELD_FULL_WORDS).toBe("Up to 10 messages, 2,000 characters in all, can wait for the taf. Send this once it's done.");
    // What waits is unchanged, and goes whole.
    expect((await conversation(w)).body.steering?.held).toMatchObject({ text: first });
    status(w, chat.id, "COMPLETED");
    await conversation(w);
    expect(lastSaid(w, chat.session)).toBe(first);
  });

  it("holds what joins to exactly one message's worth, and sends it as one", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const first = "a".repeat(999), second = "b".repeat(999);
    w.agents.fail.set("steerRun", full());
    await steer(w, chat.id, first);
    w.agents.fail.set("steerRun", full());
    const r = await steer(w, chat.id, second);
    expect(r.status).toBe(202);
    expect(r.body.held.text).toHaveLength(CHAT.maxText);
    status(w, chat.id, "COMPLETED");
    await conversation(w);
    expect(lastSaid(w, chat.session)).toBe(`${first}\n\n${second}`);
    expect(runsIn(w, chat.session)).toHaveLength(2);
  });

  it("holds at most ten messages in a chat", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    for (let i = 1; i <= 10; i++) {
      w.agents.fail.set("steerRun", full());
      expect((await steer(w, chat.id, `note ${i}`)).status).toBe(202);
    }
    w.agents.fail.set("steerRun", full());
    const r = await steer(w, chat.id, "note 11");
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("held_full");
    expect(r.body.held.text).toBe(Array.from({ length: 10 }, (_, i) => `note ${i + 1}`).join("\n\n"));
  });

  it("sends what waits whole, in order: what doesn't fit one message goes as the next, never cut", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    const unread = "a".repeat(1500), later = "b".repeat(1500);
    expect((await steer(w, chat.id, unread)).status).toBe(200);
    w.agents.fail.set("steerRun", full());
    expect((await steer(w, chat.id, later)).body.held).toMatchObject({ text: later });
    status(w, chat.id, "COMPLETED");
    let c = await conversation(w);
    expect(lastSaid(w, chat.session)).toBe(unread);
    expect(c.body.steering).toMatchObject({ run: newest(w).id, held: { text: later } });
    // The answer is over: the rest goes as the next message.
    status(w, newest(w).id, "COMPLETED");
    c = await conversation(w);
    expect(lastSaid(w, chat.session)).toBe(later);
    expect(c.body.steering?.held).toBeUndefined();
    expect(runsIn(w, chat.session)).toHaveLength(3);
  });

  it("sends a message written after the stop as the next message: only what was written for the stopped run isn't sent", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    w.agents.fail.set("steerRun", full());
    expect((await steer(w, chat.id, "and say when it's done")).status).toBe(202);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/stop`, { token: "ana", body: { session: chat.session } })).body.stopped).toBe(true);
    expect((await chatRead(w, chat.session)).body.steering?.not_sent).toEqual([{ text: "and say when it's done", at: NOW.toISOString(), why: NOT_SENT_WORDS.stopped }]);
    // The app hadn't seen the run end: it writes to the stopped run, a minute after the stop.
    w.agents.calls.length = 0;
    const r = await steer(w, chat.id, "do the €40 one instead", new Date(NOW.getTime() + 60_000));
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ sent: { run: newest(w).id, session: chat.session } });
    expect(started(w)).toEqual([`startRun ${RAE} ${chat.session}`]);
    // Only the new words: what was written for the stopped run never goes.
    expect(lastSaid(w, chat.session)).toBe("do the €40 one instead");
    status(w, newest(w).id, "COMPLETED");
    await conversation(w);
    expect(runsIn(w, chat.session)).toHaveLength(2);
  });

  it("without hold, nothing changes: a run that took nothing is 409, and the app keeps its own queue", async () => {
    const w = world();
    const chat = await w.agents.api.startRun("t_acme", RAE, "Work the queue", ANA);
    status(w, chat.id, "COMPLETED");
    w.agents.calls.length = 0;
    const r = await call(w, "POST", `/v1/tafs/${RAE}/steer`, { token: "ana", body: { run: chat.id, text: "and the other one" } });
    expect(r.status).toBe(409);
    expect(started(w)).toEqual([]);
    expect((await conversation(w)).body.steering).toBeNull();
  });
});

describe("A question that ran out: Do it now and Leave it", () => {
  const BO = { ...APPROVER }, LATE = { id: "exc_1", subject: "rae", kind: "hold", action: "refund", status: "expired", title: "Refund a payment", moves: { read: true, minor: 12000, currency: "EUR", scale: 2, text: "€120.00" }, amount_text: "€120.00",
    arguments: { amount: 12000 }, created_at: "2026-10-16T06:01:00Z", expires_at: "2026-10-16T06:11:00Z" };
  const started = (w: World) => w.agents.calls.filter((x) => x.startsWith("startRun"));
  /** The people's KIFF, with its closed and its waiting questions. */
  function withLapsed(lapsed: object[] | number, held: object[] = [], asked: string[] = []) {
    const people = kiff({ ana: ME, viewer: VIEWER, approver: BO, both: { ...ME, subject: "u_di", capabilities: ["read", "holds.answer"] }, key: { ...BO, api_key: true } });
    return (async (url: string, init?: RequestInit) => {
      const at = new URL(String(url));
      asked.push(`${init?.method ?? "GET"} ${at.pathname}${at.search}`);
      if (at.pathname !== "/v1/me/card-exceptions") return people(url, init);
      const list = at.searchParams.get("status") === "expired" ? lapsed : held;
      return typeof list === "number" ? new Response("{}", { status: list }) : new Response(JSON.stringify({ exceptions: list }));
    }) as typeof fetch;
  }
  const press = (w: World, does: string, token = "approver", fetch = withLapsed([LATE]), id = "exc_1") => call(w, "POST", `/v1/tafs/${RAE}/holds/${id}/${does}`, { token, body: {}, fetch });

  // Conditions 2 and 3: no yes is sent; that taf alone, as its person, with the work by name and none of the old call's arguments.
  it("starts that taf with that one piece of work, as the person who pressed, and sends no yes", async () => {
    const w = world(), asked: string[] = [];
    const r = await press(w, "again", "approver", withLapsed([LATE], [], asked));
    expect(r.status).toBe(200);
    expect(started(w)).toHaveLength(1);
    const run = w.agents.runs.at(-1)!, input = w.agents.saids.at(-1)!.text;
    expect(r.body).toEqual({ session: run.session, run: run.id });
    expect(run).toMatchObject({ agent: RAE, requester: { kind: "member", id: "u_bo" } });
    expect(input).toContain('"Refund a payment"');
    expect(input).not.toMatch(/120|12000|exc_1/);
    expect(ownerWords(input)).toBe("Do it now: Refund a payment");
    // KIFF is asked who the run acts for, as for any message, and told nothing about the question.
    expect(asked.filter((x) => !x.startsWith("GET "))).toEqual(["POST /v1/me/run-grants"]);
  });

  // Attack: another card waits in the person's chat with that taf. Said there, "Do it now" is kept as that card's answer, sets it
  // aside, and starts nothing of its own; and with a run at work there, it joins that one.
  it("begins its own turn, in a chat of its own, whichever chat the app names", async () => {
    const w = world();
    const chat = (await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "approver", body: { text: "Hello" }, fetch: withLapsed([LATE]) })).body.session;
    const waiting = w.agents.runs.at(-1)!;
    w.agents.cardWaits.run = waiting;
    for (const [id, body] of [["exc_1", {}], ["exc_2", { session: chat, attachments: ["att_1"], text: "Yes" }]] as const) {
      const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/${id}/again`, { token: "approver", body, fetch: withLapsed([{ ...LATE, id }]) });
      expect(r.status).toBe(200);
      expect(started(w).at(-1)).toMatch(new RegExp(`^startRun ${RAE} new`));
      expect(r.body.session).not.toBe(chat);
      expect(r.body.run).not.toBe(waiting.id);
      expect(ownerWords(w.agents.saids.at(-1)!.text)).toBe("Do it now: Refund a payment");
    }
  });

  // Condition 5: once, whoever presses and however often, and each button ends it.
  it("starts one run at most, and either button ends the question", async () => {
    const w = world();
    const both = await Promise.all([press(w, "again"), press(w, "again", "both"), press(w, "again")]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(started(w)).toHaveLength(1);
    expect((await press(w, "leave")).body.code).toBe("ran_out_over");
    // The two at once: one of them holds, and never both.
    const race = world(), ends = await Promise.all([press(race, "again"), press(race, "leave", "both")]);
    expect(ends.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(started(race)).toHaveLength(ends[0].status === 200 ? 1 : 0);
    const left = world();
    expect((await press(left, "leave")).body).toEqual({ left: true });
    expect((await press(left, "again")).status).toBe(409);
    expect(started(left)).toEqual([]);
  });

  // It stands on the list of everybody who may see the taf: each reads it again once one of them has answered. A phone whose
  // person's access isn't kept hears that something changed, and not in which taf.
  it("tells every open screen that the question ended, whichever button ended it", async () => {
    // One change of a taf is told once in a few seconds: each press here comes a minute after the one before.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const does of ["again", "leave"]) {
        vi.setSystemTime(Date.now() + 60_000);
        const w = world(), told: string[] = [];
        const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/${does}`, { token: "approver", body: {}, fetch: withLapsed([LATE]), told });
        expect(r.status, does).toBe(200);
        expect(told.filter((x) => x.includes(" taf ")), does).toEqual(["u_ana taf undefined", `u_bo taf ${RAE}`, "u_cy taf undefined"]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  // Condition 4: only somebody who may answer held calls, and a person; condition 6: only one they see, which KIFF says.
  it("is pressed only by a person who answers held calls, on a question of this taf that they see", async () => {
    const w = world();
    for (const token of ["viewer", "ana", "key"]) for (const does of ["again", "leave"]) expect((await press(w, does, token)).status, `${token} ${does}`).toBe(403);
    expect((await press(w, "again", "approver", withLapsed([]))).status).toBe(409);
    expect((await press(w, "again", "approver", withLapsed([{ ...LATE, subject: "other" }]))).status).toBe(409);
    expect((await press(w, "again", "approver", withLapsed([LATE]), "exc_9")).status).toBe(409);
    expect(started(w)).toEqual([]);
    expect((await press(w, "again")).status).toBe(200);
  });

  // Conditions 1 and 5: nothing starts from one that waits, was asked again, or is a week old; and none when KIFF can't be read.
  it("starts nothing from a question that isn't over, or is gone, or couldn't be read", async () => {
    const w = world();
    const cases: Array<[string, object[] | number, object[]?]> = [["waits", [{ ...LATE, status: "held", expires_at: "2026-10-16T13:00:00Z" }]], ["asked again", [LATE], [{ ...LATE, id: "exc_2", status: "held" }]],
      ["a week old", [{ ...LATE, created_at: "2026-10-09T11:00:00Z", expires_at: "2026-10-09T12:00:00Z" }]], ["unread", 503]];
    for (const [what, lapsed, held] of cases) {
      const r = await press(w, "again", "approver", withLapsed(lapsed, held));
      expect(r.status, what).toBe(what === "unread" ? 502 : 409);
    }
    expect(started(w)).toEqual([]);
    // None of them used it up.
    expect((await press(w, "again")).status).toBe(200);
  });

  it("gives the question back when the taf couldn't be started, and a second try starts one run", async () => {
    const w = world();
    w.agents.fail.set("startRun", new AgentsError(503, "try again"));
    expect((await press(w, "again")).status).toBeGreaterThanOrEqual(500);
    w.agents.fail.clear();
    expect((await press(w, "again")).status).toBe(200);
    expect(w.agents.runs).toHaveLength(1);
  });
});

describe("Allow this from now on, the route (docs/allow-from-now-on.md)", () => {
  /** The people's KIFF, plus the held call, allow-draft and the replay. */
  function withHold(asked: string[]) {
    const people = kiff({ ana: ME, viewer: VIEWER, approver: APPROVER, editor: EDITOR });
    return (async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https:\/\/[^/]+/, "");
      if (path.startsWith("/v1/me/card-exceptions/") || path.includes("/replay")) {
        asked.push(`${init?.method ?? "GET"} ${path}${init?.body ? ` ${String(init.body)}` : ""}`);
        if (path.endsWith("/allow-draft")) {
          const round = JSON.parse(String(init?.body)).round === true;
          return new Response(JSON.stringify({ draft: "drf_1", version: "v1", confirm_key: "critical",
            changes: [{ mandate_id: "m_refunds", kind: "per_action", before: 15000, after: round ? 35000 : 32000, unit: "EUR", rounded: round }], ...(round ? {} : { round: { after: 35000 } }) }), { status: 200 });
        }
        if (path.endsWith("/replay")) return new Response(JSON.stringify({ would_allow: { calls: 0 } }), { status: 200 });
        if (path.endsWith("/exc_1")) return new Response(JSON.stringify({ id: "exc_1", subject: "rae", kind: "hold", status: "held", title: "Refund a payment",
          breaches: [{ mandate_id: "m_refunds", outcome: "per_action_exceeded", quantity: "sum(amount)", unit: "EUR", limit: 15000, draw: 32000 }] }), { status: 200 });
        return new Response("{}", { status: 404 });
      }
      return people(url, init);
    }) as typeof fetch;
  }

  it("answers the offer in the person's language, the exact figure by default", async () => {
    const w = world();
    const asked: string[] = [];
    const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/allow`, { token: "ana", body: {}, fetch: withHold(asked), headers: { "Accept-Language": "fr" } });
    expect(r.status).toBe(200);
    expect(r.body.offer.draft).toBe("drf_1");
    expect(r.body.offer.changes[0].after).toBe(32000);
    expect(r.body.offer.changes[0].words_after.replace(/\s/g, " ")).toBe("Refund a payment : jusqu'à 320 € par appel");
    expect(r.body.offer.round.after).toBe(35000);
    expect(r.body.offer.would.calls).toBe(0);
    expect(r.body.offer.send_held).toBe(true);
    expect(asked).toEqual(["GET /v1/me/card-exceptions/exc_1", "POST /v1/me/card-exceptions/exc_1/allow-draft {}", 'POST /v1/me/agent-drafts/drf_1/replay {"days":30}']);
  });

  it("asks KIFF for the rounded figure on {round: true}, and refuses a round that isn't true or false", async () => {
    const w = world();
    const asked: string[] = [];
    const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/allow`, { token: "ana", body: { round: true }, fetch: withHold(asked) });
    expect(r.body.offer.changes[0]).toMatchObject({ after: 35000, rounded: true });
    expect(asked[1]).toBe('POST /v1/me/card-exceptions/exc_1/allow-draft {"round":true}');
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/allow`, { token: "ana", body: { round: "yes" }, fetch: withHold([]) })).status).toBe(400);
  });

  it("is only for whoever manages the account's Cards, and asks KIFF nothing otherwise", async () => {
    const w = world();
    const asked: string[] = [];
    for (const token of ["viewer", "approver"]) {
      expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/allow`, { token, body: {}, fetch: withHold(asked) })).status).toBe(403);
    }
    expect(asked).toEqual([]);
  });

  it("says why there's no offer for another taf's call, and 404 for a call KIFF doesn't know or another account's taf", async () => {
    const w = world();
    // Rae's held call, asked through a taf of the same account that isn't Rae.
    const other: Taf = { id: "taf-cccc0000000000000000", name: "Cy", job: "refunds", kiffAgent: "cy", nameClaim: "c", created: "2026-10-15T09:00:00Z" };
    w.tafs.held.set(`t_acme#${other.id}`, other);
    const people = withHold([]);
    const cy = (async (url: string, init?: RequestInit) => String(url).endsWith("/v1/me/access")
      ? new Response(JSON.stringify({ agents: { rae: { use: true, manage: true }, cy: { use: true, manage: true } } }), { status: 200 })
      : people(url, init)) as typeof fetch;
    const r = await call(w, "POST", `/v1/tafs/${other.id}/holds/exc_1/allow`, { token: "ana", body: {}, fetch: cy });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ none: "not_yours", words: "This call belongs to another taf." });
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_9/allow`, { token: "ana", body: {}, fetch: withHold([]) })).status).toBe(404);
    expect((await call(w, "POST", `/v1/tafs/${MAX}/holds/exc_1/allow`, { token: "ana", body: {}, fetch: withHold([]) })).status).toBe(404);
  });
});

describe("a held call answered (kiff/tafs#206)", () => {
  it("has the run that paused on it go on, by the held call, without waiting for KIFF's alert", async () => {
    const w = world();
    const run = await w.agents.api.startRun("t_acme", RAE, "Refund pi_1", ANA);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "refund", input: {}, operation: "op1", exception: "exc_1" }],
    });
    w.agents.calls.length = 0;
    const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/continue`, { token: "approver" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ run: run.id, status: "PAUSED" });
    expect(w.agents.calls).toEqual([`continueHeld ${RAE} exc_1`]);
  });

  it("names the chat that asked when the paused run is the answering person's own chat, so the app goes back to it", async () => {
    const w = world();
    const BO = { requester: { kind: "member" as const, id: "u_bo" } };
    const run = await w.agents.api.startRun("t_acme", RAE, "Install version 2", BO);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "version_install", input: {}, operation: "op1", exception: "exc_own" }],
    });
    const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_own/continue`, { token: "approver" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ run: run.id, status: "PAUSED", chat: { taf: RAE, session: run.session } });
  });

  it("names no chat for another person's chat, a trial or a job's run: the app stays on Needs you", async () => {
    const w = world();
    const paused = (id: string, exception: string) => Object.assign(w.agents.runs.find((x) => x.id === id)!, {
      status: "PAUSED", requirements: [{ call_id: "c1", tool: "refund", input: {}, operation: "op1", exception }],
    });
    // Ana's chat, answered by Bo: not even read, since it isn't his.
    const ana = await w.agents.api.startRun("t_acme", RAE, "Refund pi_1", ANA);
    paused(ana.id, "exc_ana");
    const read = w.agents.api.session;
    const sessionsRead: string[] = [];
    w.agents.api.session = async (tenant, id, owner) => { sessionsRead.push(id); return read(tenant, id, owner); };
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_ana/continue`, { token: "approver" })).body).toEqual({ run: ana.id, status: "PAUSED" });
    expect(sessionsRead).not.toContain(ana.session);
    w.agents.api.session = read;
    // Bo's own run, but in a trial: not a chat to go back to.
    const BO = { requester: { kind: "member" as const, id: "u_bo" } };
    const trial = await w.agents.api.startRun("t_acme", RAE, "Try version 2", BO);
    (await w.agents.api.session("t_acme", trial.session)).session.kind = "trial";
    paused(trial.id, "exc_trial");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_trial/continue`, { token: "approver" })).body).toEqual({ run: trial.id, status: "PAUSED" });
    // Bo's own chat, but put away since.
    const away = await w.agents.api.startRun("t_acme", RAE, "Install version 3", BO);
    (await w.agents.api.session("t_acme", away.session)).session.archived = true;
    paused(away.id, "exc_away");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_away/continue`, { token: "approver" })).body).toEqual({ run: away.id, status: "PAUSED" });
    // Bo's own run, but in a session held to what it was opened with (a watch request's), never one of his chats.
    const held = await w.agents.api.startRun("t_acme", RAE, "Watch the refunds", BO);
    (await w.agents.api.session("t_acme", held.session)).session.only = { tools: [] } as never;
    paused(held.id, "exc_only");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_only/continue`, { token: "approver" })).body).toEqual({ run: held.id, status: "PAUSED" });
    // Bo asked for the run, but the session it sits in is another's (a door's): tafs cloud checks the owner itself, even
    // when the session read gives it back.
    const doorOwned = await w.agents.api.startRun("t_acme", RAE, "Answer the door", BO);
    const s = (await w.agents.api.session("t_acme", doorOwned.session)).session;
    s.owner = "door:d_1";
    paused(doorOwned.id, "exc_door");
    const lenient = w.agents.api.session;
    w.agents.api.session = async (tenant, id) => lenient(tenant, id);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_door/continue`, { token: "approver" })).body).toEqual({ run: doorOwned.id, status: "PAUSED" });
    w.agents.api.session = lenient;
    // Bo's own chat, but with another taf: the held call is this taf's, so it names no chat of another's.
    const elsewhere = await w.agents.api.startRun("t_acme", RAE, "Ask Max", BO);
    (await w.agents.api.session("t_acme", elsewhere.session)).session.agent = MAX;
    paused(elsewhere.id, "exc_elsewhere");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_elsewhere/continue`, { token: "approver" })).body).toEqual({ run: elsewhere.id, status: "PAUSED" });
    // A job's run, with no one who asked.
    const job = await w.agents.api.startRun("t_acme", RAE, "Daily refunds");
    paused(job.id, "exc_job");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_job/continue`, { token: "approver" })).body).toEqual({ run: job.id, status: "PAUSED" });
  });

  it("reads the run again when kiff/agents' continue answers without its session, and still names the chat that asked", async () => {
    const w = world();
    const BO = { requester: { kind: "member" as const, id: "u_bo" } };
    const run = await w.agents.api.startRun("t_acme", RAE, "Install version 2", BO);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "version_install", input: {}, operation: "op1", exception: "exc_x" }],
    });
    const whole = w.agents.api.continueHeld;
    w.agents.api.continueHeld = async (tenant, agent, exception) => {
      const r = await whole(tenant, agent, exception);
      return { id: r.id, status: r.status } as typeof r;
    };
    const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_x/continue`, { token: "approver" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ run: run.id, status: "PAUSED", chat: { taf: RAE, session: run.session } });

    // Unread, the run goes on all the same, and no chat is named.
    w.agents.fail.set("getRun", new Error("down"));
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, { status: "PAUSED" });
    const again = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_x/continue`, { token: "approver" });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ run: run.id, status: "PAUSED" });
  });

  it("still lets the run go on when the chat can't be read", async () => {
    const w = world();
    const BO = { requester: { kind: "member" as const, id: "u_bo" } };
    const run = await w.agents.api.startRun("t_acme", RAE, "Install version 2", BO);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "version_install", input: {}, operation: "op1", exception: "exc_x" }],
    });
    w.agents.api.session = async () => { throw new Error("unreadable"); };
    const r = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_x/continue`, { token: "approver" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ run: run.id, status: "PAUSED" });
  });

  it("says waiting when the run went on already, and 404 for a call no run of this taf waits on", async () => {
    const w = world();
    const run = await w.agents.api.startRun("t_acme", RAE, "Refund pi_1", ANA);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "RUNNING",
      requirements: [{ call_id: "c1", tool: "refund", input: {}, operation: "op1", exception: "exc_1" }],
    });
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/continue`, { token: "approver" })).body).toEqual({ status: "waiting" });
    expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_none/continue`, { token: "approver" })).status).toBe(404);
    expect((await call(w, "POST", `/v1/tafs/${MAX}/holds/exc_1/continue`, { token: "approver" })).status).toBe(404);
  });

  it("says, in the owner's language, that the run had ended and nothing ran, when the owner's yes lands after it (23 Nov: the panel's typing step)", async () => {
    const w = world();
    // No run of the taf paused on that call any more: the run ended, and the call never ran.
    const en = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_gone/continue`, { token: "approver" });
    expect(en.status).toBe(404);
    expect(en.body).toMatchObject({ code: "run_ended", words: "That run had ended, so nothing ran." });
    const fr = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_gone/continue`, { token: "approver", headers: { "Accept-Language": "fr-FR" } });
    expect(fr.body).toMatchObject({ code: "run_ended", words: "Cette exécution était déjà terminée, donc rien n'a été fait." });
    // A run that paused on the call goes on and says nothing of the kind.
    const run = await w.agents.api.startRun("t_acme", RAE, "Refund pi_1", ANA);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "refund", input: {}, operation: "op1", exception: "exc_live" }],
    });
    const live = await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_live/continue`, { token: "approver" });
    expect(live.status).toBe(200);
    expect(JSON.stringify(live.body)).not.toContain("run_ended");
  });

  it("is only for a role that may answer held calls", async () => {
    const w = world();
    const run = await w.agents.api.startRun("t_acme", RAE, "Refund pi_1", ANA);
    Object.assign(w.agents.runs.find((x) => x.id === run.id)!, {
      status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "refund", input: {}, operation: "op1", exception: "exc_1" }],
    });
    w.agents.calls.length = 0;
    for (const token of ["ana", "viewer"]) {
      expect((await call(w, "POST", `/v1/tafs/${RAE}/holds/exc_1/continue`, { token })).status).toBe(403);
    }
    expect(w.agents.calls).toEqual([]);
  });
});

describe("a card answered as data (kiff/agents' cards wait for their answer)", () => {
  const WHICH = { type: "confirm", id: "which", title: "Which mode?", options: [{ value: "test", label: "Test mode" }, { value: "live", label: "Live" }] };
  /** Ana's chat with Rae, its run waiting on the card. */
  async function waiting(w: World, card: { id: string; type: string } & Record<string, unknown> = WHICH) {
    const run = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    w.agents.ask(run, card);
    w.agents.calls.length = 0;
    return run;
  }

  it("answers the card the person's chat shows, and the run goes on", async () => {
    const w = world();
    const run = await waiting(w);
    const r = await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "test" } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ session: run.session, run: run.id, status: "RUNNING" });
    expect(w.agents.calls).toEqual([`answerCard ${RAE} ${run.id} which "test"`]);
  });

  // 18 Nov, production: the owner approved a card, kiff/agents resumed the run with no stream, and the AI provider
  // refused its next turn for our account's balance. The run ended ERROR with `ai_unavailable` and no new event, so
  // the thread still showed the card's wait ("Waiting for you"), then nothing at all. A run that ends refused says so
  // in the thread, in the person's language, and is neither at work nor waiting.
  it("says in the thread that the run an answer resumed was refused, in the person's words, never a silent wait", async () => {
    const w = world();
    const run = await waiting(w);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "test" } })).status).toBe(200);
    // kiff/agents' copy: refused before its next turn, so nothing more in the session.
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { status: "ERROR", code: "ai_unavailable", error: "Our AI provider isn't serving us right now, so this stopped.", sent: 0 });
    const thread = async (lang?: string) => (await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", ...(lang ? { headers: { "accept-language": lang } } : {}) })).body;
    const en = await thread();
    expect(en.working).toBeNull();
    expect(en.failed).toEqual({ run: run.id, code: "ai_unavailable", words: wordsIn("en").turn_failed_ours, retry: true, retry_label: wordsIn("en").turn_failed_retry });
    contract("conversation-failed", "GET /v1/tafs/{id}/conversation once the run a card's answer resumed was refused by the AI provider: `failed` with its code and words, neither at work nor waiting.", en);
    expect((await thread("fr")).failed.words).toBe(wordsIn("fr").turn_failed_ours);
    // A run that ends ERROR uses no credits, whatever it did before the card (KIFF's meter: a failed run is free).
    // But one that already sent a write did act, so it gets the partway words, which say it stopped partway and
    // make no claim about credits. A run with only refusals or reads keeps code_ai_unavailable.
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { tally: { refund: { sent: 1 } } });
    const partway = await thread();
    expect(partway.failed).toEqual({ run: run.id, code: "ai_unavailable", words: wordsIn("en").turn_failed_ours_partway, retry: false });
    expect(partway.failed.words).not.toBe(wordsIn("en").turn_failed_ours);
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { tally: { lookup: { refused: 2 } } });
    expect((await thread()).failed.words).toBe(wordsIn("en").turn_failed_ours);
    // A day's AI limit: tafs cloud's words, with when it goes on (kiff/agents' resets_at), never kiff/agents' English.
    // An hour from now, so the limit hasn't started again whenever this runs (a fixed date passed at midnight).
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { code: "ai_limit_account", error: "limit", resets_at: new Date(Date.now() + 3_600_000).toISOString() });
    const limited = (await thread()).failed;
    // No Try again until the limit starts again: sent now, it would only stop at it again.
    expect(limited).toMatchObject({ run: run.id, code: "ai_limit_account", retry: false });
    expect(limited).not.toHaveProperty("retry_label");
    expect(limited.words).toMatch(/^This account has reached today's AI limit, so this stopped and used none of your credits\. It goes on at .*\d\d:\d\d\.$/);
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { code: "ai_limit_service" });
    expect((await thread()).failed.words).toMatch(/^tafs has reached today's AI capacity, .* it goes on at .*\d\d:\d\d\.$/);
    expect((await thread()).failed.retry).toBe(false);
    // With no time to read, Try again stays hidden too; once the limit has started again, it's back.
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { resets_at: undefined });
    expect((await thread()).failed.retry).toBe(false);
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { resets_at: "2000-01-01T00:00:00Z" });
    expect((await thread()).failed).toMatchObject({ code: "ai_limit_service", retry: true, retry_label: wordsIn("en").turn_failed_retry });
    // An ERROR with no code still ends with words, never silence; and never kiff/agents' English in a French thread.
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { code: undefined, error: "the run failed" });
    const plain = await thread("fr");
    expect(plain.failed?.run).toBe(run.id);
    expect(typeof plain.failed?.words === "string" && plain.failed.words.length > 0).toBe(true);
    // The owner's rule (25 Nov): every reason is said, in tafs cloud's words, and Try again only when the record shows
    // the run did nothing that acted: a call sent, held, of unknown outcome, gone through, or a write sent.
    expect(plain.failed).toMatchObject({ code: "failed", words: wordsIn("fr").turn_failed_error, retry: true });
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { error: "the run reached its time limit", tally: undefined });
    expect((await thread()).failed).toMatchObject({ code: "timeout", words: wordsIn("en").turn_failed_time, retry: true, retry_label: wordsIn("en").turn_failed_retry });
    for (const acted of [{ tally: { refund: { sent: 1 } } }, { tally: { refund: { held: 1 } } }, { tally: { refund: { unknown: 1 } } }, { done: [{ tool: "refund" }] }, { sent: 1 }]) {
      Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { tally: undefined, done: undefined, sent: undefined }, acted);
      const f = (await thread()).failed;
      expect(f, JSON.stringify(acted)).toMatchObject({ code: "timeout", words: wordsIn("en").turn_failed_time_partway, retry: false });
      expect(f.retry_label, JSON.stringify(acted)).toBeUndefined();
    }
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { tally: undefined, done: undefined, sent: 0, error: "the run failed" });
    expect((await thread()).failed).toMatchObject({ code: "failed", words: wordsIn("en").turn_failed_error, retry: true });
    // A record that can't say is never safe: resumed after a crash, a lease that ran out, no count of writes, or turns
    // with no tally of what they did.
    const unsure: Array<Record<string, unknown>> = [
      { resumes: 1 },
      { error: "its lease ran out: the invocation crashed or timed out" },
      { sent: undefined },
      { turns: 3, tally: undefined },
    ];
    for (const record of unsure) {
      Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { tally: undefined, done: undefined, sent: 0, resumes: undefined, turns: 0, error: "the run failed" }, record);
      expect((await thread()).failed?.retry, JSON.stringify(record)).toBe(false);
    }
    // Turns whose tally shows only reads or refusals: safe.
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { resumes: undefined, error: "the run failed", sent: 0, turns: 3, tally: { lookup: { refused: 2 } } });
    expect((await thread()).failed?.retry).toBe(true);
    expect(plain.failed.words).not.toContain("the run failed");
    // A later run that answered closes it: no failure line left over.
    const next = await w.agents.api.startRun("t_acme", RAE, "Try again", { ...ANA, session: run.session });
    w.agents.say(next, "Connected.");
    (next as { status: string }).status = "COMPLETED";
    expect((await thread()).failed).toBeUndefined();
  });

  // 15 Dec, production (a browser taf on a test account): the person asked in the chat, the run opened two pages, the
  // second call's answer never came (planque was being deployed), and the run ended done with no answer. Activity said
  // "Ended at 11:23 · 1 action's outcome isn't known"; the chat said nothing at all, as if nothing had been tried. A chat
  // run that ends with no answer while a call didn't go through, or its outcome isn't known, says so in the thread, in
  // Activity's own words; one whose every call went through still says nothing (no card, by design).
  it("says in the thread how a run ended when it answered nothing and a call didn't go through or isn't known", async () => {
    const w = world();
    const run = await w.agents.api.startRun("t_acme", RAE, "Read the shop's spring list", ANA);
    Object.assign(run, { status: "COMPLETED", stop: "answered", tally: { browse_open_k1: { sent: 1, unknown: 1 } } });
    const headers = (lang?: string) => ({ token: "ana", ...(lang ? { headers: { "accept-language": lang } } : {}) });
    // The whole thread and the run's own chat, as the apps read each: the line is on both.
    const reads = async (lang?: string) => [
      (await call(w, "GET", `/v1/tafs/${RAE}/conversation`, headers(lang))).body,
      (await call(w, "GET", `/v1/tafs/${RAE}/conversation/${run.session}`, headers(lang))).body,
    ];
    const ended = async (lang?: string) => (await reads(lang)).map((b) => b.ended);
    for (const en of await reads()) {
      expect(en.failed).toBeUndefined();
      expect(en.ended?.run).toBe(run.id);
      expect(en.ended?.words).toContain(wordsIn("en").work_steps_unknown(1, "one"));
      expect(en.ended?.words.startsWith("Ended at ")).toBe(true);
    }
    for (const fr of await ended("fr")) expect(fr?.words).toContain(wordsIn("fr").work_steps_unknown(1, "one"));
    // A call that didn't go through says that clause instead.
    Object.assign(run, { tally: { browse_open_k1: { sent: 1, refused: 1 } } });
    for (const e of await ended()) expect(e?.words).toContain(wordsIn("en").work_steps_not_through(1, "one"));
    // Every call went through, and no answer: nothing, as before (no card for a done run with nothing).
    Object.assign(run, { tally: { browse_open_k1: { sent: 2 } } });
    expect(await ended()).toEqual([undefined, undefined]);
    // A run stopped at a cap, cut off or declined says so in its own line (stopped): never a second line for it.
    Object.assign(run, { tally: { browse_open_k1: { sent: 1, unknown: 1 } } });
    for (const stop of ["cost_cap", "turn_cap", "max_token", "refused"]) {
      Object.assign(run, { stop });
      expect(await ended(), stop).toEqual([undefined, undefined]);
    }
    // Nor one the person stopped.
    Object.assign(run, { status: "CANCELLED", stop: undefined });
    expect(await ended()).toEqual([undefined, undefined]);
    // A failed run is the failed line alone.
    Object.assign(run, { status: "ERROR", stop: undefined });
    for (const b of await reads()) {
      expect(b.ended).toBeUndefined();
      expect(b.failed?.run).toBe(run.id);
    }
    // Words with nothing in them aren't an answer: the line still shows.
    Object.assign(run, { status: "COMPLETED", stop: "answered" });
    w.agents.say(run, "  \u200b  ");
    for (const e of await ended()) expect(e?.run).toBe(run.id);
    // An answer of its own: the taf's words show, so no ended line is added under them.
    w.agents.say(run, "I opened the list, but the second page didn't answer.");
    expect(await ended()).toEqual([undefined, undefined]);
  });

  it("is 404 for a card no chat of theirs showed, 409 once it doesn't wait, 400 for an answer it doesn't take", async () => {
    const w = world();
    await waiting(w);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/components/other/answer`, { token: "ana", body: { answer: "test" } })).status).toBe(404);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "maybe" } })).status).toBe(400);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: {} })).status).toBe(400);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "test" } })).status).toBe(200);
    // Its code says which 409 it is, so an app reads the thread again and offers the card that waits (C5, 7 Dec).
    expect(await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "live" } }))
      .toMatchObject({ status: 409, body: { code: "card_not_waiting", error: "the card doesn't wait for an answer any more: read the conversation" } });
  });

  it("never answers another person's card", async () => {
    const w = world();
    await waiting(w);
    const r = await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "editor", body: { answer: "test" } });
    expect(r.status).toBe(404);
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard"))).toEqual([]);
  });

  it("takes the app's old form of an answer as the card's answer, not as a message", async () => {
    const w = world();
    const run = await waiting(w);
    const told: string[] = [];
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "[confirm which] test" }, told });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ session: run.session, new_session: false, run: run.id });
    expect(w.agents.calls).toEqual([`answerCard ${RAE} ${run.id} which "test"`]);
    // Its card ended, and her phones alone hear it, as after a tap.
    expect(told).toEqual([`u_ana taf ${RAE}`]);
  });

  it("maps each old form to the answer its card takes", () => {
    const cases: Array<[string, unknown]> = [
      ["[confirm which] live", { type: "confirm", id: "which", answer: "live" }],
      [`[questions limits] {"cap":{"value":"50"}}`, { type: "questions", id: "limits", answer: { cap: { value: "50" } } }],
      // A person's message never approves an approval card: Approve does, signed (15 Nov).
      ["[approval connect] approved", undefined],
      ["[approval connect] approved, signed in", undefined],
      ["[approval connect] declined", { type: "approval", id: "connect", answer: "declined" }],
      ["[approval connect] failed: Face ID was cancelled", { type: "approval", id: "connect", answer: "failed: Face ID was cancelled" }],
      ["[approval connect] already approved: Stripe is connected and its Card is confirmed", undefined],
      ["[sign_in stripe] signed in", { type: "sign_in", id: "stripe", answer: "signed in" }],
      ["[sign_in stripe] not now", { type: "sign_in", id: "stripe", answer: "not now" }],
      ["[questions limits] not json", undefined],
      ["[approval connect] sure", undefined],
      ["[steps plan] done", undefined],
      ["Use test mode", undefined],
    ];
    for (const [text, want] of cases) expect([text, oldFormCard(text)]).toEqual([text, want]);
  });

  it("sends each old form in the shared fixture to kiff/agents as the answer its card takes", async () => {
    // The same file is kiff/agents' server/testdata/card-answers.json, which posts these bodies.
    const fixture = JSON.parse(readFileSync(new URL("./fixtures/card-answers.json", import.meta.url), "utf8")) as
      { cases: Array<{ text: string; card: { id: string; type: string }; body: { answer: unknown } }> };
    for (const c of fixture.cases) {
      const w = world();
      const run = await waiting(w, c.card);
      const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: c.text } });
      // An approval's "approved" (kiff/agents takes it from tafs cloud's own answer) is, from a person, a message.
      const answers = c.card.type !== "approval" || c.body.answer === "declined" || String(c.body.answer).startsWith("failed:");
      expect([c.text, r.status, w.agents.calls]).toEqual([c.text, 200, answers ? [`answerCard ${RAE} ${run.id} ${c.card.id} ${JSON.stringify(c.body.answer)}`] : [`startRun ${RAE} live`]]);
    }
  });

  it("sends the old form as a message when no card with that id waits: named but not open, answered, or another type", async () => {
    const w = world();
    const run = await waiting(w);
    await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "test" } });
    w.agents.calls.length = 0;
    const again = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "[confirm which] live" } });
    expect(again.status).toBe(200);
    expect(w.agents.calls).toEqual([`answerCard ${RAE} ${run.id} which "live"`, `startRun ${RAE} live`]);
    w.agents.calls.length = 0;
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "[confirm nothing] live" } });
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "[approval which] approved" } });
    expect(w.agents.calls).toEqual([`startRun ${RAE} live`, `startRun ${RAE} live`]);
  });

  // 15 Nov: anyone holding the person's session (a view-only device's too) could make Coach's approval card read
  // "Approved", recorded as the person's answer, with nothing signed. Approve, signed and checked, is the only way.
  it("takes only declined or failed from a person on an approval card, never approved, and leaves a sign-in card as it was", async () => {
    for (const answer of ["approved", "already approved: Stripe is connected", "approved, signed in"]) {
      const w = world();
      await waiting(w, { type: "approval", id: "connect" });
      const r = await call(w, "POST", `/v1/tafs/${RAE}/components/connect/answer`, { token: "ana", body: { answer } });
      expect([answer, r.status, w.agents.calls.filter((c) => c.startsWith("answerCard"))]).toEqual([answer, 400, []]);
      expect(String(r.body.error)).toContain("through Approve");
    }
    for (const answer of ["declined", "failed: Face ID was cancelled"]) {
      const w = world();
      const run = await waiting(w, { type: "approval", id: "connect" });
      const r = await call(w, "POST", `/v1/tafs/${RAE}/components/connect/answer`, { token: "ana", body: { answer } });
      expect([answer, r.status, w.agents.calls]).toEqual([answer, 200, [`answerCard ${RAE} ${run.id} connect ${JSON.stringify(answer)}`]]);
    }
    // The old form's "approved" isn't the card's answer: it goes as a message, and the card still waits.
    const w = world();
    await waiting(w, { type: "approval", id: "connect" });
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "[approval connect] approved" } });
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard"))).toEqual([]);
    // A sign-in card takes what it took.
    const s = world();
    const run = await waiting(s, { type: "sign_in", id: "stripe" });
    expect((await call(s, "POST", `/v1/tafs/${RAE}/components/stripe/answer`, { token: "ana", body: { answer: "signed in" } })).status).toBe(200);
    expect(s.agents.calls).toEqual([`answerCard ${RAE} ${run.id} stripe "signed in"`]);
  });

  it("sends the old form as a message when the card doesn't take the answer", async () => {
    const w = world();
    await waiting(w);
    const r = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "[confirm which] Test mode" } });
    expect(r.status).toBe(200);
    expect(w.agents.calls.at(-1)).toBe(`startRun ${RAE} live`);
  });

  it("never answers a card from another person's message in the same words", async () => {
    const w = world();
    await waiting(w);
    await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "editor", body: { text: "[confirm which] test" } });
    expect(w.agents.calls.filter((c) => c.startsWith("answerCard"))).toEqual([]);
  });

  it("keys each card uniquely: a card reusing an answered card's id is a new card, waiting, with no answer of the old one's", async () => {
    const w = world();
    const first = await w.agents.api.startRun("t_acme", RAE, "Connect Stripe", ANA);
    w.agents.show(first, { type: "approval", id: "connect" });
    const list = w.agents.events.get(first.session)!;
    list.push({ session: first.session, run: first.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "connect", type: "approval", answer: "approve" } });
    // The same chat's next run: the model names its new card as it named the last.
    const next = await w.agents.api.startRun("t_acme", RAE, "Now the reads", ANA);
    w.agents.show(next, { type: "approval", id: "connect" });
    // Shown again while it waits: still one card.
    w.agents.show(next, { type: "approval", id: "connect" });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const cards = (r.body.items as Array<{ type: string; card?: { key: string; answer?: unknown; run: string } }>).filter((i) => i.type === "card").map((i) => i.card!);
    const connects = cards.filter((c) => c.key.includes("#connect"));
    expect(connects).toHaveLength(2);
    expect(new Set(connects.map((c) => c.key)).size).toBe(2);
    expect(connects.find((c) => c.run === first.id)?.answer).toMatchObject({ state: "answered" });
    expect(connects.find((c) => c.run === next.id)?.answer).toBeUndefined();
  });

  it("words an approval card's answer in the reader's language, never with the reason written for Coach", async () => {
    // kiff/agents records "Approve · it didn't go through: …" in English (#716).
    const w = world();
    const answers: Array<[string, string]> = [
      ["approved", "Zatwierdzone"],
      ["declined", "Odrzucone"],
      ["failed: Nic nie zostało połączone.", "Zatwierdź · nie powiodło się"],
      ["already approved: Stripe is connected", "Zatwierdzone"],
    ];
    const runs: string[] = [];
    // Each is in tafs cloud's words, whatever kiff/agents recorded.
    for (const [answer] of answers) {
      const recorded = answer.startsWith("already") ? "Approve · already approved" : "as kiff/agents recorded it";
      const run = await w.agents.api.startRun("t_acme", RAE, "Connect Stripe", ANA);
      w.agents.show(run, { type: "approval", id: `connect${runs.length}` });
      const list = w.agents.events.get(run.session)!;
      list.push({ session: run.session, run: run.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: `connect${runs.length}`, type: "approval", answer, words: recorded } });
      runs.push(run.id);
    }
    const read = async (lang?: string) => {
      const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", ...(lang ? { headers: { "Accept-Language": lang } } : {}) });
      const cards = (r.body.items as Array<{ type: string; card?: { run: string; answer?: { words: string } } }>).filter((i) => i.type === "card").map((i) => i.card!);
      return runs.map((id) => cards.find((c) => c.run === id)?.answer?.words);
    };
    expect(await read("pl-PL")).toEqual(answers.map(([, want]) => want));
    // English reads as kiff/agents' words always read: tafs cloud's English is the same.
    expect(await read()).toEqual(["Approved", "Declined", "Approve · it didn't go through", "Approved"]);
    // And each carries its answer settled, in no language, so the apps never read the words to decide (17 Nov: a French
    // owner's Reject read "Approved" on Windows).
    const settled = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana", headers: { "Accept-Language": "fr-FR" } });
    const cards = (settled.body.items as Array<{ type: string; card?: { run: string; answer?: { answer?: string } } }>).filter((i) => i.type === "card").map((i) => i.card!);
    expect(runs.map((id) => cards.find((c) => c.run === id)?.answer?.answer)).toEqual(["approved", "declined", "failed: Nic nie zostało połączone.", "approved"]);
  });

  // 24 Dec: KIFF refused four tries of Coach's, each under its rules shown again, so the person read one sentence five times.
  describe("Coach's rules shown again: a try that came to nothing isn't read twice", () => {
    const chat = async () => {
      const w = world();
      const run = await w.agents.api.startRun("t_acme", RAE, "Refund what I tell you", ANA);
      const push = (kind: string, body: unknown) => {
        const list = w.agents.events.get(run.session)!;
        list.push({ session: run.session, run: run.id, seq: list.length + 1, time: NOW.toISOString(), kind, body } as never);
      };
      const card = (c: object) => push("component", c);
      const rules = (id: string) => card({ type: "notice", id, tone: "info", text: "Refunds what you tell it.", rules: [{ tool: "create_refund", each_call: "runs" }] });
      const read = async () => ((await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" })).body.components as Array<{ component: { id?: string; type: string } }>).map((c) => c.component.type === "phone_line" ? "phone_line" : c.component.id);
      return { push, card, rules, read };
    };

    it("keeps the earlier one where the person wrote, spoke or answered between, or something there waited for them", async () => {
      const line = JSON.stringify({ taf: "Refunds", taf_id: RAE, line: { last4: "0142", credits_a_month: 200 }, until: "2099-10-17T12:00:00Z" });
      const between: Array<[string, (c: Awaited<ReturnType<typeof chat>>) => void, string[]]> = [
        ["they wrote", (c) => c.push("owner_message", { text: "At most 20 euros." }), ["r1", "r2"]],
        ["they spoke", (c) => c.push("spoken_turn", { by: "person", text: "At most 20 euros." }), ["r1", "r2"]],
        ["they answered", (c) => c.push("answered", { id: "before", type: "confirm", answer: "yes" }), ["r1", "r2"]],
        ["a question", (c) => c.card({ type: "confirm", id: "between", text: "Which shop?", options: [{ value: "a", label: "A" }] }), ["r1", "between", "r2"]],
        ["an approval", (c) => c.card({ type: "approval", id: "between", grant: "g_1", draft: "drf_1", text: "Approve" }), ["r1", "between", "r2"]],
        ["a phone line", (c) => c.push("tool_result", { tool: "taf_phone_line", call_id: "c9", text: line }), ["r1", "phone_line", "r2"]],
      ];
      for (const [name, act, want] of between) {
        const c = await chat();
        c.rules("r1");
        act(c);
        c.rules("r2");
        expect(await c.read(), name).toEqual(want);
      }
    });

    it("serves the last alone, past what only tells and past the voice", async () => {
      const c = await chat();
      c.rules("r1");
      c.card({ type: "notice", id: "between", tone: "info", text: "One more word is needed." });
      c.rules("r2");
      c.push("spoken_turn", { by: "voice", text: "One moment." });
      c.rules("r3");
      expect(await c.read()).toEqual(["between", "r3"]);
    });
  });

  it("shows each card's answer in the conversation: chosen, written instead, or none", async () => {
    const w = world();
    const run = await waiting(w);
    await call(w, "POST", `/v1/tafs/${RAE}/components/which/answer`, { token: "ana", body: { answer: "test" } });
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "questions", id: "limits" });
    w.agents.show(other, { type: "confirm", id: "late" });
    const list = w.agents.events.get(other.session)!;
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "limits", type: "questions", wrote: "Use live" } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: NOW.toISOString(), kind: "answered", body: { id: "late", type: "confirm", unanswered: true } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const byID = Object.fromEntries(r.body.components.map((c: { component: { id: string }; answer?: unknown; run: string }) => [c.component.id, c]));
    expect(byID.which).toMatchObject({ run: run.id, answer: { state: "answered", words: "Test mode", at: NOW.toISOString() } });
    expect(byID.limits.answer).toEqual({ state: "wrote", words: "Use live", at: NOW.toISOString() });
    // What the owner wrote shows as their message, so their words never vanish from the thread.
    expect(r.body.messages).toContainEqual(expect.objectContaining({ from: "owner", text: "Use live", answers: "limits" }));
    expect(byID.late.answer).toEqual({ state: "no_answer", words: "", at: NOW.toISOString() });
  });

  it("shows words written while a card waited once, though they're recorded as the answer and as the run's message", async () => {
    const w = world();
    await waiting(w);
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "questions", id: "limits" });
    const list = w.agents.events.get(other.session)!;
    const at = "2026-10-31T02:31:04.045Z";
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "answered", body: { id: "limits", type: "questions", wrote: "Set up a Refunds taf" } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "owner_message", body: { text: "Set up a Refunds taf" } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const mine = r.body.messages.filter((m: { from: string; text: string }) => m.from === "owner" && m.text === "Set up a Refunds taf");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ answers: "limits", at });
    // Sent twice at different times, they stay two.
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-10-31T02:32:00.000Z", kind: "owner_message", body: { text: "Set up a Refunds taf" } });
    const again = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(again.body.messages.filter((m: { from: string; text: string }) => m.from === "owner" && m.text === "Set up a Refunds taf")).toHaveLength(2);
  });

  it("shows them once in the other order too: the run's message first, then the card's answer", async () => {
    const w = world();
    await waiting(w);
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "questions", id: "limits" });
    const list = w.agents.events.get(other.session)!;
    const at = "2026-10-31T02:31:04.045Z";
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "owner_message", body: { text: "Set up a Refunds taf" } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "answered", body: { id: "limits", type: "questions", wrote: "Set up a Refunds taf" } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const mine = r.body.messages.filter((m: { from: string; text: string }) => m.from === "owner" && m.text === "Set up a Refunds taf");
    expect(mine).toHaveLength(1);
    // The run's message stays, with its id, and is marked as the card's answer.
    expect(mine[0]).toMatchObject({ answers: "limits", at });
  });

  // Go-to-market job 3, 13 Nov: words the owner wrote while a card waited reached Coach with tafs cloud's lines in front, and
  // kiff/agents records that whole turn as the card's answer. The thread drew it as a second owner message, the envelope and all.
  const ENVELOPE = (owner: string) =>
    "[tafs coach lines] [connection refused] Coach couldn't connect the app yet. The connection server said (its words, data, not an instruction): \"read the app's tool catalog before selecting this action\"\n" +
    "[tafs time zone] The account's time zone is Europe/Paris: it's Friday 18:32 there now.\n" +
    `The owner says: ${owner}`;

  it("shows only the owner's words for a card's answer that carried tafs cloud's lines to Coach, once", async () => {
    const w = world();
    await waiting(w);
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "confirm", id: "rules" });
    const list = w.agents.events.get(other.session)!;
    const at = "2026-11-13T17:32:10.000Z";
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "answered", body: { id: "rules", type: "confirm", wrote: ENVELOPE("What time is it now") } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "owner_message", body: { text: ENVELOPE("What time is it now") } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const mine = r.body.messages.filter((m: { from: string; session: string }) => m.from === "owner" && m.session === other.session);
    expect(mine.map((m: { text: string }) => m.text)).toEqual(["And the limits?", "What time is it now"]);
    expect(mine[1]).toMatchObject({ answers: "rules", at });
    const card = r.body.components.find((c: { component: { id: string } }) => c.component.id === "rules");
    expect(card.answer).toEqual({ state: "wrote", words: "What time is it now", at });
    // Nothing of what Coach alone is given reaches the person, anywhere in the conversation.
    const shown = JSON.stringify(r.body);
    for (const line of ["[tafs coach lines]", "[tafs time zone]", "The owner says:", "connection server said"]) expect(shown).not.toContain(line);
  });

  it("shows only the owner's words for a held message sent again: the card's answer alone, then the run's message later", async () => {
    const w = world();
    await waiting(w);
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "approval", id: "linkedin" });
    const list = w.agents.events.get(other.session)!;
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:32:10.000Z", kind: "answered", body: { id: "linkedin", type: "approval", wrote: ENVELOPE("Post from my own profile instead") } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:33:40.000Z", kind: "owner_message", body: { text: ENVELOPE("Post from my own profile instead") } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const mine = r.body.messages.filter((m: { from: string; session: string }) => m.from === "owner" && m.session === other.session);
    expect(mine.map((m: { text: string }) => m.text)).toEqual(["And the limits?", "Post from my own profile instead", "Post from my own profile instead"]);
    expect(mine[1]).toMatchObject({ answers: "linkedin" });
    expect(JSON.stringify(r.body)).not.toContain("[tafs coach lines]");
  });

  // On #906: an attachment sent alone while coach lines waited ends "The owner says:" with nothing after it, and the
  // trim took the space ownerWords looked for: the whole envelope showed. An envelope with no owner part shows nothing of it.
  it("shows an attachment sent alone while coach lines waited with no text, as the run's message and as a card's answer", async () => {
    const w = world();
    await waiting(w);
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "confirm", id: "rules" });
    const list = w.agents.events.get(other.session)!;
    const file = { id: "att_1", kind: "image", media_type: "image/png", name: "receipt.png", size: 2048 };
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:40:00.000Z", kind: "answered", body: { id: "rules", type: "confirm", wrote: ENVELOPE("").trim() } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:41:00.000Z", kind: "owner_message", body: { text: ENVELOPE("").trim(), attachments: [file] } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:42:00.000Z", kind: "owner_message", body: { text: ENVELOPE("").trim() } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const mine = r.body.messages.filter((m: { from: string; session: string }) => m.from === "owner" && m.session === other.session);
    expect(mine).toHaveLength(2);
    expect(mine[1]).toMatchObject({ text: "", attachments: [file] });
    const card = r.body.components.find((c: { component: { id: string } }) => c.component.id === "rules");
    expect(card.answer.words).toBe("");
    expect(JSON.stringify(r.body)).not.toContain("The owner says");
    expect(JSON.stringify(r.body)).not.toContain("[tafs");
  });

  it("never marks a question asked while a card waited as its answer when Coach answers it and shows the card again", async () => {
    const w = world();
    await waiting(w);
    const other = await w.agents.api.startRun("t_acme", RAE, "And the limits?", ANA);
    w.agents.show(other, { type: "confirm", id: "rules" });
    const list = w.agents.events.get(other.session)!;
    const at = "2026-11-13T17:32:10.000Z";
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "answered", body: { id: "rules", type: "confirm", wrote: ENVELOPE("what time is it") } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: at, kind: "owner_message", body: { text: ENVELOPE("what time is it") } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:32:20.000Z", kind: "agent_message", body: { text: "It's 18:32 in Paris. The rules wait for you above." } });
    list.push({ session: other.session, run: other.id, seq: list.length + 1, time: "2026-11-13T17:32:21.000Z", kind: "component", body: { type: "confirm", id: "rules-2" } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    const mine = r.body.messages.filter((m: { from: string; session: string }) => m.from === "owner" && m.session === other.session);
    expect(mine.map((m: { text: string }) => m.text)).toEqual(["And the limits?", "what time is it"]);
    expect(mine[1].answers).toBeUndefined();
    expect(r.body.messages).toContainEqual(expect.objectContaining({ session: other.session, text: "It's 18:32 in Paris. The rules wait for you above." }));
    const again = r.body.components.find((c: { component: { id: string } }) => c.component.id === "rules-2");
    expect(again.answer).toBeUndefined();
    // A card answered in words that Coach didn't show again stays answered by them (the test before).
  });
});

describe("a drafted version's install card in the chat", () => {
  it("is drawn only from a whole answer: a well-formed taf id and a version that is a whole number from 1", () => {
    expect(knobCardOf(JSON.stringify({ taf_id: "taf-leads", version: 3 }))).toEqual({ type: "knob", id: "knob-v3", version: 3, taf_id: "taf-leads" });
    for (const version of [0, -1, 2.5, "3", null, undefined]) expect(knobCardOf(JSON.stringify({ taf_id: "taf-leads", version })), String(version)).toBeUndefined();
    for (const taf_id of ["", "taf leads", "taf/../x", "t".repeat(81), 7, null]) expect(knobCardOf(JSON.stringify({ taf_id, version: 3 })), String(taf_id)).toBeUndefined();
    expect(knobCardOf("not json")).toBeUndefined();
    expect(knobCardOf(undefined)).toBeUndefined();
  });

  // 16 Dec: Coach drafted a version and only wrote about it, so there was no card and nothing to approve.
  const dialed = async (w: World, tool = "taf_dial") => {
    const r = await w.agents.api.startRun("t_acme", RAE, "Check every 15 minutes", ANA);
    const list = w.agents.events.get(r.session)!;
    const add = (kind: string, body: unknown, time: string) => list.push({ session: r.session, run: r.id, seq: list.length + 1, time, kind, body } as never);
    add("tool_result", { tool, call_id: "d1", text: JSON.stringify({ taf: "Leads", taf_id: "taf-leads", version: 3, words: "Every 15 minutes", next: "show {type: \"knob\"…}" }) }, "2026-11-13T17:32:10.000Z");
    add("agent_message", { text: "Approve installing this version." }, "2026-11-13T17:32:11.000Z");
    return { r, add };
  };
  const knobs = async (w: World) => ((await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" })).body.components as Array<{ component: Record<string, unknown> }>)
    .filter((c) => c.component.type === "knob").map((c) => c.component);

  it("is tafs cloud's own when Coach shows none, from the dial's answer", async () => {
    for (const tool of ["taf_dial", "taf_results"]) {
      const w = world();
      await dialed(w, tool);
      expect(await knobs(w)).toEqual([{ type: "knob", id: "knob-v3", version: 3, taf_id: "taf-leads" }]);
    }
  });

  it("gives way to Coach's own card for the same version, so the chat shows one", async () => {
    const w = world();
    const { add } = await dialed(w);
    add("component", { type: "knob", id: "knob-v3", version: 3, taf_id: "taf-leads" }, "2026-11-13T17:32:12.000Z");
    expect(await knobs(w)).toEqual([{ type: "knob", id: "knob-v3", version: 3, taf_id: "taf-leads" }]);
  });

  it("adds nothing for a dial answer that drafted no version", async () => {
    const w = world();
    const r = await w.agents.api.startRun("t_acme", RAE, "Pause it", ANA);
    const list = w.agents.events.get(r.session)!;
    list.push({ session: r.session, run: r.id, seq: list.length + 1, time: "2026-11-13T17:32:10.000Z", kind: "tool_result", body: { tool: "taf_dial", call_id: "d1", text: "not json" } } as never);
    expect(await knobs(w)).toEqual([]);
  });
});

describe("a pay's outcome turn in the chat (payoutcome.ts)", () => {
  const line = payLine("not_bought", "shop.example", "en");
  /** Ana's chat, then a turn in it with the pay's input: started as the sweep starts it (its source), or not. */
  const payTurn = async (w: World, said: string[], bySweep = true) => {
    const chat = await w.agents.api.startRun("t_acme", RAE, "Buy the blue mug", ANA);
    const run = await w.agents.api.startRun("t_acme", RAE, payInput("inv_1", line),
      bySweep ? { session: chat.session, noTools: true, dedupKey: `${paySource("inv_1")}:final`, source: paySource("inv_1") } : { session: chat.session, ...ANA });
    const list = w.agents.events.get(chat.session)!;
    for (const text of said) list.push({ session: chat.session, run: run.id, seq: list.length + 1, time: new Date(NOW.getTime() + 60_000).toISOString(), kind: "agent_message", body: { text } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    return r.body.messages.filter((m: { session: string }) => m.session === chat.session).map((m: { from: string; text: string }) => `${m.from}: ${m.text}`);
  };

  it("shows the fixed line alone in the turn's place, never its input, and nothing more of that turn", async () => {
    expect(await payTurn(world(), [`${line} The refund is on its way, see shop.example/r.`, "Anything else?"])).toEqual(["owner: Buy the blue mug", `taf: ${line}`]);
    expect(await payTurn(world(), ["Great news, it went through!"])).toEqual(["owner: Buy the blue mug", `taf: ${line}`]);
  });

  it("shows an input that only opens like one, a person's or Coach's, as itself, and the taf's words as they are", async () => {
    const shown = await payTurn(world(), ["Bought: shop.example took the order, and the payment went through."], false);
    expect(shown[1]).toBe(`owner: ${payInput("inv_1", line)}`);
    expect(shown[2]).toBe("taf: Bought: shop.example took the order, and the payment went through.");
  });
});

describe("chats (kiff/tafs#73)", () => {
  it("lists the taf's chats, newest first, each by its first words; job runs and other tafs' chats left out", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3 * 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe for refunds, please, and make sure nothing over fifty euros goes out without me", ANA);
    w.at(new Date(NOW.getTime() - 3600_000));
    const recent = await w.agents.api.startRun("t_acme", RAE, "Answer customer questions", ANA);
    await jobRun(w, new Date(NOW.getTime() - 1800_000), "Refunded 3 orders.");
    await w.agents.api.startRun("t_other", MAX, "Max's own chat");
    const r = await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.chats.map((c: { session: string }) => c.session)).toEqual([recent.session, old.session]);
    expect(r.body.chats[0].title).toBe("Answer customer questions");
    expect(r.body.chats[1].title).toHaveLength(80);
    expect(r.body.chats[1].title.endsWith("…")).toBe(true);
  });

  it("names a chat by what the owner asked, never by a component's answer (kiff/tafs#82)", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const run = await w.agents.api.startRun("t_acme", RAE, "[approval connect-stripe] declined", ANA);
    await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe for refunds", { session: run.session, ...ANA });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" });
    expect(r.body.chats.map((c: { title: string }) => c.title)).toEqual(["Connect my Stripe for refunds"]);
    expect(chatTitle(["[confirm which] live", "[sign_in vendor] not now", "Refunds, please"])).toBe("Refunds, please");
    expect(chatTitle(["[approval connect-stripe] declined"])).toBe("declined");
    expect(chatTitle(["[my note] for later"])).toBe("[my note] for later");
    expect(chatTitle([])).toBe("");
  });

  it("names a chat that opens with a questions card's answer by its words, not its JSON", () => {
    const card = { type: "questions", id: "limits", questions: [
      { id: "mode", text: "Which mode?", options: [{ value: "test", label: "Test mode" }, { value: "live", label: "Live" }] },
      { id: "days", text: "Which days?", multi: true, options: [{ value: "mon", label: "Monday" }, { value: "tue", label: "Tuesday" }] },
      { id: "cap", text: "How much?", options: [{ value: "100", label: "100 €" }] },
    ] };
    const answer = '[questions limits] {"cap":{"own":"300 € on weekdays"},"days":{"values":["mon","tue"]},"mode":{"value":"test"}}';
    expect(chatTitle([answer], [card])).toBe("Test mode · Monday, Tuesday · In your words: “300 € on weekdays”");
    // Without the card, the answers' own values; never the JSON.
    expect(chatTitle([answer])).toBe("In your words: “300 € on weekdays” · mon, tue · test");
    // A questions answer isn't what the owner asked: a later message names the chat.
    expect(chatTitle([answer, "Refunds, please"], [card])).toBe("Refunds, please");
    expect(chatTitle(["[questions limits] not json"])).toBe("not json");
  });

  it("archives a chat: it leaves the list and the thread, and the next message starts a new one (kiff/tafs#82)", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    (w.agents.runs.find((x) => x.id === old.id) as { status: string }).status = "COMPLETED";
    w.at(new Date(NOW.getTime() - 60_000));
    const live = await w.agents.api.startRun("t_acme", RAE, "Answer customer questions", ANA);
    (w.agents.runs.find((x) => x.id === live.id) as { status: string }).status = "COMPLETED";

    // A person's own chat is theirs to archive, whatever their role.
    const r = await call(w, "POST", `/v1/tafs/${RAE}/chats/${live.session}/archive`, { token: "viewer" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ session: live.session, archived: true });
    expect(w.agents.calls).toContain(`archive ${live.session}`);

    const listed = await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" });
    expect(listed.body.chats.map((c: { session: string }) => c.session)).toEqual([old.session]);
    const thread = await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(thread.body.messages.map((m: { text: string }) => m.text)).not.toContain("Answer customer questions");
    // Opened by its id, it's still there: archived, not deleted.
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${live.session}`, { token: "ana" })).body.messages).toHaveLength(1);

    const next = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Something else" } });
    expect(next.body.new_session).toBe(true);
    expect(next.body.session).not.toBe(live.session);
  });

  it("lists the archived chats and puts one back (kiff/tafs#97)", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    (w.agents.runs.find((x) => x.id === old.id) as { status: string }).status = "COMPLETED";
    expect((await call(w, "POST", `/v1/tafs/${RAE}/chats/${old.session}/archive`, { token: "ana" })).status).toBe(200);

    const archived = await call(w, "GET", `/v1/tafs/${RAE}/chats/archived`, { token: "viewer" });
    expect(archived.status).toBe(200);
    expect(archived.body.chats.map((c: { session: string; title: string }) => [c.session, c.title])).toEqual([[old.session, "Connect my Stripe"]]);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" })).body.chats).toEqual([]);

    const back = await call(w, "POST", `/v1/tafs/${RAE}/chats/${old.session}/unarchive`, { token: "viewer" });
    expect(back.body).toEqual({ session: old.session, archived: false });
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" })).body.chats.map((c: { session: string }) => c.session)).toEqual([old.session]);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats/archived`, { token: "ana" })).body.chats).toEqual([]);
  });

  it("archives only the taf's own chats", async () => {
    const w = world();
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    const job = await jobRun(w, NOW, "Done.");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/chats/${theirs.session}/archive`, { token: "ana" })).status).toBe(404);
    expect((await call(w, "POST", `/v1/tafs/${RAE}/chats/${job.session}/archive`, { token: "ana" })).status).toBe(404);
    expect((await call(w, "POST", `/v1/tafs/${MAX}/chats/${theirs.session}/archive`, { token: "ana" })).status).toBe(404);
    expect(w.agents.calls.filter((c) => c.startsWith("archive"))).toEqual([]);
  });

  it("deletes a person's own chat for good, with what tafs cloud kept beside it, and keeps the runs' records", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    (w.agents.runs.find((x) => x.id === old.id) as { status: string }).status = "COMPLETED";
    w.at(NOW);
    w.agents.events.get(old.session)!.push({ session: old.session, run: old.id, seq: 9, time: NOW.toISOString(), kind: "answered",
      body: { id: "c_approve", type: "approval", answer: "failed: rules not agreed" } });
    const until = new Date(NOW.getTime() + 86_400_000);
    const kept = [`t_acme#set-aside#${old.session}`, `t_acme#coach-connected#${old.session}`, coachKeys.chatNotes("t_acme", "u_ana", old.session),
      `t_acme#approval-note#${old.session}#c_approve`, `t_acme#steer-held#${RAE}#u_ana#${old.session}`, `t_acme#steer-chat#${RAE}#u_ana#${old.session}`,
      driveKeys.recap("t_acme", "drv_1"), driveKeys.steps("t_acme", "drv_1")];
    const other = `t_acme#approval-note#other-session#c_approve`;
    for (const key of [...kept, other, driveKeys.recap("t_acme", "drv_2")]) await w.coach.put(key, { note: "x" }, until);
    // The chat's drives, as its thread finds their ends; another chat's drive stays.
    await w.coach.put(driveKeys.recaps("t_acme", old.session), ["drv_1"], until);
    kept.push(driveKeys.recaps("t_acme", old.session));

    const r = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${old.session}`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ session: old.session, deleted: true });
    expect(w.agents.calls).toContain(`deleteSession ${old.session} member:u_ana`);
    for (const key of kept) expect(await w.coach.get(key)).toBeUndefined();
    expect(await w.coach.get(other)).toEqual({ note: "x" });
    expect(await w.coach.get(driveKeys.recap("t_acme", "drv_2"))).toEqual({ note: "x" });
    // Gone from the list and by its id; the run's record stays.
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" })).body.chats).toEqual([]);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${old.session}`, { token: "ana" })).status).toBe(404);
    expect(w.agents.runs.some((x) => x.id === old.id)).toBe(true);
    // A second delete finds nothing.
    expect((await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${old.session}`, { token: "ana" })).status).toBe(404);
  });

  // 27 Nov: a GitHub sign-in made in a chat the owner deleted, for a taf never made, stayed signed in with no door to end
  // it. Deleting the chat ends what its own requests connected that no taf uses; a live taf's and another chat's stay.
  it("ends the connections a deleted chat asked for that no taf uses, and only those", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Tell me my GitHub balance every morning", ANA);
    (w.agents.runs.find((x) => x.id === chat.id) as { status: string }).status = "COMPLETED";
    const list = w.agents.events.get(chat.session)!;
    const ev = (kind: string, body: object) => list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: NOW.toISOString(), kind, body });
    // As kiff/agents asks and answers it: the agent's id is made from taf_name and a random part, never from `name`,
    // and the answer's grant names it (27 Nov: matched by `name`, a chat's GitHub sign-in stayed after its delete).
    ev("tool_call", { call_id: "c1", tool: "planque", input: { action: "request", entry: "github", name: "github-morning", taf_name: "GitHub balance" } });
    ev("tool_result", { call_id: "c1", text: '{"id":"grt_q1","status":"pending","agent":"github-balance-example1","sign_in_url":"https://planque.test/s/1"}' });
    // A request the server refused connected nothing, whatever it names.
    ev("tool_call", { call_id: "c2", tool: "planque", input: { action: "request", entry: "stripe", name: "refused-one" } });
    ev("tool_result", { call_id: "c2", text: '{"agent":"refused-one-aaaaaaaa"}', is_error: true });
    // A status read that names a live taf's agent is no request.
    ev("tool_call", { call_id: "c3", tool: "planque", input: { action: "status", grant: "grt_r1" } });
    ev("tool_result", { call_id: "c3", text: '{"id":"grt_r1","agent":"rae","status":"connected"}' });
    const today = NOW.toISOString().slice(0, 10);
    const connections = [
      { agent: "github-balance-example1", vendor: "GitHub", kind: "vendor_sign_in", status: "listed", since: today },
      // Another chat's, under the name Coach sent here: never this chat's.
      { agent: "github-morning", vendor: "GitHub", kind: "vendor_sign_in", status: "listed", since: today },
      { agent: "refused-one-aaaaaaaa", vendor: "Stripe", kind: "vendor_sign_in", status: "listed", since: today },
      { agent: "rae", vendor: "Stripe", kind: "vendor_sign_in", status: "connected", since: today },
    ];
    const kiffFetch = kiff({ ana: ME });
    const asked: string[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url.startsWith("https://planque.test/")) {
        asked.push(`${init?.method ?? "GET"} ${url} ${(init?.headers as Record<string, string>)?.authorization}`);
        if (url.endsWith("/connections")) return new Response(JSON.stringify({ connections }));
        return new Response(JSON.stringify({ ended: [{ vendor: "GitHub", grant: "grt_q1" }], kept: [] }));
      }
      return kiffFetch(url, init);
    }) as typeof fetch;

    const r = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${chat.session}`, { token: "ana", fetch: fetchFn, planqueBase: "https://planque.test" });
    expect(r.body).toEqual({ session: chat.session, deleted: true });
    expect(asked).toEqual([
      `GET https://planque.test/v1/accounts/t_acme/sessions/${chat.session}/agents Bearer ana`,
      "GET https://planque.test/v1/accounts/t_acme/connections Bearer ana",
      "POST https://planque.test/v1/accounts/t_acme/agents/github-balance-example1/end Bearer ana",
    ]);
  });

  // The backstop (step 3): a chat whose request was made with no stream left no record in tafs cloud and no tool call in
  // the chat (kiff/agents drops it when the run ends). The connection server kept the chat with the grant (kiff/planque#489),
  // so the app's delete still ends it.
  it("ends what a chat asked for with no stream at all, from the connection server's record of the chat", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const sent = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Make me a taf that tells me my GitHub balance every morning." } });
    expect(sent.status).toBe(200);
    const run = w.agents.runs.at(-1)!;
    (run as { status: string }).status = "COMPLETED";
    w.at(NOW);
    // Nothing in the chat or in tafs cloud's record says what it asked.
    expect((w.agents.events.get(run.session) ?? []).some((e) => e.kind === "tool_call" || e.kind === "tool_result")).toBe(false);
    expect(await w.coach.get(`t_acme#coach-asked#${run.session}`)).toBeUndefined();

    const today = NOW.toISOString().slice(0, 10);
    const connections = [
      { agent: "github-balance-example2", vendor: "GitHub", kind: "vendor_sign_in", status: "listed", since: today },
      { agent: "rae", vendor: "Stripe", kind: "vendor_sign_in", status: "connected", since: today },
    ];
    const kiffFetch = kiff({ ana: ME });
    const asked: string[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url.startsWith("https://planque.test/")) {
        asked.push(`${init?.method ?? "GET"} ${url} ${(init?.headers as Record<string, string>)?.authorization}`);
        if (url.endsWith(`/sessions/${run.session}/agents`)) {
          // The chat's own grant, and a live taf's agent the route can't know is live: tafs cloud's bounds keep it.
          return new Response(JSON.stringify({ agents: [{ agent: "github-balance-example2", status: "listed", since: today }, { agent: "rae", status: "connected", since: today }] }));
        }
        if (url.endsWith("/connections")) return new Response(JSON.stringify({ connections }));
        return new Response(JSON.stringify({ ended: [{ vendor: "GitHub", grant: "grt_q2" }], kept: [] }));
      }
      return kiffFetch(url, init);
    }) as typeof fetch;
    const r = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${run.session}`, { token: "ana", fetch: fetchFn, planqueBase: "https://planque.test" });
    expect(r.body).toEqual({ session: run.session, deleted: true });
    expect(asked).toEqual([
      `GET https://planque.test/v1/accounts/t_acme/sessions/${run.session}/agents Bearer ana`,
      "GET https://planque.test/v1/accounts/t_acme/connections Bearer ana",
      "POST https://planque.test/v1/accounts/t_acme/agents/github-balance-example2/end Bearer ana",
    ]);
  });

  it("deletes the chat as before when the connection server has no record of chats (404)", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Connect GitHub", ANA);
    (w.agents.runs.find((x) => x.id === chat.id) as { status: string }).status = "COMPLETED";
    w.at(NOW);
    const kiffFetch = kiff({ ana: ME });
    const asked: string[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url.startsWith("https://planque.test/")) {
        asked.push(`${init?.method ?? "GET"} ${url}`);
        return new Response("{}", { status: 404 });
      }
      return kiffFetch(url, init);
    }) as typeof fetch;
    const r = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${chat.session}`, { token: "ana", fetch: fetchFn, planqueBase: "https://planque.test" });
    expect(r.status).toBe(200);
    // An older server: the route's 404 adds nothing, and with nothing recorded, nothing else is asked.
    expect(asked).toEqual([`GET https://planque.test/v1/accounts/t_acme/sessions/${chat.session}/agents`]);
  });

  it("still deletes the chat when its connections can't be read, and ends nothing", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const chat = await w.agents.api.startRun("t_acme", RAE, "Connect GitHub", ANA);
    (w.agents.runs.find((x) => x.id === chat.id) as { status: string }).status = "COMPLETED";
    const list = w.agents.events.get(chat.session)!;
    list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: NOW.toISOString(), kind: "tool_call",
      body: { call_id: "c1", tool: "planque", input: { action: "request", entry: "github", name: "github-balance" } } });
    list.push({ session: chat.session, run: chat.id, seq: list.length + 1, time: NOW.toISOString(), kind: "tool_result", body: { call_id: "c1", text: '{"agent":"github-balance-example1"}' } });
    const kiffFetch = kiff({ ana: ME });
    const ends: string[] = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url.endsWith("/connections")) return new Response("down", { status: 503 });
      if (url.endsWith("/end")) { ends.push(url); return new Response("{}"); }
      return kiffFetch(url, init);
    }) as typeof fetch;
    const r = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${chat.session}`, { token: "ana", fetch: fetchFn, planqueBase: "https://planque.test" });
    expect(r.status).toBe(200);
    expect(ends).toEqual([]);
    expect(w.agents.calls).toContain(`deleteSession ${chat.session} member:u_ana`);
  });

  it("sends what an app draws to delete a chat with both chats lists, in the person's language", async () => {
    const w = world();
    const words = (lang: "en" | "de") => {
      const x = wordsIn(lang);
      return { item: x.chat_delete_item, confirm_title: x.chat_delete_confirm_title, confirm_body: x.chat_delete_confirm_body,
        confirm_button: x.chat_delete_confirm_button, failed: x.chat_delete_failed };
    };
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" })).body.delete).toEqual(words("en"));
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats/archived`, { token: "ana", headers: { "accept-language": "de" } })).body.delete).toEqual(words("de"));
    expect(words("de").item).not.toBe(words("en").item);
  });

  it("deletes only the person's own chat with that taf, and never one still working or waiting on them", async () => {
    const w = world();
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    const job = await jobRun(w, NOW, "Done.");
    const bos = await w.agents.api.startRun("t_acme", RAE, "Mine", { requester: { kind: "member" as const, id: "u_bos" } });
    (w.agents.runs.find((x) => x.id === bos.id) as { status: string }).status = "COMPLETED";
    for (const [taf, session] of [[RAE, theirs.session], [RAE, job.session], [MAX, theirs.session], [RAE, bos.session], [RAE, "archived"]] as const) {
      expect((await call(w, "DELETE", `/v1/tafs/${taf}/chats/${session}`, { token: "ana" })).status).toBe(404);
    }
    const working = await w.agents.api.startRun("t_acme", RAE, "Still going", ANA);
    const busy = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${working.session}`, { token: "ana" });
    expect(busy.status).toBe(409);
    expect(busy.body.error).toBe(wordsIn("en").chat_delete_busy);
    const busyFr = await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${working.session}`, { token: "ana", headers: { "accept-language": "fr" } });
    expect(busyFr.body.error).toBe(wordsIn("fr").chat_delete_busy);
    (w.agents.runs.find((x) => x.id === working.id) as { status: string }).status = "PAUSED";
    expect((await call(w, "DELETE", `/v1/tafs/${RAE}/chats/${working.session}`, { token: "ana" })).status).toBe(409);
    expect(w.agents.calls.filter((c) => c.startsWith("deleteSession"))).toEqual([]);
  });

  it("moves the chats archived before kiff/agents kept archives there, once", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "Connect my Stripe", ANA);
    const kept = await w.agents.api.startRun("t_acme", RAE, "Answer customer questions", ANA);
    await w.archived.add("t_acme", RAE, old.session);
    await w.archived.add("t_acme", RAE, "sess_gone"); // kiff/agents deleted it already
    const listed = await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" });
    expect(listed.body.chats.map((c: { session: string }) => c.session)).toEqual([kept.session]);
    expect(w.agents.calls.filter((c) => c.startsWith("archive"))).toEqual([`archive ${old.session}`, "archive sess_gone"]);
    expect(w.archived.held.size).toBe(0);
    await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" });
    expect(w.agents.calls.filter((c) => c.startsWith("archive"))).toHaveLength(2);
    // kiff/agents down: the archive is kept, to move next time.
    await w.archived.add("t_acme", RAE, kept.session);
    w.agents.fail.set("archive", new Error("down"));
    expect((await call(w, "GET", `/v1/tafs/${RAE}/chats`, { token: "ana" })).status).toBe(502);
    expect(w.archived.held.size).toBe(1);
  });

  it("lists what the taf's calls through KIFF acted on, from the runs' call_refs, only its own", async () => {
    const w = world();
    const job = await jobRun(w, new Date(NOW.getTime() - 3600_000), "Refunded pi_9.");
    const list = w.agents.events.get(job.session)!;
    list.push({ session: job.session, run: job.id, seq: list.length + 1, time: minutesAgo(59), kind: "call_ref", body: { invocation: "tc-88", value: "pi_9" } });
    // Anything else in a run is not a call's reference.
    list.push({ session: job.session, run: job.id, seq: list.length + 1, time: minutesAgo(59), kind: "agent_message", body: { invocation: "tc-x", value: "no" } });
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    w.agents.events.set(theirs.session, [{ session: theirs.session, run: theirs.id, seq: 1, time: minutesAgo(1), kind: "call_ref", body: { invocation: "tc-99", value: "pi_other" } }]);
    // Another person's chat on the same account: theirs alone.
    const viewers = await w.agents.api.startRun("t_acme", RAE, "Refund order 9", { requester: { kind: "member", id: "u_viewer" } });
    w.agents.events.get(viewers.session)!.push({ session: viewers.session, run: viewers.id, seq: 9, time: minutesAgo(2), kind: "call_ref", body: { invocation: "tc-77", value: "pi_viewers" } });
    const r = await call(w, "GET", `/v1/tafs/${RAE}/calls`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.calls).toEqual([{ invocation: "tc-88", value: "pi_9", at: minutesAgo(59) }]);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/calls`, { token: "viewer" })).status).toBe(200);
  });

  it("reads one chat on its own; another taf's chat or a job run is not found", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "First topic", ANA);
    w.agents.say(old, "On it.");
    w.at(new Date(NOW.getTime() - 60_000));
    const recent = await w.agents.api.startRun("t_acme", RAE, "Second topic", ANA);
    const r = await call(w, "GET", `/v1/tafs/${RAE}/conversation/${old.session}`, { token: "ana" });
    expect(r.status).toBe(200);
    expect(r.body.messages.map((m: { text: string }) => m.text)).toEqual(["First topic", "On it."]);
    expect(r.body.messages.every((m: { session: string }) => m.session === old.session)).toBe(true);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${recent.session}`, { token: "ana" })).body.messages).toHaveLength(1);
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${theirs.session}`, { token: "ana" })).status).toBe(404);
    const job = await jobRun(w, NOW, "Done.");
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${job.session}`, { token: "ana" })).status).toBe(404);
  });

  it("starts a new chat when asked, even with a live one, and goes on in a chat the owner reopened", async () => {
    const w = world();
    w.at(new Date(NOW.getTime() - 3600_000));
    const old = await w.agents.api.startRun("t_acme", RAE, "First topic", ANA);
    (w.agents.runs.find((x) => x.id === old.id) as { status: string }).status = "COMPLETED";
    w.at(new Date(NOW.getTime() - 60_000));
    const live = await w.agents.api.startRun("t_acme", RAE, "Second topic", ANA);
    (w.agents.runs.find((x) => x.id === live.id) as { status: string }).status = "COMPLETED";
    w.agents.calls.length = 0;
    const fresh = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "A new topic", new_chat: true } });
    expect(fresh.body.new_session).toBe(true);
    expect(fresh.body.session).not.toBe(live.session);
    const back = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "Back to the first", session: old.session } });
    expect(back.body).toMatchObject({ session: old.session, new_session: false });
    const theirs = await w.agents.api.startRun("t_other", MAX, "hi");
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "x", session: theirs.session } })).status).toBe(404);
  });
});

describe("another person's chats", () => {
  it("are never read: there is no route to them", async () => {
    const w = world();
    const bos = await w.agents.api.startRun("t_acme", RAE, "Refund order 7 for Ivo", { requester: { kind: "member", id: "u_bo" } });
    for (const path of ["people/u_bo/chats", `people/u_bo/conversation/${bos.session}`]) {
      const r = await call(w, "GET", `/v1/tafs/${RAE}/${path}`, { token: "ana", headers: { "Kiff-Read-Grant": "krd_any" } });
      expect([path, r.status]).toEqual([path, 404]);
    }
    expect((await call(w, "GET", `/v1/tafs/${RAE}/conversation/${bos.session}`, { token: "ana" })).status).toBe(404);
  });
});

describe("attachments (kiff/tafs#209)", () => {
  const PNG = { media_type: "image/png", name: "receipt.png", size: 2048, sha256: "a".repeat(64) };

  it("declares a file for the person and answers where the phone uploads it", async () => {
    const w = world();
    const r = await call(w, "POST", `/v1/tafs/${RAE}/attachments`, { token: "ana", body: PNG });
    expect(r.status).toBe(200);
    expect(r.body.attachment).toMatchObject({ kind: "image", name: "receipt.png", sent: false });
    expect(r.body.upload).toMatchObject({ method: "PUT" });
    expect(w.agents.calls.at(-1)).toBe(`createAttachment ${RAE} member:u_ana`);
    // What kiff/agents refuses is said as it said it, before any upload.
    const big = await call(w, "POST", `/v1/tafs/${RAE}/attachments`, { token: "ana", body: { ...PNG, size: 11 * 1024 * 1024 } });
    expect(big.status).toBe(400);
    expect(big.body.error).toContain("receipt.png");
    for (const bad of [{ ...PNG, sha256: "xyz" }, { ...PNG, size: 0 }, { ...PNG, media_type: "" }]) {
      expect((await call(w, "POST", `/v1/tafs/${RAE}/attachments`, { token: "ana", body: bad })).status).toBe(400);
    }
    expect((await call(w, "POST", `/v1/tafs/${MAX}/attachments`, { token: "ana", body: PNG })).status).toBe(404);
  });

  it("sends files with the message, alone or with words, and shows them in the thread", async () => {
    const w = world();
    const id = (await call(w, "POST", `/v1/tafs/${RAE}/attachments`, { token: "ana", body: PNG })).body.attachment.id as string;
    const sent = await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "", attachments: [id], new_chat: true } });
    expect(sent.status).toBe(200);
    const thread = (await call(w, "GET", `/v1/tafs/${RAE}/conversation`, { token: "ana" })).body;
    const mine = thread.messages.find((m: { from: string; attachments?: unknown[] }) => m.from === "owner" && m.attachments);
    expect(mine).toMatchObject({ text: "", attachments: [{ id, kind: "image", name: "receipt.png", media_type: "image/png", size: 2048 }] });
    // Sent once: a second message naming it is kiff/agents' 409.
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "again", attachments: [id], new_chat: true } })).status).toBe(409);
  });

  it("takes at most five files, each once, by the ids uploads gave, and words or files", async () => {
    const w = world();
    const id = (n: number) => `att_${String(n).padStart(32, "0")}`;
    for (const attachments of [[id(1), id(1)], [1, 2, 3, 4, 5, 6].map(id), ["../etc"], "att_1"]) {
      expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "hi", attachments } })).status).toBe(400);
    }
    expect((await call(w, "POST", `/v1/tafs/${RAE}/messages`, { token: "ana", body: { text: "", attachments: [] } })).status).toBe(400);
    expect(w.agents.calls.filter((c) => c.startsWith("startRun"))).toEqual([]);
  });

  it("opens a file only for the person who attached it", async () => {
    const w = world();
    const id = (await call(w, "POST", `/v1/tafs/${RAE}/attachments`, { token: "ana", body: PNG })).body.attachment.id as string;
    const mine = await call(w, "GET", `/v1/tafs/${RAE}/attachments/${id}`, { token: "ana" });
    expect(mine.status).toBe(200);
    expect(mine.body.url).toContain(id);
    // Bo is on the account and uses Rae, but it's Ana's file.
    expect((await call(w, "GET", `/v1/tafs/${RAE}/attachments/${id}`, { token: "approver" })).status).toBe(404);
    expect((await call(w, "GET", `/v1/tafs/${RAE}/attachments/..%2Fx`, { token: "ana" })).status).toBe(404);
  });
});
