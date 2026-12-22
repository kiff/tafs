import { describe, expect, it } from "vitest";
import type { Run } from "../src/cloud/agents.js";
import { failedLine, freeSumLine, needsYouLine, requestOf, runFailure, skippedOf, summaryOf, timeIn, workOf } from "../src/cloud/work.js";
import { requestDetail } from "../src/cloud/request.js";

const NOW = new Date("2026-10-30T12:00:00Z");
const run = (o: Partial<Run>): Run => ({
  id: "r1", agent: "taf-a", session: "s", trigger: "door", status: "COMPLETED", cost_micro_usd: 0, turns: 1,
  created: "2026-10-30T11:00:00Z", updated: "2026-10-30T11:05:00Z", ...o,
});

describe("a taf's work, as both apps show it", () => {
  it("writes every time in the account's zone: the time today, the day and time another day", () => {
    expect(timeIn("2026-10-30T11:20:00Z", "Europe/Tallinn", NOW)).toBe("13:20");
    expect(timeIn("2026-10-28T07:00:00Z", "Europe/Tallinn", NOW)).toBe("Wed 09:00");
    // A zone it can't read is UTC, never an error.
    expect(timeIn("2026-10-30T11:20:00Z", "Not/AZone", NOW)).toBe("11:20");
  });

  it("says what a run waiting for a vendor's event waits for, in the connection's words", () => {
    const wait = { call_id: "c1", tool: "desk_reply", input: {}, operation: "", expires: "2026-10-30T13:00:00Z", kind: "event", wait: { grant: "grt_desk", event: "DESK_NEW_TICKET", key: "reply_1", words: "The desk answers when the customer replies." } };
    expect(requestOf(run({ status: "PAUSED", requirements: [wait] }), "UTC", NOW)).toMatchObject({ state: "waiting", line: "The desk answers when the customer replies.", waiting_for: "The desk answers when the customer replies." });
    // No words from the connection: the event is named; an approval waiting comes first; an answered wait says nothing.
    expect(requestOf(run({ status: "PAUSED", requirements: [{ ...wait, wait: { ...wait.wait, words: "" } }] }), "UTC", NOW).line).toBe("Waiting for the app's DESK_NEW_TICKET event");
    expect(requestOf(run({ status: "PAUSED", requirements: [wait, { ...wait, call_id: "c2", kind: undefined, exception: "exc_1" }] }), "UTC", NOW).line).toBe("Waiting for your approval");
    expect(requestOf(run({ status: "PAUSED", requirements: [{ ...wait, answered: "2026-10-30T11:30:00Z" }] }), "UTC", NOW)).toMatchObject({ line: "Waiting for an answer" });
    expect(requestOf(run({ status: "PAUSED", requirements: [{ ...wait, answered: "2026-10-30T11:30:00Z" }] }), "UTC", NOW).waiting_for).toBeUndefined();
    // The taf's summary says so too, in the same words, instead of idle: after what needs the owner and what works, before paused.
    const waiting = run({ status: "PAUSED", requirements: [wait] });
    expect(summaryOf([waiting], true, "UTC", NOW)).toEqual({ status: "waiting_on_app", line: "The desk answers when the customer replies.", needs_you: 0 });
    expect(summaryOf([waiting, run({ id: "r2", status: "RUNNING" })], false, "UTC", NOW).status).toBe("working");
    expect(summaryOf([run({ status: "PAUSED", requirements: [wait, { ...wait, call_id: "c2", kind: undefined, exception: "exc_1" }] })], false, "UTC", NOW).status).toBe("needs_you");
    expect(summaryOf([run({ status: "PAUSED", requirements: [{ ...wait, answered: "2026-10-30T11:30:00Z" }] })], true, "UTC", NOW).status).toBe("paused");
    // An open card for the owner beside the wait: the run is the owner's to answer, not the app's wait, on the request and on the summary.
    const card = { call_id: "c3", tool: "show", input: { type: "confirm", id: "which" }, operation: "", expires: "2026-10-30T13:00:00Z", kind: "card" };
    const both = run({ status: "PAUSED", requirements: [wait, card] });
    expect(requestOf(both, "UTC", NOW)).toMatchObject({ state: "waiting", line: "Waiting for an answer" });
    expect(requestOf(both, "UTC", NOW).waiting_for).toBeUndefined();
    expect(summaryOf([both], true, "UTC", NOW).status).toBe("paused");
    // The card answered, the wait is the app's again.
    expect(summaryOf([run({ status: "PAUSED", requirements: [wait, { ...card, answered: "2026-10-30T11:40:00Z" }] })], true, "UTC", NOW).status).toBe("waiting_on_app");
  });

  it("says a retrying run's next try and count, and a needs_you run's reason as kiff/agents gives it", () => {
    expect(requestOf(run({ status: "PAUSED", state: "retrying", try: 1, of: 3, next_at: "2026-10-30T12:20:00Z" }), "Europe/Tallinn", NOW).line)
      .toBe("It stopped while it worked. Trying again at 14:20, 1 of 3.");
    const stuck = "It stopped 3 times while it worked, and was restarted each time from its last safe step. It needs you to look at it.";
    expect(requestOf(run({ status: "ERROR", state: "needs_you", reason: stuck }), "UTC", NOW)).toMatchObject({ state: "needs_you", line: stuck });
  });

  it("puts what needs the owner first on the list: a run past its restarts, or a held call", () => {
    const held = run({ id: "r2", status: "PAUSED", requirements: [{ call_id: "c", tool: "refund", input: {}, operation: "op", exception: "ex1", expires: "2026-10-30T13:00:00Z" }] });
    expect(summaryOf([held, run({})], false, "UTC", NOW)).toEqual({ status: "needs_you", line: "Waiting for your approval", needs_you: 1 });
    expect(summaryOf([held, run({ id: "r3", status: "ERROR", state: "needs_you", reason: "x" })], false, "UTC", NOW)).toMatchObject({ status: "needs_you", line: "2 requests need you", needs_you: 2 });
    // One from more than a week ago stays on the taf's page, not the list.
    expect(summaryOf([run({ status: "ERROR", state: "needs_you", reason: "x", updated: "2026-10-01T00:00:00Z" })], false, "UTC", NOW).status).toBe("idle");
    expect(summaryOf([run({ status: "PAUSED", state: "retrying", next_at: "2026-10-30T12:05:00Z" })], false, "UTC", NOW).status).toBe("retrying");
    expect(summaryOf([run({ status: "RUNNING" })], true, "UTC", NOW)).toEqual({ status: "working", line: "Working on it", needs_you: 0 });
    expect(summaryOf([], true, "UTC", NOW)).toEqual({ status: "paused", line: "Paused", needs_you: 0 });
    expect(summaryOf([run({})], false, "UTC", NOW)).toEqual({ status: "idle", line: "Last done at 11:05", needs_you: 0 });
    // Halted comes before anything; a taf with no schedule says it works from its chat; one with a schedule, its next run.
    expect(summaryOf([run({ status: "RUNNING" })], { halted: true }, "UTC", NOW)).toEqual({ status: "halted", line: "Halted · resume it from Halt", needs_you: 0 });
    expect(summaryOf([], { unscheduled: true }, "UTC", NOW).line).toBe("Works from its chat");
    // With an open door, its doors start it too (1 Dec: a support inbox read "Works from its chat").
    expect(summaryOf([], { unscheduled: true, doors: true }, "UTC", NOW).line).toBe("Works from its doors and its chat");
    // A schedule says its next run, door or not.
    expect(summaryOf([], { doors: true, next: "2026-10-23T09:00:00Z" }, "UTC", NOW).line).not.toContain("doors");
    expect(summaryOf([], { next: "2026-10-31T07:00:00Z" }, "Europe/Tallinn", NOW).line).toBe("Next run Sat 09:00");
  });

  it("counts the taf's requests by state, each with what was sent through its door", () => {
    const w = workOf([run({ id: "r1" }), run({ id: "r2", status: "RUNNING" })], "UTC", NOW,
      [{ run: "r1", door: "email", app: "email", status: "sent", at: "2026-10-30T11:06:00Z" }]);
    expect(w.counts).toMatchObject({ done: 1, working: 1 });
    expect(w.requests[0]!.deliveries).toEqual([{ place: "door_reply", state: "sent", line: "Replied at 11:06" }]);
    expect(w.requests[1]!.deliveries).toEqual([]);
  });
});

