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

// The informal forms each language has: the pronoun "you" and "your"; the verb endings only "you" (one, informal)
// takes, capitalised too, as a verb often starts its sentence (Czech "ty" is also "those", so the verbs catch it
// instead; Lithuanian's future is -si after y, ei or k, as reflexive -asi and -isi aren't, and "kad …-tum"); the past
// tense, Czech "…l jsi" and Slovak and Slovenian "…l si" (a bare "si" is also reflexive, so only after an -l
// participle); and Czech and Slovak 2nd-person imperatives, which no line outside the person's own words may use, as
// their buttons are infinitives. Formal "váš", "vaš" and "naš" end the same way and are left out.
const CS = "a-zěščřžýáíéůúťďňóA-ZĚŠČŘŽÝÁÍÉŮÚŤĎŇÓ";
const SK = "a-zäôčďľňšťžýáíéóúŕĺA-ZÄÔČĎĽŇŠŤŽÝÁÍÉÓÚŔĹ";
const SL = "a-zčšžA-ZČŠŽ";
const LT = "a-ząčęėįšųūžA-ZĄČĘĖĮŠŲŪŽ";
const imperative = (verbs: string) => word(verbs.split(" ").map((v) => `[${v[0]}${v[0].toUpperCase()}]${v.slice(1)}`).join("|"));
const INFORMAL: Record<string, RegExp[]> = {
  cs: [
    word("[Tt]ebe|[Tt]obě|[Tt]ebou|[Tt]vůj|[Tt]vou|[Tt]v(?:oj|é|á|ého|ém|ým|ými|ých)[a-zěščřžýáíéůú]*|[Jj]si"),
    word(`(?![VvNn]áš)[${CS}]+(?:eš|íš|áš)`),
    imperative("otevři zkus připoj přidej pošli použij požádej vyber zkontroluj nainstaluj odeber žádej přečti podívej klepni zadej zvol povol zruš ulož smaž odpověz přihlas odhlas napiš změň počkej spusť schval"),
  ],
  sk: [
    word("[Tt]y|[Tt]eba|[Tt]ebe|[Tt]ebou|[Tt]voj[a-zäôčďľňšťžýáíéóúŕĺ]*"),
    word(`(?![VvNn]áš)[${SK}]+(?:eš|íš|áš)`),
    word(`[${SK}]+l[ao]? si`),
    imperative("otvor skús pripoj pridaj pošli použi požiadaj vyber skontroluj nainštaluj odstráň povoľ žiadaj prečítaj pozri klepni zadaj zvoľ zruš ulož zmaž odpovedz prihlás odhlás napíš zmeň počkaj spusti schváľ"),
  ],
  sl: [
    word("[Tt]vo[jg][a-zčšž]*|[Tt]ebe|[Tt]ebi|[Tt]abo|zate|Ti si"),
    word(`(?![VvNn]aš)[${SL}]+(?:aš|eš|iš)`),
    word(`[${SL}]+l[aio]? si`),
  ],
  lt: [
    word("[Tt]u|[Tt]avo|[Tt]au|[Tt]ave|[Tt]avęs|[Tt]avimi"),
    word(`[${LT}]+(?:ysi|eisi|ksi|tum)`),
    word(`(?!(?:[Tt]ik|[Kk]iek|[Šš]iek|[Tt]iek|Slack)(?![${LT}]))[${LT}]+k`),
  ],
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

  // Each row is a line put back the informal way; the plants of the first review are among them.
  it.each([
    ["cs", "Připojil jsi Slack."],
    ["cs", "Otevři aplikaci tafs."],
    ["cs", "Uvidíš proč."],
    ["cs", "Otevři ho a uvidíš proč."],
    ["cs", "Nic se neposílá, dokud to nepovolíš."],
    ["sk", "Pripojil si Slack."],
    ["sk", "Otvor aplikáciu tafs."],
    ["sk", "Tvoje údaje a AI"],
    ["sk", "Môžeš to odvolať."],
    ["sl", "Povezal si Slack."],
    ["sl", "Dovoljenje lahko prekličeš."],
    ["sl", "Prekličeš lahko v razdelku Račun."],
    ["lt", "Tu prijungei Slack."],
    ["lt", "Nieko nesiunčiama, kol neleisi."],
    ["lt", "Pamatysi, ką jis sunaudoja."],
  ])("still finds %s's informal line %j, so the check is live", (lang, line) => {
    expect(INFORMAL[lang].some((re) => re.test(line))).toBe(true);
  });

  it.each([
    ["cs", "Vaše data a AI"],
    ["cs", "Přečtěte si, co taf udělal."],
    ["sk", "Prečítajte si ho."],
    ["sl", "Kar je taf shranil v »Kaj si zapomni«, ostane."],
    ["lt", "Tik tiek, kiek patvirtinate."],
  ])("leaves %s's formal line %j alone", (lang, line) => {
    expect(INFORMAL[lang].some((re) => re.test(line))).toBe(false);
  });
});
