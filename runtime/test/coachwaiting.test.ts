import { describe, expect, it } from "vitest";
import type { Run } from "../src/cloud/agents.js";
import { coachCounted, coachWaitingOf, coachWaitingOlder, waitedSince, waitingOn } from "../src/cloud/coachwaiting.js";
import { LANGUAGES, plural, wordsIn } from "../src/cloud/words/index.js";

const now = new Date("2026-11-14T10:00:00Z");
const run = (input: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: "r1", agent: "coach", session: "s1", status: "PAUSED", created: "2026-11-14T09:00:00Z", updated: "2026-11-14T09:00:00Z",
  requester: { kind: "member", id: "u_ana" },
  requirements: [{ call_id: "q1", tool: "show", input: { id: "q1", ...input }, operation: "", expires: "2026-11-20T09:00:00Z", kind: "card", ...extra }],
}) as unknown as Run;

// The owner asked a new job in a finished chat: the row named the chat's first message ("Set up a taf that every Friday…"),
// not the question Coach was waiting on.
describe("a waiting Coach row names what waits", () => {
  it("in the card's own words: its title, else its first question, else its text", () => {
    expect(waitingOn(run({ type: "approval", title: "Connect Gmail", text: "Approve it once." }), now)).toBe("Connect Gmail");
    expect(waitingOn(run({ type: "questions", questions: [{ id: "a", text: "Which day should it remind you?" }, { id: "b", text: "When?" }] }), now))
      .toBe("Which day should it remind you");
    expect(waitingOn(run({ type: "confirm", text: "Set it up now?" }), now)).toBe("Set it up now");
  });

  it("over the chat's first message, which may be another job's", () => {
    const [row] = coachWaitingOf([run({ type: "questions", questions: [{ id: "a", text: "Which day should it remind you?" }] })], "coach", "u_ana", now, "en", "UTC",
      new Map([["s1", "Set up a taf that every Friday at 17:00 writes me a short summary"]]));
    expect(row!.words.line).toBe("Which day should it remind you: Coach has been waiting for your answer since 09:00.");
  });

  it("the chat that waits since the latest first, whatever order the runs come in", () => {
    const at = (session: string, updated: string) => ({ ...run({ type: "approval" }), id: `r_${session}`, session, updated }) as Run;
    const runs = [at("nine", "2026-11-14T09:00:00Z"), at("half_past", "2026-11-14T09:30:00Z"), at("yesterday", "2026-11-13T18:00:00Z")];
    for (const given of [runs, [...runs].reverse()]) {
      expect(coachWaitingOf(given, "coach", "u_ana", now).map((r) => r.session)).toEqual(["half_past", "nine", "yesterday"]);
    }
  });

  it("falls back to the chat's title when the card says nothing, and to no name with neither", () => {
    const silent = run({ type: "approval" });
    expect(waitingOn(silent, now)).toBeUndefined();
    expect(coachWaitingOf([silent], "coach", "u_ana", now, "en", "UTC", new Map([["s1", "Refunds"]]))[0]!.words.line)
      .toBe("Refunds: Coach has been waiting for your approval since 09:00.");
    expect(coachWaitingOf([silent], "coach", "u_ana", now)[0]!.words.line).toBe("Coach is waiting for your approval.");
  });

  it("never puts a colon after the title's own full stop", () => {
    // Home read "Help me connect stripe for a taf.: Coach has been waiting…" (the owner's live test, 18 Dec).
    const silent = run({ type: "approval" });
    const line = (title: string) => coachWaitingOf([silent], "coach", "u_ana", now, "en", "UTC", new Map([["s1", title]]))[0]!.words.line;
    expect(line("Help me connect stripe for a taf.")).toBe("Help me connect stripe for a taf: Coach has been waiting for your approval since 09:00.");
    expect(line("Refunds 。")).toBe("Refunds: Coach has been waiting for your approval since 09:00.");
    // Its closing mark goes as a card's does, a question's too.
    expect(line("Can it refund?")).toBe("Can it refund: Coach has been waiting for your approval since 09:00.");
    // Every shipped script's closing marks, and Spanish's opening one with its question mark.
    expect(line("¿Puede reembolsar?")).toBe("Puede reembolsar: Coach has been waiting for your approval since 09:00.");
    expect(line("هل يمكنه الاسترداد؟")).toBe("هل يمكنه الاسترداد: Coach has been waiting for your approval since 09:00.");
    expect(line("रिफ़ंड करो।")).toBe("रिफ़ंड करो: Coach has been waiting for your approval since 09:00.");
    expect(line("ریفنڈ کریں۔")).toBe("ریفنڈ کریں: Coach has been waiting for your approval since 09:00.");
    expect(line("Վերադարձ։")).toBe("Վերադարձ: Coach has been waiting for your approval since 09:00.");
    expect(line("Refunds…")).toBe("Refunds: Coach has been waiting for your approval since 09:00.");
  });

  it("skips an answered or expired card, and a card that doesn't wait on the person", () => {
    expect(waitingOn(run({ type: "questions", title: "Old" }, { answered: true }), now)).toBeUndefined();
    expect(waitingOn(run({ type: "questions", title: "Old" }, { expires: "2026-11-14T09:30:00Z" }), now)).toBeUndefined();
    expect(waitingOn(run({ type: "result", title: "Refunds is ready" }), now)).toBeUndefined();
  });

  it("cuts a long name at a word, with an ellipsis", () => {
    const long = "Should it look through every unanswered email from your customers in the last two weeks, or only the ones marked urgent?";
    const named = waitingOn(run({ type: "questions", questions: [{ id: "a", text: long }] }), now)!;
    expect(named.length).toBeLessThanOrEqual(81);
    expect(named.endsWith("…")).toBe(true);
    expect(long.startsWith(named.slice(0, -1))).toBe(true);
  });
});