describe("a run cut off, never read as done", () => {
  // kiff/agents ends a run that hit its turn or cost cap as COMPLETED, with its stop: it didn't finish.
  it("says a run stopped at its turn cap or its cost cap, and which, on its line, its request page and the list", () => {
    const turns = run({ stop: "turn_cap", turns: 50 });
    const cost = run({ stop: "cost_cap" });
    expect(requestOf(turns, "UTC", NOW)).toMatchObject({ state: "stopped", line: "Stopped at 11:05: it reached its limit of steps for one run" });
    expect(requestOf(cost, "UTC", NOW)).toMatchObject({ state: "stopped", line: "Stopped at 11:05: it reached its cost limit for one run" });
    expect(requestDetail(turns, [], [], "UTC", NOW).steps.at(-1)).toEqual({ label: "Stopped", line: "Stopped at 11:05: it reached its limit of steps for one run", state: "failed" });
    expect(requestDetail(cost, [], [], "UTC", NOW).steps.at(-1)).toMatchObject({ label: "Stopped", line: "Stopped at 11:05: it reached its cost limit for one run" });
    expect(workOf([turns, cost], "UTC", NOW, []).counts).toMatchObject({ done: 0, stopped: 2 });
    // The list's line for the taf: the last one cut off says so, never "Last done".
    expect(summaryOf([turns], false, "UTC", NOW).line).toBe("Stopped at 11:05: it reached its limit of steps for one run");
    expect(summaryOf([cost], false, "UTC", NOW).line).toBe("Stopped at 11:05: it reached its cost limit for one run");
  });

  it("says what a run stopped at the account's sum before a plan leaves, never its own cost limit", () => {
    const share = run({ stop: "cost_cap", stop_why: "allowance_share", output: "Two of five read." });
    const used = run({ stop: "cost_cap", stop_why: "allowance_used" });
    const bo = { name: "Bo" };
    const goOn = `Bo stopped at a good place to pause: here's what's done. Say "go on" and it carries on.`;
    const usedUp = "Bo stopped here: what you can try before a plan is used up. Nothing was sent. With a plan, you can go on and start it.";
    expect(requestOf(share, "UTC", NOW, [], undefined, [], "en", bo)).toMatchObject({ state: "stopped", line: goOn });
    expect(requestOf(used, "UTC", NOW, [], undefined, [], "en", bo)).toMatchObject({ state: "stopped", line: usedUp });
    // Coach's own, and a reason this doesn't know: the line that sells nothing.
    expect(freeSumLine(used, { name: "Coach", coach: true })).toBe("Coach stopped here: what Coach can do before a plan is used up. With a plan, it carries on from where it stopped.");
    expect(freeSumLine(run({ stop: "cost_cap", stop_why: "something_new" }), bo)).toBe(goOn);
    // The work page, the request page and the list say it too.
    expect(workOf([used], "UTC", NOW, [], undefined, undefined, "en", undefined, bo).requests[0]!.line).toBe(usedUp);
    expect(requestDetail(used, [], [], "UTC", NOW, undefined, undefined, [], "en", undefined, undefined, undefined, bo).steps.at(-1)).toEqual({ label: "Stopped", line: usedUp, state: "failed" });
    expect(summaryOf([used], { who: bo }, "UTC", NOW).line).toBe(usedUp);
    expect(summaryOf([used], { who: bo, next: "2026-10-31T07:00:00Z" }, "UTC", NOW).line).toBe(usedUp);
    // With no name to say it of, only that it stopped.
    expect(requestOf(used, "UTC", NOW).line).toBe("Stopped at 11:05");
    // Its own cost limit, and any other stop, stay as they were.
    for (const stop of ["cost_cap", "turn_cap", "answered"]) expect(freeSumLine(run({ stop }), bo), stop).toBeUndefined();
    expect(freeSumLine(run({ stop: "answered", stop_why: "allowance_used" }), bo)).toBeUndefined();
  });

  it("reads Done on the stop, never on the turn count: a run that answered on its last allowed turn is done", () => {
    expect(requestOf(run({ stop: "answered", turns: 50 }), "UTC", NOW)).toMatchObject({ state: "done", line: "Done at 11:05" });
    // A run from before kiff/agents kept a stop reads as it did.
    expect(requestOf(run({ turns: 50 }), "UTC", NOW)).toMatchObject({ state: "done", line: "Done at 11:05" });
    expect(summaryOf([run({ stop: "answered" })], false, "UTC", NOW).line).toBe("Last done at 11:05");
  });

  it("reads a stop it doesn't know as stopped, never as success", () => {
    expect(requestOf(run({ stop: "something_new" }), "UTC", NOW)).toMatchObject({ state: "stopped", line: "Stopped at 11:05" });
    expect(summaryOf([run({ stop: "something_new" })], false, "UTC", NOW).line).toBe("Stopped at 11:05");
  });

  it("says why a run stopped when its reply ran out of room or the AI declined to continue", () => {
    expect(requestOf(run({ stop: "max_token" }), "UTC", NOW)).toMatchObject({ state: "stopped", line: "Stopped at 11:05: its reply ran out of room" });
    expect(requestOf(run({ stop: "refused" }), "UTC", NOW)).toMatchObject({ state: "stopped", line: "Stopped at 11:05: the AI declined to continue" });
    expect(requestOf(run({ stop: "refused" }), "UTC", NOW, [], undefined, [], "fr").line).toBe("Arrêté à 11:05 : l'IA a refusé de continuer");
    expect(requestOf(run({ stop: "max_token" }), "UTC", NOW, [], undefined, [], "pl").line).toBe("Zatrzymane o 11:05: w odpowiedzi zabrakło miejsca");
  });

  it("says it in the person's language with the glossary's Stopped, never Halted's word", () => {
    const stopped = { de: "Gestoppt", fr: "Arrêté", es: "Detenido", it: "Fermato", pt: "Parado", nl: "Gestopt", pl: "Zatrzymane" } as const;
    const halted = { de: "Angehalten", fr: "Bloqué", es: "Bloqueado", it: "Bloccato", pt: "Bloqueado", nl: "Stilgezet", pl: "Zablokowane" } as const;
    for (const lang of Object.keys(stopped) as Array<keyof typeof stopped>) {
      for (const stop of ["turn_cap", "cost_cap", "max_token", "refused"]) {
        const line = requestOf(run({ stop }), "UTC", NOW, [], undefined, [], lang).line;
        expect(line.startsWith(stopped[lang]), `${lang} ${stop}: ${line}`).toBe(true);
        expect(line.toLowerCase().includes(halted[lang].toLowerCase()), `${lang} ${stop}: ${line}`).toBe(false);
      }
    }
    expect(requestOf(run({ stop: "turn_cap" }), "UTC", NOW, [], undefined, [], "de").line).toBe("Gestoppt um 11:05: er hat die Höchstzahl an Schritten für einen Lauf erreicht");
    expect(requestOf(run({ stop: "cost_cap" }), "UTC", NOW, [], undefined, [], "pl").line).toBe("Zatrzymane o 11:05: osiągnięto limit kosztów na jedno uruchomienie");
  });
});

