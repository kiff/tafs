import { describe, expect, it } from "vitest";
import { LANGUAGES, writtenIn } from "../src/cloud/words/index.js";

// A waiting line says since when: a time for a wait that started today (the `_at` lines), else a date (waitedSince in
// coachwaiting.ts). Each `_at` line must carry the time and the names exactly once, and in a language that says a time
// with other words than a date ("depuis 16:40", not "depuis le 16:40"), the time line must not be the date line.

// Languages whose word for "since" is the same before a time as before a date, so their two lines may read alike.
const SAME_WORD_FOR_A_TIME = new Set(["cs", "he", "hr", "hu", "ja", "ko", "lt", "nl", "sk", "sl", "zh-Hant"]);

const TIME = "13:57";
const TITLE = "Refunds7";
const TAF = "Rae7";
const QUESTION = "Which size7";

const count = (line: string, part: string) => line.split(part).length - 1;

describe("a waiting line since a time", () => {
  const written = LANGUAGES.map((lang) => [lang, writtenIn(lang)] as const).filter(([, w]) => w.reply_waiting_at);

  it("is written wherever the date lines are", () => {
    for (const lang of LANGUAGES) {
      const w = writtenIn(lang);
      for (const [date, time] of [["coach_waiting_named_approval", "coach_waiting_named_approval_at"], ["coach_waiting_named_answer", "coach_waiting_named_answer_at"], ["reply_waiting", "reply_waiting_at"]] as const) {
        expect(Boolean(w[time]), `${lang} ${time}`).toBe(Boolean(w[date]));
      }
    }
    expect(written.length).toBeGreaterThan(1);
  });

  it("says the time and every name exactly once, in every language", () => {
    for (const [lang, w] of written) {
      for (const line of [w.coach_waiting_named_approval_at!(TITLE, TIME), w.coach_waiting_named_answer_at!(TITLE, TIME)]) {
        expect(count(line, TIME), `${lang}: ${line}`).toBe(1);
        expect(count(line, TITLE), `${lang}: ${line}`).toBe(1);
      }
      const reply = w.reply_waiting_at!(QUESTION, TAF, TIME);
      expect(count(reply, TIME), `${lang}: ${reply}`).toBe(1);
      expect(count(reply, TAF), `${lang}: ${reply}`).toBe(1);
      expect(count(reply, QUESTION), `${lang}: ${reply}`).toBe(1);
    }
  });

  it("says a time with the language's own words for a time, not its words for a date", () => {
    for (const [lang, w] of written) {
      if (SAME_WORD_FOR_A_TIME.has(lang)) continue;
      expect(w.coach_waiting_named_approval_at!(TITLE, TIME), lang).not.toBe(w.coach_waiting_named_approval!(TITLE, TIME));
      expect(w.coach_waiting_named_answer_at!(TITLE, TIME), lang).not.toBe(w.coach_waiting_named_answer!(TITLE, TIME));
      expect(w.reply_waiting_at!(QUESTION, TAF, TIME), lang).not.toBe(w.reply_waiting!(QUESTION, TAF, TIME));
    }
  });
});
