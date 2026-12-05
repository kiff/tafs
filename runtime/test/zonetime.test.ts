import { describe, expect, it } from "vitest";
import { coachTool, type Deps } from "../src/cloud/handler.js";
import { isoIn, offsetIn } from "../src/cloud/zonetime.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

describe("a moment in a zone, its offset written in (zonetime.ts)", () => {
  it("writes the offset the zone has on that day, summer time included", () => {
    const winter = new Date("2026-12-05T16:00:12Z");
    expect(isoIn(winter, "Europe/Paris")).toBe("2026-12-05T17:00:12+01:00");
    expect(isoIn(new Date("2026-07-05T16:00:12Z"), "Europe/Paris")).toBe("2026-07-05T18:00:12+02:00");
    expect(isoIn(winter, "Asia/Kolkata")).toBe("2026-12-05T21:30:12+05:30");
    expect(isoIn(winter, "America/New_York")).toBe("2026-12-05T11:00:12-05:00");
    expect(isoIn(winter, "UTC")).toBe("2026-12-05T16:00:12+00:00");
    expect(isoIn(new Date("2026-12-05T23:30:00Z"), "Europe/Paris")).toBe("2026-12-06T00:30:00+01:00");
    expect(offsetIn(winter, "Europe/Paris")).toBe("+01:00");
  });

  it("names the same moment: read back, it's the instant it was", () => {
    const d = new Date("2026-03-29T00:59:59Z");
    for (const zone of ["Europe/Paris", "Australia/Lord_Howe", "America/St_Johns", "Pacific/Kiritimati"]) {
      expect(new Date(isoIn(d, zone)).getTime()).toBe(d.getTime());
    }
  });
});

describe("Coach reads the time now in the account's zone (tafs_state)", () => {
  const T = "t_acme";
  const clock = new Date("2026-12-05T16:18:03Z");
  const deps = (): Deps => ({
    agents: fakeAgents(() => clock).api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: memoryTafs(), names: memoryNames(), slots: memorySlots(),
    claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const }, forward: async () => undefined, fetch: (async () => new Response("{}", { status: 404 })) as typeof fetch,
    now: () => clock, coach: memoryCoach(() => clock), kiffBase: "https://api.test", events: { add: async () => undefined, list: async () => [] },
  });
  const coachCall = { tenant: T, coach: "setup-acme", notify: () => ({ url: "https://tafs.test/v1/runs/ended", ref: "r" }) };
  type State = { now: { zone: string; offset: string; at: string } };

  it("with the zone tafs cloud kept for the account and that zone's offset today", async () => {
    const d = deps();
    await d.coach!.put(`${T}#account-zone`, { zone: "Europe/Paris", at: clock.toISOString() }, new Date(clock.getTime() + 3600_000));
    const state = await coachTool("tafs_state", {}, coachCall, d) as State;
    expect(state.now).toEqual({ zone: "Europe/Paris", offset: "+01:00", at: "2026-12-05T17:18:03+01:00" });
  });

  it("in UTC, said so, when no zone was kept", async () => {
    const state = await coachTool("tafs_state", {}, coachCall, deps()) as State;
    expect(state.now).toEqual({ zone: "UTC", offset: "+00:00", at: "2026-12-05T16:18:03+00:00" });
  });
});