describe("a capped run never reads Done, on the work page, the request page or the list", () => {
  const LANGS = ["en", "de", "fr", "es", "it", "pt", "nl", "pl"] as const;

  it("never says Done for a run stopped at its turn or cost cap, in any language (negative)", async () => {
    const { wordsIn } = await import("../src/cloud/words/index.js");
    for (const lang of LANGS) {
      const w = wordsIn(lang);
      const done = w.work_done_at({ hm: "11:05" });
      const lastDone = w.work_last_done({ hm: "11:05" });
      for (const stop of ["turn_cap", "cost_cap"]) {
        const r = run({ stop, turns: 50 });
        const q = requestOf(r, "UTC", NOW, [], undefined, [], lang);
        expect(q.state, `${lang} ${stop}`).not.toBe("done");
        expect(q.line, `${lang} ${stop}`).not.toBe(done);
        // The request page: no "Done" step, and its last step is the stopped line.
        const steps = requestDetail(r, [], [], "UTC", NOW, undefined, undefined, [], lang).steps;
        expect(steps.some((s) => s.state === "done" && s.label === w.step_done), `${lang} ${stop}`).toBe(false);
        expect(steps.at(-1)!.line, `${lang} ${stop}`).toBe(stop === "turn_cap" ? w.work_capped_turns({ hm: "11:05" }) : w.work_capped_cost({ hm: "11:05" }));
        // The list, with or without a next run: never "Last done".
        for (const how of [false, { next: "2026-10-31T07:00:00Z" }, { unscheduled: true }]) {
          expect(summaryOf([r], how, "UTC", NOW, lang).line, `${lang} ${stop}`).not.toBe(lastDone);
        }
        expect(workOf([r], "UTC", NOW, [], undefined, undefined, lang).counts.done, `${lang} ${stop}`).toBe(0);
      }
    }
    // In English, the word itself is absent from every line said of a capped run.
    for (const stop of ["turn_cap", "cost_cap"]) {
      const r = run({ stop, turns: 50 });
      expect(requestOf(r, "UTC", NOW).line).not.toMatch(/\bDone\b/i);
      expect(summaryOf([r], false, "UTC", NOW).line).not.toMatch(/\bdone\b/i);
      expect(JSON.stringify(requestDetail(r, [], [], "UTC", NOW).steps)).not.toMatch(/\bDone\b/);
      expect(workOf([r], "UTC", NOW, []).requests[0]!.line).not.toMatch(/\bDone\b/);
    }
  });

  it("reads Done only when every call it made was sent, by its calls' records", () => {
    // A Chrome run that opened and read a site's start page, then had two article opens refused.
    const some = run({ stop: "answered", tally: { browse_open_4vxj: { sent: 1, refused: 2 }, browse_read_4vxj: { sent: 1 } } });
    expect(requestOf(some, "UTC", NOW)).toMatchObject({ state: "done", line: "Ended at 11:05 · 2 actions didn't go through" });
    expect(requestDetail(some, [], [], "UTC", NOW).steps.at(-1)).toEqual({ label: "Ended at 11:05 · 2 actions didn't go through", state: "failed" });
    expect(summaryOf([some], false, "UTC", NOW).line).toBe("Ended at 11:05 · 2 actions didn't go through");
    expect(workOf([some], "UTC", NOW, []).counts).toMatchObject({ done: 1, stopped: 0 });
    // Failed and held count as not sent, the same as refused, in the singular for one.
    expect(requestOf(run({ stop: "answered", tally: { send: { sent: 3, failed: 1 } } }), "UTC", NOW).line).toBe("Ended at 11:05 · 1 action didn't go through");
    expect(requestOf(run({ stop: "answered", tally: { refund: { sent: 2, held: 1 } } }), "UTC", NOW).line).toBe("Ended at 11:05 · 1 action didn't go through");
    // None sent at all, refused, failed or only held.
    expect(requestOf(run({ stop: "answered", tally: { browse_open_4vxj: { refused: 2 }, browse_read_4vxj: { failed: 1 } } }), "UTC", NOW).line)
      .toBe("Ended at 11:05 · none of its actions went through");
    expect(requestOf(run({ stop: "answered", tally: { refund: { held: 2 } } }), "UTC", NOW).line).toBe("Ended at 11:05 · none of its actions went through");
    // Two reads went through and one write was refused: the chat shows "3 steps, 1 failed", and kiff/agents' tally holds
    // only the calls that act, so the line counts the one write and says no action went through, never "steps".
    const readsThenRefusedWrite = run({ stop: "answered", tally: { create_row: { refused: 1 } } });
    expect(requestOf(readsThenRefusedWrite, "UTC", NOW).line).toBe("Ended at 11:05 · none of its actions went through");
    expect(requestOf(readsThenRefusedWrite, "UTC", NOW).line).not.toMatch(/step/);
    // A call whose answer never came is never done, and never "didn't go through": its outcome isn't known.
    expect(requestOf(run({ stop: "answered", tally: { send: { sent: 4, unknown: 1 } } }), "UTC", NOW).line).toBe("Ended at 11:05 · 1 action's outcome isn't known");
    expect(requestOf(run({ stop: "answered", tally: { send: { unknown: 2 } } }), "UTC", NOW).line).toBe("Ended at 11:05 · its actions' outcomes aren't known");
    expect(requestOf(run({ stop: "answered", tally: { send: { sent: 1, refused: 1, unknown: 2 } } }), "UTC", NOW).line)
      .toBe("Ended at 11:05 · 1 action didn't go through · 2 actions' outcomes aren't known");
    expect(requestOf(run({ stop: "answered", tally: { send: { refused: 1, unknown: 1 } } }), "UTC", NOW).line)
      .toBe("Ended at 11:05 · 1 action didn't go through · 1 action's outcome isn't known");
    // Every call sent, or no tally at all: Done, as before.
    expect(requestOf(run({ stop: "answered", tally: { send: { sent: 3 } } }), "UTC", NOW).line).toBe("Done at 11:05");
    expect(requestOf(run({ stop: "answered", tally: { send: { sent: 1, refused: 0, failed: 0, held: 0, unknown: 0 } } }), "UTC", NOW).line).toBe("Done at 11:05");
    expect(requestDetail(run({ stop: "answered", tally: { send: { sent: 3 } } }), [], [], "UTC", NOW).steps.at(-1)).toEqual({ label: "Done", line: "11:05", state: "done" });
    // A count that isn't a whole, positive number counts nothing.
    expect(requestOf(run({ stop: "answered", tally: { send: { refused: -2, failed: Number.NaN, unknown: 0.5 } } }), "UTC", NOW).line).toBe("Done at 11:05");
    // A stop at a cap still says the cap, whatever its tally, and so does the list.
    const capped = run({ stop: "turn_cap", tally: { send: { refused: 2 } } });
    expect(requestOf(capped, "UTC", NOW).line).toBe("Stopped at 11:05: it reached its limit of steps for one run");
    expect(summaryOf([capped], false, "UTC", NOW).line).toBe("Stopped at 11:05: it reached its limit of steps for one run");
    // The list reads "Last done" only for a run that sent every call.
    expect(summaryOf([run({ stop: "answered", tally: { send: { sent: 2 } } })], false, "UTC", NOW).line).toBe("Last done at 11:05");
  });

  it("says what happened to its actions in the person's language, with its plural forms", () => {
    const two = run({ stop: "answered", tally: { send: { sent: 1, refused: 2 } } });
    const five = run({ stop: "answered", tally: { send: { sent: 1, refused: 5 } } });
    const none = run({ stop: "answered", tally: { send: { refused: 1 } } });
    const unk = run({ stop: "answered", tally: { send: { sent: 1, unknown: 2 } } });
    const at = (r: ReturnType<typeof run>, lang: Parameters<typeof requestOf>[6]) => requestOf(r, "UTC", NOW, [], undefined, [], lang).line;
    expect(at(two, "fr")).toBe("Fin à 11:05 · 2 actions n'ont pas abouti");
    expect(at(two, "pl")).toMatch(/ · 2 akcje się nie powiodły$/);
    expect(at(five, "pl")).toMatch(/ · 5 akcji się nie powiodło$/);
    expect(at(five, "cs")).toMatch(/ · 5 akcí se nepovedlo$/);
    expect(at(two, "sl")).toMatch(/ · 2 dejanji nista uspeli$/);
    for (const lang of ["de", "es", "ja", "zh-Hant", "pt-BR", "ko", "tr"] as const) {
      const done = at(run({ stop: "answered" }), lang);
      for (const r of [two, none, unk]) expect(at(r, lang)).not.toBe(done);
      expect(new Set([at(two, lang), at(none, lang), at(unk, lang)]).size).toBe(3);
    }
  });

  it("says plainly which limit stopped it, and when", () => {
    expect(requestOf(run({ stop: "turn_cap" }), "Europe/Tallinn", NOW).line).toBe("Stopped at 13:05: it reached its limit of steps for one run");
    expect(requestOf(run({ stop: "cost_cap" }), "Europe/Tallinn", NOW).line).toBe("Stopped at 13:05: it reached its cost limit for one run");
  });

  it("still reads Done for an ordinary completed run, on its line, its request page and the list", () => {
    for (const stop of ["answered", undefined]) {
      const r = run(stop ? { stop } : {});
      expect(requestOf(r, "UTC", NOW)).toMatchObject({ state: "done", line: "Done at 11:05" });
      expect(requestDetail(r, [], [], "UTC", NOW).steps.at(-1)).toEqual({ label: "Done", line: "11:05", state: "done" });
      expect(summaryOf([r], false, "UTC", NOW).line).toBe("Last done at 11:05");
      expect(workOf([r], "UTC", NOW, []).counts).toMatchObject({ done: 1, stopped: 0 });
    }
  });

  it("leaves a failed run as it was", () => {
    const failed = run({ status: "ERROR", error: "the run failed" });
    expect(requestOf(failed, "UTC", NOW)).toMatchObject({ state: "failed", line: "It stopped on an error. Nothing was done after it." });
    expect(requestDetail(failed, [], [], "UTC", NOW).steps.at(-1)).toEqual({ label: "It failed", line: "It stopped on an error. Nothing was done after it.", state: "failed" });
    expect(summaryOf([failed], false, "UTC", NOW)).toMatchObject({ status: "idle", line: "It stopped on an error. Nothing was done after it.", attention: true });
    expect(workOf([failed], "UTC", NOW, []).counts).toMatchObject({ failed: 1, done: 0, stopped: 0 });
  });
});

