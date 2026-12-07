import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Czech, Slovak, Slovenian and Lithuanian address the person formally, as the apps do (docs/languages.md): vy, vy, vi
// and jūs, with the verbs to match. tafs cloud's words are read here as text, line by line, so an informal "you" can't
// come back in one line unnoticed. Five keys are the person's own words to Coach, which speak to Coach as "ty"/"tu",
// and stay as they are. Buttons keep each language's short form: Czech and Lithuanian infinitives, Slovenian's short
// imperative.
const OWN_WORDS = new Set(["browse_switch_ask_chrome", "browse_switch_ask_cloud", "next_ask_message", "unit_coach", "health_fix_narrow_say"]);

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
    imperative("otevři zkus připoj přidej pošli použij požádej vyber zkontroluj nainstaluj odeber žádej přečti podívej klepni zadej zvol povol zruš ulož smaž odpověz přihlas odhlas napiš změň počkej spusť schval řekni hledej zkopíruj vlož předej"),
  ],
  sk: [
    word("[Tt]y|[Tt]eba|[Tt]ebe|[Tt]ebou|[Tt]voj[a-zäôčďľňšťžýáíéóúŕĺ]*"),
    word(`(?![VvNn]áš)[${SK}]+(?:eš|íš|áš)`),
    word(`[${SK}]+l[ao]? si`),
    imperative("otvor skús pripoj pridaj pošli použi požiadaj vyber skontroluj nainštaluj odstráň povoľ žiadaj prečítaj pozri klepni zadaj zvoľ zruš ulož zmaž odpovedz prihlás odhlás napíš zmeň počkaj spusti schváľ povedz hľadaj skopíruj vlož odovzdaj"),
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

// Slovenian buttons, titles and hints keep the short imperative ("Povej s svojimi besedami", "Poglej aplikacijo"), so
// its 2nd-person imperatives are checked only in a sentence: in a quoted string with a full stop, or anywhere but at
// the start of one ("…, nato ga prilepi sem"). Only forms no other person shares are listed: most -iti verbs'
// imperative is also their "he, she, it" ("poskusi znova", it tries again), so those are out. A screen's name
// ("Poveži aplikacije") and a door's label ("Pošlji: …") are names, not asks.
const SENTENCE_ONLY: Record<string, RegExp> = {
  sl: new RegExp(
    `(?<![${L}])(?:${"povej kopiraj prilepi poglej počakaj dodaj napiši izberi preberi vnesi pošlji tapni zaženi odpri poveži"
      .split(" ").map((v) => `[${v[0]}${v[0].toUpperCase()}]${v.slice(1)}`).join("|")})(?![${L}])(?!\\s*:)(?! aplikacije)`,
    "gu",
  ),
};

// The informal form a line of lang's words uses, or null: text is the line's quoted words joined, parts each quoted
// string on its own, for the Slovenian sentence check.
export function informalForm(lang: string, text: string, parts: string[] = [text]): string | null {
  for (const re of INFORMAL[lang]) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  const re = SENTENCE_ONLY[lang];
  if (!re) return null;
  for (const part of parts.map((p) => p.trim())) {
    const sentence = /\.(\s|$)/.test(part);
    for (const m of part.matchAll(re)) {
      // A button's own start: the verb, or "Ne" and the verb ("Ne pošlji").
      const before = part.slice(0, m.index).trim();
      if (sentence || (before !== "" && before !== "Ne")) return m[0];
    }
  }
  return null;
}

// Each line of a words file with the key it belongs to and only the text inside its quotes, values like ${taf} taken out.
function linesOf(lang: string): { key: string; n: number; text: string; parts: string[] }[] {
  const src = readFileSync(new URL(`../src/cloud/words/${lang}.ts`, import.meta.url), "utf8");
  let key = "";
  return src.split("\n").map((line, i) => {
    const k = /^\s*([a-z][a-z0-9_]*)\s*:/.exec(line);
    if (k) key = k[1];
    const quoted = line.match(/"(?:[^"\\]|\\.)*"|`[^`]*`/g) ?? [];
    const strip = (t: string) => t.replace(/\$\{[^}]*\}/g, " ");
    return { key, n: i + 1, text: strip(quoted.join(" ")), parts: quoted.map((q) => strip(q.slice(1, -1))) };
  });
}

export function informalIn(lang: string): string[] {
  const found: string[] = [];
  for (const { key, n, text, parts } of linesOf(lang)) {
    if (OWN_WORDS.has(key)) continue;
    const m = informalForm(lang, text, parts);
    if (m) found.push(`${lang}.ts:${n} ${key}: "${m}"`);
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
    ["cs", "Zatím žádné tafy. Řekni Coachovi, jakou práci má taf dělat."],
    ["cs", "Řekni to vlastními slovy"],
    ["cs", "Hledej podle objednávky, faktury, částky nebo akce"],
    ["cs", "Zkopíruj ho v Shopify a vlož ho sem"],
    ["sk", "Zatiaľ žiadne tafy. Povedz Coachovi, akú prácu má taf robiť."],
    ["sk", "Povedz to vlastnými slovami"],
    ["sk", "Hľadaj podľa objednávky, faktúry, sumy alebo akcie"],
    ["sk", "Skopíruj ho v Shopify a vlož ho sem"],
    ["sl", "Tafov še ni. Povej Coachu, kakšno delo naj opravlja taf."],
    ["sl", "Kopiraj ga v Shopify, nato ga prilepi sem"],
    ["sl", "Ključ ni pripravljen. Odpri aplikacijo tafs in poglej, zakaj."],
    ["cs", "Vlož klíč"],
    ["sk", "Vlož kľúč"],
    ["cs", "Předej to Coachovi"],
    ["sk", "Odovzdaj to Coachovi"],
  ])("still finds %s's informal line %j, so the check is live", (lang, line) => {
    expect(informalForm(lang, line)).not.toBeNull();
  });

  it.each([
    ["cs", "Vaše data a AI"],
    ["cs", "Přečtěte si, co taf udělal."],
    ["sk", "Prečítajte si ho."],
    ["sl", "Kar je taf shranil v »Kaj si zapomni«, ostane."],
    ["lt", "Tik tiek, kiek patvirtinate."],
    ["sl", "Povej s svojimi besedami"],
    ["sl", "Išči po naročilu, računu, znesku ali dejanju"],
    ["sl", "Kopirajte ga v Shopify, nato ga prilepite sem"],
    ["sl", "Njegov ključ še ni bil pripravljen; naslednjič poskusi znova"],
    ["sl", "Kadar koli ga lahko odklopite v razdelku Poveži aplikacije"],
    ["sl", "Pošlji: pošlje sporočilo, ki ga je napisal, šele ko to sporočilo odobrite."],
    ["sl", "Poglej aplikacijo na svoji napravi, medtem ko jo upravlja"],
    ["sl", "Dodaj logotip"],
    ["sl", "Ne pošlji"],
  ])("leaves %s's formal line %j alone", (lang, line) => {
    expect(informalForm(lang, line)).toBeNull();
  });
});
