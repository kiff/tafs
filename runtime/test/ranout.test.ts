import { describe, expect, it } from "vitest";
import { type LapsedHeld, RAN_OUT_MS, ranOutOf } from "../src/cloud/ranout.js";

const NOW = new Date("2026-12-26T08:00:00Z");
const TAFS = [{ id: "taf-rae", name: "Rae", kiffAgent: "rae" }, { id: "taf-old", name: "Old", kiffAgent: "" }];
const one = (over: Partial<LapsedHeld> = {}): LapsedHeld => ({ id: "exc_1", subject: "rae", action: "create_event", title: "Create an event", status: "expired",
  created_at: "2026-12-26T06:01:00Z", expires_at: "2026-12-26T06:11:00Z", parameters: { count: 1 }, ...over });

describe("A question that ran out", () => {
  it("says what it was, when it was asked, when it ran out, and that nothing was done", () => {
    expect(ranOutOf([one()], [], TAFS, NOW)).toEqual([{ id: "exc_1", taf: { id: "taf-rae", name: "Rae" }, title: "Create an event",
      asked: "2026-12-26T06:01:00.000Z", ran_out: "2026-12-26T06:11:00.000Z", nothing: "done" }]);
    expect(ranOutOf([one({ moves: { words: "€120.00" } })], [], TAFS, NOW)[0]).toMatchObject({ nothing: "paid" });
    // No figure and no argument of the old question goes with it.
    expect(JSON.stringify(ranOutOf([one({ moves: { words: "€120.00" }, parameters: { amount: 12000 } })], [], TAFS, NOW))).not.toMatch(/120|parameters/);
  });

  // Attack: a question that's still open, or was answered, stands under "Nothing was done".
  it("shows only what KIFF calls expired, and whose time has passed", () => {
    for (const over of [{ status: "held" }, { status: "approved" }, { status: "unavailable" }, { status: undefined }, { expires_at: "2026-12-26T08:00:01Z" }, { expires_at: undefined }, { expires_at: "soon" }, { created_at: undefined }])
      expect(ranOutOf([one(over)], [], TAFS, NOW), JSON.stringify(over)).toEqual([]);
  });

  it("stays a week, and no longer", () => {
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    expect(ranOutOf([one({ created_at: at(RAN_OUT_MS), expires_at: at(RAN_OUT_MS - 1000) })], [], TAFS, NOW)).toHaveLength(1);
    expect(ranOutOf([one({ created_at: at(RAN_OUT_MS + 9000), expires_at: at(RAN_OUT_MS) })], [], TAFS, NOW)).toEqual([]);
  });

  it("leaves out a taf that's gone, a currency's ask, and one nobody can name", () => {
    for (const over of [{ subject: "gone" }, { subject: "" }, { kind: "card_unit" }, { title: " " }, { id: undefined }])
      expect(ranOutOf([one(over)], [], TAFS, NOW), JSON.stringify(over)).toEqual([]);
  });

  // Attack: a taf asks each hour for one refund; by morning ten rows offer to do it, and each "Do it now" does.
  it("shows one row for the same work asked again, and none while it waits", () => {
    const again = one({ id: "exc_2", created_at: "2026-12-26T07:01:00Z", expires_at: "2026-12-26T07:11:00Z" });
    expect(ranOutOf([one(), again], [], TAFS, NOW).map((r) => r.id)).toEqual(["exc_2"]);
    expect(ranOutOf([one(), again], [one({ id: "exc_3", status: "held" })], TAFS, NOW)).toEqual([]);
    const other = one({ id: "exc_4", parameters: { count: 2 } });
    expect(ranOutOf([one(), other], [], TAFS, NOW).map((r) => r.id)).toEqual(["exc_1", "exc_4"]);
  });
});