// After Set aside, Coach opened blank and the owner went looking for the chat: the answer says where it is.
describe("the words after a set-aside", () => {
  it("say where the chats are, in every language, by count", () => {
    expect(wordsIn("en").coach_waiting_set_aside_done(1, plural("en", 1))).toBe("Set aside. You'll find it in Previous conversations.");
    expect(wordsIn("en").coach_waiting_set_aside_done(3, plural("en", 3))).toBe("3 chats set aside. You'll find them in Previous conversations.");
    expect(wordsIn("pl").coach_waiting_set_aside_done(5, plural("pl", 5))).toBe("Odłożono 5 rozmów. Znajdziesz je w „Poprzednie rozmowy”.");
    for (const lang of LANGUAGES) for (const n of [1, 2, 5]) expect(wordsIn(lang).coach_waiting_set_aside_done(n, plural(lang, n)), lang).toMatch(/[.。۔]$/);
  });
});

describe("a Coach chat that handed a taf over", () => {
  it("is one with a result answered with the taf made, never a failed or pending one", async () => {
    const { handedOver } = await import("../src/cloud/handler.js");
    expect(handedOver([{ kind: "answered", body: { type: "result", answer: { taf_id: "taf_9" } } }])).toBe(true);
    expect(handedOver([{ kind: "answered", body: { type: "result", answer: { failed: "a taf named Refunds exists" } } }])).toBe(false);
    expect(handedOver([{ kind: "answered", body: { type: "result", answer: { version: 3 } } }])).toBe(false);
    expect(handedOver([{ kind: "answered", body: { type: "questions", answer: { taf_id: "x" } } }])).toBe(false);
    expect(handedOver([{ kind: "component", body: { type: "result" } }])).toBe(false);
  });
});

describe("a yes that came to nothing after a message", () => {
  const LATE = { session: "s9", run: "r9", name: "Refunds", since: "2026-11-14T09:00:00Z" };
  const waiting = (runs: Run[]) => coachWaitingOf(runs, "coach", "u_ana", now, "en", "UTC", new Map(), [LATE]);

  it("waits in its chat, by its taf's name", () => {
    expect(waiting([]).map((w) => [w.session, w.words.line])).toEqual([["s9", "Refunds: Coach has been waiting for your answer since 09:00."]]);
  });

  it("stands once where its chat waits for something else already", () => {
    expect(waiting([{ ...run({ type: "approval" }), session: "s9" }]).map((w) => w.session)).toEqual(["s9"]);
  });
});

