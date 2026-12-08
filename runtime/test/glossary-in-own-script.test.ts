import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../src/cloud/words/en.js";
import { writtenIn } from "../src/cloud/words/index.js";

// docs/languages.md gives each language added since the first eight its own Terms table. Where a term's word there is
// written in the language's own letters (Hebrew "תיעוד" for Record), tafs cloud never writes the English term in that
// language's lines: "ב-Record" is English left in a translated line, which the "same as English" check can't see.
// "Setup" is also the name of Coach's setup, which the languages keep in Latin letters, so it isn't checked here.
const NAMES = new Set(["Setup"]);

function terms(): Map<string, Array<{ en: string; word: string }>> {
  const md = readFileSync(new URL("../../docs/languages.md", import.meta.url), "utf8");
  const out = new Map<string, Array<{ en: string; word: string }>>();
  const heads = [...md.matchAll(/^### .*\(([\w-]+)\)$/gm)];
  for (const head of heads) {
    const from = head.index! + head[0].length;
    const next = md.slice(from).search(/^##/m);
    const rows = md.slice(from, next < 0 ? undefined : from + next).split("\n").filter((l) => l.startsWith("|"));
    const at = rows.findIndex((l) => l.startsWith("| English"));
    if (at < 0) continue;
    for (const row of rows.slice(at + 2)) {
      const cells = row.split("|").slice(1, -1).map((c) => c.trim());
      const english = cells[0]!.replace(/\s*\(.*?\)/g, "").split("/").map((x) => x.trim());
      const words = (cells[1] ?? "").split("/").map((x) => x.trim());
      if (english.length !== words.length) continue;
      english.forEach((term, i) => {
        if (/^[A-Z]/.test(term) && !/[A-Za-z]/.test(words[i]!) && !NAMES.has(term)) {
          out.set(head[1]!, [...(out.get(head[1]!) ?? []), { en: term, word: words[i]! }]);
        }
      });
    }
  }
  return out;
}

/** Every line a word can be: a string, each line of a group, and a function's answer for plain sample values. */
function lines(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(lines);
  if (v && typeof v === "object") return Object.values(v).flatMap(lines);
  if (typeof v !== "function") return [];
  const f = v as (...a: unknown[]) => unknown;
  const outs: unknown[] = [];
  for (const args of [[1, "one"], [2, "other"], [{ sent: 1, held: 1, refused: 1, failed: 1, unknown: 1 }], ["0"]]) {
    try { outs.push(f(...args)); } catch { /* a word that needs other arguments */ }
  }
  return outs.flatMap(lines);
}

describe("a glossary term written in a language's own letters isn't left in English in tafs cloud's words", () => {
  const table = terms();

  it("reads a Terms table for the languages written in other letters", () => {
    for (const lang of ["ar", "he", "ur", "hi", "th", "zh-Hant"]) expect(table.get(lang)?.length ?? 0, lang).toBeGreaterThan(5);
  });

  for (const [lang, list] of table) {
    it(`${lang}`, () => {
      const words = writtenIn(lang) as Record<string, unknown>;
      const left: string[] = [];
      for (const key of Object.keys(words)) {
        if (!(key in en)) continue;
        for (const line of lines(words[key])) {
          for (const { en: term, word } of list) {
            if (new RegExp(`(?<![A-Za-z])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z])`).test(line)) left.push(`${lang}.${key}: "${term}" is "${word}"`);
          }
        }
      }
      expect([...new Set(left)]).toEqual([]);
    });
  }
});