describe("a plan in one line", () => {
  it("names the step at work, or the first still to do, or says it's done", async () => {
    const { withLine } = await import("../src/cloud/handler.js");
    const plan = (statuses: string[]) => ({ type: "steps", id: "p", steps: statuses.map((status, i) => ({ label: `Step ${i + 1} words`, status })) });
    expect((withLine(plan(["done", "done", "active", "pending"])) as { line: string }).line).toBe("Step 3 of 4 · Step 3 words");
    expect((withLine(plan(["done", "skipped", "pending"])) as { line: string }).line).toBe("Step 3 of 3 · Step 3 words");
    expect((withLine(plan(["done", "done"])) as { line: string }).line).toBe("Done · 2 of 2");
    // Any other card is left as it came.
    expect(withLine({ type: "notice", id: "n" })).toEqual({ type: "notice", id: "n" });
  });
});

describe("the thread as one ordered list", () => {
  it("places messages and cards by time, a card shown again replacing its earlier version where it first was", async () => {
    const { threadItems } = await import("../src/cloud/handler.js");
    const msg = (id: string, at: string) => ({ id, at, from: "taf" as const, kind: "message" as const, text: id, session: "s" });
    const card = (id: string, at: string, title: string, seq: number) => ({ at, session: "s", run: "r", seq, component: { type: "steps", id, title } });
    const items = threadItems(
      [msg("m1", "2026-10-30T10:00:00Z"), msg("m2", "2026-10-30T10:02:00Z")],
      [card("plan", "2026-10-30T10:01:00Z", "first", 1), card("plan", "2026-10-30T10:03:00Z", "latest", 2)],
    );
    expect(items.map((i) => (i.type === "message" ? i.message.id : `card:${(i.card.component as { title: string }).title}`))).toEqual(["m1", "card:latest", "m2"]);
  });

  // 30 Nov, a test purchase: Coach showed rules-1, then rules-1 again with other rules and the confirm that agrees to it.
  // Folded into the first showing's place, the apps drew the new rules far above their Agree. A rules notice shown again
  // with other words or rules is another notice to agree to: its own card, with its own key, at its own time.
  it("keeps a re-shown rules notice at its own time, just above the confirm that agrees to it", async () => {
    const { threadItems } = await import("../src/cloud/handler.js");
    const msg = (id: string, at: string) => ({ id, at, from: "taf" as const, kind: "message" as const, text: id, session: "s" });
    const notice = (at: string, text: string, seq: number) => ({ at, session: "s", run: "r", seq, component: { type: "notice", id: "rules-1", text, rules: [{ tool: "browse_pay", over: "ask" }] } });
    const confirm = { at: "2026-10-30T10:05:00Z", session: "s", run: "r", seq: 9, component: { type: "confirm", id: "agree-1", agrees: "rules-1" } };
    const items = threadItems([msg("m1", "2026-10-30T10:00:00Z"), msg("m2", "2026-10-30T10:03:00Z")],
      [notice("2026-10-30T10:01:00Z", "first rules", 1), notice("2026-10-30T10:04:00Z", "new rules", 5), confirm]);
    const shown = items.map((i) => (i.type === "message" ? i.message.id : `${(i.card.component as { id: string }).id}:${(i.card.component as { text?: string }).text ?? ""}`));
    expect(shown).toEqual(["m1", "rules-1:first rules", "m2", "rules-1:new rules", "agree-1:"]);
    const keys = items.filter((i) => i.type === "card").map((i) => (i as { card: { key?: string } }).card.key);
    expect(new Set(keys).size).toBe(3);
    // The same notice shown again unchanged still replaces itself in place.
    const same = threadItems([], [notice("2026-10-30T10:01:00Z", "first rules", 1), notice("2026-10-30T10:04:00Z", "first rules", 5)]);
    expect(same).toHaveLength(1);
  });

  it("puts a held call where KIFF held it, by KIFF's keys only", async () => {
    const { threadItems } = await import("../src/cloud/handler.js");
    const msg = (id: string, at: string) => ({ id, at, from: "taf" as const, kind: "message" as const, text: id, session: "s" });
    const items = threadItems([msg("m1", "2026-10-30T10:00:00Z"), msg("m2", "2026-10-30T10:05:00Z")], [],
      [{ at: "2026-10-30T10:02:00Z", session: "s", run: "r", exception: "ex_1", invocation: "inv_1" }]);
    expect(items.map((i) => i.type)).toEqual(["message", "held", "message"]);
    expect(items[1]).toEqual({ type: "held", held: { at: "2026-10-30T10:02:00Z", session: "s", run: "r", exception: "ex_1", invocation: "inv_1" } });
  });
});

