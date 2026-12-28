import { describe, expect, it } from "vitest";
import { atMost } from "../src/cloud/at-most.js";

const settle = () => new Promise((r) => setImmediate(r));

describe("atMost", () => {
  it("starts no more than its number at once, the next in line as one ends, in the order they're given", async () => {
    const read = atMost(2);
    const started: number[] = [], end: Array<() => void> = [];
    const all = Promise.all([0, 1, 2, 3].map((n) => read(() => new Promise<number>((r) => { started.push(n); end[n] = () => r(n * 10); }))));
    await settle();
    expect(started).toEqual([0, 1]);
    end[1]!();
    await settle();
    expect(started).toEqual([0, 1, 2]);
    end[0]!();
    await settle();
    expect(started).toEqual([0, 1, 2, 3]);
    end[2]!(); end[3]!();
    expect(await all).toEqual([0, 10, 20, 30]);
  });

  it("gives a read's error to who asked, and its place to the next", async () => {
    const read = atMost(1);
    const failed = read(async () => { throw new Error("down"); });
    const threw = read((() => { throw new Error("at once"); }) as () => Promise<number>);
    const next = read(async () => "read");
    await expect(failed).rejects.toThrow("down");
    await expect(threw).rejects.toThrow("at once");
    expect(await next).toBe("read");
  });
});
