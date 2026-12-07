import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Czech, Slovak, Slovenian and Lithuanian address the person formally, as the apps do (docs/languages.md): vy, vy, vi
// and jūs, with the verbs to match. tafs cloud's words are read here as text, line by line, so an informal "you" can't
// come back in one line unnoticed. Four keys are the person's own words to Coach, which speak to Coach as "ty"/"tu",
// and stay as they are. Buttons keep each language's short form: Czech and Lithuanian infinitives, Slovenian's short
// imperative.
const OWN_WORDS = new Set(["browse_switch_ask_chrome", "browse_switch_ask_cloud", "next_ask_message", "unit_coach"]);

const L = "A-Za-zÀ-ž";
const word = (alts: string) => new RegExp(`(?<![${L}])(?:${alts})(?![${L}])`, "u");

// The informal forms each language has: the pronoun "you" and "your", and the verb endings that only "you" (one,
// informal) takes (Czech "ty" is also "those", so the verbs catch it instead): Lithuanian's future (-si after y, ei or k, as reflexive -asi/-isi aren't) and "kad …-tum". Formal "váš", "vaš" and "naš" end the same way and are left out.
const INFORMAL: Record<string, RegExp[]> = {
  cs: [word("[Tt]ebe|[Tt]obě|[Tt]ebou|[Tt]vůj|[Tt]vou|[Tt]v(?:oj|é|á|ého|ém|ým|ými|ých)[a-zěščřžýáíéůú]*"), word("(?![VvNn]áš)[a-zěščřžýáíéůú]+(?:eš|íš|áš)")],
  sk: [word("[Tt]y|[Tt]eba|[Tt]ebe|[Tt]ebou|[Tt]voj[a-zäôčďľňšťžýáíéóúŕĺ]*"), word("(?![VvNn]áš)[a-zäôčďľňšťžýáíéóúŕĺ]+(?:eš|íš|áš)")],
  sl: [word("[Tt]vo[jg][a-zčšž]*|[Tt]ebe|[Tt]ebi|[Tt]abo|zate|Ti si"), word("(?![VvNn]aš)[a-zčšž]+(?:aš|eš|iš)")],
  lt: [word("[Tt]u|[Tt]avo|[Tt]au|[Tt]ave|[Tt]avęs|[Tt]avimi"), word("[a-ząčęėįšųūž]+(?:ysi|eisi|ksi|tum)"), word("(?!(?:[Tt]ik|[Kk]iek|[Šš]iek|[Tt]iek|Slack)(?![a-ząčęėįšųūž]))[A-Za-ząčęėįšųūžĄČĘĖĮŠŲŪŽ]+k")],
};

// Each line of a words file with the key it belongs to and only the text inside its quotes, values like ${taf} taken out.
function linesOf(lang: string): { key: string; n: number; text: string }[] {
  const src = readFileSync(new URL(`../src/cloud/words/${lang}.ts`, import.meta.url), "utf8");
  let key = "";
  return src.split("\n").map((line, i) => {
    const k = /^\s*([a-z][a-z0-9_]*)\s*:/.exec(line);
    if (k) key = k[1];
    const quoted = line.match(/"(?:[^"\\]|\\.)*"|`[^`]*`/g) ?? [];
    return { key, n: i + 1, text: quoted.join(" ").replace(/\$\{[^}]*\}/g, " ") };
  });
}

export function informalIn(lang: string): string[] {
  const found: string[] = [];
  for (const { key, n, text } of linesOf(lang)) {
    if (OWN_WORDS.has(key)) continue;
    for (const re of INFORMAL[lang]) {
      const m = re.exec(text);
      if (m) found.push(`${lang}.ts:${n} ${key}: "${m[0]}"`);
    }
  }
  return found;
}

describe("tafs cloud's words in the formal register", () => {
  for (const lang of Object.keys(INFORMAL)) {
    it(`${lang} addresses the person formally`, () => {
      expect(informalIn(lang)).toEqual([]);
    });
  }

  it("still finds an informal line, so the check is live", () => {
    const lt = INFORMAL.lt;
    expect(lt.some((re) => re.test("Nieko nesiunčiama, kol neleisi."))).toBe(true);
    expect(INFORMAL.cs.some((re) => re.test("Otevři ho a uvidíš proč."))).toBe(true);
    expect(INFORMAL.sk.some((re) => re.test("Tvoje údaje a AI"))).toBe(true);
    expect(INFORMAL.sl.some((re) => re.test("Dovoljenje lahko prekličeš."))).toBe(true);
    expect(INFORMAL.cs.some((re) => re.test("Vaše data a AI"))).toBe(false);
  });
});
