import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ownerLanguageIn, ownerLanguageLine } from "../src/cloud/languages.js";
import { baseLanguage, coverage, FULL_LANGUAGES, LANGUAGE_NAMES, LANGUAGES, languageFrom, PARTIAL_LANGUAGES, plural, WHOLE_PARTIAL_LANGUAGES, PRIORITY_PREFIXES, withLanguage, withPersonTime, withZone, wordsIn, writtenIn } from "../src/cloud/words/index.js";
import { ownerWords } from "../src/cloud/improve.js";
import { legalLinks } from "../src/cloud/sheet.js";
import { jobById, systemPrompt } from "../src/jobs.js";
import { doorView, offered } from "../src/cloud/doors/doors.js";
import { APPS } from "../src/cloud/doors/apps.js";
import { eventsOf } from "../src/cloud/calendar.js";
import { triggerWords } from "../src/cloud/triggers.js";
import { trialView, withLine, type Taf } from "../src/cloud/handler.js";
import { coachConnect, TOOLS } from "../src/cloud/coach.js";
import { END_SAID, endSaid } from "../src/cloud/drive.js";
import { en } from "../src/cloud/words/en.js";
import { requestOf, summaryOf, timeIn } from "../src/cloud/work.js";
import type { Run } from "../src/cloud/agents.js";
import { ITEM_LINES } from "../src/cloud/items-mcp.js";

const NOW = new Date("2026-11-09T12:00:00Z");
const run = (o: Partial<Run>): Run => ({ id: "r1", agent: "a", session: "s", trigger: "owner", status: "COMPLETED", cost_micro_usd: 0, turns: 1, created: "2026-11-09T10:00:00Z", updated: "2026-11-09T11:00:00Z", ...o });

/** The words whose arguments aren't strings or counts, with what they're given. */
const ARGS: Record<string, unknown[][]> = {
  saved_sign_in_used_by: [[["Month end"]], [["Month end", "Payroll"]]],
  door_cant_do_setup_text: [["Refunds", ["a folder"]], ["Refunds", ["a folder", "a spreadsheet"]]],
  approval_status: [["needs_reconnect"], ["connected"], ["pending"]],
  card_wider: [["Google Sheets", "managed"], ["Google Sheets", "own"], ["Zendesk", "key"], ["Google Sheets", undefined], [undefined, "managed"], [undefined, "own"], [undefined, "key"], [undefined, undefined]],
  allow_window: [["calendar_day"], ["rolling_1h"], ["rolling_24h"], ["rolling_7d"]], // a lifetime total has no window words
  door_name: [["email", "Email"], ["slack", "Slack"]],
  delivered: [["Invoices", { hm: "09:00" }], ["Invoices", { hm: "09:00", day: "Fri" }]],
  handed: [["Rae", { hm: "09:00" }]],
  delivery_retrying: [["Invoices", { hm: "09:00", day: "Fri" }], ["Invoices", undefined]],
  dial_days_at: [[[1], "09:00"], [[1, 5], "09:00"]],
  dial_day_short: [[1], [5]],
  dial_times_a_day: [[["09:00", "17:00"]]],
  dial_weekly_at: [[["mon", "fri"], "09:00"]],
  dial_every_on: [["Every 15 minutes", { from: "09:00", to: "17:00" }, ["mon"]], ["Every 4 hours", undefined, []]],
  dial_once_on: [["5 November", "09:00"]],
  dial_turn_stop: [["Replies to whoever wrote"]],
  dial_turn_on: [["Replies to whoever wrote"]],
  dial_checks_again: [["Fri 09:00", "the invoice"], ["09:00", ""]],
  dial_place_handed: [["Invoices", ""], ["Invoices", ": A, B"]],
  dial_place_goes: [["Sheets", ""]],
  delivered_line: [
    [[{ name: "Sheets", handed: false }, { name: "Invoices", handed: true }], [{ name: "Slack", retrying: true }]],
    [[], [{ name: "Slack", retrying: false }, { name: "Email", retrying: false }]],
  ],
  counted_line: [[{ sent: 5, held: 1, refused: 2, failed: 1, unknown: 1 }], [{ sent: 0, held: 0, refused: 2, failed: 0, unknown: 0 }]],
  removal_goes: [[["GitHub"]], [["GitHub", "Gmail"]]],
  // One taf, several, some counted only, and only counted: each language's singular, plural and "N other tafs" forms.
  connected_again_as: [["Gmail", "ana@example.com", ["Rae"], 0], ["Gmail", "ana@example.com", ["Rae", "Max"], 0],
    ["Gmail", "ana@example.com", ["Rae"], 2], ["Gmail", "ana@example.com", [], 1], ["Gmail", "ana@example.com", ["Rae"], 5]],
  brief_by: [[{ hm: "12:00" }], [{ hm: "12:00", day: "Fri" }]],
  removal_stays: [["Stripe", ["Chargebacks"]], ["Stripe", ["Chargebacks", "Refunds"]]],
  "brand.sign_prompt": [["Acme support", ["acme.example", "play.google.com"]], ["Acme support", []]],
  "brand.refused.logo_bytes": [["300 kB"]],
  version_built_on_missing: [[4, [5]], [4, [5, 6, 7]]],
};

/** Each word filled in: a string, or a function's answer for sample values. */
function sample(v: unknown, key = "", path = key): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap((x) => sample(x, key, path));
  // A group of lines (a Card's window words): each of its lines, in order.
  // A nested line takes its own sample arguments when it has them ("brand.sign_prompt"), else its group's.
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => sample(x, ARGS[`${path}.${k}`] ? `${path}.${k}` : key, `${path}.${k}`));
  if (typeof v !== "function") return [];
  const f = v as (...a: unknown[]) => unknown;
  // A function may return a list of lines (trial_cardless): each of them is a line.
  const lines = (outs: unknown[]) => outs.flatMap((x) => sample(x, key, path));
  if (ARGS[key]) return lines(ARGS[key].map((a) => f(...a)));
  // Every catalog function takes strings, numbers and a plural form: try both kinds for each.
  return lines([f("X", "Y"), f(1, 3), f(2, "few"), f(5, "many"), f(1, "one")]);
}

