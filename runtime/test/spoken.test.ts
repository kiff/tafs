import { describe, expect, it } from "vitest";
import { handle, handleStream, type HTTPEvent, SPOKEN_RUNS_READ, type Taf, waitsOnAGate } from "../src/cloud/handler.js";
import type { Run } from "../src/cloud/agents.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

// Voice mode's server check (the voice brief's security decision 3): a send marked `spoken: true` never answers a question
// that gates an action (a held call, a confirm, an approval, a sign-in): 409 `needs_your_phone`, nothing sent. Plain
// questions, a new chat, and anything typed go as before.

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const BO = { ...ME, subject: "u_bo" };
const NOW = new Date("2026-10-16T12:00:00Z");
const ANA = { requester: { kind: "member" as const, id: "u_ana" } };
const RAE = "taf-aaaa0000000000000000";
const CONFIRM = { type: "confirm", id: "which", title: "Refund order 7?", options: [{ value: "yes", label: "Refund" }, { value: "no", label: "Not now" }] };
const QUESTIONS = { type: "questions", id: "qs", questions: [{ text: "Which day should it remind you?" }] };

function world() {
  const agents = fakeAgents(() => NOW);
  const tafs = memoryTafs();
  const taf: Taf = { id: RAE, name: "Rae", job: "refunds", kiffAgent: "rae", nameClaim: "c", created: "2026-10-15T09:00:00Z" };
  tafs.held.set(`t_acme#${RAE}`, taf);
  void agents.api.putAgent("t_acme", RAE, {} as never);
  void agents.api.createSchedule("t_acme", { id: RAE, agent: RAE, cron: "*/30 * * * *", input: "Work the refund queue.", enabled: true });
  return { agents, tafs, coach: memoryCoach(() => NOW) };
}
type World = ReturnType<typeof world>;

function kiff(byToken: Record<string, object>) {
  return (async (url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    const me = byToken[token];
    if (me && String(url).endsWith("/v1/me/access")) return new Response(JSON.stringify({ agents: { rae: { use: true, oversee: false, manage: true } } }), { status: 200 });
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
}

async function call(w: World, path: string, body: unknown, token = "ana") {
  const event: HTTPEvent = { rawPath: path, requestContext: { http: { method: "POST" } }, headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) };
  const deps = {
    agents: w.agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: w.tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(), coach: w.coach,
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined,
    fetch: kiff({ ana: ME, bo: BO }), now: () => NOW,
  };
  if (path.endsWith("/stream")) {
    const r = await handleStream(event, deps);
    let raw = "";
    for await (const chunk of r.body) raw += chunk;
    // A refusal is one JSON body; a stream is server-sent events.
    return { status: r.statusCode, body: raw.startsWith("{") ? JSON.parse(raw) : {} };
  }
  const r = await handle(event, deps);
  return { status: r.statusCode, body: typeof r.body === "string" ? JSON.parse(r.body) : undefined };
}

/** Ana's chat with Rae, its run waiting on `card`. */
async function waitingOn(w: World, card: { id: string; type: string } & Record<string, unknown>) {
  const run = await w.agents.api.startRun("t_acme", RAE, "Refund order 7", ANA);
  w.agents.ask(w.agents.runs.find((r) => r.id === run.id)!, card);
  return run;
}

/** Ana's chat with Rae, its run waiting on a call KIFF holds. */
async function heldCall(w: World) {
  const run = await w.agents.api.startRun("t_acme", RAE, "Refund order 7", ANA);
  Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { status: "PAUSED",
    requirements: [{ call_id: "c1", tool: "stripe_refund", input: {}, operation: "op", exception: "exc_1", expires: "2026-10-16T13:00:00Z" }] });
  return run;
}

const started = (w: World) => w.agents.calls.filter((c) => c.startsWith("startRun") || c.startsWith("answerCard") || c.startsWith("steerRun"));

