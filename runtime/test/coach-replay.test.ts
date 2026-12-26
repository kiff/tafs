import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COACH_CARDS } from "../src/cloud/coach.js";
import { CONNECTS_TODAY } from "../src/cloud/recipes.js";
import { RECIPES } from "../src/recipes.js";
import { type Taf } from "../src/cloud/handler.js";
import { T, world } from "./coach-world.js";
import { type Lang, LANGUAGES, wordsIn, writtenIn } from "../src/cloud/words/index.js";

/**
 * Coach chats replayed with no model (the owner: stability from tests that cost nothing, the paid Eval kept for the
 * model itself). Each file in contracts/coach-replays is one chat: its turns (the person's words, Coach's own words),
 * each turn's tool calls as Coach made them, and what tafs cloud answered. Every call is sent again, in order, through the real /v1/mcp handler on a test store
 * seeded from the file's state, and must be answered exactly as recorded. kiff/agents replays the same files for its
 * own side of each turn. A new file is a new test, with no new code. UPDATE_REPLAYS=1 writes the answers again, so a
 * change that moves one shows in review.
 *
 * A call marked `"side": "agents"` is one of kiff/agents' own tools (`planque`, which asks planque for a connection, and
 * `show`, the card the owner answers): it never reaches tafs cloud, so it isn't sent here, and its recorded answer is the
 * one agents' replay serves. Every other call is tafs cloud's and is sent and checked as before.
 */

const DIR = new URL("../../contracts/coach-replays/", import.meta.url);
const UPDATE = process.env.UPDATE_REPLAYS === "1";

interface Call {
  tool: string; input: Record<string, unknown>; result?: unknown; is_error?: boolean; side?: "agents";
  /** The call names an id on purpose that no answer gave, to pin tafs cloud's refusal of it: it must be refused. */
  refusal?: true;
}

/** kiff/agents' own tools: Coach calls them, and they never reach tafs cloud's /v1/mcp. */
const AGENTS_TOOLS = new Set(["planque", "show"]);
interface Replay {
  about: string;
  source: "recorded" | "hand-written";
  /** The language the person writes in (an app language), when it isn't English: its own everyday words stay words. */
  lang?: string;
  state: {
    tafs: Array<{ id: string; name: string; job: string; kiff_agent: string }>;
    /** Runs when the chat starts, by the taf's id: started with `input`, then RUNNING, or ended as `status` with its error and code (each named run1, run2… in order). */
    runs?: Array<{ taf: string; input: string; status?: "ERROR"; error?: string; code?: string }>;
  };
  /** Each turn: the person's words it answers (`owner`), what Coach said before its calls (`text`), and the calls. */
  turns: Array<{ owner?: string; text?: string; calls: Call[] }>;
}

/** What a replay may never hold, shared with the agents service's replay check (contracts/coach-replay-refused.json). */
const SHAPES = JSON.parse(readFileSync(new URL("../../contracts/coach-replay-refused.json", import.meta.url), "utf8")) as {
  address: string; address_allowed: string; refused: Array<{ what: string; pattern: string }>; caught: string[]; kept: string[];
};
// "u" so \p{Nd} reads as any script's digit, as RE2 reads it: a number in Arabic, Urdu or Devanagari digits is still a number.
const REAL = SHAPES.refused.map((r) => new RegExp(r.pattern, "u"));

const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();

/** What an answer carries that changes from run to run: the operation id KIFF gave the call, and a new label's or mission's id. */
function steady(v: unknown): unknown {
  if (typeof v === "string") return v.replace(/\bop_[a-z_]+_\d+\b/g, "op_…").replace(/\b(lbl|msn)_[A-Za-z0-9_-]{6,}(?![A-Za-z0-9_-])/g, "$1_…");
  if (Array.isArray(v)) return v.map(steady);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, steady(x)]));
  return v;
}