// 11 Dec, the Android emulator: "Create this taf: Coach is waiting for your answer since 11 Dec." about a draft made a minute
// earlier. Today reads as a time, in each language's own words for a time; an earlier day as its date, where the person is.
describe("since when a line waits", () => {
  it("is a time when it's today where the person is, and the day and month before that", () => {
    expect(waitedSince("2026-11-14T09:00:00Z", now, "en", "UTC")).toEqual({ at: "09:00" });
    expect(waitedSince("2026-11-13T23:30:00Z", now, "en", "UTC")).toEqual({ day: "13 Nov" });
    // The person's day, not UTC's: 23:30Z on the 13th is already the 14th in Paris, at 00:30; and a wait from 10:00 Paris
    // on the 14th is yesterday once it's 01:30 there on the 15th.
    expect(waitedSince("2026-11-13T23:30:00Z", now, "en", "Europe/Paris")).toEqual({ at: "00:30" });
    expect(waitedSince("2026-11-14T09:00:00Z", new Date("2026-11-15T00:30:00Z"), "en", "Europe/Paris")).toEqual({ day: "14 Nov" });
    // 24-hour, whatever the language would show by default.
    expect(waitedSince("2026-11-14T09:00:00Z", new Date("2026-11-14T22:00:00Z"), "en", "America/New_York")).toEqual({ at: "04:00" });
  });

  it("says a time with each language's own time words, never its date words", () => {
    const silent = run({ type: "approval" });
    const line = (lang: Parameters<typeof coachWaitingOf>[4]) => coachWaitingOf([silent], "coach", "u_ana", now, lang, "UTC", new Map([["s1", "Refunds"]]))[0]!.words.line;
    expect(line("fr")).toContain("09:00");
    expect(line("fr")).not.toContain("le 09:00");
    expect(line("de")).toContain("09:00 Uhr");
    // A day earlier: the date line, as before.
    expect(coachWaitingOf([silent], "coach", "u_ana", new Date("2026-11-16T10:00:00Z"), "en", "UTC", new Map([["s1", "Refunds"]]))[0]!.words.line)
      .toBe("Refunds: Coach is waiting for your approval since 14 Nov.");
  });
});

// Needs you holds and counts only what an answer can still change, and what's over leaves it at its end.
describe("a waiting Coach chat in Needs you", () => {
  const asks = (grant: string) => run({ type: "approval", title: "Connect Gmail", grant });

  it("leaves once the request its card asks a yes for has ended, though its chat goes on; another card of it still waits", () => {
    expect(coachWaitingOf([asks("grt_1")], "coach", "u_ana", now)).toHaveLength(1);
    expect(coachWaitingOf([asks("grt_1")], "coach", "u_ana", now, "en", "UTC", new Map(), [], new Set(["grt_1"]))).toEqual([]);
    expect(waitingOn(asks("grt_1"), now, new Set(["grt_1"]))).toBeUndefined();
    // Another request's end changes nothing.
    expect(coachWaitingOf([asks("grt_1")], "coach", "u_ana", now, "en", "UTC", new Map(), [], new Set(["grt_2"]))).toHaveLength(1);
    // A question beside it still waits on its person, and names itself.
    const both = asks("grt_1");
    both.requirements!.push({ ...both.requirements![0]!, call_id: "q2", input: { id: "q2", type: "questions", questions: [{ id: "a", text: "Which day?" }] } });
    const [row] = coachWaitingOf([both], "coach", "u_ana", now, "en", "UTC", new Map(), [], new Set(["grt_1"]));
    expect(row!.words.line).toContain("Which day");
  });

  it("is counted on its first day, and after it said in one line with the others, counted nowhere", () => {
    const at = (session: string, updated: string) => ({ ...run({ type: "approval" }), id: `r_${session}`, session, updated }) as Run;
    const rows = coachWaitingOf([at("today", "2026-11-14T09:00:00Z"), at("a_day", "2026-11-13T10:00:00Z"), at("older", "2026-11-12T20:00:00Z")], "coach", "u_ana", now);
    const { counted, older } = coachCounted(rows, now);
    expect(counted.map((r) => r.session)).toEqual(["today"]);
    expect(older.map((r) => r.session)).toEqual(["a_day", "older"]);
    expect(coachWaitingOlder(older)).toEqual({ count: 2, words: { line: "2 setups with Coach aren't finished.", open: "Open Coach" } });
    expect(coachWaitingOlder([])).toBeUndefined();
  });

  it("says that line in every language, with its number where it's more than one or two", () => {
    for (const lang of LANGUAGES) expect(wordsIn(lang).coach_waiting_older(5, plural(lang, 5)), lang).toContain("5");
  });
});

