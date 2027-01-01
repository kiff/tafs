import { describe, expect, it } from "vitest";
import { checkOf, checksOf, listsField, listsOf, MAX_CHECKS, instantIn, nearestEvery, onceOver, placedWords, plannedOf, schedulesOf, stillToCome, TriggerError, triggerOf, triggerWords, wakeOf, type Trigger } from "../src/cloud/triggers.js";
import { sameCron } from "../src/cloud/cron.js";
import { hasOwnWords, type Lang, LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

const crons = (t: Trigger, busy?: "skip" | "latest") => schedulesOf(t, busy).map((s) => s.cron ?? s.at);

describe("the dial's triggers, as kiff/agents keeps them", () => {
  it.each<[Trigger, string[]]>([
    [{ kind: "schedule", form: "daily", at: "09:00" }, ["0 9 * * *"]],
    [{ kind: "schedule", form: "weekdays", at: "08:30" }, ["30 8 * * 1-5"]],
    [{ kind: "schedule", form: "weekly", at: "09:00", days: ["wed", "mon", "Mon"] }, ["0 9 * * 1,3"]],
    [{ kind: "schedule", form: "monthly", at: "07:00", date: "1" }, ["0 7 1 * *"]],
    [{ kind: "schedule", form: "times_a_day", times: ["15:00", "09:00", "12:30"] }, ["0 9,15 * * *", "30 12 * * *"]],
    [{ kind: "schedule", form: "every", every_minutes: 20, between: { from: "08:00", to: "18:00" }, days: ["mon", "tue", "wed", "thu", "fri"] }, ["*/20 8-17 * * 1,2,3,4,5"]],
    [{ kind: "schedule", form: "every", every_minutes: 120 }, ["0 */2 * * *"]],
    [{ kind: "schedule", form: "once", date: "2026-11-05T09:00" }, ["2026-11-05T09:00"]],
  ])("%j", (t, want) => {
    expect(crons(t)).toEqual(want);
  });

  it("the last day of the month is its own kind, fired daily and run on the last day only", () => {
    expect(schedulesOf({ kind: "schedule", form: "monthly_last_day", at: "18:00" })).toEqual([{ kind: "monthly_last_day", cron: "0 18 * * *", busy: "skip" }]);
  });

  it("an app check is a cron with its read, the list and the field it compares", () => {
    expect(schedulesOf({ kind: "app_check", operation: "gmail_list", args: { q: "refund" }, items: "messages", cursor: "internalDate", every_minutes: 15 }, "latest")).toEqual([
      { kind: "cron", cron: "*/15 * * * *", busy: "latest", check: { tool: "gmail_list", arguments: { q: "refund" }, items: "messages", cursor: "internalDate" } },
    ]);
  });

  it("doors and vendor events wake it without a schedule", () => {
    expect(schedulesOf({ kind: "door" })).toEqual([]);
    expect(schedulesOf({ kind: "vendor_event" })).toEqual([]);
  });

  it("refuses what the scheduler can't keep exactly, with the nearest form in words", () => {
    const refused = (t: Trigger) => {
      try {
        schedulesOf(t);
      } catch (err) {
        expect(err).toBeInstanceOf(TriggerError);
        return { why: (err as TriggerError).message, nearest: (err as TriggerError).nearest };
      }
      throw new Error("accepted");
    };
    expect(refused({ kind: "schedule", form: "every", every_minutes: 25 })).toEqual({ why: "every 25 minutes can't be kept exactly", nearest: "every 20 minutes" });
    expect(refused({ kind: "schedule", form: "every", every_minutes: 5 })).toEqual({ why: "every 5 minutes can't be kept exactly", nearest: "every 15 minutes" });
    // An hour step that doesn't divide the day fires unevenly across midnight: refused, the nearest offered.
    expect(refused({ kind: "schedule", form: "every", every_minutes: 300 })).toEqual({ why: "every 300 minutes can't be kept exactly", nearest: "every 6 hours" });
    expect(refused({ kind: "schedule", form: "every", every_minutes: 600 })).toEqual({ why: "every 600 minutes can't be kept exactly", nearest: "every 12 hours" });
    expect(crons({ kind: "schedule", form: "every", every_minutes: 480 })).toEqual(["0 */8 * * *"]);
    expect(refused({ kind: "schedule", form: "every", every_minutes: 90 })).toMatchObject({ nearest: "every 2 hours" });
    expect(refused({ kind: "schedule", form: "every", every_minutes: 30, between: { from: "08:30", to: "18:00" } })).toMatchObject({ nearest: "from 08:00 to 18:00" });
    expect(refused({ kind: "schedule", form: "monthly", at: "09:00", date: "31" })).toMatchObject({ nearest: "the last day of the month" });
    expect(refused({ kind: "schedule", form: "daily", at: "9am" }).why).toContain("time of day");
    expect(refused({ kind: "before_event" }).why).toContain("isn't available yet");
  });

  it("the nearest every-N is one the scheduler keeps", () => {
    expect([1, 15, 17, 18, 24, 26, 45, 50, 60, 100, 150].map(nearestEvery)).toEqual([15, 15, 15, 20, 20, 30, 30, 60, 60, 120, 180]);
  });
});

describe("a once trigger's time", () => {
  it("is the wall clock in the account's zone, as an instant", async () => {
    const { instantIn } = await import("../src/cloud/triggers.js");
    expect(instantIn("2026-11-05T09:00", "Europe/Paris")).toBe("2026-11-05T08:00:00Z");
    expect(instantIn("2026-07-05T09:00", "Europe/Paris")).toBe("2026-07-05T07:00:00Z");
    expect(instantIn("2026-11-05T09:00", "UTC")).toBe("2026-11-05T09:00:00Z");
    expect(instantIn("2026-11-05T09:00", "America/New_York")).toBe("2026-11-05T14:00:00Z");
  });
});

describe("a schedule read back as the dial's form", () => {
  it.each<Trigger>([
    { kind: "schedule", form: "daily", at: "09:00" },
    { kind: "schedule", form: "weekdays", at: "08:30" },
    { kind: "schedule", form: "weekly", at: "09:00", days: ["mon", "wed"] },
    { kind: "schedule", form: "monthly", at: "07:00", date: "1" },
    { kind: "schedule", form: "monthly_last_day", at: "18:00" },
    { kind: "schedule", form: "times_a_day", times: ["09:00", "15:00"] },
    { kind: "schedule", form: "every", every_minutes: 20 },
    { kind: "schedule", form: "every", every_minutes: 120, days: ["mon", "tue", "wed", "thu", "fri"] },
    { kind: "schedule", form: "every", every_minutes: 30, between: { from: "08:00", to: "18:00" } },
    { kind: "schedule", form: "every", every_minutes: 60, between: { from: "09:00", to: "17:00" } },
    { kind: "schedule", form: "daily", at: "09:00", skip: ["2026-11-04T09:00"] },
  ])("$form", (t) => {
    const [s] = schedulesOf(t);
    expect(triggerOf({ cron: s!.cron ?? "", kind: s!.kind, skip: s!.skip })).toEqual(t);
  });

  it("a wake is the dial's own form for the same times, however the cron is written, and the cron itself where they differ", () => {
    const WEEK = ["mon", "tue", "wed", "thu", "fri"];
    expect(wakeOf({ cron: "0 9-17 * * 1-5" })).toEqual({ kind: "schedule", form: "every", every_minutes: 60, between: { from: "09:00", to: "18:00" }, days: WEEK });
    expect(wakeOf({ cron: "0  9-17/1 * * 1,2,3,4,5" })).toEqual(wakeOf({ cron: "0 9-17 * * 1-5" }));
    expect(wakeOf({ cron: "*/15 * * * 1-5" })).toEqual({ kind: "schedule", form: "every", every_minutes: 15, days: WEEK });
    expect(wakeOf({ cron: "05 09 * * *" })).toEqual({ kind: "schedule", form: "daily", at: "09:05" });
    // A step the dial has no stop for, and a day or a month it can't say, stay as they were written.
    for (const cron of ["*/7 * * * *", "0 9 1 1 *", "0 9 * * 1-4"]) expect(wakeOf({ cron }), cron).toEqual({ kind: "schedule", form: "cron", cron });
    // One word apart is another timetable.
    for (const [a, b, same] of [["0 9 * * 1-5", "0 9 * * 5,4,3,2,1", true], ["0 9 * * 0", "0 9 * * 7", true], ["0 9 * * 1-5", "0 9 * * 1-6", false], ["0 9-17 * * *", "0 9-17/2 * * *", false], ["0 9 * *", "0 9 * *", false]] as const) {
      expect(sameCron(a, b), `${a} ${b}`).toBe(same);
    }
  });

  it("a once time is read in the account's zone", () => {
    const at = instantIn("2026-11-05T09:00", "Europe/Paris");
    expect(triggerOf({ kind: "once", at }, "Europe/Paris")).toEqual({ kind: "schedule", form: "once", date: "2026-11-05T09:00" });
  });

  it("a wake for one date reads what kiff/agents writes, which has no cron at all", () => {
    // Its own bytes: schedule.Schedule as encoding/json writes it.
    const kept = JSON.parse('{"tenant":"t_acme","id":"taf-1","agent":"taf-1","kind":"once","time_zone":"Europe/Paris","at":"2026-12-26T08:00:00Z","input":"Go","enabled":true}');
    expect(wakeOf(kept, kept.time_zone)).toEqual({ kind: "schedule", form: "once", date: "2026-12-26T09:00" });
  });

  it("says a once time's day as people write it in each language, with its year only when it isn't this one", () => {
    const now = new Date("2026-10-29T10:00:00Z");
    const said = (date: string, lang: Lang) => triggerWords({ kind: "schedule", form: "once", date }, lang, now);
    expect(said("2026-12-26T09:00", "en")).toBe("Once, on 26 December at 09:00");
    expect(said("2027-01-08T09:00", "en")).toBe("Once, on 8 January 2027 at 09:00");
    expect(said("2026-12-26T09:00", "de")).toBe("Einmal, am 26. Dezember um 09:00");
    expect(said("2026-12-26T09:00", "es")).toBe("Una vez, el 26 de diciembre a las 09:00");
    expect(said("2026-12-26T09:00", "it")).toBe("Una volta, il 26 dicembre alle 09:00");
    expect(said("2026-12-08T09:00", "it")).toBe("Una volta, l'8 dicembre alle 09:00");
    expect(said("2026-12-26T09:00", "ja")).toBe("1回のみ、12月26日 09:00");
    expect(said("2026-12-26T09:00", "pt-BR")).toBe("Uma vez, em 26 de dezembro às 09:00");
    // No language shows the day as a machine writes it.
    for (const lang of LANGUAGES) expect(said("2026-12-26T09:00", lang), lang).not.toMatch(/2026|-12-|undefined/);
  });

  it("says the days of several times a day, and never calls a taf that works on weekdays an every-day one", () => {
    const now = new Date("2026-10-29T10:00:00Z");
    const said = (cron: string, lang: Lang) => triggerWords(triggerOf({ cron })!, lang, now);
    expect(said("30 9,17 * * 1-5", "en")).toBe("Weekdays at 09:30 and 17:30");
    expect(said("30 9,17 * * 1-5", "es")).toBe("Entre semana a las 09:30 y 17:30");
    expect(said("30 9,17 * * 1-5", "fr")).toBe("En semaine à 09:30 et 17:30");
    expect(said("30 9,17 * * 1-5", "ja")).toBe("平日09:30、17:30");
    expect(said("30 9,17 * * 1-5", "hu")).toBe("Munkanapokon 09:30 és 17:30-kor");
    expect(said("0 9,12,17 * * 1,5", "en")).toBe("Monday and Friday at 09:00, 12:00, and 17:00");
    expect(said("0 9,17 * * *", "en")).toBe("Every day at 09:00, 17:00");
    // The dial keeps the days in the order they were tapped.
    expect(triggerWords({ kind: "schedule", form: "times_a_day", times: ["09:00", "17:00"], days: ["fri", "mon", "wed", "tue", "thu"] }, "en", now)).toBe("Weekdays at 09:00 and 17:00");
    for (const lang of LANGUAGES) {
      const everyDay = wordsIn(lang).dial_times_a_day(["09:30", "17:30"]);
      for (const cron of ["30 9,17 * * 1-5", "30 9,17 * * 2,4"]) {
        const line = said(cron, lang);
        expect(line, lang).not.toBe(everyDay);
        for (const time of ["09:30", "17:30"]) expect(line.split(time), `${lang}: ${line}`).toHaveLength(2);
      }
    }
  });

  it("says a taf's hours whole in one language: in English, its days and its zone too, where a language has no words for them", () => {
    const now = new Date("2026-10-29T10:00:00Z");
    const all: Trigger[] = [{ kind: "schedule", form: "weekly", at: "09:00", days: ["mon", "wed"] }, { kind: "schedule", form: "once", date: "2027-01-14T09:00" },
      { kind: "schedule", form: "every", every_minutes: 120, between: { from: "08:00", to: "18:00" }, days: ["mon"] }];
    for (const lang of LANGUAGES) for (const t of all) {
      const line = placedWords(t, "Europe/Paris", lang, now), english = placedWords(t, "Europe/Paris", "en", now);
      if (hasOwnWords(lang, "dial_on_schedule") && lang !== "en") expect(line, lang).not.toBe(english);
      else expect(line, lang).toBe(english);
    }
  });

  it("a once time can still come a minute ahead, and is over from its minute on; a time that comes back never is", () => {
    const now = new Date("2026-10-29T10:00:00Z");
    expect(stillToCome("2026-10-29T10:01:00Z", now)).toBe(true);
    expect(stillToCome("2026-10-29T10:00:59Z", now)).toBe(false);
    expect(onceOver({ kind: "once", at: "2026-10-29T10:00:00Z" }, now)).toBe(true);
    expect(onceOver({ kind: "once", at: "2026-10-29T10:01:00Z" }, now)).toBe(false);
    expect(onceOver({ kind: "cron" }, now)).toBe(false);
  });

  it("a schedule the dial can't set has no form", () => {
    // Working hours, on working days or on every day.
    const WORKING = ["mon", "tue", "wed", "thu", "fri"];
    expect(triggerOf({ cron: "*/15 8-18 * * 1-5" })).toEqual({ kind: "schedule", form: "every", every_minutes: 15, between: { from: "08:00", to: "19:00" }, days: WORKING });
    expect(triggerOf({ cron: "*/30 * * * 1-5" })).toEqual({ kind: "schedule", form: "every", every_minutes: 30, days: WORKING });
    expect(triggerOf({ cron: "0 */2 * * 1-5" })).toEqual({ kind: "schedule", form: "every", every_minutes: 120, days: WORKING });
    expect(triggerOf({ cron: "0 9-17 * * *" })).toEqual({ kind: "schedule", form: "every", every_minutes: 60, between: { from: "09:00", to: "18:00" } });
    expect(triggerOf({ cron: "5 4 * 2 *" })).toBeUndefined();
    expect(triggerOf({ cron: "0 9 * * 1-3" })).toBeUndefined();
  });
});

describe("a connected app's event as a trigger", () => {
  it("is checked and scheduled nowhere", () => {
    expect(schedulesOf({ kind: "app_event", grant: "grt_1", event: "JIRA_ISSUE_UPDATED", name: "Jira · issue changes" })).toEqual([]);
    expect(() => schedulesOf({ kind: "app_event", grant: "../x", event: "E", name: "n" })).toThrow(TriggerError);
    expect(() => schedulesOf({ kind: "app_event", grant: "g", event: "E" })).toThrow("name the owner picked");
  });
});

// A taf's every schedule reads its work first (kiff/agents' check), and kiff/agents keeps a check's cursor per schedule.
describe("a taf that checks its work first", () => {
  const check = { tool: "list_requests_k3f9", arguments: { status: "open" }, items: "data", cursor: "created", first: "all" as const };

  it("puts the taf's check on each schedule trigger's schedule, and leaves an app check's own", () => {
    const appCheck: Trigger = { kind: "app_check", operation: "list_charges", items: "data", cursor: "created", every_minutes: 30 };
    expect(plannedOf([{ kind: "schedule", form: "weekdays", at: "09:00" }, { kind: "door" }], "skip", [check])).toEqual([{ kind: "cron", cron: "0 9 * * 1-5", busy: "skip", check }]);
    expect(plannedOf([appCheck], "skip", [check])[0]!.check).toEqual({ tool: "list_charges", arguments: {}, items: "data", cursor: "created" });
    // Without a check, nothing changes: as many schedules as the triggers make.
    expect(plannedOf([{ kind: "schedule", form: "times_a_day", times: ["09:00", "12:30"] }]).map((p) => p.cron)).toEqual(["0 9 * * *", "30 12 * * *"]);
  });

  it("keeps one timetable: more is refused with the nearest one in words, never merged", () => {
    const refused = (wakes: Trigger[]) => {
      try { plannedOf(wakes, "skip", [check]); } catch (err) { return err instanceof TriggerError ? err.nearest : "not a TriggerError"; }
      return "kept";
    };
    expect(refused([{ kind: "schedule", form: "times_a_day", times: ["09:00", "12:30", "17:00"] }])).toBe("one list of times on the same minute: every day at 09:00, 12:00 and 17:00");
    expect(refused([{ kind: "schedule", form: "daily", at: "08:15" }, { kind: "schedule", form: "times_a_day", times: ["12:00"] }])).toBe("one list of times on the same minute: every day at 08:15 and 12:15");
    expect(refused([{ kind: "schedule", form: "monthly", at: "07:00", date: "1" }, { kind: "schedule", form: "daily", at: "09:00" }])).toBe("one of them alone, such as on day 1 of each month at 07:00");
    expect(refused([{ kind: "schedule", form: "times_a_day", times: ["09:00", "15:00"] }])).toBe("kept");
  });

  it("checks the read: one of the taf's tools, a cursor, a dotted path to the list, small plain arguments, and first new or all", () => {
    expect(checkOf({ tool: "list_requests_k3f9", items: "", cursor: "id" }, ["list_requests_k3f9"])).toEqual({ tool: "list_requests_k3f9", arguments: {}, items: "", cursor: "id" });
    expect(checkOf({ ...check, id: "number" })).toEqual({ ...check, id: "number" });
    expect(() => checkOf(check, ["send_message_k3f9"])).toThrow("check.tool names list_requests_k3f9, which isn't among the taf's tools (send_message_k3f9)");
    expect(() => checkOf(check, [])).toThrow("(none named)");
    for (const bad of [{ ...check, cursor: " " }, { ...check, items: ".data" }, { ...check, items: undefined }, { ...check, arguments: null }, { ...check, arguments: "x" },
      { ...check, arguments: { q: "x".repeat(2_048) } }, { ...check, arguments: { q: "é".repeat(1_100) } }, { ...check, first: "old" }, { ...check, tool: "" }, { ...check, id: 3 }, null, []]) {
      expect(() => checkOf(bad), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("how often, in words", () => {
  it("says whole hours as hours, never 240 minutes", async () => {
    const { everyWords } = await import("../src/cloud/words/index.js");
    const { triggerWords } = await import("../src/cloud/triggers.js");
    expect(everyWords("en", 240)).toBe("Every 4 hours");
    expect(everyWords("en", 60)).toBe("Every hour");
    expect(everyWords("en", 15)).toBe("Every 15 minutes");
    expect(everyWords("en", 90)).toBe("Every 90 minutes");
    expect(everyWords("fr", 240)).toBe("Toutes les 4 heures");
    expect(everyWords("pl", 120)).toBe("Co 2 godziny");
    expect(everyWords("pl", 300)).toBe("Co 5 godzin");
    expect(triggerWords({ kind: "schedule", form: "every", every_minutes: 240 })).toBe("Every 4 hours");
    expect(triggerWords({ kind: "schedule", form: "every", every_minutes: 120, between: { from: "09:00", to: "17:00" }, days: ["mon"] }, "en")).toMatch(/^Every 2 hours from 09:00 to 17:00/);
    expect(triggerWords({ kind: "app_check", operation: "disputes", every_minutes: 240 } as Trigger)).toBe("Checks disputes every 4 hours, and works only on what's new");
    expect(triggerWords({ kind: "app_check", operation: "disputes", every_minutes: 60 } as Trigger, "de")).toBe("Prüft disputes jede Stunde und bearbeitet nur Neues");
  });
});

// A job that waits for somebody's answer reads where it comes, beside the work it watches: a few lists on one timetable.
describe("a taf that reads a few lists", () => {
  const work = { tool: "list_subscriptions", arguments: { status: "canceled" }, items: "data", cursor: "created" };
  const answers = { tool: "list_messages", arguments: { folder: "inbox" }, items: "value", cursor: "receivedDateTime" };

  it("takes checks, 1 to 4, each held as one check is, and one check as a list of one", () => {
    expect(checksOf({ checks: [work, answers] })).toEqual([work, answers]);
    expect(checksOf({ check: work })).toEqual([work]);
    expect(MAX_CHECKS).toBe(4);
    expect(checksOf({ checks: [1, 2, 3, 4].map((n) => ({ ...answers, arguments: { folder: `f${n}` } })) })).toHaveLength(4);
  });

  it("refuses a fifth list, none, both forms at once, and names the list that's wrong", () => {
    const five = [1, 2, 3, 4, 5].map((n) => ({ ...answers, arguments: { folder: `f${n}` } }));
    expect(() => checksOf({ checks: five })).toThrow("checks is at most 4 reads");
    expect(() => checksOf({ checks: [] })).toThrow("checks is a list of 1 to 4 reads");
    expect(() => checksOf({ check: work, checks: [answers] })).toThrow("send checks alone");
    expect(() => checksOf({ checks: [work, { ...answers, cursor: "" }] })).toThrow(/^checks\[1\]: check\.cursor/);
    expect(() => checksOf({ checks: [work, answers] }, ["list_subscriptions"])).toThrow(/^checks\[1\]: check\.tool names list_messages/);
  });

  it("refuses the same list twice as kiff/agents counts it, whatever its connection or the order of its arguments", () => {
    const again = { ...work, arguments: { status: "canceled" }, grant: "grt_other" };
    expect(() => checksOf({ checks: [work, again] })).toThrow("checks[1] reads the same list as one before it");
    const reordered = { ...answers, arguments: { top: 10, folder: "inbox" } };
    expect(() => checksOf({ checks: [{ ...answers, arguments: { folder: "inbox", top: 10 } }, reordered] })).toThrow("checks[1] reads the same list");
    // Another field it's read by is another list.
    expect(checksOf({ checks: [work, { ...work, cursor: "canceled_at" }] })).toHaveLength(2);
  });

  it("reads a stored record's lists in either form, and writes one as check and several as checks", () => {
    expect(listsOf({ check: work })).toEqual([work]);
    expect(listsOf({ checks: [work, answers] })).toEqual([work, answers]);
    expect(listsOf({})).toEqual([]);
    expect(listsOf(undefined)).toEqual([]);
    expect(listsField([work])).toEqual({ check: work, checks: undefined });
    expect(listsField([work, answers])).toEqual({ check: undefined, checks: [work, answers] });
    expect(listsField([])).toEqual({ check: undefined, checks: undefined });
  });

  it("puts every list on the one timetable's schedule, and keeps a second timetable refused", () => {
    expect(plannedOf([{ kind: "schedule", form: "daily", at: "09:00" }], "skip", [work, answers])).toEqual([{ kind: "cron", cron: "0 9 * * *", busy: "skip", checks: [work, answers] }]);
    expect(() => plannedOf([{ kind: "schedule", form: "daily", at: "09:00" }, { kind: "schedule", form: "daily", at: "17:00" }], "skip", [work, answers])).toThrow(TriggerError);
  });
});
