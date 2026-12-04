import { describe, expect, it } from "vitest";
import { paySource } from "../src/cloud/payoutcome.js";
import { handoffSource, handoffTaf, idSource, isHandoffSource, isRetrySource, isRunSource, retrySource, RUN_SOURCE } from "../src/cloud/runsource.js";
import { RUN_START, runSourceOK } from "./fakes.js";

/**
 * A run's source as kiff/agents takes it on a run start (vectors/agents-run-source.json). Until 4 Dec a pay's outcome turn
 * carried `pay:{proposal}`, which kiff/agents refuses (400), so no pay's outcome was ever said in its chat.
 */

/** Proposal ids as they come, the awkward ones included: upper case, a ':', a '/', long, not ASCII. */
const PROPOSALS = [
  "inv_1", "prop_01JDXKZ8Q4M5N6P7R8S9T0V1W2", "9f1c2a4e-7b3d-4e8f-a1b2-c3d4e5f60718", "tool:browse_pay:call_7",
  "a/b", "P".repeat(200), "x".repeat(1000), "café-١٢", ".",
];

describe("a run's source, as kiff/agents takes it", () => {
  it("is the vector's rule", () => {
    expect(RUN_SOURCE.maxLength).toBe(RUN_START.max_source);
    expect(RUN_SOURCE.chars).toBe(RUN_START.source_chars);
    expect(RUN_SOURCE.maxDedupKey).toBe(RUN_START.max_dedup_key);
    for (const s of RUN_START.sources.valid) expect(isRunSource(s), s).toBe(true);
    for (const s of RUN_START.sources.invalid) expect(isRunSource(s), JSON.stringify(s)).toBe(false);
  });

  it("is the fake kiff/agents' rule too, so the sweep's tests start runs only kiff/agents would", () => {
    for (const s of [...RUN_START.sources.valid, ...RUN_START.sources.invalid, ...PROPOSALS, ...PROPOSALS.map(paySource)]) {
      expect(runSourceOK(s), JSON.stringify(s)).toBe(isRunSource(s));
    }
  });

  it("a pay's source fits for every proposal id, is the same for the same id, and differs between ids", () => {
    const seen = new Set<string>();
    for (const p of PROPOSALS) {
      const s = paySource(p);
      expect(isRunSource(s), p.slice(0, 40)).toBe(true);
      expect(s).toBe(paySource(p));
      expect(s.startsWith("pay.")).toBe(true);
      seen.add(s);
      // Its dedup keys, one per line, fit too.
      for (const slot of ["interim", "bought", "final"]) {
        const key = `${s}:${slot}`;
        expect(Buffer.byteLength(key)).toBeLessThanOrEqual(RUN_START.max_dedup_key);
      }
    }
    expect(seen.size).toBe(PROPOSALS.length);
    // The old one never fit.
    expect(isRunSource("pay:inv_1")).toBe(false);
  });

  it("an id's source is its kind and a hash, never the id", () => {
    expect(idSource("pay", "inv_1")).toMatch(/^pay\.[0-9a-f]{32}$/);
    expect(idSource("pay", "inv_1")).not.toContain("inv_1");
  });

  it("a hand-off's and a retry's source fit with real-length ids, name the sending taf, and differ per hand-off and per place", () => {
    const taf = "taf-c0a8" + "0123456789abcdef";
    const run = "9f1c2a4e7b3d4e8fa1b2c3d4e5f60718";
    expect(taf).toHaveLength(24);
    const keys = [`handoff:${run}:taf:taf-1111aaaa2222bbbb3333`, `handoff:${run}:taf:taf-1111aaaa2222bbbb3333:again:1`, `handoff:${run}:taf:taf-1111aaaa2222bbbb3333:again:12`];
    const sources = keys.map((k) => handoffSource(taf, k));
    for (const s of sources) {
      expect(isRunSource(s), s).toBe(true);
      expect(runSourceOK(s)).toBe(true);
      expect(isHandoffSource(s)).toBe(true);
      expect(handoffTaf(s)).toBe(taf);
    }
    expect(new Set(sources).size).toBe(keys.length);
    // A taf id that doesn't fit is left out: the source still fits, and reads as from another taf.
    const odd = handoffSource("Taf:Odd", keys[0]!);
    expect(isRunSource(odd) && isHandoffSource(odd)).toBe(true);
    expect(handoffTaf(odd)).toBeUndefined();
    for (const key of ["grt_g:sheets_append_k3", `grt_${"g".repeat(40)}:${"tool_".repeat(30)}`]) {
      const s = retrySource(run, key);
      expect(isRunSource(s), s).toBe(true);
      expect(isRetrySource(s)).toBe(true);
      expect(s).toBe(retrySource(run, key));
      expect(Buffer.byteLength(`${s}:try:3`)).toBeLessThanOrEqual(RUN_START.max_dedup_key);
    }
    expect(retrySource(run, "a:b")).not.toBe(retrySource(run, "a:c"));
    // The old forms never fit.
    expect(isRunSource(`handoff:${taf}:${run}`)).toBe(false);
    expect(isRunSource(`delivery:${run}:grt_g:sheets_append_k3`)).toBe(false);
  });
});
