import { describe, expect, it } from "vitest";
import { doItNow, type LapsedHeld, RAN_OUT_MS, ranOutOf } from "../src/cloud/ranout.js";

const NOW = new Date("2026-12-26T08:00:00Z");
const TAFS = [{ id: "taf-rae", name: "Rae", kiffAgent: "rae" }, { id: "taf-old", name: "Old", kiffAgent: "" }];
/** As KIFF writes a closed call (kiff/cloud held_words.go withHeldWords): `entity_id` is the call's own id, new on each ask. */
const one = (over: Partial<LapsedHeld> = {}): LapsedHeld => ({ id: "exc_1", subject: "rae", action: "create_event", title: "Create an event", status: "expired",
  created_at: "2026-12-26T06:01:00Z", expires_at: "2026-12-26T06:11:00Z", arguments: { day: "2027-01-15", kiff_operation_id: `op-${over.id ?? "exc_1"}`, kiff_about: "School trip" }, ...({ entity_id: `call-${over.id ?? "exc_1"}` } as object), ...over });
const MONEY = { amount_text: "€180.00", moves: { read: true, minor: 18000, currency: "EUR", scale: 2, text: "€180.00" } };

describe("A question that ran out", () => {
  it("says what it was, when it was asked, when it ran out, and that nothing was done", () => {
    expect(ranOutOf([one()], [], TAFS, NOW)).toEqual([{ id: "exc_1", taf: { id: "taf-rae", name: "Rae" }, title: "Create an event",
      asked: "2026-12-26T06:01:00.000Z", ran_out: "2026-12-26T06:11:00.000Z", nothing: "done", drawn_in: "chat" }]);
    // How much and what for, as the question showed them (the drawing: "Take a deposit of €180? From Marta Ruiz, for the boiler on Friday").
    const deposit = ranOutOf([one({ ...MONEY, title: "Take a deposit", taf_about: " From Marta Ruiz,\n for the boiler " })], [], TAFS, NOW)[0]!;
    expect(deposit).toMatchObject({ title: "Take a deposit", amount: "€180.00", about: "From Marta Ruiz, for the boiler", nothing: "paid" });
    // Money KIFF couldn't read is still money, with no figure said.
    expect(ranOutOf([one({ moves: { read: false } })], [], TAFS, NOW)[0]).toEqual(expect.objectContaining({ nothing: "paid" }));
    expect(ranOutOf([one({ moves: { read: false } })], [], TAFS, NOW)[0]).not.toHaveProperty("amount");
    // No argument is served, and nothing of the figure goes with "Do it now".
    expect(JSON.stringify(deposit)).not.toMatch(/kiff_|2027-01-15|minor/);
    expect(doItNow(deposit, "Do it now")).not.toMatch(/180|Marta/);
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
    const other = one({ id: "exc_4", arguments: { day: "2027-01-16" } });
    expect(ranOutOf([one(), other], [], TAFS, NOW).map((r) => r.id)).toEqual(["exc_1", "exc_4"]);
    // Its arguments gone: by the taf's words and the amount; and with neither, two that may differ both stand.
    const bare = (id: string, over: Partial<LapsedHeld>) => one({ id, arguments: undefined, ...over });
    const ids = (a: Partial<LapsedHeld>, b: Partial<LapsedHeld>) => ranOutOf([bare("exc_1", a), bare("exc_2", b)], [], TAFS, NOW).length;
    expect(ids({ ...MONEY, taf_about: "Marta" }, { ...MONEY, taf_about: "Marta" })).toBe(1);
    expect(ids({ ...MONEY, taf_about: "Marta" }, { ...MONEY, taf_about: "Luis" })).toBe(2);
    expect(ids({ ...MONEY }, { ...MONEY })).toBe(2);
  });
});