describe("a spoken send", () => {
  it("is refused while a confirm, an approval it isn't steered under, a sign-in or a card tafs doesn't know waits: nothing is sent", async () => {
    for (const [what, make] of [
      ["confirm", (w: World) => waitingOn(w, CONFIRM)],
      ["approval", (w: World) => waitingOn(w, { type: "approval", id: "ap1", grant: "g1" })],
      ["sign_in", (w: World) => waitingOn(w, { type: "sign_in", id: "si1" })],
      ["a card tafs doesn't know", (w: World) => waitingOn(w, { type: "newer_card", id: "n1" })],
    ] as const) {
      const w = world();
      const run = await make(w);
      w.agents.calls.length = 0;
      for (const body of [{ text: "yes", spoken: true }, { text: "yes", spoken: true, session: run.session }]) {
        for (const path of [`/v1/tafs/${RAE}/messages`, `/v1/tafs/${RAE}/messages/stream`]) {
          const r = await call(w, path, body);
          expect(r.status, `${what} ${path}`).toBe(409);
          expect(r.body.code, what).toBe("needs_your_phone");
        }
      }
      expect(started(w), what).toEqual([]);
      // The same words typed go as before.
      expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "yes" })).status, what).toBe(200);
    }
  });

  it("goes when what waits is plain questions, a vendor's event, or nothing; into a new chat; or another chat than the one that waits", async () => {
    const w = world();
    await waitingOn(w, QUESTIONS);
    expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "Monday", spoken: true })).status).toBe(200);
    const x = world();
    const gated = await waitingOn(x, CONFIRM);
    expect((await call(x, `/v1/tafs/${RAE}/messages`, { text: "a new job", spoken: true, new_chat: true })).status).toBe(200);
    const other = await x.agents.api.startRun("t_acme", RAE, "Something else", ANA);
    Object.assign(x.agents.runs.find((r) => r.id === other.id)!, { status: "COMPLETED" });
    expect(gated.session).not.toBe(other.session);
    expect((await call(x, `/v1/tafs/${RAE}/messages`, { text: "and then?", spoken: true, session: other.session })).status).toBe(200);
  });

  it("only counts the person's own waiting runs", async () => {
    const w = world();
    await waitingOn(w, CONFIRM);
    expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "hello", spoken: true }, "bo")).status).toBe(200);
  });

  it("is refused, whatever it says, when the runs can't be read, or more than are read", async () => {
    const w = world();
    w.agents.fail.set("runs", new Error("down"));
    expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "yes", spoken: true })).body.code).toBe("needs_your_phone");
    w.agents.fail.set("runs", new Error("down"));
    expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "Read me the draft", spoken: true })).body.code).toBe("needs_your_phone");
    const x = world();
    for (let i = 0; i < SPOKEN_RUNS_READ; i++) await x.agents.api.trigger("t_acme", RAE);
    expect((await call(x, `/v1/tafs/${RAE}/messages`, { text: "yes", spoken: true })).body.code).toBe("needs_your_phone");
    expect((await call(x, `/v1/tafs/${RAE}/messages`, { text: "Read me the draft", spoken: true })).body.code).toBe("needs_your_phone");
  });

  it("goes as typed, whatever it says, while only a held call waits: a call it leads to is held again", async () => {
    for (const text of ["Read me the draft", "What does it say?", "Change the time to 10:45", "Lis-moi le brouillon", "Léeme el borrador", "The draft.", "yes", "Yes, send it.", "Oui, envoie-le", "Refund", "2"]) {
      const w = world();
      const run = await heldCall(w);
      w.agents.calls.length = 0;
      const r = await call(w, `/v1/tafs/${RAE}/messages`, { text, spoken: true, session: run.session });
      expect(r.status, text).toBe(200);
      expect(started(w).length, text).toBe(1);
      // the held call still waits for the phone: nothing answered it
      expect(w.agents.runs.find((x) => x.id === run.id)!.status, text).toBe("PAUSED");
    }
  });

  it("is refused, whatever it says, while a confirm, a sign-in, a drive or a card tafs doesn't know waits: kiff/agents would set it aside and go on", async () => {
    for (const [what, input] of [
      ["confirm", CONFIRM],
      ["sign_in", { type: "sign_in", id: "si1" }],
      ["drive", { type: "drive", id: "d1" }],
      ["a card tafs doesn't know", { type: "newer_card", id: "n1" }],
      ["an approval it isn't steered under", { type: "approval", id: "ap1", grant: "g1" }],
    ] as const) {
      for (const text of ["Yes, send it to Ana", "yes delete them", "Oui, envoie le mail", "Sí, mándaselo a Ana", "Yes, go ahead and send the draft now please, thanks a lot", "Read me the draft"]) {
        const w = world();
        const run = await waitingOn(w, input);
        w.agents.calls.length = 0;
        for (const body of [{ text, spoken: true }, { text, spoken: true, session: run.session }]) {
          for (const path of [`/v1/tafs/${RAE}/messages`, `/v1/tafs/${RAE}/messages/stream`]) {
            const r = await call(w, path, body);
            expect(r.status, `${what} ${path}: ${text}`).toBe(409);
            expect(r.body.code, `${what}: ${text}`).toBe("needs_your_phone");
          }
        }
        expect(started(w), `${what}: ${text}`).toEqual([]);
      }
    }
  });

  it("is refused, whatever it says, while a requirement of a kind tafs doesn't know waits", async () => {
    const w = world();
    const run = await w.agents.api.startRun("t_acme", RAE, "Refund order 7", ANA);
    Object.assign(w.agents.runs.find((r) => r.id === run.id)!, { status: "PAUSED",
      requirements: [{ call_id: "c1", tool: "x", input: {}, operation: "op", expires: "2026-10-16T13:00:00Z", kind: "newer_kind" }] });
    w.agents.calls.length = 0;
    for (const text of ["Read me the draft", "yes"]) {
      for (const path of [`/v1/tafs/${RAE}/messages`, `/v1/tafs/${RAE}/messages/stream`]) {
        const r = await call(w, path, { text, spoken: true, session: run.session });
        expect(r.status, `${path}: ${text}`).toBe(409);
        expect(r.body.code, `${path}: ${text}`).toBe("needs_your_phone");
      }
    }
    expect(started(w)).toEqual([]);
  });

  it("goes into the approval it's steered under, whatever it says; the approval still waits for the phone", async () => {
    const w = world();
    const run = await waitingOn(w, { type: "approval", id: "ap1", grant: "g1" });
    await w.coach.put(`t_acme#${RAE}#u_ana#approval-waiting`, { session: run.session, run: run.id, component: "ap1" }, new Date("2026-10-16T13:00:00Z"));
    w.agents.calls.length = 0;
    for (const text of ["yes", "Read me the draft"]) {
      w.agents.calls.length = 0;
      const r = await call(w, `/v1/tafs/${RAE}/messages`, { text, spoken: true, session: run.session });
      expect(r.status, text).toBe(200);
      expect(started(w), text).toEqual([expect.stringMatching(/^steerRun/)]);
      // the approval still waits for the phone: a message never presses it
      expect(w.agents.runs.find((x) => x.id === run.id)!.status, text).toBe("PAUSED");
    }
    // steered under another run's approval, this one's card isn't left as it is
    const x = world();
    const other = await waitingOn(x, { type: "approval", id: "ap1", grant: "g1" });
    await x.coach.put(`t_acme#${RAE}#u_ana#approval-waiting`, { session: other.session, run: "run_elsewhere", component: "ap1" }, new Date("2026-10-16T13:00:00Z"));
    expect((await call(x, `/v1/tafs/${RAE}/messages`, { text: "Read me the draft", spoken: true, session: other.session })).body.code).toBe("needs_your_phone");
  });

  it("is refused, whatever it says, while a confirm waits: no word list is read", async () => {
    for (const text of ["yes", "Yes, send it.", "no", "OK", "okay go ahead", "d'accord", "Oui, envoie-le", "vale, envíalo", "sí", "the first one", "2", "Refund", "not now please", "Right.", "ja bitte", "sì, mandala", "va bene", "d'accordo", "sí, mándalo", "sim, pode mandar", "tá bom", "ja, schick es ab", "mach das", "go for it", "sounds good", ""]) {
      const w = world();
      const run = await waitingOn(w, CONFIRM);
      w.agents.calls.length = 0;
      const r = await call(w, `/v1/tafs/${RAE}/messages`, { text: text || "yes", spoken: true, session: run.session });
      expect(r.body.code, text).toBe("needs_your_phone");
      expect(started(w), text).toEqual([]);
    }
  });

  it("never answers a card the old way, unless it's plain questions", async () => {
    const w = world();
    await waitingOn(w, CONFIRM);
    expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "[confirm which] yes", spoken: true, new_chat: true })).body.code).toBe("needs_your_phone");
  });

  it("takes spoken as true or false only", async () => {
    const w = world();
    for (const spoken of ["true", 1, null, {}]) {
      expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "hello", spoken })).status, String(spoken)).toBe(400);
    }
    expect((await call(w, `/v1/tafs/${RAE}/messages`, { text: "hello", spoken: false })).status).toBe(200);
  });
});

