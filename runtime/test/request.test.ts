import { wordsIn } from "../src/cloud/words/index.js";
import { describe, expect, it } from "vitest";
import type { Run, SessionEvent } from "../src/cloud/agents.js";
import { ANSWER_MAX, forEveryone, fromOf, fromWords, requestDetail } from "../src/cloud/request.js";
import { handoffSource, isPaySource, retrySource } from "../src/cloud/runsource.js";
import { paySource } from "../src/cloud/payoutcome.js";

const now = new Date("2026-11-02T22:50:00Z");
const run: Run = { id: "run_1", agent: "rae", session: "s1", trigger: "api", source: "email", requester: { kind: "door", id: "h" }, status: "COMPLETED",
  cost_micro_usd: 0, turns: 2, created: "2026-11-02T22:41:00Z", updated: "2026-11-02T22:42:30Z" };
const usage = (seq: number, time: string, waited: unknown[]): SessionEvent => ({ session: "s1", run: "run_1", seq, time, kind: "usage", body: { timing: { ms: 1000, waited } } });

describe("a request, step by step", () => {
  it("says where it came from, each call in KIFF's title, the reply and the end", () => {
    const events = [
      usage(1, "2026-11-02T22:41:20Z", [{ tool: "stripe_charge_k3f9" }]),
      usage(2, "2026-11-02T22:42:00Z", [{ tool: "stripe_refund_k3f9" }, { tool: "unnamed_k3f9", is_error: true }]),
      { session: "s1", run: "other", seq: 3, time: "2026-11-02T22:42:00Z", kind: "usage", body: { timing: { waited: [{ tool: "x" }] } } } as SessionEvent,
    ];
    const titles = new Map([["stripe_charge_k3f9", "Look up a charge"], ["stripe_refund_k3f9", "Refund a payment"]]);
    const d = requestDetail(run, events, [{ run: "run_1", door: "d", app: "email", status: "not_sent", why: "the email provider was down", at: "2026-11-02T22:42:20Z" }], "Europe/Paris", now, titles);
    expect(d.from).toBe("By email");
    expect(d.steps.map((s) => [s.label, s.line, s.state])).toEqual([
      ["Received", "By email, 23:41", "done"],
      ["Look up a charge", "23:41", "done"],
      ["Refund a payment", "23:42", "done"],
      ["Worked on it", "Didn't go through · 23:42", "failed"],
      ["Reply not delivered", "Reply not sent: the email provider was down", "failed"],
      ["Done", "23:42", "done"],
    ]);
  });

  // 1 Dec, KIFF support: a reply held for the owner read "Reply not sent: the provider didn't take it", though nothing had
  // gone to the provider. It waits for the owner, as a step and on the work line, in the person's language.
  it("says a reply held for the owner waits for them, never that the provider refused it", () => {
    const held = [{ run: "run_1", door: "d", app: "email", status: "held" as const, at: "2026-11-02T22:42:20Z" }];
    const d = requestDetail(run, [], held, "Europe/Paris", now, new Map());
    const step = d.steps.find((s) => s.label === "Waiting for you")!;
    expect(step).toMatchObject({ line: "Waiting for you", state: "waiting" });
    expect(JSON.stringify(d.steps)).not.toContain("provider");
    expect(JSON.stringify(d.steps)).not.toContain("Reply not");
    const fr = requestDetail(run, [], held, "Europe/Paris", now, new Map(), undefined, [], "fr");
    expect(fr.steps.some((s) => s.label === wordsIn("fr").act_held && s.state === "waiting")).toBe(true);
    // A reply the provider did refuse still says so, with its reason.
    const refused = requestDetail(run, [], [{ ...held[0]!, status: "not_sent", why: "the email provider was down" }], "Europe/Paris", now, new Map());
    expect(refused.steps.find((s) => s.label === "Reply not delivered")).toMatchObject({ line: "Reply not sent: the email provider was down", state: "failed" });
  });

  it("is written in the person's language: the steps, the times and where it came from; KIFF's titles and the provider's words as they are", () => {
    const events = [usage(1, "2026-11-02T22:41:20Z", [{ tool: "stripe_charge_k3f9" }, { tool: "unnamed_k3f9", is_error: true }])];
    const titles = new Map([["stripe_charge_k3f9", "Look up a charge"]]);
    const d = requestDetail(run, events, [{ run: "run_1", door: "d", app: "email", status: "not_sent", why: "the email provider was down", at: "2026-11-02T22:42:20Z" }], "Europe/Paris", now, titles, undefined, [], "de");
    expect(d.steps.map((s) => [s.label, s.line])).toEqual([
      ["Empfangen", "Per E-Mail, 23:41"],
      ["Look up a charge", "23:41"],
      ["Daran gearbeitet", "Nicht durchgegangen · 23:41"],
      ["Antwort nicht zugestellt", "Antwort nicht gesendet: the email provider was down"],
      ["Erledigt", "23:42"],
    ]);
    const retry = requestDetail({ ...run, status: "RUNNING", state: "retrying", try: 1, of: 3, next_at: "2026-11-03T08:15:00Z" }, [], [], "Europe/Paris", now, undefined, undefined, [], "pl");
    expect(retry.steps.at(-1)).toEqual({ label: `Następna próba ${new Intl.DateTimeFormat("pl", { timeZone: "Europe/Paris", weekday: "short" }).format(new Date("2026-11-03T08:15:00Z"))} o 09:15`, line: "Próba 2 z 3", state: "next" });
  });

  it("a retrying request says its next try, and that the last one needs you", () => {
    const d = requestDetail({ ...run, status: "RUNNING", state: "retrying", try: 3, of: 3, next_at: "2026-11-02T22:15:00Z" }, [], [], "Europe/Paris", now);
    expect(d.steps.at(-1)).toEqual({ label: "Next try 23:15", line: "If it fails again, this needs you", state: "next" });
    expect(requestDetail({ ...run, status: "RUNNING", state: "retrying", try: 1, of: 3 }, [], [], "UTC", now).steps.at(-1)).toMatchObject({ label: "Next try soon", line: "Try 2 of 3" });
  });

  it("a call that failed and was retried with the same tool and input shows the retry's outcome only; a later call with other input keeps its own step", () => {
    const events = [
      usage(1, "2026-11-02T22:41:20Z", [{ tool: "stripe_charge_k3f9", is_error: true, input_hash: "c1" }]),
      usage(2, "2026-11-02T22:42:00Z", [{ tool: "stripe_charge_k3f9", input_hash: "c1" }, { tool: "stripe_refund_k3f9", is_error: true, input_hash: "r1" }]),
      usage(3, "2026-11-02T22:42:30Z", [{ tool: "stripe_refund_k3f9", input_hash: "r2" }]),
    ];
    const titles = new Map([["stripe_charge_k3f9", "Look up a charge"], ["stripe_refund_k3f9", "Refund a payment"]]);
    const d = requestDetail(run, events, [], "UTC", now, titles);
    expect(d.steps.map((s) => [s.label, s.state])).toEqual([
      ["Received", "done"],
      ["Look up a charge", "done"],
      ["Refund a payment", "failed"],
      ["Refund a payment", "done"],
      ["Done", "done"],
    ]);
  });

  it("a held call waits for the owner", () => {
    const held: SessionEvent = { session: "s1", run: "run_1", seq: 1, time: "2026-11-02T22:41:30Z", kind: "tool_result", body: { state: "held", hold: { exception: "x" } } };
    const d = requestDetail({ ...run, status: "PAUSED", requirements: [{ exception: "x" } as never] }, [held], [], "UTC", now);
    expect(d.steps.map((s) => s.label)).toEqual(["Received", "Held for your approval", "Waiting for your approval"]);
    // Waiting for the owner: no step is the app's.
    expect(d.steps.some((s) => s.waits_on)).toBe(false);
  });

  it("a call whose outcome comes later waits for the app, in the connection's words, and the step says so", () => {
    const wait = { call_id: "c1", tool: "desk_reply", input: {}, operation: "", expires: "2026-11-02T23:00:00Z", kind: "event", wait: { grant: "grt_desk", event: "DESK_NEW_TICKET", key: "reply_1", words: "The desk answers when the customer replies." } };
    const d = requestDetail({ ...run, status: "PAUSED", requirements: [wait] }, [], [], "UTC", now);
    expect(d.waiting_for).toBe("The desk answers when the customer replies.");
    expect(d.steps.at(-1)).toEqual({ label: "The desk answers when the customer replies.", state: "waiting", waits_on: "app" });
    // An open card for the owner beside the wait: the step is the owner's, with nothing on the app.
    const card = { call_id: "c3", tool: "show", input: { type: "confirm", id: "which" }, operation: "", expires: "2026-11-02T23:00:00Z", kind: "card" };
    const withCard = requestDetail({ ...run, status: "PAUSED", requirements: [wait, card] }, [], [], "UTC", now);
    expect(withCard.waiting_for).toBeUndefined();
    expect(withCard.steps.at(-1)).toEqual({ label: "Waiting for an answer", state: "waiting" });
    // Answered, the run goes on: nothing waits on the app any more.
    expect(requestDetail({ ...run, status: "RUNNING", requirements: [{ ...wait, answered: "2026-11-02T22:50:00Z" }] }, [], [], "UTC", now).steps.at(-1)).toEqual({ label: "Working on it", state: "next" });
  });

  it("where it came from", () => {
    expect(fromOf({ ...run, source: "whatsapp" })).toBe("By WhatsApp");
    expect(fromOf({ ...run, source: undefined, requester: undefined, trigger: "schedule" })).toBe("Its schedule");
    expect(fromOf({ ...run, source: undefined, requester: { kind: "member", id: "ana" } })).toBe("From its chat");
    expect(fromOf({ ...run, source: undefined, requester: undefined, trigger: "api" })).toBe("Run now");
  });

  // Coach's task for a taf, tafs trying a delivery again and a purchase's outcome turn read "Run now" in a run's detail and
  // on Usage, though nobody tapped Run now: each says what started it.
  it("never says Run now for Coach's task, a delivery tried again or a purchase's outcome", () => {
    const none = { ...run, source: undefined, requester: undefined, trigger: "api" };
    expect(fromOf({ ...none, requester: { kind: "agent", id: "coach" } })).toBe("Handed by Coach");
    expect(fromOf({ ...none, source: retrySource("run_bo", "drive:Invoices") })).toBe("Retried by tafs");
    expect(fromOf({ ...none, source: paySource("prop_1") })).toBe("After a purchase");
    expect(isPaySource(paySource("Prop:With/Anything"))).toBe(true);
    expect(isPaySource("pay.short")).toBe(false);
    // Usage reads KIFF's run record the same way.
    expect(fromWords("api", undefined, "agent", "fr")).toBe("Transmis par Coach");
    expect(fromWords("api", paySource("prop_1"), undefined, "de")).toBe("Nach einem Kauf");
    // A hand-off with no name to give (Usage) is by another taf; the request view names it.
    expect(fromWords("api", handoffSource("taf-0123456789abcdef0123", "k"), undefined)).toBe("Handed by another taf");
    // A person's chat still reads as their chat, and a schedule as its schedule.
    expect(fromWords("api", undefined, "member")).toBe("From its chat");
    expect(fromWords("schedule", undefined, "agent")).toBe("Its schedule");
  });

  it("in a right-to-left language, each new line opens with its own script, so it lays out right to left", () => {
    const rtl = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u;
    for (const lang of ["ar", "he", "ur"] as const) {
      const w = wordsIn(lang);
      for (const line of [w.from_coach, w.from_retry, w.from_pay]) expect(line, `${lang}: ${line}`).toMatch(rtl);
    }
  });
});