describe("a failed run's code", () => {
  const words = "Our AI provider isn't serving us right now, so this stopped. That's on our side, not yours: none of your credits were used. Try again a little later.";
  // A French screen showed "Échec : the run failed": kiff/agents' own English words for a failed run.
  // A French phone read kiff/agents' English under Needs you: a run past its last try.
  it("says kiff/agents' reasons a run needs you in the person's language, and any other reason as it came", () => {
    const needs = (reason: string | undefined, lang: "en" | "fr" | "pl" = "en") => requestOf(run({ status: "PAUSED", state: "needs_you", reason } as Partial<Run>), "UTC", NOW, [], undefined, [], lang).line;
    expect(needs("It stopped 3 times while it worked, and was restarted each time from its last safe step. It needs you to look at it.", "fr"))
      .toBe("Elle s'est arrêtée 3 fois pendant son travail et a redémarré chaque fois depuis sa dernière étape sûre. Elle a besoin que vous y jetiez un œil.");
    expect(needs("It couldn't start: no invocation picked it up after 3 tries. It needs you to look at it.", "pl")).toBe("Nie mogło się rozpocząć po 3 próbach. Musisz na nie spojrzeć.");
    expect(needs("It couldn't start: no invocation picked it up after 3 tries. It needs you to look at it.")).toBe("It couldn't start after 3 tries. It needs you to look at it.");
    expect(needs("Stripe refused the refund.", "fr")).toBe("Stripe refused the refund.");
    expect(needs(undefined)).toBe(needsYouLine(undefined));
    // The two failures that fell back to a plain "failed" have their own words now.
    expect(failedLine("it could not continue once KIFF resolved its held calls", "fr")).toBe("Elle n'a pas pu continuer une fois ses appels retenus réglés. Rien n'a été fait ensuite.");
    expect(failedLine("it could not be started in the background", "fr")).toBe("Elle n'a pas pu démarrer, donc rien n'a été fait.");
  });

  it("says kiff/agents' words for a failed run in the person's language, never its English", () => {
    const failed = (error: string, lang: "en" | "fr" | "de" | "pl" = "en") => requestOf(run({ status: "ERROR", error }), "UTC", NOW, [], undefined, [], lang).line;
    expect(failed("the run failed")).toBe("It stopped on an error. Nothing was done after it.");
    expect(failed("the run failed", "fr")).toBe("Elle s'est arrêtée sur une erreur. Rien n'a été fait ensuite.");
    expect(failed("its lease ran out: the invocation crashed or timed out", "de")).toBe("Er ist bei einem Fehler stehen geblieben. Danach wurde nichts mehr getan.");
    expect(failed("the run reached its time limit", "fr")).toBe("Elle a atteint sa limite de temps et s'est arrêtée.");
    expect(failed("no invocation claimed it in time", "pl")).toBe("Nie mogło się rozpocząć, więc nic nie zostało zrobione.");
    expect(failed("the agent is halted, so the run didn't go on", "fr")).toBe("Elle n'a pas continué : le taf est bloqué.");
    // A run that never started reads apart from one that stopped partway (kiff/agents' FailedFirstTurn, FailedTools).
    expect(failed("the run failed before its first step, so nothing was done")).toBe("It couldn't start, so nothing was done.");
    expect(failed("the run failed before its first step, so nothing was done", "fr")).toBe("Elle n'a pas pu démarrer, donc rien n'a été fait.");
    expect(failed("the AI provider refused the agent's tools, so the run didn't start")).toBe("It didn't start: its tools couldn't be used. Nothing was done.");
    expect(failed("the AI provider refused the agent's tools, so the run didn't start", "de")).toBe("Er ist nicht gestartet: Die Werkzeuge des tafs konnten nicht verwendet werden. Es wurde nichts getan.");
    // Text tafs doesn't know: kept for an English reader, a plain "failed" in any other language.
    expect(failed("Stripe said no.", "fr")).toBe("Échec");
    expect(failedLine("Stripe said no.")).toBe("It failed: Stripe said no.");
    expect(failedLine(undefined, "de")).toBe("Fehlgeschlagen");
  });

  it("makes the request's line kiff/agents' words, with the code beside them; a failure with no code reads as before", () => {
    expect(requestOf(run({ status: "ERROR", error: words, code: "new_code" }), "UTC", NOW)).toMatchObject({ state: "failed", line: words, code: "new_code" });
    const plain = requestOf(run({ status: "ERROR", error: "Stripe said no." }), "UTC", NOW);
    expect(plain).toMatchObject({ state: "failed", line: "It failed: Stripe said no." });
    expect(plain).not.toHaveProperty("code");
  });

  it("is passed on only for an ERROR run with a code and words, in one line of at most 400 characters", () => {
    expect(runFailure({ status: "ERROR", error: `  ${words}\n`, code: "new_code" })).toEqual({ code: "new_code", words });
    expect(runFailure({ status: "ERROR", error: "a\n\nb", code: "new_code" })).toEqual({ code: "new_code", words: "a b" });
    expect(runFailure({ status: "ERROR", error: "x".repeat(500), code: "new_code" })!.words).toHaveLength(400);
    expect(runFailure({ status: "COMPLETED", error: words, code: "ai_unavailable" })).toBeUndefined();
    expect(runFailure({ status: "ERROR", error: words })).toBeUndefined();
    expect(runFailure({ status: "ERROR", error: "  ", code: "new_code" })).toBeUndefined();
    expect(runFailure({ status: "ERROR", error: words, code: "Ai-Unavailable" })).toBeUndefined();
  });

  // A day's AI limit (kiff/agents' ai_limit_account, ai_limit_service): tafs cloud's words, with when it goes on in the
  // person's zone and language; partway once the run had acted; kiff/agents' own words when no time can be read.
  it("says when a day's AI limit goes on, in the person's zone and language", () => {
    const now = new Date("2026-11-26T18:30:00Z");
    const account = { status: "ERROR", error: "kiff/agents' words", code: "ai_limit_account", resets_at: "2026-11-27T00:00:00Z" };
    expect(runFailure(account, "en", { zone: "Europe/Paris", now })).toEqual({ code: "ai_limit_account",
      words: "This account has reached today's AI limit, so this stopped and used none of your credits. It goes on at Fri 01:00." });
    expect(runFailure(account, "en", { zone: "America/New_York", now })!.words).toBe(
      "This account has reached today's AI limit, so this stopped and used none of your credits. It goes on at 19:00.");
    // Each language says the time with its own "at" (whenIn): never an English weekday or a bare time in a German line.
    expect(runFailure(account, "de", { zone: "Europe/Paris", now })!.words).toBe(
      "Dieses Konto hat das heutige KI-Limit erreicht, deshalb wurde das gestoppt, ohne deine Credits zu verbrauchen. Es geht am Fr um 01:00 weiter.");
    expect(runFailure(account, "fr", { zone: "America/New_York", now })!.words).toContain("Cela reprend à 19:00.");
    const service = { ...account, code: "ai_limit_service" };
    expect(runFailure(service, "en", { zone: "Europe/Paris", now })!.words).toBe(
      "tafs has reached today's AI capacity, so this stopped and used none of your credits. It's on our side, not yours: it goes on at Fri 01:00.");
    // Partway: it had acted, so nothing about credits.
    const acted = { tally: { create_refund: { sent: 1 } } };
    expect(runFailure({ ...account, ...acted }, "en", { zone: "Europe/Paris", now })!.words).toBe(
      "This account reached today's AI limit partway through, so this stopped. It goes on at Fri 01:00.");
    expect(runFailure({ ...service, ...acted }, "en", { zone: "Europe/Paris", now })!.words).toBe(
      "tafs reached today's AI capacity partway through, so this stopped. It's on our side, not yours: it goes on at Fri 01:00.");
    // No time to read, or a bad one: kiff/agents' own words, as for any code tafs doesn't word.
    for (const resets_at of [undefined, "", "tomorrow"]) {
      expect(runFailure({ ...account, resets_at }, "en", { zone: "Europe/Paris", now })).toEqual({ code: "ai_limit_account", words: "kiff/agents' words" });
    }
    // The run's line on its request reads the same, in the zone it's given.
    expect(requestOf(run({ status: "ERROR", error: "x", code: "ai_limit_service", resets_at: "2026-11-27T00:00:00Z" } as Partial<Run>), "Europe/Paris", now))
      .toMatchObject({ state: "failed", code: "ai_limit_service", line: expect.stringContaining("it goes on at Fri 01:00.") });
  });
});