describe("a spoken card answer", () => {
  it("answers plain questions, and nothing that gates an action", async () => {
    const w = world();
    await waitingOn(w, CONFIRM);
    expect((await call(w, `/v1/tafs/${RAE}/components/which/answer`, { answer: "yes", spoken: true })).body.code).toBe("needs_your_phone");
    expect(w.agents.calls.some((c) => c.startsWith("answerCard"))).toBe(false);
    expect((await call(w, `/v1/tafs/${RAE}/components/which/answer`, { answer: "yes" })).status).toBe(200);
    const x = world();
    await waitingOn(x, QUESTIONS);
    expect((await call(x, `/v1/tafs/${RAE}/components/qs/answer`, { answer: { "Which day should it remind you?": { value: "Monday" } }, spoken: true })).status).toBe(200);
  });
});

// A taf's question (kiff/agents' ask_owner) waits in its chat for the person its run acts for: a reply, typed or spoken, is
// their message, which kiff/agents gives the question, and the run goes on. Decided by the card's type and the run's own
// pause, never by what the question or the reply says, so two unrelated questions, one from a page in French, go the same.
const ASK = { type: "ask_owner", id: "size", text: "Which size should I order?", options: [{ value: "m", label: "Medium" }, { value: "l", label: "Large" }] };
const ASK_FR = { type: "ask_owner", id: "creneau", text: "Quel créneau dois-je réserver sur la page du coiffeur ?", options: [{ value: "9h", label: "9 h" }, { value: "14h", label: "14 h" }] };