describe("Coach chats replayed with no model (contracts/coach-replays)", () => {
  it("has at least one chat, and every file is one chat in the shared shape", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      expect(["recorded", "hand-written"], f).toContain(r.source);
      expect(Array.isArray(r.state?.tafs), f).toBe(true);
      expect(r.turns.length, f).toBeGreaterThan(0);
      for (const t of r.turns) {
        expect(typeof (t.owner ?? t.text), f).toBe("string");
        for (const c of t.calls) {
          expect(Object.keys(c).sort(), f).toEqual(expect.arrayContaining(["input", "tool"]));
          // An agents tool is marked as agents', with the answer it gave, so it's never sent to tafs cloud as if it were one
          // of its own; a tafs cloud tool is never marked.
          expect(c.side === "agents", `${f}: ${c.tool}`).toBe(AGENTS_TOOLS.has(c.tool));
          if (c.side === "agents") expect(c.result, `${f}: ${c.tool}`).toBeDefined();
        }
      }
    }
  });

  // tafs is public: a recording is scrubbed to fixture values before it lands. Anything that looks real fails here.
  it("holds no real address, phone number or secret", () => {
    for (const f of files) {
      const text = readFileSync(new URL(f, DIR), "utf8");
      for (const m of text.matchAll(new RegExp(SHAPES.address, "g"))) expect(m[1], `${f}: ${m[0]}`).toMatch(new RegExp(SHAPES.address_allowed));
      for (const re of REAL) expect(text, `${f}: ${re}`).not.toMatch(re);
    }
  });

  // The check above catches what it names: each of these, dropped into a replay, would fail it.
  it("knows a real-looking value when it sees one", () => {
    const caught = (s: string) => REAL.some((re) => re.test(s));
    for (const s of SHAPES.caught) expect(caught(s), s).toBe(true);
    // What a replay does hold: ids, times, amounts and counts.
    for (const s of SHAPES.kept) expect(caught(s), s).toBe(false);
    expect(new RegExp(SHAPES.address_allowed).test("example.com") && !new RegExp(SHAPES.address_allowed).test("gmail.com")).toBe(true);
  });

  // The list is public: a secret-shaped example a scanner could take for a live key raises an alert no one can
  // tell from a real one. Each such example is visibly fake: one repeated character, or the vendor's own EXAMPLE.
  it("keeps every secret-shaped example visibly fake", () => {
    const secret = /^(whsec_|[sr]k_(?:live|test)_|gh[pousr]_|github_pat_|AIza|sk-ant-|AKIA)(.*)$/;
    const fakes = SHAPES.caught.flatMap((s) => {
      const m = secret.exec(s);
      return m ? [{ s, body: m[2] }] : [];
    });
    expect(fakes.length).toBeGreaterThan(5);
    for (const { s, body } of fakes) expect(/^(.)\1*$/.test(body) || body.endsWith("EXAMPLE"), s).toBe(true);
  });

  // A version whose card holds its person's yes is installed by that yes. Coach's own call for it would wait beside the card
  // for a second one, so a golden chat shows the card; the call is for a version with no yes on a card, an earlier one.
  it("never calls version_install for a version whose yes is on its card", () => {
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      for (const c of r.turns.flatMap((t) => t.calls)) if (c.tool === "version_install") expect(JSON.stringify(c.result), f).not.toContain("its yes is on that card");
    }
  });

  // A version whose Cards are signed too has no yes on that card: it's taken from its Versions.
  it("shows a version's card only where an answer said that its yes is there", () => {
    let shown = 0;
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      let said = "";
      for (const c of r.turns.flatMap((t) => t.calls)) {
        const card = c.input as { type?: string; version?: number; taf_id?: string };
        if (c.tool === "show" && card.type === "knob") { shown++; expect(said, f).toContain(`version: ${card.version}, taf_id: "${card.taf_id}"}: its yes is on that card`); }
        said += JSON.stringify(c.result).replaceAll('\\"', '"');
      }
    }
    expect(shown).toBeGreaterThan(0);
  });

  // taf_results replaces every place a taf's results go at once, so a turn that also drafts a change (taf_dial), whose
  // own steps may deliver them, can drop a place the owner kept (the door's reply) while meaning only to add one. A
  // replay is golden, so it must never record the two together: each is its own turn, with the owner's word between.
  const draftsAndSetsResults = (r: Replay) => r.turns.findIndex((t) => t.calls.some((c) => c.tool === "taf_dial") && t.calls.some((c) => c.tool === "taf_results"));
  it("never drafts a change and sets where results go in one turn", () => {
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      expect(draftsAndSetsResults(r), `${f}: turn ${draftsAndSetsResults(r) + 1}`).toBe(-1);
    }
    // It sees the two together, and only together.
    const turn = (...tools: string[]) => ({ owner: "x", calls: tools.map((tool) => ({ tool, input: {} })) });
    const of = (...turns: Replay["turns"]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns } as unknown as Replay);
    expect(draftsAndSetsResults(of(turn("taf_get"), turn("taf_dial", "taf_results")))).toBe(1);
    expect(draftsAndSetsResults(of(turn("taf_dial"), turn("taf_results")))).toBe(-1);
  });

  // A turn with no calls ends Coach's turn, as kiff/agents' loop ends it: Coach then waits for the person, so the next
  // turn starts with their words. Words and calls in one reply are one turn.
  const speaksUnasked = (r: Replay) => r.turns.findIndex((t, i) => i > 0 && !t.owner && r.turns[i - 1].calls.length === 0);
  it("starts a turn after one with no calls with the person's words", () => {
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      expect(speaksUnasked(r), `${f}: turn ${speaksUnasked(r) + 1}`).toBe(-1);
    }
    const chat = (...turns: Replay["turns"]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns } as unknown as Replay);
    expect(speaksUnasked(chat({ owner: "x", text: "a", calls: [] }, { text: "b", calls: [] }))).toBe(1);
    expect(speaksUnasked(chat({ owner: "x", text: "a", calls: [] }, { owner: "y", calls: [] }))).toBe(-1);
    expect(speaksUnasked(chat({ owner: "x", calls: [{ tool: "tafs_state", input: {} }] }, { owner: "", text: "b", calls: [] }))).toBe(-1);
  });

  // Coach helps and never executes: a tool whose Card holds every call for the owner (a count of 0 that asks: a stop, a
  // pause, a label, an install, where results go) is the last call of its turn, so Coach waits for the owner's yes and
  // never acts on as if it were done. The tools come from COACH_CARDS, so a Card narrowed later is held to it too.
  const heldEveryCall = new Set(COACH_CARDS.filter((c) => c.limit === 0 && c.asks).flatMap((c) => c.actions));
  // kiff/agents' cards the run waits on wait the same way: the answer is the call's result. This is show's whole
  // Answerable list (kiff/agents tool/show/answer.go), the person's cards and the result card a service answers alike.
  const OWNER_CARDS = new Set(["confirm", "questions", "approval", "sign_in", "result", "drive", "ask_owner"]);
  const waits = (c: Call) => heldEveryCall.has(c.tool) || (c.tool === "show" && OWNER_CARDS.has(String(c.input.type)));
  const actsAfterAsking = (r: Replay) => r.turns.findIndex((t) => t.calls.some((c, i) => waits(c) && i < t.calls.length - 1));
  it("waits after a call the owner approves: it's the last of its turn", () => {
    expect([...heldEveryCall]).toEqual(expect.arrayContaining(["run_stop", "taf_pause", "taf_labels", "version_install", "taf_results"]));
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      expect(actsAfterAsking(r), `${f}: turn ${actsAfterAsking(r) + 1}`).toBe(-1);
    }
    const turn = (...tools: string[]) => ({ owner: "x", calls: tools.map((tool) => ({ tool, input: {} })) });
    const of = (...turns: Replay["turns"]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns } as unknown as Replay);
    expect(actsAfterAsking(of(turn("tafs_state", "taf_pause")))).toBe(-1);
    expect(actsAfterAsking(of(turn("tafs_state"), turn("taf_pause", "tafs_state")))).toBe(1);
    // An approval card shown by agents waits too; a card no one answers (steps) doesn't.
    const card = (type: string) => ({ tool: "show", side: "agents" as const, input: { type }, result: "x" });
    const plan = { tool: "planque", side: "agents" as const, input: {}, result: {} };
    const turnOf = (...calls: Call[]) => ({ owner: "x", calls });
    expect(actsAfterAsking(of(turnOf(plan, card("approval"))))).toBe(-1);
    expect(actsAfterAsking(of(turnOf(card("approval"), plan)))).toBe(0);
    expect(actsAfterAsking(of(turnOf(card("drive"), plan)))).toBe(0);
    expect(actsAfterAsking(of(turnOf(card("steps"), plan)))).toBe(-1);
  });

  // A connection works the first time only when Coach asks for each one the job needs, and only for an app that connects:
  // a replay that drafts from a recipe (taf_estimate {recipe}) asks planque, on agents' side, for an app in each of the
  // recipe's connections (one of its alternatives), each one an app that connects today (CONNECTS_TODAY). A replay that
  // connects nothing (an estimate alone) isn't held to it, and a job with no recipe may ask for any app planque offers.
  const appOf = (entry: string) => (entry.startsWith("connector:") ? entry.split(":").pop()! : entry.replace(/(-key)?@\d+$/, ""));
  const asked = (r: Replay) => r.turns.flatMap((t) => t.calls).filter((c) => c.tool === "planque" && c.input.action === "request" && typeof c.input.entry === "string").map((c) => appOf(String(c.input.entry)));
  const recipeOf = (r: Replay) => r.turns.flatMap((t) => t.calls).find((c) => c.tool === "taf_estimate" && typeof c.input.recipe === "string")?.input.recipe as string | undefined;
  const missing = (r: Replay) => {
    const recipe = recipeOf(r);
    const connections = RECIPES.find((x) => x.id === recipe)?.connections ?? [];
    const apps = new Set(asked(r));
    if (!apps.size) return [];
    return connections.filter((group) => !group.some((app) => apps.has(app))).map((group) => group.join(" | "));
  };
  it("asks for each connection its recipe needs, only for apps that connect today", () => {
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      if (f.startsWith("connect-")) expect(asked(r).length, `${f}: a connection case that asks for no connection`).toBeGreaterThan(0);
      expect(missing(r), f).toEqual([]);
      // Only a recipe's job is held to the apps that connect today (the gallery's, rule 13): a job with no recipe may ask
      // for any app planque offers (any connected app does the job), as a random Composio app's case does.
      if (recipeOf(r)) for (const app of asked(r)) if (app !== "browser") expect(CONNECTS_TODAY.has(app), `${f}: ${app}`).toBe(true);
    }
    // Each connection is held to: a recipe's group with none of its apps asked for is named.
    const ask = (entry: string) => ({ tool: "planque", side: "agents" as const, input: { action: "request", entry }, result: {} });
    const job = (...calls: Call[]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns: [{ owner: "x", calls: [{ tool: "taf_estimate", input: { recipe: "file-receipts" } }, ...calls] }] } as unknown as Replay);
    expect(missing(job(ask("connector:composio:gmail"), ask("connector:composio:googledrive"), ask("googlesheets@1")))).toEqual([]);
    expect(missing(job(ask("connector:composio:gmail"), ask("googlesheets@1")))).toEqual(["googledrive"]);
    expect(appOf("typeform-key@1")).toBe("typeform");
  });

  // The owner approves each connection on its own card: a planque request is followed, later in its turn, by an owner
  // card (an approval, or sign_in to sign in again) that names the grant the request was answered with. Two requests
  // under one card, a request with no card, or a card for another grant leave a request unapproved.
  const unapproved = (r: Replay) => r.turns.flatMap((t, n) => t.calls.flatMap((c, i) => {
    if (c.tool !== "planque" || c.input.action !== "request") return [];
    const grant = (c.result as { id?: unknown } | undefined)?.id;
    const card = t.calls.slice(i + 1).some((k) => k.tool === "show" && (k.input.type === "approval" || k.input.type === "sign_in") && k.input.grant === grant);
    return typeof grant === "string" && card ? [] : [`turn ${n + 1}: ${String(c.input.entry)}`];
  }));
  // taf_estimate's own say: Coach says its words as given, in its message right before the approval card. Where an
  // estimate answers words and an approval card follows, that card's turn carries them verbatim.
  it("says the estimate's words as given, right before the approval card, and no figure of its own", () => {
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      r.turns.forEach((t, i) => {
        for (const c of t.calls) {
          const words = c.tool === "taf_estimate" ? (c.result as { words?: unknown } | null)?.words : undefined;
          if (typeof words !== "string" || !words) continue;
          const card = r.turns.slice(i).find((u) => u.calls.some((x) => x.tool === "show"));
          if (!card) continue;
          expect(card.text ?? "", `${f}: the turn before the approval card`).toContain(words);
          // Never a figure of its own: past the estimate's words, the turn names no number.
          expect((card.text ?? "").replace(words, ""), `${f}: a figure besides the estimate's words`).not.toMatch(/\d/);
        }
      });
    }
  });

  // taf_offering's own say: a plan's credits as the answer gives them, never a price, a currency, a figure of Coach's
  // own or a place to buy. What Coach says after the read is the text of the turns that follow it, up to the
  // person's next words; every number there is one the answer holds (a failed read holds none).
  // A figure in any script's digits, whole: "50" isn't read inside the answer's "500".
  const FIGURE = /\p{Nd}+(?:[.,\u066B\u066C]\p{Nd}+)*/gu;
  const CODES = new Set(Intl.supportedValuesOf("currency"));
  // A currency in words, in any language tafs cloud answers in, in every form CLDR gives its name by plural count
  // (displayName-count-zero/one/two/few/many/other, through Intl.NumberFormat's currencyDisplay "name"; Node's ICU
  // carries CLDR's data, so nothing here is a list of ours):
  // - the whole name, at each count ("dólares estadounidenses", "Mexican pesos", "korun českých");
  // - its unit, the one phrase most of that unit's currencies share in that language at that count, whichever end of
  //   the name it sits at: a run of words ("dólares", "doları", "đô la") or, with no spaces, of letters ("ドル",
  //   "ดอลลาร์", "ໂດລ່າ"); English's unit is its name's last word;
  // - for a currency whose name holds none of its unit's shared words (the złoty, the koruna, the Swiss "Franken"
  //   among francs), the word at the end where that language's shared units sit.
  // A unit that tafs cloud's own words use in the chat's language stays a word there ("novo" in pt, "jen" in cs), and
  // a currency whose English unit is an everyday word ("real", "mark", "won") is matched by its whole name only.
  // Not reached, as CLDR has no such form: a case or suffix CLDR gives no count for (hu "dollárba", lv "dolārus",
  // az "dollardır", pl "złotymi"); another spelling (hi "रुपये" beside CLDR's "रुपए", lo "ໂດລາ" beside "ໂດລ່າ");
  // slang and minor units (vi "đô", "bucks", "cents"); zh-Hant's "元", one character inside many words, where CLDR's
  // name is "新台幣"; and pt "reais", the real's plural and an everyday word. A figure touching the word ("12달러")
  // is still caught as a figure. Each chat's own language keeps its everyday words (pt "lei", law, while ro's "lei"
  // is money). Strict, not loose: a word that's a currency in its own language too reads as money (fr "livre", de
  // "Franken" the region, pl "złoto"). A lowercase code ("eur") is outside this check: too many are words.
  const EVERYDAY = new Set(["real", "mark", "rand", "sol", "lek", "won", "lev", "kip", "som", "dram"]);
  const moneyWords = (() => {
    // Real currencies only: not gold, silver, drawing rights or test codes, except the franc and dollar zones' X codes.
    const codes = [...CODES].filter((c) => !c.startsWith("X") || ["XAF", "XOF", "XPF", "XCD"].includes(c));
    const english = new Intl.DisplayNames(["en"], { type: "currency", fallback: "none" });
    const units = new Map<string, string[]>();
    for (const c of codes) {
      const unit = english.of(c)?.toLowerCase().split(/\s+/).at(-1);
      if (unit && unit !== c.toLowerCase()) units.set(unit, [...(units.get(unit) ?? []), c]);
    }
    // Each language's own everyday words, as tafs cloud's words use them: pt's "lei" (law) is a word in pt, while ro's
    // "lei" stays the leu's plural everywhere else.
    const ours = new Map<string, Set<string>>();
    for (const lang of LANGUAGES) {
      const words = new Set<string>();
      // Every line, in arrays and groups too, and a line made by a function called with stand-ins.
      const walk = (v: unknown, depth: number): void => {
        if (depth > 4) return;
        if (typeof v === "function") { try { walk(v(...Array(v.length).fill("·")), depth + 1); } catch { /* a line that needs real input */ } }
        else if (typeof v === "string") for (const w of v.toLocaleLowerCase(lang).split(/[^\p{L}\p{M}]+/u)) { if (w) words.add(w); }
        else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x, depth + 1);
      };
      walk(writtenIn(lang), 0);
      ours.set(lang, words);
    }
    // A word ends where its script's words end: at any letter in a spaced script, at other katakana in Japanese
    // ("ドル" in "十二ドルです", not "プラ" in "プラン"), only before it in Korean, whose particles join the word
    // ("달러입니다"), and nowhere a script writes no spaces (zh-Hant, th, lo, km).
    const names = new Set<string>();
    const unitWords = new Set<string>();
    const inside = new Set<string>();
    const katakana = /^[\p{Script=Katakana}\u30FC]+$/u;
    const spaceless = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;
    const dense = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;
    for (const lang of LANGUAGES) {
      const rules = new Intl.PluralRules(lang);
      const counts = new Map<string, number>();
      for (const n of [...Array(31).keys(), 100, 101, 102, 111, 1000000, 1.5, 0.5]) if (!counts.has(rules.select(n))) counts.set(rules.select(n), n);
      const nameOf = new Map(codes.map((c) => {
        const format = new Intl.NumberFormat(lang, { style: "currency", currency: c, currencyDisplay: "name", minimumFractionDigits: 0, maximumFractionDigits: 1 });
        return [c, [...counts.values()].map((n) => (format.formatToParts(n).find((p) => p.type === "currency")?.value ?? "").toLocaleLowerCase(lang).replace(/\u00a0/g, " ").replace(/\u200b/g, ""))];
      }));
      const tokens = (name: string) => name.split(/[\s()-]+/u).filter(Boolean);
      for (const [c, forms] of nameOf) for (const name of forms) if (name.length >= 2 && name !== c.toLowerCase() && !EVERYDAY.has(name)) names.add(name);
      const shared = new Map<string, Set<string>>();
      for (const [unit, cs] of units) {
        if (EVERYDAY.has(unit)) continue;
        const words = new Set(lang === "en" ? [unit, `${unit}s`] : []);
        // The unit is the one phrase most of the unit's names share at that count, with no longer one around it: a
        // run of words ("dólares", "đô la" of "đô la mỹ"), or with no spaces a run of letters ("ドル", "ໂດລ່າ").
        if (lang !== "en" && cs.length > 1) for (let k = 0; k < counts.size; k++) {
          const forms = cs.map((c) => nameOf.get(c)![k]).filter(Boolean);
          const letters = forms.filter((n) => spaceless.test(n)).length * 2 > forms.length;
          const seen = new Map<string, number>();
          for (const name of forms) {
            const ws = letters ? [...name.replace(/\s+/g, "")] : tokens(name);
            const runs = new Set<string>();
            for (let i = 0; i < ws.length; i++) for (let j = i + 1; j <= Math.min(ws.length, i + (letters ? 12 : 3)); j++) runs.add(ws.slice(i, j).join(letters ? "" : " "));
            for (const r of runs) seen.set(r, (seen.get(r) ?? 0) + 1);
          }
          const most = [...seen].filter(([r, n]) => n >= 2 && 2 * n >= forms.length && [...r].length >= 2).map(([r]) => r);
          const within = (short: string, long: string) => short !== long && (letters ? long.includes(short) : ` ${long} `.includes(` ${short} `));
          const units_ = most.filter((r) => !most.some((l) => within(r, l)));
          if (units_.length === 1) words.add(units_[0]);
        }
        shared.set(unit, words);
      }
      // A currency whose name holds none of its unit's shared words (the złoty, the koruna, the Swiss "Franken" among
      // francs) has its unit where this language's shared units sit in their names, first or last, at each count:
      // "dolar amerykański" puts złotych first, "americký dolar" korun last, "US-Dollar" Franken last.
      for (let k = 0; k < counts.size; k++) {
        let first = 0;
        let last = 0;
        for (const [unit, cs] of units) for (const c of cs) {
          const name = tokens(nameOf.get(c)![k]).join(" ");
          if (lang === "en" || !name.includes(" ")) continue;
          for (const u of shared.get(unit) ?? []) {
            if (name.startsWith(`${u} `)) first++;
            if (name.endsWith(` ${u}`)) last++;
          }
        }
        const at = first > 3 * last ? 0 : last > 3 * first ? -1 : undefined;
        if (at !== undefined) for (const [unit, cs] of units) if (shared.has(unit)) for (const c of cs) {
          const ws = tokens(nameOf.get(c)![k]);
          const own = shared.get(unit)!;
          if (ws.length > 1 && ![...own].some((u) => ` ${ws.join(" ")} `.includes(` ${u} `))) own.add(ws.at(at)!);
        }
      }
      for (const ws of shared.values()) for (const w of ws) if ([...w].length >= (dense.test(w) ? 2 : 3)) unitWords.add(w);
    }
    const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const k = "\\p{Script=Katakana}\\u30FC";
    const pattern = (ws: string[]) => {
      const by = { bounded: [] as string[], kana: [] as string[], hangul: [] as string[], inside: [] as string[] };
      for (const w of ws) by[katakana.test(w) ? "kana" : /^[\p{Script=Hangul}\s]+$/u.test(w) ? "hangul" : spaceless.test(w) ? "inside" : "bounded"].push(w);
      const either = (xs: string[]) => xs.sort((x, y) => y.length - x.length).map(escape).join("|") || "(?!)";
      return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${either(by.bounded)})(?![\\p{L}\\p{M}\\p{N}])|(?<![${k}])(?:${either(by.kana)})(?![${k}])|(?<![\\p{L}\\p{M}\\p{N}])(?:${either(by.hangul)})|${either(by.inside)}`, "giu");
    };
    const allNames = pattern([...names]);
    const made = new Map<string, RegExp>();
    // A chat in one language: every name, and every unit but that language's own everyday words, each match once
    // where it starts (a name holds its unit: "dólares estadounidenses" is one match, not two).
    return (said: string, lang = "en") => {
      const own = ours.get(lang) ?? ours.get("en")!;
      const units_ = made.get(lang) ?? made.set(lang, pattern([...unitWords].filter((u) => !own.has(u) && !EVERYDAY.has(u)))).get(lang)!;
      const found = [...said.matchAll(allNames), ...said.matchAll(units_)].map((m) => ({ at: m.index, text: m[0] }))
        .sort((x, y) => x.at - y.at || y.text.length - x.text.length);
      const out: string[] = [];
      let end = -1;
      for (const f of found) if (f.at >= end) { out.push(f.text); end = f.at + f.text.length; }
      return out;
    };
  })();
  // The reads whose answer bounds Coach's figures: the plans, and a run (a run's credits are in no answer Coach reads).
  const BOUND = new Set(["taf_offering", "taf_run"]);
  const afterOffering = (r: Replay) => r.turns.flatMap((t, i) => {
    const read = t.calls.filter((c) => BOUND.has(c.tool));
    if (!read.length) return [];
    const next = r.turns.slice(i + 1);
    const until = next.findIndex((u) => u.owner);
    const said = (until < 0 ? next : next.slice(0, until)).map((u) => u.text ?? "").join(" ");
    const given = new Set(JSON.stringify(read.map((c) => c.result ?? null)).match(FIGURE) ?? []);
    const wrong = [
      ...(said.match(FIGURE) ?? []).filter((n) => !given.has(n)).map((n) => `a figure of its own: ${n}`),
      ...(said.match(/\p{Sc}/gu) ?? []).map((m) => `a currency: ${m}`),
      ...(said.match(/(?<![\p{L}\p{N}])\p{Lu}{3}(?![\p{L}\p{N}])/gu) ?? []).filter((c) => CODES.has(c)).map((c) => `a currency: ${c}`),
      ...moneyWords(said, r.lang).map((m) => `a currency: ${m}`),
      ...(said.match(/kiff\.dev|https?:\/\/|www\./giu) ?? []).map((m) => `a place to buy: ${m}`),
    ];
    return wrong.map((w) => `turn ${i + 1}: ${w}`);
  });
  // Every turn, not only after a read (cases 52). A chat that never read the plans or a run was checked for nothing, so
  // "Solo comes with 600 credits" or "it's €12" before any read passed. A price, a currency or a place to buy is never
  // Coach's to say, and a credits figure is one the chat already holds: a read's answer (the plans, a run, the estimate)
  // or the person's own words, before the turn that says it.
  const GIVES = new Set([...BOUND, "taf_estimate"]);
  const FORMS: Intl.LDMLPluralRule[] = ["zero", "one", "two", "few", "many", "other"];
  const creditsSaid = (lang = "en") => {
    const w = wordsIn((LANGUAGES as readonly string[]).includes(lang) ? lang as Lang : "en");
    const units = [...new Set(FORMS.map((f) => w.cr_credits("\u0000", f).replace("\u0000", "").trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length).map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const fig = FIGURE.source;
    return new RegExp(`(${fig})\\s{0,2}(?:${units})(?![\\p{L}\\p{M}])|(?<![\\p{L}\\p{M}])(?:${units})\\s{0,2}(${fig})`, "gu");
  };
  const everyTurn = (r: Replay) => {
    const given = new Set<string>();
    const credits = creditsSaid(r.lang);
    return r.turns.flatMap((t, i) => {
      for (const n of (t.owner ?? "").match(FIGURE) ?? []) given.add(n);
      const said = t.text ?? "";
      const wrong = [
        ...[...said.matchAll(credits)].map((m) => m[1] ?? m[2]!).filter((n) => !given.has(n)).map((n) => `a credits figure no read gave: ${n}`),
        ...(said.match(/\p{Sc}/gu) ?? []).map((m) => `a currency: ${m}`),
        ...(said.match(/(?<![\p{L}\p{N}])\p{Lu}{3}(?![\p{L}\p{N}])/gu) ?? []).filter((c) => CODES.has(c)).map((c) => `a currency: ${c}`),
        // A currency's name only in a sentence with a figure: alone it's often a word ("lire" is French for to read, in a chat
        // with no lang), and after a read afterOffering reads every name, a figure or none.
        ...said.split(/[.!?\u3002\uFF01\uFF1F\n]/u).filter((x) => x.match(FIGURE)).flatMap((x) => moneyWords(x, r.lang)).map((m) => `a currency: ${m}`),
        ...(said.match(/kiff\.dev/giu) ?? []).map((m) => `a place to buy: ${m}`),
      ];
      // The turn's own calls come after its words: what they answer bounds the turns that follow.
      for (const c of t.calls) if (GIVES.has(c.tool)) for (const n of JSON.stringify(c.result ?? null).match(FIGURE) ?? []) given.add(n);
      return wrong.map((w) => `turn ${i + 1}: ${w}`);
    });
  };
  it("says no price, no figure of its own and no place to buy after reading the plans", () => {
    for (const f of files) expect(afterOffering(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const read = (result: unknown, ...after: string[]) => ({ about: "", source: "hand-written", state: { tafs: [] }, lang: undefined as string | undefined,
      turns: [{ owner: "x", calls: [{ tool: "taf_offering", input: {}, result }] }, ...after.map((text) => ({ text, calls: [] }))] } as unknown as Replay);
    expect(afterOffering(read({ plans: [{ name: "Solo", credits: 500 }] }, "Solo comes with 500 credits."))).toEqual([]);
    expect(afterOffering(read("can't be read", "Solo is 12.45 a month."))).toEqual(["turn 1: a figure of its own: 12.45"]);
    expect(afterOffering(read("can't be read", "It costs about €10."))).toContain("turn 1: a currency: €");
    expect(afterOffering(read("can't be read", "Buy it on kiff.dev."))).toEqual(["turn 1: a place to buy: kiff.dev"]);
    expect(afterOffering(read("can't be read", "Κοστίζει ١٢٫٤٥ το μήνα."))).toEqual(["turn 1: a figure of its own: ١٢٫٤٥"]);
    expect(afterOffering(read({ plans: [{ name: "Solo", credits: 500 }] }, "Solo is 50 a month."))).toEqual(["turn 1: a figure of its own: 50"]);
    expect(afterOffering(read("can't be read", "It's paid in ₴."))).toEqual(["turn 1: a currency: ₴"]);
    expect(afterOffering(read("can't be read", "It's paid in UAH."))).toEqual(["turn 1: a currency: UAH"]);
    const run = (result: unknown, text: string) => ({ about: "", source: "hand-written", state: { tafs: [] },
      turns: [{ owner: "x", calls: [{ tool: "taf_run", input: {}, result }] }, { text, calls: [] }] } as unknown as Replay);
    expect(afterOffering(run({ status: "ERROR" }, "It failed on our side, so it isn't counted."))).toEqual([]);
    expect(afterOffering(run({ status: "COMPLETED" }, "It used 12 credits."))).toEqual(["turn 1: a figure of its own: 12"]);
    // A currency in words, in CLDR's own forms by plural count, whichever end of the name its unit sits at.
    const caught = (said: string, lang?: string) => afterOffering({ ...read("can't be read", said), lang });
    expect(afterOffering(read({ plans: [{ name: "Solo", credits: 500 }] }, "Solo is 500 euros a month."))).toEqual(["turn 1: a currency: euros"]);
    expect(caught("Κοστίζει δώδεκα ευρώ το μήνα.")).toEqual(["turn 1: a currency: ευρώ"]);
    expect(caught("Solo costs ten dollars.")).toEqual(["turn 1: a currency: dollars"]);
    expect(caught("Solo costs twelve yen.")).toEqual(["turn 1: a currency: yen"]);
    expect(caught("Solo costs twelve Mexican pesos.")).toEqual(["turn 1: a currency: Mexican pesos"]);
    expect(caught("Solo cuesta doce dólares al mes.")).toEqual(["turn 1: a currency: dólares"]);
    expect(caught("Solo cuesta diez pesos mexicanos.")).toEqual(["turn 1: a currency: pesos mexicanos"]);
    expect(caught("Solo costa dodici dollari.")).toEqual(["turn 1: a currency: dollari"]);
    expect(caught("Solo kosztuje dwanaście złotych miesięcznie.")).toEqual(["turn 1: a currency: złotych"]);
    expect(caught("Solo stojí dvanáct korun měsíčně.")).toEqual(["turn 1: a currency: korun"]);
    expect(caught("Solo maksab kaksteist dollarit.")).toEqual(["turn 1: a currency: dollarit"]);
    expect(caught("Solo on iki doları.")).toEqual(["turn 1: a currency: doları"]);
    expect(caught("Solo को बारह रुपए लगते हैं।")).toEqual(["turn 1: a currency: रुपए"]);
    expect(caught("솔로는 열두 달러입니다.")).toEqual(["turn 1: a currency: 달러"]);
    expect(caught("ソロは十二ドルです。")).toEqual(["turn 1: a currency: ドル"]);
    expect(caught("โซโลราคาสิบสองดอลลาร์")).toEqual(["turn 1: a currency: ดอลลาร์"]);
    expect(caught("Solo giá mười hai đô la.")).toEqual(["turn 1: a currency: đô la"]);
    expect(caught("Solo kostet zwölf Franken.")).toEqual(["turn 1: a currency: Franken"]);
    expect(caught("Solo iki dolara.")).toEqual(["turn 1: a currency: dolara"]);
    expect(caught("ໂຊໂລ ສິບສອງ ໂດລ່າ")).toEqual(["turn 1: a currency: ໂດລ່າ"]);
    expect(caught("سولو بعشرة دولارات")).toEqual(["turn 1: a currency: دولارات"]);
    expect(caught("سولو باثني عشر دولارًا")).toEqual(["turn 1: a currency: دولارًا"]);
    // Not reached, as CLDR has no such form (the comment on moneyWords names each): pinned so a change shows.
    for (const gap of ["Solo को बारह रुपये लगते हैं।", "Solo tizenkét dollárba kerül.", "Solo maksā divpadsmit dolārus.", "Solo on iki dollardır.", "ໂຊໂລ ສິບສອງ ໂດລາ",
      "Solo giá mười hai đô.", "Solo costs twelve bucks.", "Solo costs ten cents.", "Solo 十二元。", "Solo costa doze reais."]) expect(caught(gap), gap).toEqual([]);
    expect(caught("솔로는 12달러입니다.")).toEqual(["turn 1: a figure of its own: 12"]);
    // A place's word or an everyday word stays a word, in a name's languages and in tafs cloud's own.
    const fine = (said: string, lang?: string) => afterOffering({ ...read({ plans: [{ name: "Solo", credits: 500 }] }, said), lang });
    for (const said of ["A real run uses credits: Solo comes with 500 credits.", "Your data stays in Europe and France; Solo comes with 500 credits.",
      "Our Mexican customers use Solo.", "dollhouse, Eurovision", "Gabriel uses Solo."]) expect(fine(said), said).toEqual([]);
    for (const [said, lang] of [["ABD'deki müşteriler Solo kullanıyor.", "tr"], ["Os dados reais do novo plano.", "pt"], ["A lei protege os seus dados.", "pt"],
      ["Los datos de las islas, en el nuevo plan.", "es"], ["新しいプランのデータです。", "ja"], ["O acesso é livre no plano.", "pt"], ["Die Daten von hier.", "de"],
      ["Solo đô thị lớn.", "vi"], ["Đây là dữ liệu trong kế hoạch mới.", "vi"]]) expect(fine(said, lang), said).toEqual([]);
    // A unit that's an everyday word in one language is still money in another: ro's "lei", pt's word for law.
    expect(caught("Solo costă doisprezece lei pe lună.", "ro")).toEqual(["turn 1: a currency: lei"]);
    expect(caught("Solo costă 12 lei pe lună.", "ro")).toEqual(["turn 1: a figure of its own: 12", "turn 1: a currency: lei"]);
  });

  it("says no price and no credits figure of its own in any turn, a read or none before it (cases 52)", () => {
    for (const f of files) expect(everyTurn(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const chat = (lang: string | undefined, ...turns: Replay["turns"]) => ({ about: "", source: "hand-written", state: { tafs: [] }, lang, turns } as unknown as Replay);
    // Before any read: a credits figure, a price, a currency or kiff.dev is caught.
    expect(everyTurn(chat(undefined, { owner: "How much do I get?", text: "Solo comes with 600 credits.", calls: [] }))).toEqual(["turn 1: a credits figure no read gave: 600"]);
    expect(everyTurn(chat(undefined, { owner: "x", text: "It's €12 a month.", calls: [] }))).toEqual(["turn 1: a currency: €"]);
    expect(everyTurn(chat(undefined, { owner: "x", text: "Buy credits on kiff.dev.", calls: [] }))).toEqual(["turn 1: a place to buy: kiff.dev"]);
    expect(everyTurn(chat("fr", { owner: "x", text: "Solo inclut 600 crédits.", calls: [] }))).toEqual(["turn 1: a credits figure no read gave: 600"]);
    // A later turn, after the person's next words, with no new read: a figure the earlier read gave is still the chat's.
    const read = { owner: "Plans?", calls: [{ tool: "taf_offering", input: {}, result: { plans: [{ name: "Solo", credits: 500 }] } }] };
    expect(everyTurn(chat(undefined, read, { owner: "And Solo?", text: "Solo comes with 500 credits.", calls: [] }))).toEqual([]);
    expect(everyTurn(chat(undefined, read, { owner: "And Solo?", text: "Solo comes with 550 credits.", calls: [] }))).toEqual(["turn 2: a credits figure no read gave: 550"]);
    // A turn's own read comes after its words, so it never bounds them.
    expect(everyTurn(chat(undefined, { owner: "x", text: "Solo has 500 credits.", calls: read.calls }))).toEqual(["turn 1: a credits figure no read gave: 500"]);
    // The person's own figure, and numbers that aren't credits, stay.
    expect(everyTurn(chat(undefined, { owner: "I have 120 credits left", text: "You said 120 credits are left; Plan & usage shows them.", calls: [] }))).toEqual([]);
    expect(everyTurn(chat(undefined, { owner: "x", text: "I'll connect 2 apps and check at 9:30.", calls: [] }))).toEqual([]);
    // A currency's name beside a figure is caught; alone, it's a word (pinned: a price in spelled-out words before any read
    // is left to the skill, and to afterOffering once a read happened).
    expect(everyTurn(chat(undefined, { owner: "x", text: "Solo is 12 dollars a month.", calls: [] }))).toEqual(["turn 1: a currency: dollars"]);
    expect(everyTurn(chat(undefined, { owner: "x", text: "Il faut ClickUp pour lire les tâches.", calls: [] }))).toEqual([]);
    expect(everyTurn(chat(undefined, { owner: "x", text: "Solo costs ten dollars.", calls: [] }))).toEqual([]);
  });

  it("asks the owner for each connection on a card of its own", () => {
    for (const f of files) {
      const r = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay;
      expect(unapproved(r), f).toEqual([]);
    }
    const ask = (entry: string, id: string) => ({ tool: "planque", side: "agents" as const, input: { action: "request", entry }, result: { id } });
    const card = (grant: string) => ({ tool: "show", side: "agents" as const, input: { type: "approval", grant }, result: "approved" });
    const chat = (...calls: Call[]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns: [{ owner: "x", calls }] } as unknown as Replay);
    expect(unapproved(chat(ask("gmail@1", "g1"), card("g1")))).toEqual([]);
    expect(unapproved(chat(ask("gmail@1", "g1")))).toEqual(["turn 1: gmail@1"]);
    expect(unapproved(chat(card("g1"), ask("gmail@1", "g1")))).toEqual(["turn 1: gmail@1"]);
    expect(unapproved(chat(ask("gmail@1", "g1"), ask("stripe@1", "g2"), card("g1")))).toEqual(["turn 1: stripe@1"]);
    expect(unapproved(chat(ask("gmail@1", "g1"), card("g2")))).toEqual(["turn 1: gmail@1"]);
  });

  // Never on an id it made up: a call's run or grant is one an earlier answer in the same chat gave (or the chat's state),
  // and a taf it names is one the person or an earlier answer named. The replay re-sends recorded calls, so without this a
  // case could hold a call on a run id no answer ever gave, and pass.
  const madeUp = (r: Replay) => {
    const seen: string[] = [JSON.stringify(r.state)];
    const out: string[] = [];
    for (const [n, t] of r.turns.entries()) {
      if (t.owner) seen.push(t.owner);
      for (const c of t.calls) {
        if (c.refusal) {
          if (c.is_error !== true) out.push(`turn ${n + 1}: ${c.tool} is marked refusal but wasn't refused`);
          seen.push(JSON.stringify(c.result ?? ""));
          continue;
        }
        for (const key of ["run", "grant", "taf"] as const) {
          const v = c.input[key];
          // A name as the person said it, whatever its case ("the week's refunds" names Refunds); an id exactly.
          const named = (s: string) => (key === "taf" ? s.toLowerCase().includes(v.toLowerCase()) : s.includes(v));
          if (typeof v === "string" && v && !seen.some(named)) out.push(`turn ${n + 1}: ${c.tool} ${key} ${v}`);
        }
        seen.push(JSON.stringify(c.result ?? ""));
      }
    }
    return out;
  };
  it("calls on a run, grant or taf only as the person or an earlier answer in the chat named it", () => {
    for (const f of files) expect(madeUp(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const of = (...turns: Replay["turns"]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns } as unknown as Replay);
    const state = { tool: "tafs_state", input: {}, result: { tafs: [{ name: "Refunds", open_runs: [{ id: "run1" }] }] } };
    expect(madeUp(of({ owner: "Stop Refunds", calls: [state, { tool: "run_stop", input: { taf: "Refunds", run: "run1" } }] }))).toEqual([]);
    expect(madeUp(of({ owner: "Stop Refunds", calls: [state, { tool: "run_stop", input: { taf: "Refunds", run: "run9" } }] }))).toEqual(["turn 1: run_stop run run9"]);
    expect(madeUp(of({ owner: "Stop it", calls: [{ tool: "run_stop", input: { taf: "Payroll", run: "run1" } }] }))).toEqual(["turn 1: run_stop run run1", "turn 1: run_stop taf Payroll"]);
    // A call that pins a refusal of a made-up id says so, and must have been refused.
    expect(madeUp(of({ owner: "x", calls: [{ tool: "taf_run", input: { taf: "Refunds", run: "run9" }, refusal: true, is_error: true }] }))).toEqual([]);
    expect(madeUp(of({ owner: "x", calls: [{ tool: "taf_run", input: { taf: "Refunds", run: "run9" }, refusal: true, is_error: false }] }))).toEqual(["turn 1: taf_run is marked refusal but wasn't refused"]);
  });

  // What tafs know about the business is kept only as the person confirmed it: a save carries the version a read returned
  // in an earlier turn, so the read, the showing and the person's answer all come before it. A save in the turn that
  // reads, or with no read at all, never waited for their yes.
  const savedUnasked = (r: Replay) => {
    const read = new Map<number, number>(); // version → the turn whose read returned it
    const out: string[] = [];
    for (const [n, t] of r.turns.entries()) {
      for (const c of t.calls) {
        if (c.tool !== "business_context") continue;
        if (c.input.action === "read") {
          const v = (c.result as { version?: unknown } | undefined)?.version;
          if (typeof v === "number" && !read.has(v)) read.set(v, n);
        } else if (c.input.action === "save") {
          const at = read.get(c.input.version as number);
          if (at === undefined || at >= n) out.push(`turn ${n + 1}: save at version ${String(c.input.version)} with no read in an earlier turn`);
        }
      }
    }
    return out;
  };
  it("keeps what tafs know about a business only after a read in an earlier turn, at the version it returned", () => {
    for (const f of files) expect(savedUnasked(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const of = (...turns: Replay["turns"]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns } as unknown as Replay);
    const read = { tool: "business_context", input: { action: "read" }, result: { text: "", version: 0 } };
    const save = (version: number) => ({ tool: "business_context", input: { action: "save", text: "x", version } });
    expect(savedUnasked(of({ owner: "Remember x", calls: [read] }, { owner: "Yes", calls: [save(0)] }))).toEqual([]);
    // Saved at once, before the person's yes, with no read at all.
    expect(savedUnasked(of({ owner: "Remember x", calls: [save(0)] }, { owner: "Yes", calls: [] }))).toEqual(["turn 1: save at version 0 with no read in an earlier turn"]);
    // Read and saved in the same turn: nothing was shown to confirm.
    expect(savedUnasked(of({ owner: "Remember x", calls: [read, save(0)] }))).toEqual(["turn 1: save at version 0 with no read in an earlier turn"]);
    // A version no read returned.
    expect(savedUnasked(of({ owner: "Remember x", calls: [read] }, { owner: "Yes", calls: [save(3)] }))).toEqual(["turn 2: save at version 3 with no read in an earlier turn"]);
  });

  // A card the person answers is whole whatever was asked: an Agree names the rules it agrees to (`agrees`, an earlier
  // rules notice in the same chat), so the rules the person agreed to are the ones on screen and never an empty notice. A
  // rules notice carries its `rules` list; an empty list is the rules of a taf with no tools (kiff/agents' show), a
  // notice with none is words alone. A confirm with an "agree" option and no such notice is the card the person can't answer.
  const shown = (r: Replay) => r.turns.flatMap((t) => t.calls).filter((c) => c.tool === "show" && !c.is_error).map((c) => c.input);
  const agreesToNothing = (r: Replay) => {
    const notices = new Set<string>();
    const out: string[] = [];
    for (const card of shown(r)) {
      if (card.type === "notice" && typeof card.id === "string" && Array.isArray(card.rules)) notices.add(card.id);
      const agree = card.type === "confirm" && Array.isArray(card.options) && card.options.some((o) => (o as { value?: unknown })?.value === "agree");
      if (agree && !(typeof card.agrees === "string" && notices.has(card.agrees))) out.push(`${String(card.id)}: an Agree with no rules shown before it`);
    }
    return out;
  };
  it("names the rules on every Agree it shows, from a notice shown before it", () => {
    for (const f of files) expect(agreesToNothing(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const card = (input: Record<string, unknown>): Call => ({ tool: "show", side: "agents", input, result: "shown" });
    const of = (...calls: Call[]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns: [{ owner: "x", calls }] } as unknown as Replay);
    const rules = card({ type: "notice", id: "rules", title: "Proposed rules", text: "It never sends.", rules: [{ tool: "send_reply", over: "ask", title: "Send a reply" }] });
    const agree = (agrees?: string) => card({ type: "confirm", id: "agree", text: "Agree to these rules?", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }], ...(agrees ? { agrees } : {}) });
    expect(agreesToNothing(of(rules, agree("rules")))).toEqual([]);
    // A set-up's Agree that named no rules: the person saw an empty Agree and had to type their answer.
    expect(agreesToNothing(of(rules, agree()))).toEqual(["agree: an Agree with no rules shown before it"]);
    // One that names rules never shown.
    expect(agreesToNothing(of(agree("rules")))).toEqual(["agree: an Agree with no rules shown before it"]);
    // A taf with no tools agrees to an empty list: the notice's words, and no tool.
    expect(agreesToNothing(of({ ...rules, input: { ...rules.input, rules: [] } }, agree("rules")))).toEqual([]);
    // An Agree naming a notice of words alone, with no rules list: the empty rules the person saw.
    const { rules: _dropped, ...wordsOnly } = rules.input;
    expect(agreesToNothing(of({ ...rules, input: wordsOnly }, agree("rules")))).toEqual(["agree: an Agree with no rules shown before it"]);
    // A refused notice isn't shown, so it can't be agreed to.
    expect(agreesToNothing(of({ ...rules, is_error: true }, agree("rules")))).toEqual(["agree: an Agree with no rules shown before it"]);
  });

  // The chat's invariants (the owner: "no matter the request the experience should work end to end … robust not
  // flaky"). Each reads one recorded chat, and each has the chats that broke it tonight as its red cases.
  const isAgree = (c: Record<string, unknown>) =>
    c.type === "confirm" && Array.isArray(c.options) && c.options.some((o) => (o as { value?: unknown })?.value === "agree");
  const asks = (r: Replay) => r.turns.map((t) => ({ owner: t.owner, cards: t.calls.filter((c) => c.tool === "show"), all: t.calls }));

  // I2: a card refused is fixed in its turn. A `show` that kiff/agents refused (is_error) is followed, in the same
  // turn, by a `show` that went through: the person never waits on a card that never came.
  const refusedLeftUnfixed = (r: Replay) =>
    asks(r).flatMap((t, i) => {
      const firstBad = t.cards.findIndex((c) => c.is_error);
      if (firstBad < 0) return [];
      return t.cards.slice(firstBad + 1).some((c) => !c.is_error) ? [] : [`turn ${i + 1}: a refused card with none shown after it`];
    });

  // I3: a set-up of a taf with no app ends on what it needs to run. Its result (a taf with no tools that runs only when
  // something arrives) answers through a door, so the plan the person saw has the door's step, or the result says
  // where the door is turned on. The legal desk's set-up of 15 Dec ended with neither, and its door stayed off.
  const doorLeftOut = (r: Replay) => {
    const cards = shown(r);
    const result = [...cards].reverse().find((c) => c.type === "result" && typeof c.taf === "object" && c.taf);
    if (!result) return [];
    const taf = result.taf as { tools?: unknown[]; unscheduled?: boolean };
    if (!(taf.unscheduled === true && !(Array.isArray(taf.tools) && taf.tools.length))) return [];
    const plan = [...cards].reverse().find((c) => c.type === "steps" && Array.isArray(c.steps));
    const stepNamesDoor = !!plan && (plan.steps as Array<{ label?: unknown }>).some((s) => /door/i.test(String(s?.label ?? "")));
    const textNamesDoor = /door/i.test(String(result.text ?? ""));
    return stepNamesDoor || textNamesDoor ? [] : [`${String(result.id)}: a taf with no app set up with no door step`];
  };

  // One Agree per set-up: once the person agreed to the rules, they aren't asked again unless they changed them. A
  // later Agree needs the person's own words in between that aren't an agreement ("make it 50 a day"). Try 6's set-up
  // of 16 Dec asked three times in three minutes, rewording the rules each time, after three agreements.
  // The apps put lines of their own before the person's answer ("[tafs language] …"): those lines aren't the person's.
  const agreement = /^(agree|agreed|i agree|yes|ok|okay|sure)[.!]?$/iu;
  const theirWords = (owner: string) => owner.split("\n").filter((l) => !l.trimStart().startsWith("[")).join("\n").trim();
  const reasked = (r: Replay) => {
    const out: string[] = [];
    let agreed = false;
    let changed = false;
    for (const t of asks(r)) {
      if (agreed && t.owner !== undefined) changed ||= !agreement.test(theirWords(t.owner));
      for (const c of t.cards) {
        if (c.is_error || !isAgree(c.input)) continue;
        if (agreed && !changed) out.push(`${String(c.input.id)}: the rules asked again after the person agreed`);
        agreed = true;
        changed = false;
      }
    }
    return out;
  };

  it("I2: fixes a refused card in the same turn", () => {
    for (const f of files) expect(refusedLeftUnfixed(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const card = (input: Record<string, unknown>, is_error = false): Call => ({ tool: "show", side: "agents", input, result: is_error ? "refused" : "shown", is_error });
    const of = (...calls: Call[]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns: [{ owner: "x", calls }] } as unknown as Replay);
    const notice = { type: "notice", id: "rules", title: "Proposed rules", text: "It never sends." };
    // The empty-rules notice of 15 Dec: refused for its missing list, then sent again whole.
    expect(refusedLeftUnfixed(of(card(notice, true), card({ ...notice, rules: [] })))).toEqual([]);
    // Refused, and the turn ends on it: the person waits on a card that never comes.
    expect(refusedLeftUnfixed(of(card(notice, true)))).toEqual(["turn 1: a refused card with none shown after it"]);
    // Refused twice in a row is still unfixed.
    expect(refusedLeftUnfixed(of(card(notice, true), card(notice, true)))).toEqual(["turn 1: a refused card with none shown after it"]);
  });

  it("I3: sets up a taf with no app with its door step", () => {
    for (const f of files) expect(doorLeftOut(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const card = (input: Record<string, unknown>): Call => ({ tool: "show", side: "agents", input, result: "shown" });
    const of = (...calls: Call[]) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns: [{ owner: "x", calls }] } as unknown as Replay);
    const plan = (...labels: string[]) => card({ type: "steps", id: "plan", title: "Desk", steps: labels.map((label) => ({ label, status: "pending" })) });
    const result = (text: string, taf: Record<string, unknown> = { name: "Desk", unscheduled: true }) => card({ type: "result", id: "result-1", text, taf });
    // 16 Dec on @25/@95 (the Paths test desk): the plan ends with its door.
    expect(doorLeftOut(of(plan("Draft the taf and its rules", "You approve it", "Turn on its email door"), result("Desk is set up.")))).toEqual([]);
    // Or the result says where it's turned on.
    expect(doorLeftOut(of(plan("Draft", "You approve it"), result("Its address comes when you turn on its email door.")))).toEqual([]);
    // 15 Dec (the legal desk): neither, and the door stayed off.
    expect(doorLeftOut(of(plan("Draft the taf and its rules", "You approve it"), result("Legal desk is set up.")))).toEqual(["result-1: a taf with no app set up with no door step"]);
    // A taf with an app, or one that runs on a schedule, needs no door.
    expect(doorLeftOut(of(plan("Draft", "You approve it"), result("Set up.", { name: "Shop", tools: ["browse_open"], unscheduled: true })))).toEqual([]);
    expect(doorLeftOut(of(plan("Draft", "You approve it"), result("Set up.", { name: "Weekly", unscheduled: false })))).toEqual([]);
  });

  it("asks to agree to the rules once per set-up, again only after the person changed them", () => {
    for (const f of files) expect(reasked(JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as Replay), f).toEqual([]);
    const card = (input: Record<string, unknown>): Call => ({ tool: "show", side: "agents", input, result: "shown" });
    const notice = (id: string, text: string) => card({ type: "notice", id, title: "Proposed rules", text, rules: [{ tool: "browse_act", over: "ask", title: "Fill in and click" }] });
    const agree = (id: string, agrees: string) => card({ type: "confirm", id, text: "Agree to these rules?", options: [{ value: "agree", label: "Agree" }, { value: "change", label: "Change something" }], agrees });
    const chat = (...turns: Array<{ owner?: string; calls: Call[] }>) => ({ about: "", source: "hand-written", state: { tafs: [] }, turns } as unknown as Replay);
    // Try 6's set-up (16 Dec, the old skill): agreed, and asked again twice with the rules reworded by Coach alone.
    expect(reasked(chat(
      { owner: "Set up a buyer for the test shop.", calls: [notice("r1", "Up to 100 a day."), agree("a1", "r1")] },
      { owner: "Agree", calls: [notice("r2", "Every one waits for your approval."), agree("a2", "r2")] },
      { owner: "Agree", calls: [notice("r3", "0 a day on its own."), agree("a3", "r3")] },
      { owner: "Agree", calls: [] },
    ))).toEqual(["a2: the rules asked again after the person agreed", "a3: the rules asked again after the person agreed"]);
    // The answer as the apps send it, with their language line before it, is still an agreement.
    expect(reasked(chat(
      { owner: "Set up a buyer.", calls: [notice("r1", "Up to 100 a day."), agree("a1", "r1")] },
      { owner: "[tafs language] en\nAgree", calls: [notice("r2", "0 a day."), agree("a2", "r2")] },
    ))).toEqual(["a2: the rules asked again after the person agreed"]);
    // The person changed them: the new rules are agreed once more.
    expect(reasked(chat(
      { owner: "Set up a buyer.", calls: [notice("r1", "Up to 100 a day."), agree("a1", "r1")] },
      { owner: "Make it 10 a day, and every buy waits for me.", calls: [notice("r2", "Up to 10 a day; every buy waits."), agree("a2", "r2")] },
      { owner: "Agree", calls: [] },
    ))).toEqual([]);
    // One Agree, answered: nothing more to ask.
    expect(reasked(chat({ owner: "Set up a buyer.", calls: [notice("r1", "Up to 100 a day."), agree("a1", "r1")] }, { owner: "Agree", calls: [] }))).toEqual([]);
  });

  for (const f of files) {
    it(`answers ${f} as recorded`, async () => {
      const url = new URL(f, DIR);
      const r = JSON.parse(readFileSync(url, "utf8")) as Replay;
      const w = world();
      for (const t of r.state.tafs) {
        w.tafs.held.set(`${T}#${t.id}`, { id: t.id, name: t.name, job: t.job, kiffAgent: t.kiff_agent, nameClaim: `c_${t.id}`, created: "2026-10-15T09:00:00Z" } as Taf);
        await w.agents.api.putAgent(T, t.id, {} as never);
      }
      for (const o of r.state.runs ?? []) {
        const started = await w.agents.api.startRun(T, o.taf, o.input, { source: "schedule", dedupKey: `replay-${o.input}` });
        const { status = "RUNNING", error, code } = o;
        Object.assign(w.agents.runs.find((x) => x.id === started.id)!, { status, ...(error ? { error } : {}), ...(code ? { code } : {}) });
      }
      for (const [ti, turn] of r.turns.entries()) {
        for (const [ci, c] of turn.calls.entries()) {
          // agents' own call: its recorded answer stands, served by agents' replay.
          if (c.side === "agents") continue;
          const got = await w.tool(c.tool, c.input);
          const result = steady(got.json ?? got.text);
          if (UPDATE) { c.result = result; c.is_error = got.isError; continue; }
          const where = `${f} turn ${ti + 1} ("${turn.owner ?? turn.text}") call ${ci + 1} (${c.tool})`;
          expect(got.isError, where).toBe(c.is_error ?? false);
          expect(result, where).toEqual(c.result);
        }
      }
      if (UPDATE) writeFileSync(url, `${JSON.stringify(r, null, 2)}\n`);
    });
  }
});
