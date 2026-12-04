import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "../src/cloud/coach.js";
import { decide, decideUntold, INSTALL_WAITS, unattendedInstall, type UnattendedInstall, GRANT, GRANT_HANDS, GRANT_MODES, GrantError, type Grant, grantOf, REFUSALS, TOOL_REACH } from "../src/cloud/grant.js";

// The shared vector every app reads (vectors/coach-grant.json): what a grant may say, where each tool reaches, what one
// call gets under a grant, and which signed requests are kept.
const vector = JSON.parse(readFileSync(new URL("../../vectors/coach-grant.json", import.meta.url), "utf8")) as {
  modes: string[]; hands: string[]; max_minutes: Record<string, number>; job_tafs: number;
  tools: Record<string, { hand: string; scope: string }>; at: string;
  calls: Array<{ name: string; grant: Omit<Grant, "id" | "person" | "session"> | null; enforce: boolean; tool: string; taf: string | null; expect: string }>;
  requests: Array<{ name: string; body: Record<string, unknown>; admin: boolean; expect: "ok" | "refused" | "forbidden" }>;
  untold: Array<{ name: string; enforce: boolean; live: boolean; tool: string; expect: string }>;
  install: Array<{ name: string; install: Omit<UnattendedInstall, "change" | "trial" | "money"> & { change: UnattendedInstall["change"] | null; trial: UnattendedInstall["trial"] | null; money: boolean | null }; expect: string }>;
};

describe("Coach's grant", () => {
  it("says what a grant may say, as the vector does", () => {
    expect(vector.modes).toEqual([...GRANT_MODES]);
    expect(vector.hands).toEqual([...GRANT_HANDS]);
    expect(vector.max_minutes).toEqual(GRANT.maxMinutes);
    expect(vector.job_tafs).toBe(GRANT.jobTafs);
  });

  it("places every one of Coach's tools, and only those, as the vector does", () => {
    expect(TOOL_REACH).toEqual(vector.tools);
    expect(Object.keys(TOOL_REACH).sort()).toEqual(TOOLS.map((t) => t.name).sort());
    // A read is KIFF-declared read-only; nothing that changes anything is placed as a read.
    for (const t of TOOLS) expect(TOOL_REACH[t.name]!.scope === "read", t.name).toBe(t.read === true && t.name !== "app_look");
  });

  it("decides each call as the vector says", () => {
    const now = new Date(vector.at);
    for (const c of vector.calls) {
      const grant = c.grant ? { id: "grant_x", person: "p", session: "chat-1", ...c.grant } as Grant : undefined;
      const d = decide(grant, c.tool, c.taf ?? undefined, now, c.enforce);
      expect(d.allowed ? "allowed" : d.why, c.name).toBe(c.expect);
    }
    // Every refusal is in the vector at least once.
    for (const r of REFUSALS) expect(vector.calls.some((c) => c.expect === r) || vector.untold.some((c) => c.expect === r), r).toBe(true);
  });

  it("never lends a call that isn't told its chat another chat's grant", () => {
    for (const c of vector.untold) {
      const d = decideUntold(c.tool, new Date(vector.at), c.enforce, c.live);
      expect(d.allowed ? "allowed" : d.why, c.name).toBe(c.expect);
    }
  });

  it("keeps a signed request only as the vector says", () => {
    const now = new Date(vector.at);
    for (const r of vector.requests) {
      let got: string;
      try {
        const g = grantOf(r.body, { person: "p", admin: r.admin, tafs: new Set(["taf-job", "taf-other"]), now });
        got = "ok";
        expect(g.ends_at, r.name).toBe(new Date(now.getTime() + (r.body.minutes as number) * 60_000).toISOString());
        expect(g.tafs, r.name).toEqual(r.body.mode === "go" ? r.body.tafs : []);
      } catch (err) {
        if (!(err instanceof GrantError)) throw err;
        got = err.status === 403 ? "forbidden" : "refused";
      }
      expect(got, r.name).toBe(r.expect);
    }
  });

  it("installs without the owner only as install line B's cases say, and every wait is among them", () => {
    for (const c of vector.install) {
      // Given as the vector writes it, null and odd kinds included: the rule must refuse them itself.
      const d = unattendedInstall(c.install as unknown as UnattendedInstall);
      expect(d.unattended ? "unattended" : d.why, c.name).toBe(c.expect);
    }
    for (const w of INSTALL_WAITS) expect(vector.install.some((c) => c.expect === w), w).toBe(true);
    // What JSON can't carry: a real NaN, and no input at all.
    const ok = vector.install[0]!.install as unknown as UnattendedInstall;
    expect(unattendedInstall({ ...ok, trial: { ...ok.trial!, calls: Number.NaN } })).toEqual({ unattended: false, why: "no_clean_trial" });
    expect(unattendedInstall({ ...ok, n: Number.NaN, trial: { ...ok.trial!, n: Number.NaN } })).toEqual({ unattended: false, why: "no_clean_trial" });
    expect(unattendedInstall(undefined as unknown as UnattendedInstall)).toEqual({ unattended: false, why: "not_granted" });
  });
});
