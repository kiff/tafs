import { describe, expect, it } from "vitest";
import { AgentsError, type Run } from "../src/cloud/agents.js";
import { doorSteerFrom, doorSteerOn, ownerRunAtWork, steerRefused, tookSteer, untakenSteer } from "../src/cloud/doors/steer.js";

const run = (id: string, status: Run["status"], who?: Run["requester"]): Run =>
  ({ id, agent: "taf-a", session: "s1", status, cost_micro_usd: 0, turns: 0, created: "2026-10-24T09:00:00Z", updated: "2026-10-24T09:00:00Z", ...(who ? { requester: who } : {}) }) as Run;

describe("the owner's door message to their run at work: the switch and the run", () => {
  it("is off unless TAFS_DOOR_STEER is on, and on for the listed accounts only when a list is set", () => {
    expect(doorSteerOn(doorSteerFrom({}), "t_a")).toBe(false);
    expect(doorSteerOn(doorSteerFrom({ TAFS_DOOR_STEER: "yes" }), "t_a")).toBe(false);
    expect(doorSteerOn(doorSteerFrom({ TAFS_DOOR_STEER: "on" }), "t_a")).toBe(true);
    const some = doorSteerFrom({ TAFS_DOOR_STEER: "on", TAFS_DOOR_STEER_TENANTS: " t_a ; t_b;" });
    expect(some).toEqual({ on: true, tenants: ["t_a", "t_b"] });
    expect(doorSteerOn(some, "t_b")).toBe(true);
    expect(doorSteerOn(some, "t_c")).toBe(false);
    // A list alone turns nothing on.
    expect(doorSteerOn(doorSteerFrom({ TAFS_DOOR_STEER_TENANTS: "t_a" }), "t_a")).toBe(false);
    expect(doorSteerOn(undefined, "t_a")).toBe(false);
  });

  it("takes the owner's newest run at work, never a paused or ended one, a door's, or another member's", () => {
    const me = { kind: "member" as const, id: "u_ana" };
    const runs = [
      run("r1", "RUNNING", { kind: "member", id: "u_max" }),
      run("r2", "PAUSED", me),
      run("r3", "RUNNING", { kind: "door", id: "u_ana" }),
      run("r4", "COMPLETED", me),
      run("r5", "PENDING", me),
      run("r6", "RUNNING", me),
    ];
    expect(ownerRunAtWork(runs, "u_ana")?.id).toBe("r5");
    expect(ownerRunAtWork(runs.slice(0, 4), "u_ana")).toBeUndefined();
    expect(ownerRunAtWork([run("r7", "RUNNING")], "u_ana")).toBeUndefined();
  });

  it("reads whether the run took its message by its key, and what it never took", () => {
    const r = { steering: [{ text: "first", at: "x", taken: true, key: "k1" }, { text: "second", at: "y", key: "k2" }] };
    expect(tookSteer(r, "k1")).toBe(true);
    expect(tookSteer(r, "k2")).toBe(false);
    expect(tookSteer(r, "k3")).toBe(false);
    expect(untakenSteer(r, "k2")).toBe("second");
    expect(untakenSteer(r, "k1")).toBeUndefined();
    // A kiff/agents that keeps no key: taken when the same words were.
    expect(tookSteer({ steering: [{ text: "first", at: "x", taken: true }] }, "k1", "first")).toBe(true);
    expect(tookSteer({ steering: [{ text: "first", at: "x", taken: true }] }, "k1", "other")).toBe(false);
    expect(tookSteer({}, "k1")).toBe(false);
  });

  it("starts its own run on a refusal that means the run won't take it, never on any other error", () => {
    expect(steerRefused(new AgentsError(409, "the run has ended", undefined, "run_ended"))).toBe(true);
    expect(steerRefused(new AgentsError(409, "full", undefined, "steering_full"))).toBe(true);
    expect(steerRefused(new AgentsError(404, "gone"))).toBe(true);
    expect(steerRefused(new AgentsError(502, "down"))).toBe(false);
    expect(steerRefused(new Error("down"))).toBe(false);
  });
});