describe("what a request answered", () => {
  // 5 Dec, B6: an app event's run ended Done and its summary showed nowhere. The request now carries it, from where it came.
  it("carries a done run's answer, never a door's, and names an app's event", () => {
    const own: Run = { ...run, trigger: "api", source: "app_event", requester: undefined, output: "Two new mails: a refund and a meeting.\n" };
    expect(requestDetail(own, [], [], "Europe/Paris", now, new Map(), undefined, [], "en", undefined, "Outlook · new email")).toMatchObject({
      from: "By Outlook · new email", answer: "Two new mails: a refund and a meeting." });
    expect(requestDetail(own, [], [], "Europe/Paris", now, new Map()).from).toBe("By an app's event");
    expect(requestDetail({ ...own, status: "RUNNING" }, [], [], "Europe/Paris", now, new Map()).answer).toBeUndefined();
    expect(requestDetail({ ...own, output: "  " }, [], [], "Europe/Paris", now, new Map()).answer).toBeUndefined();
    expect(requestDetail({ ...run, output: "Refunded." }, [], [], "Europe/Paris", now, new Map()).answer).toBeUndefined();
    expect(requestDetail({ ...own, source: "schedule", trigger: "schedule" }, [], [], "Europe/Paris", now, new Map()).answer).toBe("Two new mails: a refund and a meeting.");
    expect(fromOf(own, "fr", undefined, "Outlook · nouveau mail")).toBe(wordsIn("fr").from_door("Outlook · nouveau mail"));
    // A person's chat run (or Coach's task for them) answers that person: no one else reads its answer.
    const chat: Run = { ...own, source: undefined, trigger: "api", requester: { kind: "member", id: "u_bo" } };
    const read = (r: Run, reader?: string) => requestDetail(r, [], [], "Europe/Paris", now, new Map(), undefined, [], "en", undefined, undefined, reader).answer;
    expect(read(chat, "u_bo")).toBe("Two new mails: a refund and a meeting.");
    expect(read(chat, "u_ana")).toBeUndefined();
    expect(read(chat)).toBeUndefined();
    expect(read({ ...chat, requester: { kind: "agent", id: "u_bo" } }, "u_ana")).toBeUndefined();
    expect(read(own, "u_ana")).toBe("Two new mails: a refund and a meeting.");
    // Done in its own state only: a reply cut off at the length limit, a refusal, or a run stopped at its cap has no answer.
    for (const stop of ["max_token", "refused", "turn_cap", "cost_cap"]) expect(read({ ...own, stop }, "u_ana")).toBeUndefined();
    expect(read({ ...own, stop: "answered" }, "u_ana")).toBe("Two new mails: a refund and a meeting.");
    // A long one is cut, and says so.
    const long = requestDetail({ ...own, output: "x".repeat(ANSWER_MAX + 5) }, [], [], "Europe/Paris", now, new Map());
    expect(long.answer).toHaveLength(ANSWER_MAX);
    expect(long.answer_cut).toBe(true);
    expect(requestDetail(own, [], [], "Europe/Paris", now, new Map()).answer_cut).toBeUndefined();
  });

  // tafs#2872: a run's answer is everyone's only when an app's event or the timetable started it with no one asking. Any
  // other run with no requester carries a person's words onward: another member reading its request gets no answer.
  it("never answers another member for a retry, a hand-off, Coach's task in a person's chat or a door's run", () => {
    const own: Run = { ...run, trigger: "api", source: "app_event", requester: undefined, output: "Ana's refund is 89 euros." };
    const read = (r: Run) => requestDetail(r, [], [], "Europe/Paris", now, new Map(), undefined, [], "en", undefined, undefined, "u_ana").answer;
    for (const r of [
      { ...own, source: retrySource("run_bo", "drive:Invoices") },
      { ...own, source: handoffSource("taf-0123456789abcdef0123", "run_bo:taf-2") },
      { ...own, source: undefined },
      { ...own, source: undefined, trigger: "owner" },
      { ...own, source: "email" },
      { ...own, source: "api" },
      { ...own, requester: { kind: "manager", id: "u_bo" } },
      { ...own, trigger: "schedule", source: "sch_1", requester: { kind: "member", id: "u_bo" } },
    ] as Run[]) {
      expect(read(r), JSON.stringify([r.trigger, r.source, r.requester])).toBeUndefined();
      expect(forEveryone(r)).toBe(false);
    }
    expect(read(own)).toBe("Ana's refund is 89 euros.");
    expect(read({ ...own, trigger: "schedule", source: "sch_1" })).toBe("Ana's refund is 89 euros.");
  });
});

describe("a request whose steps didn't all go through", () => {
  const NOW = new Date("2026-11-02T23:00:00Z");
  const last = (r: Run) => requestDetail(r, [], [], "UTC", NOW).steps.at(-1)!;

  it("ends on the run's own line, marked failed, never done, whenever a call wasn't sent", () => {
    for (const tally of [{ browse_open_4vxj: { sent: 1, refused: 2 } }, { send: { failed: 1 } }, { refund: { held: 1 } }, { send: { sent: 2, unknown: 1 } }]) {
      const step = last({ ...run, stop: "answered", tally });
      expect(step.state).toBe("failed");
      expect(step.label).toMatch(/^Ended at 22:42 · /);
    }
  });

  it("ends on Done, marked done, when every call was sent or none was counted", () => {
    expect(last({ ...run, stop: "answered", tally: { send: { sent: 2 } } })).toEqual({ label: "Done", line: "22:42", state: "done" });
    expect(last({ ...run, stop: "answered" })).toEqual({ label: "Done", line: "22:42", state: "done" });
  });
});
