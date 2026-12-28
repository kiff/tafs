import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { AgentsHalt } from "../src/cloud/agents.js";
import { haltAccountsFrom, haltLine, kindOfAccount, watchReviewHalts } from "../src/cloud/haltwatch.js";
import { GROUPS, SWEEPS } from "../src/cloud/tick.js";

const NOW = new Date("2026-12-16T15:00:00Z");
const running: AgentsHalt = { halted: false, own: false, tenant: false };
const haltedAt = (at: string | undefined, own = true, tenant = false): AgentsHalt => ({ halted: true, own, tenant, ...(at ? { halted_at: at } : {}) });

function watch(halts: Record<string, AgentsHalt>, tafs: Record<string, string[]>, review: string[]) {
  const lines: string[] = [];
  const reads: string[] = [];
  const run = watchReviewHalts({ review, test: [] }, {
    halted: async (tenant, taf) => {
      reads.push(taf ? `${tenant}/${taf}` : tenant);
      const h = halts[taf ? `${tenant}/${taf}` : tenant];
      if (!h) throw new Error("down");
      return h;
    },
    tafs: async (tenant) => tafs[tenant] ?? [],
    now: NOW,
    log: (l) => lines.push(l),
  });
  return { run, lines, reads };
}

describe("a review account left halted is seen within the hour", () => {
  it("reads the review accounts from TAFS_VOICE_REVIEW and the test ones from TAFS_TEST_TENANTS, a list read wrong as none", () => {
    expect(haltAccountsFrom({ TAFS_VOICE_REVIEW: " t_play ; t_apple;", TAFS_TEST_TENANTS: "t_b" })).toEqual({ review: ["t_play", "t_apple"], test: ["t_b"] });
    expect(haltAccountsFrom({})).toEqual({ review: [], test: [] });
    expect(haltAccountsFrom({ TAFS_TEST_TENANTS: "t_b;a@b.test" })).toEqual({ review: [], test: [] });
    const a = { review: ["t_r"], test: ["t_r", "t_t"] };
    expect([kindOfAccount(a, "t_r"), kindOfAccount(a, "t_t"), kindOfAccount(a, "t_c"), kindOfAccount(undefined, "t_r")]).toEqual(["review", "test", "customer", "customer"]);
    expect(JSON.parse(haltLine("lifted", "test", "taf", "resume"))).toEqual({ event: "halt_lifted", account: "test", scope: "taf", via: "resume" });
  });

  it("logs a review account halted an hour or more, by scope and whole hours, and never its id", async () => {
    const w = watch({
      t_play: haltedAt("2026-12-02T17:05:21Z", true, true),
      t_apple: running, "t_apple/taf_a": haltedAt("2026-12-16T13:59:00Z"), "t_apple/taf_b": haltedAt("2026-12-16T14:30:00Z"), "t_apple/taf_c": running,
    }, { t_play: ["taf_p"], t_apple: ["taf_a", "taf_b", "taf_c"] }, ["t_play", "t_apple"]);
    expect(await w.run).toEqual({ read: 5, halted: 2 });
    expect(w.lines.map((l) => JSON.parse(l))).toEqual([
      { event: "review_account_halted", scope: "account", hours: 333 },
      { event: "review_account_halted", scope: "taf", hours: 1 },
    ]);
    // The account's own halt holds its tafs: they aren't read one by one.
    expect(w.reads).not.toContain("t_play/taf_p");
    for (const l of w.lines) for (const id of ["t_play", "t_apple", "taf_a", "taf_b"]) expect(l).not.toContain(id);
  });

  it("counts a halt with no time from the first tick, and a taf held only by its account's halt never twice", async () => {
    const w = watch({ t_r: running, "t_r/taf_a": haltedAt(undefined), "t_r/taf_b": haltedAt("2026-12-16T10:00:00Z", false, true) }, { t_r: ["taf_a", "taf_b"] }, ["t_r"]);
    await w.run;
    expect(w.lines.map((l) => JSON.parse(l))).toEqual([{ event: "review_account_halted", scope: "taf", hours: 0 }]);
  });

  it("logs a halt it couldn't read, and goes on to the next review account", async () => {
    const w = watch({ t_ok: haltedAt("2026-12-16T13:00:00Z") }, {}, ["t_down", "t_ok"]);
    expect(await w.run).toEqual({ read: 1, halted: 1 });
    expect(w.lines.map((l) => JSON.parse(l))).toEqual([{ event: "review_halt_unread" }, { event: "review_account_halted", scope: "account", hours: 2 }]);
  });

  it("reads nothing with no review account listed, whatever the customers", async () => {
    const w = watch({}, { t_c: ["taf_c"] }, []);
    expect(await w.run).toEqual({ read: 0, halted: 0 });
    expect(w.reads).toEqual([]);
  });

  // The alarm counts lines by the event's name (infra/review-halt-alarm.sh): a name changed here and not there would leave
  // the alarm silent, so both are read from their sources.
  it("alarms on exactly the events the sweep logs, a turn of Coach's that was refused and a use from Brazil that wasn't kept, and on nothing a customer's halt logs", () => {
    const script = readFileSync(new URL("../../infra/review-halt-alarm.sh", import.meta.url), "utf8");
    const source = readFileSync(new URL("../src/cloud/haltwatch.ts", import.meta.url), "utf8");
    const alarmed = [...script.matchAll(/^\s+"([a-z_]+) [A-Za-z]+ [a-z-]+"$/gm)].map((m) => m[1]);
    const logged = [...source.matchAll(/event: "(review_[a-z_]+)"/g)].map((m) => m[1]);
    expect(alarmed).toEqual(["review_account_halted", "review_halt_unread", "coach_turn_refused", "access_record_failed", "front_door_left_out"]);
    expect([...new Set(logged)].sort()).toEqual(alarmed.filter((e) => e!.startsWith("review_")).sort());
    for (const [file, event] of [["handler", "coach_turn_refused"], ["access-record", "access_record_failed"], ["front-door", "front_door_left_out"]]) {
      expect(readFileSync(new URL(`../src/cloud/${file}.ts`, import.meta.url), "utf8"), event).toContain(`event: "${event}"`);
    }
    expect(alarmed).not.toContain("halt_set");
  });

  it("puts its filters on production's own log group", () => {
    const said = execFileSync("bash", [fileURLToPath(new URL("../../infra/review-halt-alarm.sh", import.meta.url)), "--dry-run"], { encoding: "utf8" });
    const groups = said.trim().split("\n").map((l) => / on (\S+): /.exec(l)?.[1]);
    expect(groups).toHaveLength(5);
    // The function's whole name, and none of aws.sh's own text: a filter on a log group that isn't there counts nothing.
    for (const group of groups) expect(group).toMatch(/^\/aws\/lambda\/[a-z]+(-[a-z]+)*$/);
  });

  it("runs on the tick, in a group of sweeps that write nothing it reads", () => {
    expect(SWEEPS.map(([n]) => n)).toContain("review_halts");
    expect(Object.entries(GROUPS).filter(([, names]) => names.includes("review_halts")).map(([g]) => g)).toEqual(["tick-2"]);
  });
});