describe("tafs cloud's words in the languages added since, partial until written (docs/languages.md)", () => {
  const priority = (k: string) => PRIORITY_PREFIXES.some((p) => k.startsWith(p));

  it("prints each language's coverage, and keeps every full language at 100%", () => {
    const rows = LANGUAGES.map((l) => `${l.padEnd(8)} ${(coverage(l) * 100).toFixed(1).padStart(5)}%`);
    console.log(`tafs cloud's words, written per language (target 100%):\n${rows.join("\n")}`);
    for (const l of FULL_LANGUAGES) expect(coverage(l), l).toBe(1);
    for (const l of PARTIAL_LANGUAGES) expect(coverage(l), l).toBeGreaterThanOrEqual(0);
  });

  it("writes only English's keys, each as English's kind of line, non-empty", () => {
    for (const lang of PARTIAL_LANGUAGES) {
      for (const [key, v] of Object.entries(writtenIn(lang))) {
        expect(key in en, `${lang}.${key} isn't one of English's`).toBe(true);
        expect(typeof v, `${lang}.${key}`).toBe(typeof (en as Record<string, unknown>)[key]);
        for (const line of sample(v, key)) expect(line.trim().length, `${lang}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("writes the most-seen lines first: a language with any other line has every one of them", () => {
    const first = Object.keys(en).filter(priority);
    expect(first.length).toBeGreaterThan(100);
    for (const lang of PARTIAL_LANGUAGES) {
      const own = Object.keys(writtenIn(lang));
      if (!own.some((k) => !priority(k))) continue;
      expect(first.filter((k) => !own.includes(k)), `${lang}: Home's, push titles, Activity's and the approval card's come first`).toEqual([]);
    }
  });

  // The apps ship app/strings/languages.json's languages; a person reading one tafs cloud doesn't speak got every line
  // of tafs cloud's in English (29 Nov, the owner's Arabic screenshots). Every one is tafs cloud's, picked from the
  // header the apps send for it: the language, its base, then English.
  it("speaks every language the apps ship, each picked from the header the apps send for it", () => {
    const apps = JSON.parse(readFileSync(new URL("../../app/strings/languages.json", import.meta.url), "utf8")) as { shipped: string[] };
    expect(apps.shipped.length).toBeGreaterThan(40);
    for (const lang of apps.shipped) {
      expect(LANGUAGES as readonly string[], `${lang}: the apps ship it, tafs cloud doesn't speak it`).toContain(lang);
      const base = lang.split("-")[0];
      expect(languageFrom(lang === base ? `${lang}, en;q=0.9` : `${lang}, ${base};q=0.9, en;q=0.8`), lang).toBe(lang);
    }
    // By its script, as the apps send it; Serbian in Cyrillic isn't the Latin the apps ship.
    for (const tag of ["sr-Latn", "sr-Latn-RS", "sr_latn"]) expect(languageFrom(tag), tag).toBe("sr-Latn");
    for (const tag of ["sr", "sr-Cyrl", "sr-RS"]) expect(languageFrom(tag), tag).toBe("en");
    for (const [tag, lang] of [["ar-SA", "ar"], ["he-IL", "he"], ["iw", "he"], ["ur-PK", "ur"], ["ca-ES", "ca"], ["hi-IN", "hi"]] as const) {
      expect(languageFrom(tag), tag).toBe(lang);
    }
  });

  // docs/languages.md tells a reader which languages still read English for the lines not written yet: the partial
  // languages, less those written in full. A language written in full, or a new partial one, changes that sentence too.
  it("names in docs/languages.md every language still being written, and no other", () => {
    const md = readFileSync(new URL("../../docs/languages.md", import.meta.url), "utf8").replace(/\s+/g, " ");
    const said = md.match(/tafs cloud's own lines are still being written in (\w+) of them \(([^)]*)\)/);
    expect(said, "docs/languages.md: the sentence on the languages still being written").not.toBeNull();
    const writing = PARTIAL_LANGUAGES.filter((l) => !(WHOLE_PARTIAL_LANGUAGES as readonly string[]).includes(l));
    // tafs cloud's own English names, without the script ("Serbian (Latin script)" is Serbian there).
    const names = writing.map((l) => LANGUAGE_NAMES[l].replace(/ \(.*\)$/, ""));
    expect(said![2].split(/, | and /).sort()).toEqual([...names].sort());
    const count = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
      "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
    expect(said![1], "the count the sentence spells").toBe(count[writing.length] ?? String(writing.length));
  });

  // Dutch writes "het taf" (docs/languages.md, the Dutch row), as the apps' Dutch lines do (app/strings/test_strings.py).
  it("writes a taf as neuter in Dutch: het, elk, dit, dat and welk taf", () => {
    // "dat" after it, never "die". The AI consent's words are versioned (AI_CONSENT_VERSION): a "taf die" there changes with
    // its next version, and its article is checked as any line's is.
    const article = /\b(de|elke|deze|die|welke|andere|nieuwe)\s+taf\b/i;
    const relative = /\btaf\s+die\b/i;
    for (const [key, v] of Object.entries(writtenIn("nl") as Record<string, unknown>)) {
      for (const line of sample(v, key)) {
        expect(line, `nl.${key}`).not.toMatch(article);
        if (!key.startsWith("ai_consent_")) expect(line, `nl.${key}: "dat" after a taf`).not.toMatch(relative);
      }
    }
  });

  it("reads English where a line isn't written, and the line where it is", () => {
    for (const lang of PARTIAL_LANGUAGES) {
      const own = writtenIn(lang) as Record<string, unknown>;
      const words = wordsIn(lang) as Record<string, unknown>;
      for (const key of Object.keys(en)) expect(words[key], `${lang}.${key}`).toBe(key in own ? own[key] : (en as Record<string, unknown>)[key]);
    }
  });
});

describe("tafs cloud's words in eight languages (docs/languages.md)", () => {
  it("has every key English has in every language, each a non-empty line, and no other key", () => {
    for (const lang of LANGUAGES) {
      const words = wordsIn(lang) as Record<string, unknown>;
      expect(Object.keys(words).sort(), lang).toEqual(Object.keys(en).sort());
      for (const [key, v] of Object.entries(words)) {
        expect(typeof v, `${lang}.${key}`).toBe(typeof (en as Record<string, unknown>)[key]);
        for (const line of sample(v, key)) expect(line.trim().length, `${lang}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  // Lines that read as English does on purpose, and why: anything else the same as English was left untranslated.
  const SAME_AS_ENGLISH: Record<string, string[]> = {
    // "Company" is a plan name, kept in every language (docs/languages.md); the seats around it are translated.
    // "25 min" and "5 h" are written alike in most of the eight (Dutch writes "5 u", Polish "5 godz.").
    all: ["cr_company", "waiting_minutes", "waiting_hours", "doing_titled", "sheet_sha", "your_turn_ask", "door_mail_reasons_join", "held_send_ok"], // held_send_ok: "OK" is the word in many languages; door_mail_reasons_join: "; " joins the reasons in most languages; your_turn_ask: the taf's own words in the language's quotes, “…” in many; doing_titled: the tool's own title and "…"; sheet_sha: "SHA-256" is its name everywhere
    de: ["push_credits_title", "dial_app", "sheet_details"], // "Credits" is the German term in the glossary; "App" and "Details" are German too
    fr: ["cr_actions", "dial_app", "setup_notes", "setup_actions"], // "action", "actions", "note", "notes" and "App" are French words too
    es: ["dial_app"], // "App" is used as is
    it: ["cr_pct", "dial_place_email", "dial_app"], pt: ["cr_pct", "dial_place_email", "dial_app"], pl: ["cr_pct"], // "80%" is written alike; "Email" and "App" are used as is
    ko: ["cr_pct"], // "80%" is written alike
    hu: ["cr_pct"], ro: ["cr_pct"], bg: ["cr_pct"], id: ["cr_pct"], vi: ["cr_pct"], th: ["cr_pct"], "zh-Hant": ["cr_pct"], // "80%" is written alike
    ja: ["cr_pct"], he: ["cr_pct"], ur: ["cr_pct"], // "80%" is written alike in Hebrew and Urdu too
    nl: ["cr_pct", "cr_credits", "cr_runs", "act_section_runs", "push_credits_title", "dial_open", "dial_app", "sheet_details", "brief_later"], // "credit", "run" are the Dutch terms in the glossary; "Open", "App", "Details" and "Later" are Dutch too
  };

  it("names each item tool in English as the connect step's fallback does, so the two never drift", () => {
    const w = en as Record<string, unknown>;
    for (const [tool, line] of Object.entries(ITEM_LINES)) expect(w[`ct_${tool}`], tool).toBe(line);
    const own = Object.keys(w).filter((k) => /^ct_tafs_\w+_items?$/.test(k)).map((k) => k.slice(3)).sort();
    expect(own).toEqual(Object.keys(ITEM_LINES).sort());
  });

  it("isn't English in another language: a line copied over untranslated would read the same", () => {
    // A partial language's lines not written yet read English on purpose; what it has written is checked as any other.
    for (const lang of LANGUAGES.filter((l) => l !== "en")) {
      const words = writtenIn(lang) as Record<string, unknown>;
      // A regional variant writes alike what its base does ("80%", "Email" and "App" in pt-BR as in pt).
      const allowed = new Set([...SAME_AS_ENGLISH.all!, ...(SAME_AS_ENGLISH[lang] ?? SAME_AS_ENGLISH[baseLanguage(lang)] ?? [])]);
      const same = Object.keys(en).filter((k) => k in words && !allowed.has(k) && JSON.stringify(sample(words[k], k)) === JSON.stringify(sample((en as Record<string, unknown>)[k], k)));
      expect(same, lang).toEqual([]);
    }
  });

  it("picks the app's language from Accept-Language: the highest q among the eight, by base language, else English", () => {
    // Korean is wired: a Korean phone reads tafs cloud's Korean, the AI consent lines included.
    expect(languageFrom("ko-KR,ko;q=0.9")).toBe("ko");
    expect(wordsIn("ko").ai_consent_title).not.toBe(en.ai_consent_title);
    expect(languageFrom("ja-JP,ja;q=0.9")).toBe("ja");
    expect(wordsIn("ja").ai_consent_title).not.toBe(en.ai_consent_title);
    expect(languageFrom(undefined)).toBe("en");
    expect(languageFrom("")).toBe("en");
    expect(languageFrom("de")).toBe("de");
    expect(languageFrom("de-AT,de;q=0.9,en;q=0.5")).toBe("de");
    // A regional variant tafs cloud has is kept as itself; any other region reads its base.
    expect(languageFrom("pt-BR")).toBe("pt-BR");
    expect(languageFrom("pt_br")).toBe("pt-BR");
    expect(languageFrom("pt-BR, pt;q=0.9, en;q=0.8")).toBe("pt-BR");
    expect(languageFrom("pt-PT")).toBe("pt");
    expect(languageFrom("pt")).toBe("pt");
    expect(languageFrom("es-MX")).toBe("es");
    expect(languageFrom("sw,fr;q=0.8,en;q=0.5")).toBe("fr");
    expect(languageFrom("en;q=0.5,nl;q=0.9")).toBe("nl");
    expect(languageFrom("pl;q=0,es;q=0.1")).toBe("es");
    expect(languageFrom("sw,zh")).toBe("en");
    // The languages added since: Turkish is one of them now; Traditional Chinese by its script or its region, never
    // Simplified; Indonesian by its old code too, as an Android 11 to 13 phone may send it.
    expect(languageFrom("tr-TR,tr;q=0.9")).toBe("tr");
    for (const tag of ["zh-Hant", "zh-Hant-TW", "zh-TW", "zh_HK", "zh-MO"]) expect(languageFrom(tag), tag).toBe("zh-Hant");
    for (const tag of ["zh", "zh-CN", "zh-Hans", "zh-Hans-TW", "zh-SG"]) expect(languageFrom(tag), tag).toBe("en");
    expect(languageFrom("in-ID")).toBe("id");
    expect(languageFrom("cs-CZ,en;q=0.5")).toBe("cs");
    expect(languageFrom("it;q=abc,de;q=2")).toBe("en");
    expect(languageFrom("PL-pl")).toBe("pl");
  });

  it("counts in each language's own plural forms", () => {
    expect([1, 2, 5, 22].map((n) => wordsIn("pl").work_needs_you_count(n, plural("pl", n)))).toEqual([
      "1 prośba czeka na Ciebie", "2 prośby czekają na Ciebie", "5 próśb czeka na Ciebie", "22 prośby czekają na Ciebie"]);
    expect(wordsIn("de").work_needs_you_count(1, plural("de", 1))).toBe("1 Anfrage braucht dich");
    expect(wordsIn("de").work_needs_you_count(3, plural("de", 3))).toBe("3 Anfragen brauchen dich");
  });

  it("names the days of a schedule that works every few minutes, never their codes", () => {
    for (const lang of FULL_LANGUAGES) {
      const said = triggerWords({ kind: "schedule", form: "every", every_minutes: 30, days: ["mon", "tue"] }, lang);
      expect(said, lang).not.toMatch(/\b(mon|tue)\b/);
      // The same days as every other schedule's line names.
      for (const day of [1, 2]) expect(said.toLowerCase(), lang).toContain(new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + day))).toLowerCase());
    }
    expect(triggerWords({ kind: "schedule", form: "every", every_minutes: 30, days: ["mon", "tue"] }, "en")).toBe("Every 30 minutes on Monday and Tuesday");
  });

  it("writes a taf's work lines in the person's language, with the weekday in it and the time as in all eight", () => {
    expect(requestOf(run({ status: "RUNNING" }), "UTC", NOW, [], undefined, [], "fr").line).toBe("En cours");
    expect(requestOf(run({ status: "COMPLETED" }), "UTC", NOW, [], undefined, [], "es").line).toBe("Hecho a las 11:00");
    expect(requestOf(run({ status: "ERROR", error: "x", code: "ai_unavailable" }), "UTC", NOW, [], undefined, [], "it")).toMatchObject({ code: "ai_unavailable", line: wordsIn("it").code_ai_unavailable });
    // The weekday as the language writes it (its exact form is the runtime's locale data's).
    const fri = (lang: string) => new Intl.DateTimeFormat(lang, { timeZone: "UTC", weekday: "short" }).format(new Date("2026-11-06T09:00:00Z"));
    // With a weekday, each language says "at" its own way: "am Fr. um 09:00", "le ven. à 09:00".
    const old = [run({ status: "COMPLETED", updated: "2026-11-06T09:00:00Z" })];
    expect(summaryOf(old, false, "UTC", NOW, "de").line).toBe(`Zuletzt erledigt am ${fri("de")} um 09:00`);
    expect(summaryOf(old, false, "UTC", NOW, "fr").line).toBe(`Dernière exécution terminée le ${fri("fr")} à 09:00`);
    expect(summaryOf(old, false, "UTC", NOW, "es").line).toBe(`Hecho por última vez el ${fri("es")} a las 09:00`);
    expect(summaryOf(old, false, "UTC", NOW, "en").line).toBe(`Last done at ${fri("en-GB")} 09:00`);
    // Today, the time alone: "um 11:00", "à 11:00".
    expect(requestOf(run({ status: "COMPLETED" }), "UTC", NOW, [], undefined, [], "de").line).toBe("Erledigt um 11:00");
    expect(requestOf(run({ status: "COMPLETED" }), "UTC", NOW, [], undefined, [], "fr").line).toBe("Terminé à 11:00");
    expect(timeIn("2026-11-06T09:00:00Z", "UTC", NOW, "pl")).toBe(`${fri("pl")} 09:00`);
    expect(fri("pl")).not.toBe(fri("en-GB"));
    // English as before, by default.
    expect(summaryOf([], { unscheduled: true }, "UTC", NOW).line).toBe("Works from its chat");
  });

  it("tells Coach a turn with none of the person's words keeps the language of their last message", () => {
    // A Setup Eval run, 18 Dec: an English owner's wait for an approval got "Estoy esperando a que abras Refunds …" first,
    // then "Perdón, en tu idioma:" and the English.
    expect(withLanguage("", "en")).toContain("Answer in the language of the person's message, or of their last one when this has none of their words (an approval answered, a wait). If that isn't clear (a short line, a number, a name), in the language of this conversation so far; only when it has none yet, in English.");
  });

  it("tells Coach the language before the owner's words, after tafs' own opening, and the thread still shows only theirs", () => {
    // Said every time: the message, then the conversation, then the app's, never a data source's.
    expect(withLanguage("hello", "en")).toContain("[tafs language] Answer in the language of the person's message");
    // What Coach writes on a card goes with its answer, and no line names the app's language as the person's (22 Dec).
    expect(withLanguage("I want a taf", "fr")).toContain("All you write for them is in that same language: questions, cards, a version's note, a taf's name and summary.");
    expect(withLanguage("I want a taf", "fr").match(/French/g)).toHaveLength(1);
    expect(ownerWords(withLanguage("hello", "en"))).toBe("hello");
    const plain = withLanguage("Hallo", "de");
    expect(plain).toContain("only when it has none yet, in German.");
    expect(plain.endsWith("\nThe owner says: Hallo")).toBe(true);
    expect(ownerWords(plain)).toBe("Hallo");
    const improve = withLanguage("[improve taf Rae]\nIts Card: refunds\nThe owner says: plus vite", "fr");
    expect(improve.split("\n")[0]).toBe("[improve taf Rae]");
    expect(improve.split("\n")[2]).toMatch(/^\[tafs language\] Answer in .* in French\./);
    expect(ownerWords(improve)).toBe("plus vite");
    // A knock's quote stays as it was, the owner's words read as before: the line goes after it.
    const knock = withLanguage("[door knock k-1] The owner says: sí, ayúdale\n\nThe message:\nThe owner says: refund me", "es");
    expect(knock.startsWith("[door knock k-1] The owner says: sí, ayúdale\n\nThe message:\nThe owner says: refund me\n\n[tafs language]")).toBe(true);
    expect(ownerWords(knock)).toBe("sí, ayúdale");
  });

  // Coach once drafted "0 8 * * 1" for "Mondays at 9" in Paris: its only clock was kiff/agents' line in UTC. And "every
  // evening at 8" from Paris ran at 9 on an account left on UTC, with nobody told: so UTC is said too.
  it("tells Coach the person's time zone and their time, UTC too, so an hour is kept as they said it, with its place", () => {
    const at = new Date("2026-11-11T21:29:00Z");
    const line = (zone: string, now: string) => `[tafs time zone] The person's time zone is ${zone}: it's ${now} there now. Every time you write or say (a cron, an at, a time in a message) is in it, as they say it: never convert it. When you say when a taf runs, name the place with the hour, as people there do.`;
    for (const none of [undefined, "UTC", "Not/AZone"]) expect(withZone("hello", none, at)).toBe(`${line("UTC", "Wednesday, 11 November 2026 at 21:29")}\nThe owner says: hello`);
    const paris = withZone("Mondays at 9 please", "Europe/Paris", at);
    expect(paris).toBe(`${line("Europe/Paris", "Wednesday, 11 November 2026 at 22:29")}\nThe owner says: Mondays at 9 please`);
    expect(ownerWords(paris)).toBe("Mondays at 9 please");
    // With the language line too, both come before the owner's words, after tafs' own opening.
    const both = withZone(withLanguage("[tafs connections]\nnone\nThe owner says: lundi à 9 h", "fr"), "Europe/Paris", at);
    expect(both.split("\n").map((l) => l.slice(0, 18))).toEqual(["[tafs connections]", "none", "[tafs language] An", "[tafs time zone] T", "The owner says: lu"]);
    expect(ownerWords(both)).toBe("lundi à 9 h");
  });

  // A taf once said the date in UTC, kiff/agents' only clock. A taf's message says the person's.
  it("tells a taf the person's zone and their date and time, on either side of midnight UTC, and the owner's words stay theirs", () => {
    const at = new Date("2026-12-06T23:30:00Z");
    for (const zone of [undefined, "UTC", "Not/AZone"]) expect(withPersonTime("hello", zone, at)).toBe("hello");
    const ahead = withPersonTime("What's the date?", "Pacific/Kiritimati", at);
    expect(ahead).toBe(`[tafs time zone] The person's time zone is Pacific/Kiritimati: it's Monday, 7 December 2026 at 13:30 there now. Say every date and time to them in it, never in UTC: the "Today is" line is UTC's.\nThe owner says: What's the date?`);
    expect(ownerWords(ahead)).toBe("What's the date?");
    expect(withPersonTime("x", "America/Adak", at)).toContain("it's Sunday, 6 December 2026 at 13:30 there now.");
    // With the language line, both before the person's words.
    const both = withPersonTime(withLanguage("[tafs connections]\nnone\nThe owner says: quelle date ?", "fr"), "Europe/Paris", at);
    expect(both.split("\n").map((l) => l.slice(0, 18))).toEqual(["[tafs connections]", "none", "[tafs language] An", "[tafs time zone] T", "The owner says: qu"]);
    expect(ownerWords(both)).toBe("quelle date ?");
  });

  // 28 Dec: it promised that Coach would ask for the app again, and Coach had tried and couldn't.
  it("says of a connection from an earlier chat what's so, in every language, and nothing of what Coach does next", () => {
    for (const lang of LANGUAGES) {
      const line = wordsIn(lang).approval_earlier_connection("Outlook");
      expect(line, lang).toContain("Outlook");
      expect(line, lang).not.toMatch(/Coach/i);
    }
  });

  it("says a taf's owner's language in its instructions, English too, and reads each back", () => {
    const job = jobById("refunds");
    expect(systemPrompt(job)).not.toContain("Your owner reads");
    for (const lang of LANGUAGES) expect(ownerLanguageIn(systemPrompt({ ...job, ownerLang: lang })), lang).toBe(lang);
    const pl = systemPrompt({ ...job, ownerLang: "pl" });
    expect(pl).toContain(`\n\n${ownerLanguageLine("pl")}\n\n`);
    expect(ownerLanguageIn(pl)).toBe("pl");
    expect(ownerLanguageIn(systemPrompt({ ...job, ownerLang: "pt" }))).toBe("pt");
    expect(ownerLanguageIn(systemPrompt(job))).toBeUndefined();
    expect(ownerLanguageLine("en")).toMatch(/^Your owner reads English \(en\): write what's for them in it/);
  });

  it("writes a door's page, the calendar, a trial and a card's steps in the language", () => {
    const door = { id: "telegram", kind: "telegram" as const, app: "telegram", open: true, address: "@refunds_bot", route: "r", keys: [], created: "" };
    const app = APPS.find((a) => a.id === "telegram")!;
    const nl = doorView(door, app, { keys: 0, others: 0 }, "nl");
    expect(nl.how).toBe("Telegram weet wie er schreef, via de Telegram-gebruiker");
    expect(nl.words).toMatchObject({ state: "Open: berichten van jou en gekoppelde afzenders aan @refunds_bot starten werk.", tap: "Tik om de Telegram-deur te sluiten.",
      pair_hint: "Hun Telegram-gebruikers-ID, een getal", pair_from_knock: "Vraag ze de bot te schrijven. Hun bericht klopt hier aan, en Koppelen maakt ze een sleutel." });
    expect(doorView({ ...door, open: false }, app, undefined, "pl").words.state).toBe("Zamknięte: wiadomości do @refunds_bot niczego nie uruchamiają.");
    expect(offered({ planqueHandoffSecret: "s" } as never, "fr").find((a) => a.id === "telegram")!.bot!.words.pick).toBe("Quel bot Telegram est-ce ? Quiconque lui écrit fera une demande d'accès.");
    // English as before, from apps.ts itself.
    expect(doorView(door, app).words.tap).toBe("Tap to close the telegram door.");
    expect(doorView(door, app).how).toBe(app.how);
    // The calendar's words: a schedule in the dial's words, a follow-up, a run's next try.
    const now = new Date("2026-11-09T08:00:00Z");
    const evs = eventsOf({ id: "t", name: "Rae", color: 0 },
      [{ id: "s", agent: "t", cron: "0 9 * * *", time_zone: "UTC", input: "", enabled: true }, { id: "fu-1", agent: "t", cron: "0 12 10 11 *", time_zone: "UTC", input: "", enabled: true, follow_up: true, kind: "once", at: "2026-11-10T12:00:00Z" }],
      [{ ...run({ id: "r2", status: "RUNNING" }), state: "retrying", try: 1, of: 3, next_at: "2026-11-09T10:00:00Z" }], "2026-11-09", "2026-11-10", "UTC", now, "de");
    expect([...new Set(evs.map((e) => e.words))].sort()).toEqual(["Jeden Tag um 09:00", "Prüft erneut, wie selbst festgelegt", "Versuch 2 von 3"]);
    // A trial's badge and title.
    expect(trialView({ id: "tr", n: 4, draft: "d", started: "", used: "2026-11-09T08:00:00Z" } as never, { tries: {} } as unknown as Taf, undefined, "es")).toMatchObject({ label: "Prueba", title: "Probando la versión 4" });
    // A card's steps line.
    expect(withLine({ type: "steps", steps: [{ label: "Connect Stripe", status: "done" }, { label: "Draft its Card", status: "active" }] }, "fr")).toMatchObject({ line: "Étape 2 sur 2 · Draft its Card" });
    expect(withLine({ type: "steps", steps: [{ label: "A", status: "done" }] }, "it")).toMatchObject({ line: "Fatto · 1 di 1" });
  });

  it("lists Coach's tools in the language when the phone connects them, the signed body the same in every language", () => {
    const two = TOOLS.filter((t) => t.name === "tafs_state" || t.name === "taf_dial");
    const de = coachConnect(two, "https://tafs.test/v1/mcp", ["taf_dial"], "de");
    const en = coachConnect(two, "https://tafs.test/v1/mcp", ["taf_dial"]);
    expect(de.body).toEqual(en.body);
    expect(de.lines).toEqual(["Sehen, wie deine tafs eingerichtet sind, ihre Versionen und ihre Läufe", "Eine Änderung an einem taf entwerfen · ersetzt die frühere Verbindung"]);
    expect(en.lines).toEqual(["See how your tafs are set up, their versions and their runs", "Draft a change to a taf · replaces the earlier connection"]);
  });

  it("says why Coach stopped driving in the language, English as END_SAID", () => {
    expect(endSaid("owner_took_over", "nl")).toBe("Je nam het over, dus Coach laat je verdergaan");
    expect(endSaid("idle", "pt")).toBe("Nada foi feito durante 15 minutos, por isso o Coach parou");
    for (const why of Object.keys(END_SAID) as Array<keyof typeof END_SAID>) expect(endSaid(why)).toBe(END_SAID[why]);
  });

  /**
   * The glossary's Terms table (docs/languages.md), read as it is: the doc stays the one source. A term in English
   * with a capital is a label (a button, a state) and matches as written; a lowercase one is a noun and matches in
   * any case. Its words in each language match in any case.
   */
  /** The languages with a column in the Terms table: every one but a regional variant, which has its own glossary. */
  // Korean's terms are their own section ("Korean and Japanese"), not a column of this table.
  // The Terms table's columns: the eight languages the glossary was written in. The languages added since follow its terms in
  // their own glossary sections (docs/languages.md), which this table doesn't carry.
  const BASES = ["en", "de", "fr", "es", "it", "pt", "nl", "pl"] as const;

  function glossary(): Array<{ en: string; label: boolean; words: Record<string, string> }> {
    const md = readFileSync(new URL("../../docs/languages.md", import.meta.url), "utf8");
    const from = md.indexOf("\n## Terms");
    const table = md.slice(from, md.indexOf("\n## ", from + 1)).split("\n").filter((l) => l.startsWith("|"));
    const head = table[0]!.split("|").slice(1, -1).map((c) => c.trim());
    expect(head).toEqual(["English", "German", "French", "Spanish", "Italian", "Portuguese", "Dutch", "Polish"]);
    return table.slice(2).map((row) => {
      const cells = row.split("|").slice(1, -1).map((c) => c.trim());
      const en = cells[0]!.replace(/\s*\(.*\)$/, "");
      return { en, label: /^[A-Z]/.test(en), words: Object.fromEntries(BASES.map((l, i) => [l, cells[i]!.toLowerCase()])) };
    });
  }

  /**
   * The other forms a term takes in a language's grammar, each written out: never a fuzzy match. By language, then
   * by the glossary's word; any one of them counts as the term.
   */
  const FORMS: Partial<Record<string, Record<string, string[]>>> = {
    de: {
      "coach fragen": ["coach bitten", "coach um eine neue bitten"], // "Ask Coach to …": asking Coach to do something
      "erneut versuchen": ["noch einmal"], // "Try again in a moment": "versuch es gleich noch einmal"
      klopfen: ["klopft"],
      "gekoppelte absender": ["gekoppelten absendern", "gekoppelten absender"], // "von dir und gekoppelten Absendern", "an deine gekoppelten Absender"
    },
    fr: { crédits: ["crédit"], approuver: ["approuvez"], réessayer: ["réessayez"] },
    es: {
      créditos: ["crédito"], hecho: ["hechas", "hecha"], aprobar: ["aprueba"], "falló": ["fallos"], llamada: ["llamará"],
      "preguntar a coach": ["pedir a coach"], reintentar: ["vuelve a intentar", "inténtalo de nuevo"],
    },
    it: { crediti: ["credito"], fatto: ["fatte", "fatta"], trattenuta: ["trattenute"], "non riuscito": ["non riuscite", "non riuscita"], bussata: ["busserà"], "metti in pausa": ["mettere in pausa"], riprendi: ["riprendere"] },
    pt: {
      créditos: ["crédito"], concluído: ["concluídas"], aprovar: ["aprove"], falhou: ["falhas"],
      "perguntar ao coach": ["pedir ao coach"], "tentar novamente": ["tente novamente", "tente de novo", "tente mais tarde"],
    },
    nl: { goedkeuren: ["keur goed"], "opnieuw proberen": ["probeer het opnieuw", "probeer het zo opnieuw", "probeer het later opnieuw", "probeer het over een paar minuten opnieuw"] },
    pl: {
      kredyty: ["kredyt"], aktywność: ["aktywności"], wersja: ["wersji", "wersję"], "limit wydatków": ["limitu wydatków"], prośba: ["prośbę", "prośby", "próśb"],
      pukanie: ["zapuka"], "zapytaj coacha": ["poproś coacha"], "spróbuj ponownie": ["spróbuj później"],
      "powiązani nadawcy": ["powiązanych nadawców"],
      uruchomienie: ["uruchomienia", "uruchomieniu"], // "nie rozpoczęto uruchomienia", "przy następnym uruchomieniu"
      "próba": ["próbę"], // "uruchom wersję jako próbę"
      "połączenie": ["połączenia"], // "tekst KIFF dla tego połączenia", "stan połączenia"
      oczekujące: ["oczekująca"], // a held reply (odpowiedź) is feminine: "Pozostaje oczekująca"
    },
  };

  /** Lines where the English word isn't the glossary's term (a verb where the term is a noun), by catalog key. */
  const NOT_THE_TERM: Record<string, string[]> = {
    // README.txt names kiff.dev's web dashboard by its own labels, in English as the page shows them ("Settings → Data &
    // deletion → Export my data"): the account's record at KIFF is exported there, not in the app.
    Settings: ["export_readme"],
    // A held draft's "Not sent yet" is a state still to come ("Pas encore envoyé", "Non ancora inviato"), not the glossary's
    // "Not sent", a send that was refused: the glossary's word there would read as a failure.
    "Not sent": ["case_draft_short", "case_nudge_ready"],
    // "Ask Coach for a new one" (or "for the same change yourself") asks Coach to make something; the glossary's "Ask Coach" is the button that opens the chat.
    "Ask Coach": ["approval_said_no", "version_own_words"],
    // "Practice run" (practice_label) is one name, and each language has its own for it ("Probelauf", "Essai à blanc").
    run: ["practice_label", "dial_run_tap", "card_step_allows", "dial_tap_latest", "failing_follow_up", "waited_follow_up", "cts_g_run", "cts_version_try_does", "est_never_past_solo", "version_blocked_one_waiting", "version_blocked_many_waiting", "sheet_halt_waits", "sheet_halt_resume_held"], // "to run" (and "run out"): the verb, not a run
  };

  it("uses the glossary's word for each glossary term, in every line of every language", () => {
    const terms = glossary().sort((a, b) => b.en.length - a.en.length);
    const misses: string[] = [];
    const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const key of Object.keys(en)) {
      // The longest terms first: "Run now" is one term, and its "run" isn't another.
      let english = sample((en as Record<string, unknown>)[key], key).join(" \u0000 ");
      for (const term of terms) {
        const pattern = new RegExp(`\\b${escape(term.en)}\\b`, term.label ? "g" : "gi");
        if (!pattern.test(english)) continue;
        english = english.replace(pattern, " ");
        if (NOT_THE_TERM[term.en]?.includes(key)) continue;
        for (const lang of BASES.filter((l) => l !== "en")) {
          const line = sample((wordsIn(lang) as Record<string, unknown>)[key], key).join(" ").toLowerCase();
          const want = term.words[lang]!;
          const forms = [want, ...(FORMS[lang]?.[want] ?? [])];
          if (!forms.some((f) => line.includes(f))) misses.push(`${lang}.${key}: "${term.en}" is "${want}" in the glossary`);
        }
      }
    }
    expect(misses).toEqual([]);
  });

  // KIFF keeps a copy of the glossary (its internal/words/glossary.md) and checks it against this digest of the
  // Terms table's rows: a change to the table changes docs/glossary.sha256 here, and KIFF's check fails until its
  // copy follows. Update the file with the table: the digest of its "|" rows, each ending in a newline.
  it("has docs/glossary.sha256 for the Terms table as it is", () => {
    const md = readFileSync(new URL("../../docs/languages.md", import.meta.url), "utf8");
    const from = md.indexOf("\n## Terms");
    const rows = md.slice(from + 1, md.indexOf("\n## ", from + 1)).split("\n").filter((l) => l.startsWith("|"));
    const digest = createHash("sha256").update(rows.map((r) => `${r}\n`).join("")).digest("hex");
    expect(readFileSync(new URL("../../docs/glossary.sha256", import.meta.url), "utf8").split(/\s+/)[0]).toBe(digest);
  });
});

describe("Brazilian Portuguese, pt-BR over pt (docs/languages.md, Regional variants)", () => {
  const pt = wordsIn("pt") as Record<string, unknown>;
  const br = wordsIn("pt-BR") as Record<string, unknown>;

  it("reads Brazil's lines where they differ, and pt's everywhere else", () => {
    expect(wordsIn("pt-BR").home_needs_you(4, plural("pt-BR", 4))).toBe("4 precisam de você.");
    expect(wordsIn("pt").home_needs_you(4, plural("pt", 4))).toBe("4 precisam de si.");
    expect(wordsIn("pt-BR").brief_title).toBe("Seu resumo");
    expect(wordsIn("pt-BR").work_from_chat).toBe(wordsIn("pt").work_from_chat);
    expect(wordsIn("pt-BR").apps_connected).toBe("Conectado");
    // Every key pt has, pt-BR has: it never falls behind.
    expect(Object.keys(br).sort()).toEqual(Object.keys(pt).sort());
  });

  it("keeps pt's words for every line that states a legal rule, until the language reviewer writes them", () => {
    const legal = Object.keys(pt).filter((k) => /consent|legal|terms|privacy|(^|_)age(_|$)|agree/.test(k));
    expect(legal.length).toBeGreaterThan(0);
    for (const k of legal) expect(JSON.stringify(sample(br[k], k)), k).toBe(JSON.stringify(sample(pt[k], k)));
  });

  it("counts as Brazil does: 0 is singular in pt-BR, plural in pt", () => {
    expect(plural("pt-BR", 0)).toBe("one");
    expect(plural("pt", 0)).toBe("other");
    expect(plural("pt-BR", 2)).toBe("other");
  });

  it("says pt-BR to Coach and the tafs, and reads it back from a taf's instructions", () => {
    const line = ownerLanguageLine("pt-BR")!;
    expect(line).toContain("Brazilian Portuguese (pt-BR)");
    expect(ownerLanguageIn(line)).toBe("pt-BR");
    expect(ownerLanguageIn(ownerLanguageLine("pt")!)).toBe("pt");
  });

  it("opens pt's legal pages: kiff.dev serves them per language, not per region", () => {
    expect(legalLinks("pt-BR")).toEqual({ terms: "https://kiff.dev/pt/terms", privacy: "https://kiff.dev/pt/privacy" });
    expect(legalLinks("pt")).toEqual(legalLinks("pt-BR"));
  });
});

// Arabic, Hebrew and Urdu were written in full (an owner's Arabic review found English lines) and are kept so while they
// stay partial for their recipes: a new line that leaves one of them reading English fails here (1 Dec: the door switches,
// the owner mails and Home's door line had reached none of the three).
describe("the partial languages written in full", () => {
  it("have every line", () => {
    for (const lang of WHOLE_PARTIAL_LANGUAGES) {
      const own = writtenIn(lang) as Record<string, unknown>;
      expect(Object.keys(en).filter((k) => own[k] === undefined), lang).toEqual([]);
      expect(coverage(lang), lang).toBe(1);
    }
  });
});

// A step refused because the person's Chrome isn't connected says so in their own language: every full language and
// every partial one written in full has its own line, never English's (a partial one still being written reads English
// for it until its first lines are in, docs/languages.md). pt-BR has its own, not pt's: in Brazil "ligado" reads as
// switched on, not connected.
describe("the not-connected Chrome line", () => {
  it("is each language's own, and Brazil's says connected", () => {
    for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES]) {
      if (lang === "en") continue;
      expect(wordsIn(lang).step_chrome_offline, lang).not.toBe(en.step_chrome_offline);
      expect(wordsIn(lang).step_chrome_offline, lang).toMatch(/Chrome[\s\S]*tafs/);
    }
    expect(wordsIn("pt-BR").step_chrome_offline).toMatch(/conectado/);
    expect(wordsIn("pt-BR").step_chrome_offline).not.toMatch(/ligado/);
  });
});

// Halt all's sheet and Resume say what waits runs on its own once resumed, with the held count, in each language's
// plural (resume says what waits, as ruled).
describe("Halt all's held count", () => {
  it("names the count in every language that has the line, with one form for one and another for many", () => {
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang) as Partial<typeof en>;
      if (!w.sheet_halt_resume_held || (lang !== "en" && w.sheet_halt_resume_held === en.sheet_halt_resume_held)) continue;
      const many = [2, 3, 5, 11, 22, 100].map((n) => [n, w.sheet_halt_resume_held!(n, plural(lang, n))] as const);
      for (const [n, line] of many) expect(line, `${lang} ${n}`).toMatch(n === 2 && lang === "ar" ? /رسالتان/ : new RegExp(`\\b${n}\\b`));
      const one = w.sheet_halt_resume_held(1, plural(lang, 1));
      // A language with no plural (ja, ko, zh, th, vi, id) says one as it says many.
      if (plural(lang, 1) !== plural(lang, 5)) expect(one, lang).not.toEqual(many[2]![1].replace("5", "1"));
      // Bengali and Nepali write a fixed number in their own digits, as their apps do.
      expect(w.sheet_halt_waits, lang).toMatch(/48|৪৮|४८/);
    }
  });
});

// Pause every start lets an app's event go (doors/inbound.ts answers it "paused"), where Halt all keeps it: the sheet says so.
describe("Pause every start's sheet", () => {
  it("says an app's event that arrives while paused isn't kept, in every language that has the sheet", () => {
    expect(en.sheet_pause_does("Ada")).toContain("An app's event that arrives meanwhile is let go, not kept for later.");
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang) as Partial<typeof en>;
      if (lang === "en" || !w.sheet_pause_does || w.sheet_pause_does === en.sheet_pause_does) continue;
      const line = w.sheet_pause_does("Ada");
      expect(line, lang).toContain("Ada");
      // Thai writes no full stop between sentences: its line is read by its length instead.
      if (lang === "th") expect(line.length, lang).toBeGreaterThan((wordsIn("th") as typeof en).sheet_pause_not_stop.length * 2);
      else expect(line.split(/[.。۔։।។]\s*/).filter(Boolean).length, lang).toBeGreaterThanOrEqual(4);
    }
  });
});