// A taf that checks first wakes the AI only when its read lists something new: a firing that found nothing is quiet,
// never shown as skipped or failed.
describe("a check that found nothing", () => {
  it("isn't listed among the skipped or failed times, while a check that couldn't read the app is", () => {
    const fired = [
      { due: "2026-10-30T11:45:00Z", at: "2026-10-30T11:45:01Z", outcome: "quiet" },
      { due: "2026-10-30T11:30:00Z", at: "2026-10-30T11:30:01Z", outcome: "failed_check" },
      { due: "2026-10-30T11:15:00Z", at: "2026-10-30T11:15:01Z", outcome: "quiet" },
    ];
    expect(skippedOf(fired, "UTC", NOW).map((s) => s.why)).toEqual(["check_failed"]);
  });
});

describe("a run's credits on its row", () => {
  it("says the counted credits from KIFF's usage record, or why a run used none, ready to draw", async () => {
    const { runCredits } = await import("../src/cloud/credits.js");
    const base = { run: "r", trigger: "schedule", ended: "2026-11-12T19:43:40Z", refused: 0, declined: 0 };
    expect(runCredits({ ...base, counted: true, credits: 34 })).toEqual({ credits: 34, counted: true, words: "34 credits" });
    expect(runCredits({ ...base, counted: true, credits: 1 })).toEqual({ credits: 1, counted: true, words: "1 credit" });
    expect(runCredits({ ...base, counted: false, free: "failed", credits: 9 })).toMatchObject({ credits: 0, counted: false });
    expect(runCredits({ ...base, counted: false, free: "failed", credits: 9 }).words).not.toMatch(/\d/);
    expect(runCredits({ ...base, trigger: "trial", counted: false, credits: 5 }).counted).toBe(false);
    expect(runCredits({ ...base, counted: true, credits: 34 }, "fr").words).toMatch(/34/);
  });

  it("goes on each request KIFF has counted, and none on a run it hasn't or a read that failed", async () => {
    const { workOf } = await import("../src/cloud/work.js");
    const runs = [run({ id: "a", status: "COMPLETED" }), run({ id: "b", status: "COMPLETED" })];
    const credits = new Map([["a", { credits: 34, counted: true, words: "34 credits" }]]);
    const { requests } = workOf(runs, "UTC", NOW, [], new Set(), new Map(), "en", credits);
    expect(requests.find((q) => q.id === "a")?.credits).toEqual({ credits: 34, counted: true, words: "34 credits" });
    expect(requests.find((q) => q.id === "b")).not.toHaveProperty("credits");
    expect(workOf(runs, "UTC", NOW, []).requests.every((q) => !("credits" in q))).toBe(true);
  });

  it("reads the period's runs with the person's session, and gives none when KIFF can't be read", async () => {
    const { runCreditsOf } = await import("../src/cloud/credits.js");
    const seen: string[] = [];
    const ok = (async (url: string, init?: RequestInit) => {
      seen.push(`${url} ${new Headers(init?.headers).get("authorization") ?? ""}`);
      return new Response(JSON.stringify({ items: [{ run: "a", trigger: "schedule", ended: "2026-11-12T19:43:40Z", counted: true, credits: 34, refused: 0, declined: 0 }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const got = await runCreditsOf("tok", "taf-q", "en", ok, "https://kiff.test");
    expect(got.get("a")?.words).toBe("34 credits");
    expect(seen[0]).toContain("/v1/me/usage/credits/runs?runtime_agent=taf-q");
    expect(seen[0]).toContain("Bearer tok");
    const down = (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch;
    expect((await runCreditsOf("tok", "taf-q", "en", down, "https://kiff.test")).size).toBe(0);
  });
});

describe("one served rule for dates, in every app (b-tc-activity-record step 2)", () => {
  // NOW is Friday 30 Oct 2026, 12:00 UTC.
  const on = (lang: string, o: Intl.DateTimeFormatOptions, at: string) => new Intl.DateTimeFormat(lang, { timeZone: "UTC", ...o }).format(new Date(at));
  it("says today by its time, yesterday by name, the last 7 days by weekday, and older by date", () => {
    expect(timeIn("2026-10-30T09:00:00Z", "UTC", NOW)).toBe("09:00");
    expect(timeIn("2026-10-29T09:00:00Z", "UTC", NOW)).toBe("Yesterday 09:00");
    expect(timeIn("2026-10-27T09:00:00Z", "UTC", NOW)).toBe("Tue 09:00");
    expect(timeIn("2026-10-24T09:00:00Z", "UTC", NOW)).toBe("Sat 09:00");
    // A week ago is the same weekday as today, so it is a date: "Fri 23 Oct", never a bare "Fri".
    expect(timeIn("2026-10-23T09:00:00Z", "UTC", NOW)).toBe("Fri 23 Oct 09:00");
    expect(timeIn("2026-10-13T09:00:00Z", "UTC", NOW)).toBe("Tue 13 Oct 09:00");
    // The year once it isn't this year.
    expect(timeIn("2025-12-28T09:00:00Z", "UTC", NOW)).toBe(`${on("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }, "2025-12-28T09:00:00Z")} 09:00`);
    expect(timeIn("2025-12-28T09:00:00Z", "UTC", NOW)).toContain("2025");
    // Ahead: the coming week by weekday, later by date.
    expect(timeIn("2026-11-02T09:00:00Z", "UTC", NOW)).toBe("Mon 09:00");
    expect(timeIn("2026-11-20T09:00:00Z", "UTC", NOW)).toBe("Fri 20 Nov 09:00");
  });
  it("counts days in the account's zone, not UTC's", () => {
    // 23:30 UTC on Thursday is 00:30 on Friday in Paris: today.
    expect(timeIn("2026-10-29T23:30:00Z", "Europe/Paris", NOW)).toBe("00:30");
    // 22:30 UTC on Wednesday is 23:30 in Paris: yesterday's yesterday, a weekday.
    expect(timeIn("2026-10-28T22:30:00Z", "Europe/Paris", NOW)).toBe("Wed 23:30");
    expect(timeIn("2026-10-28T23:30:00Z", "Europe/Paris", NOW)).toBe("Yesterday 00:30");
  });
  it("writes the served lines the same way, in each language's own words", () => {
    const done = (updated: string, lang: "en" | "de" | "fr" | "es") => summaryOf([run({ status: "COMPLETED", updated })], false, "UTC", NOW, lang).line;
    expect(done("2026-10-29T09:00:00Z", "en")).toBe("Last done at 09:00 yesterday");
    expect(done("2026-10-29T09:00:00Z", "de")).toBe("Zuletzt erledigt gestern um 09:00");
    expect(done("2026-10-29T09:00:00Z", "fr")).toBe("Dernière exécution terminée hier à 09:00");
    expect(done("2026-10-29T09:00:00Z", "es")).toBe("Hecho por última vez ayer a las 09:00");
    expect(done("2026-10-13T09:00:00Z", "en")).toBe("Last done at Tue 13 Oct 09:00");
    expect(done("2026-10-13T09:00:00Z", "de")).toBe(`Zuletzt erledigt am ${on("de", { weekday: "short", day: "numeric", month: "short" }, "2026-10-13T09:00:00Z")} um 09:00`);
    // A run's "Done at …" line on a taf's work.
    const r = run({ status: "COMPLETED", created: "2026-10-13T08:55:00Z", updated: "2026-10-13T09:00:00Z" });
    expect(requestOf(r, "UTC", NOW).line).toBe("Done at Tue 13 Oct 09:00");
    expect(requestOf({ ...r, updated: "2026-10-29T09:00:00Z" }, "UTC", NOW).line).toBe("Done at 09:00 yesterday");
  });
});