describe("a reply to a taf's question", () => {
  it("goes to the chat it waits in, typed or spoken, as two unrelated questions, one from a page in French, go the same", async () => {
    for (const [card, words] of [[ASK, ["Medium, please", "Large"]], [ASK_FR, ["Plutôt 14 h", "9 h"]]] as const) {
      for (const spoken of [false, true]) {
        for (const path of [`/v1/tafs/${RAE}/messages`, `/v1/tafs/${RAE}/messages/stream`]) {
          const w = world();
          const run = await waitingOn(w, card);
          w.agents.calls.length = 0;
          const r = await call(w, path, { text: words[0], spoken, session: run.session });
          expect(r.status, `${card.id} ${path} spoken=${spoken}`).toBe(200);
          // Sent into its chat, where kiff/agents gives it to the question: never refused as a gate, never another chat.
          const how = path.endsWith("/stream") ? "streamRun" : "startRun";
          expect(w.agents.calls.filter((c) => /^(startRun|streamRun|answerCard|steerRun) /.test(c)), `${card.id} ${path}`).toEqual([`${how} ${RAE} ${run.session}`]);
        }
      }
    }
  });

  it("answers by a choice from its own chat only, typed or spoken: the chat goes with the answer", async () => {
    for (const card of [ASK, ASK_FR]) {
      for (const spoken of [false, true]) {
        const w = world();
        const run = await waitingOn(w, card);
        w.agents.calls.length = 0;
        const r = await call(w, `/v1/tafs/${RAE}/components/${card.id}/answer`, { answer: card.options[1]!.value, spoken, session: run.session });
        expect(r.status, `${card.id} spoken=${spoken}`).toBe(200);
        expect(w.agents.calls, card.id).toEqual([`answerCard ${RAE} ${run.id} ${card.id} ${JSON.stringify(card.options[1]!.value)} session=${run.session}`]);
      }
    }
    // Any other card's answer names no chat, as before.
    const x = world();
    await waitingOn(x, CONFIRM);
    x.agents.calls.length = 0;
    expect((await call(x, `/v1/tafs/${RAE}/components/which/answer`, { answer: "yes" })).status).toBe(200);
    expect(x.agents.calls).toEqual([`answerCard ${RAE} ${x.agents.runs[0]!.id} which "yes"`]);
  });
});

describe("what gates", () => {
  const run = (requirements: Run["requirements"], status = "PAUSED") => ({ id: "r", status, requirements } as Run);
  const card = (type: string, extra = {}) => ({ call_id: "c", tool: "show", input: { type, id: "x" }, operation: "", expires: "2026-10-23T12:00:00Z", kind: "card", ...extra });
  it("a held call or any card but questions, unanswered and not expired, in a paused run", () => {
    expect(waitsOnAGate(run([card("confirm")]), NOW)).toBe(true);
    expect(waitsOnAGate(run([card("questions")]), NOW)).toBe(false);
    // A taf's question is answered in words, never an approval, as plain questions are.
    expect(waitsOnAGate(run([card("ask_owner")]), NOW)).toBe(false);
    expect(waitsOnAGate(run([{ call_id: "c", tool: "pay", input: {}, operation: "op", expires: "2026-10-23T12:00:00Z" }]), NOW)).toBe(true);
    expect(waitsOnAGate(run([{ call_id: "c", tool: "pay", input: {}, operation: "op", expires: "2026-10-23T12:00:00Z", kind: "event" }]), NOW)).toBe(false);
    expect(waitsOnAGate(run([card("confirm", { answered: "2026-10-16T11:00:00Z" })]), NOW)).toBe(false);
    expect(waitsOnAGate(run([card("confirm", { expires: "2026-10-16T11:00:00Z" })]), NOW)).toBe(false);
    expect(waitsOnAGate(run([card("confirm")], "RUNNING"), NOW)).toBe(false);
    expect(waitsOnAGate(run([card("confirm", { input: null })]), NOW)).toBe(true);
  });
});

