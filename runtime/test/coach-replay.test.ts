import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Taf } from "../src/cloud/handler.js";
import { T, world } from "./coach-world.js";

/**
 * Coach chats replayed with no model (the owner: stability from tests that cost nothing, the paid Eval kept for the
 * model itself). Each file in contracts/coach-replays is one chat: its turns, each turn's tool calls as Coach made them,
 * and what tafs cloud answered. Every call is sent again, in order, through the real /v1/mcp handler on a test store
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
  turns: Array<{ text: string; calls: Call[] }>;
}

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
        expect(typeof t.text, f).toBe("string");
        for (const c of t.calls) expect(Object.keys(c).sort(), f).toEqual(expect.arrayContaining(["input", "tool"]));
      }
    }
  });

  // tafs is public: a recording is scrubbed to fixture values before it lands. Anything that looks real fails here.
  it("holds no real address, phone number or secret", () => {
    for (const f of files) {
      const text = readFileSync(new URL(f, DIR), "utf8");
      for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) expect(m[1], `${f}: ${m[0]}`).toMatch(/(^|\.)example\.(com|org|net)$/);
      expect(text, f).not.toMatch(/\+\d[\d ()-]{7,}\d/);
      expect(text, f).not.toMatch(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}|\bey[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[A-Z0-9]{16}\b|-----BEGIN /);
    }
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
          const where = `${f} turn ${ti + 1} ("${turn.text}") call ${ci + 1} (${c.tool})`;
          expect(got.isError, where).toBe(c.is_error ?? false);
          expect(result, where).toEqual(c.result);
        }
      }
      if (UPDATE) writeFileSync(url, `${JSON.stringify(r, null, 2)}\n`);
    });
  }
});
