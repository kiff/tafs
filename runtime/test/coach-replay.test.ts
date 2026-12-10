import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COACH_CARDS } from "../src/cloud/coach.js";
import { type Taf } from "../src/cloud/handler.js";
import { T, world } from "./coach-world.js";

/**
 * Coach chats replayed with no model (the owner: stability from tests that cost nothing, the paid Eval kept for the
 * model itself). Each file in contracts/coach-replays is one chat: its turns (the person's words, Coach's own words),
 * each turn's tool calls as Coach made them, and what tafs cloud answered. Every call is sent again, in order, through the real /v1/mcp handler on a test store
 * seeded from the file's state, and must be answered exactly as recorded. kiff/agents replays the same files for its
 * own side of each turn. A new file is a new test, with no new code. UPDATE_REPLAYS=1 writes the answers again, so a
 * change that moves one shows in review.
 */

const DIR = new URL("../../contracts/coach-replays/", import.meta.url);
const UPDATE = process.env.UPDATE_REPLAYS === "1";

interface Call { tool: string; input: Record<string, unknown>; result?: unknown; is_error?: boolean }
interface Replay {
  about: string;
  source: "recorded" | "hand-written";
  state: { tafs: Array<{ id: string; name: string; job: string; kiff_agent: string }> };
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

/** What an answer carries that changes from run to run: the operation id KIFF gave the call. */
function steady(v: unknown): unknown {
  if (typeof v === "string") return v.replace(/\bop_[a-z_]+_\d+\b/g, "op_…");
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
        for (const c of t.calls) expect(Object.keys(c).sort(), f).toEqual(expect.arrayContaining(["input", "tool"]));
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

  // Coach helps and never executes: a tool whose Card holds every call for the owner (a count of 0 that asks: a stop, a
  // pause, a label, an install, where results go) is the last call of its turn, so Coach waits for the owner's yes and
  // never acts on as if it were done. The tools come from COACH_CARDS, so a Card narrowed later is held to it too.
  const heldEveryCall = new Set(COACH_CARDS.filter((c) => c.limit === 0 && c.asks).flatMap((c) => c.actions));
  const actsAfterAsking = (r: Replay) => r.turns.findIndex((t) => t.calls.some((c, i) => heldEveryCall.has(c.tool) && i < t.calls.length - 1));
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
      for (const [ti, turn] of r.turns.entries()) {
        for (const [ci, c] of turn.calls.entries()) {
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
