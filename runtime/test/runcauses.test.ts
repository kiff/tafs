import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { causeOf, isTestAccount, readFailed, runEndedLine, runStop, STUCK_MS, summary, TEST_ACCOUNTS, toolName } from "../src/cloud/runcauses.js";

const NOW = new Date("2026-12-10T22:00:00Z");
const run = (r: Record<string, unknown>) => ({ status: "COMPLETED", created: "2026-12-10T20:00:00Z", updated: "2026-12-10T20:05:00Z", ...r }) as Parameters<typeof causeOf>[0];

describe("why a run didn't run to done, as codes and tool names only", () => {
  it("leaves a run that ran to done, or that is still well within its time, out", () => {
    expect(causeOf(run({}), "cloud", NOW)).toBeUndefined();
    expect(causeOf(run({ status: "RUNNING", updated: new Date(NOW.getTime() - STUCK_MS + 1000).toISOString() }), "cloud", NOW)).toBeUndefined();
  });

  it("names an error's code, a stuck run, a waiting run's state and what it waits on, the tools that failed, and the browser", () => {
    expect(causeOf(run({ status: "ERROR", code: "ai_unavailable", error: "The AI provider isn't serving: Rae's words" }), "none", NOW)).toBe("ERROR ai_unavailable browser=none");
    expect(causeOf(run({ status: "RUNNING", updated: "2026-12-10T20:00:00Z" }), "chrome", NOW)).toBe("RUNNING stuck browser=chrome");
    // Stopped at the account's sum before a plan: which part of it, and a reason not on the list as `other`.
    expect(runEndedLine("COMPLETED", { stop: "cost_cap", stop_why: "allowance_used" })).toEqual({ event: "run_ended", status: "COMPLETED", code: "allowance_used" });
    expect(runEndedLine("COMPLETED", { stop: "cost_cap", stop_why: "Rae's words" })).toEqual({ event: "run_ended", status: "COMPLETED", code: "other" });
    expect(runEndedLine("COMPLETED", { stop: "cost_cap" })).toEqual({ event: "run_ended", status: "COMPLETED", code: "cost_cap" });
    expect(causeOf(run({ status: "PAUSED", state: "needs_you", reason: "Rae couldn't open the page",
      requirements: [{ call_id: "c1", tool: "browser_act", kind: "card", input: { text: "my address" }, operation: "x", expires: "" }, { call_id: "c2", tool: "send", input: {}, operation: "x", expires: "", answered: "yes" }] }), "chrome", NOW))
      .toBe("PAUSED needs_you needs=other:card browser=chrome");
    expect(causeOf(run({ status: "PAUSED", requirements: [{ call_id: "c1", tool: "browse_act_hxqb", kind: "card", input: {}, operation: "x", expires: "" }] }), "chrome", NOW))
      .toBe("PAUSED needs=browse_act:card browser=chrome");
    expect(causeOf(run({ tally: { browse_open_hxqb: { sent: 1 }, browse_read_hxqb: { failed: 2 }, connector_00f38d6201a17acf6cf1d48e2f6ca714: { refused: 1 } } }), "cloud", NOW))
      .toBe("COMPLETED at=browse_read(failed)+connector_00f38d6201a17acf6cf1d48e2f6ca714(refused) browser=cloud");
  });

  it("prints only values from its closed lists, anything else as other: never an error's words, a reason or a connector's tool", () => {
    const c = causeOf(run({ status: "CANCELLED", stop: "the person said stop to Rae", state: "needs_you", reason: "Rae couldn't sign in to ana@example.com", error: "secret words",
      tally: { "send_to_ana@example.com": { failed: 1 }, constructor: { refused: 1 } } }), "cloud", NOW)!;
    expect(c).toBe("CANCELLED other needs_you at=other(failed)+other(refused) browser=cloud");
    expect(c).not.toMatch(/Rae|ana|secret|example/);
    expect(causeOf(run({ status: "WEIRD", code: "ai_limit_account2", state: "sleeping" }), "none", NOW)).toBe("other other other browser=none");
  });

  it("names a tool only from the known lists", () => {
    expect(["browse_act", "browse_pay_vqdf", "browse_payment_vqdf", "taf_run", "connector_00f38d6201a17acf6cf1d48e2f6ca714", "browse_act_toolong", "my_mcp_tool", "toString"].map(toolName))
      .toEqual(["browse_act", "browse_pay", "browse_payment", "taf_run", "connector_00f38d6201a17acf6cf1d48e2f6ca714", "other", "other", "other"]);
  });

  it("is run on a test account alone, named by its id's sha256", () => {
    expect(TEST_ACCOUNTS.every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(isTestAccount("t_someone")).toBe(false);
    expect(isTestAccount("")).toBe(false);
    const list = [createHash("sha256").update("t_test").digest("hex")];
    expect(isTestAccount("t_test", list)).toBe(true);
    expect(isTestAccount("t_someone", list)).toBe(false);
    expect(isTestAccount("t_test ", list)).toBe(false);
  });

  it("gives the runs list and the run's end log only values from the closed lists: an unknown status, code or state is other", () => {
    expect(runStop(run({ status: "WEIRD", code: "new_code_from_agents" }))).toEqual({ status: "other", code: "other" });
    expect(runStop(run({ status: "ERROR", stop: "turn_cap" }))).toEqual({ status: "ERROR", code: "turn_cap" });
    expect(runStop(run({ status: "COMPLETED" }))).toEqual({ status: "COMPLETED" });
    expect(runEndedLine("ERROR", { code: "new_code_from_agents", state: "sleeping" } as never)).toEqual({ event: "run_ended", status: "ERROR", code: "other", state: "other" });
  });

  // Invariant: the runs read checks the account against TEST_ACCOUNTS before any read of the table or kiff/agents
  it("checks the account before any read, in the script itself", () => {
    const src = readFileSync(new URL("../scripts/runs-read.ts", import.meta.url), "utf8");
    const gate = src.indexOf("if (!isTestAccount(account)) throw");
    expect(gate).toBeGreaterThan(0);
    for (const read of ["new GetItemCommand(", "agents.runs("]) expect(src.indexOf(read)).toBeGreaterThan(gate);
  });

  it("says a failed read as one fixed line, never the error's words", () => {
    const err = Object.assign(new Error("GET /agents/taf-aaaa/runs for t_acme failed"), { status: 403 });
    expect(readFailed("agents", err)).toBe("read_failed: agents 403");
    expect(readFailed("dynamo", new Error("table tafs#t_acme"))).toBe("read_failed: dynamo");
    expect(readFailed("agents", { status: "t_acme" })).toBe("read_failed: agents");
  });

  it("logs a run's end with values from the closed lists alone, never a reason", () => {
    expect(runEndedLine("ERROR", { code: "ai_unavailable", state: "needs_you", reason: "Rae's words" } as never)).toEqual({ event: "run_ended", status: "ERROR", code: "ai_unavailable", state: "needs_you" });
    expect(runEndedLine("COMPLETED")).toEqual({ event: "run_ended", status: "COMPLETED" });
    expect(runEndedLine("Rae's run", { stop: "she said stop" } as never)).toEqual({ event: "run_ended", status: "other", code: "other" });
    expect(JSON.stringify(runEndedLine("ERROR", { reason: "free text" } as never))).not.toContain("free");
  });

  it("counts by cause, most first, then the runs that ran to done", () => {
    const err = run({ status: "ERROR", code: "ai_limit_account" });
    expect(summary([{ run: err, way: "cloud" }, { run: err, way: "cloud" }, { run: run({ status: "ERROR" }), way: "chrome" }, { run: run({}), way: "none" }], NOW))
      .toEqual(["2 × ERROR ai_limit_account browser=cloud", "1 × ERROR browser=chrome", "1 ran to done or are still going, of 4"]);
  });
});
