import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAY_LINES } from "../src/cloud/payoutcome.js";
import { LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

/**
 * A line that sends a person to the Record names it as their app's tab does (`record.title`), in any of its forms. A person
 * told to look in a screen by a word their app never shows can't find it: in nine languages the words said "Kirje",
 * "Feljegyzés", "Registru" and their like where the tab says "Logi", "Napló", "Jurnal".
 */
const title = (lang: string): string | undefined => {
  try {
    return JSON.parse(readFileSync(new URL(`../../app/strings/${lang}/record.json`, import.meta.url), "utf8"))["record.title"];
  } catch {
    return undefined;
  }
};

/** The part of the name every form keeps: the word less its last two letters, never under four, or the whole of a short one. */
const stem = (name: string): string => {
  const chars = [...name.toLowerCase()];
  return chars.slice(0, Math.max(Math.min(chars.length, 4), chars.length - 2)).join("");
};

const en = wordsIn("en");
const counted = { sent: 1, held: 1, refused: 0, failed: 0, unknown: 0 };

describe("the Record is named as the app's tab names it", () => {
  for (const lang of LANGUAGES) {
    const name = title(lang);
    if (!name) continue;
    const s = stem(name);
    it(`${lang}: ${name}`, () => {
      const w = wordsIn(lang);
      const lines: [string, string, string][] = [
        ["counted_line", w.counted_line(counted), en.counted_line(counted)],
        ["record_none", w.record_none("x"), en.record_none("x")],
        ["record_changed", w.record_changed, en.record_changed],
        ["door_concern_record", w.door_concern_record, en.door_concern_record],
      ];
      const pay = PAY_LINES[lang];
      if (pay) for (const k of ["captured", "authorized", "differs", "bought", "look", "settled"] as const) lines.push([`pay ${k}`, pay.lines[k]("S"), PAY_LINES.en!.lines[k]("S")]);
      // A line the language doesn't write yet reads English's, "the Record", as every partial language does.
      for (const [key, line, english] of lines) if (line !== english) expect(line.toLowerCase(), `${key}: ${line}`).toContain(s);
    });
  }
});
