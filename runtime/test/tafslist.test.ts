import { describe, expect, it } from "vitest";
import { bytesOf, fitTafs, versionsForAChange } from "../src/cloud/tafslist.js";

describe("Coach's list of an account's tafs (docs/coach.md)", () => {
  const tafs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `taf-${i}`, name: `Taf number ${i}` }));

  it("reads the tafs it shows and at most ten more, of 200", async () => {
    const read: string[] = [];
    const fit = await fitTafs(tafs(200), async (t) => { read.push(t.id); return { ...t, does: "x".repeat(400) }; }, 10_000);
    expect(fit.whole.length).toBeGreaterThan(3);
    expect(fit.whole.length + fit.others.length + fit.notShown).toBe(200);
    expect(read.length).toBeLessThanOrEqual(fit.whole.length + 10);
    // Those it read are the first ones, each once.
    expect(read).toEqual(tafs(read.length).map((t) => t.id));
  });

  it("shows the first whole though it's longer than all the room, and no other beside it", async () => {
    const fit = await fitTafs(tafs(3), async (t) => ({ ...t, does: "x".repeat(2_000) }), 1_000);
    expect(fit.whole.map((t) => t.id)).toEqual(["taf-0"]);
    expect(bytesOf(fit.whole[0])).toBeGreaterThan(1_000);
    expect(fit).toMatchObject({ others: [], notShown: 2 });
  });

  it("keeps the version that waits for its yes beside a newer one that was declined", () => {
    const made = [1, 2, 3, 4, 5, 6].map((n) => ({ n, live: n === 2 }));
    const kept = versionsForAChange(made, { pending: 4, declined: (n) => n === 5 || n === 6 });
    // The one before the live one, the live one, the one that waits, and the newest, which was declined.
    expect(kept.map((v) => v.n)).toEqual([1, 2, 4, 6]);
  });
});
