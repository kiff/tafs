import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { holdsStrongRightToLeft } from "../src/cloud/push.js";

// contracts/unicode/bidi-r-al.json: the code points of bidi class R or AL, as sorted [first, last] ranges. push.ts finds a
// code point in them by a binary search, so each range's two ends, and the code point either side of it, are where an
// off-by-one would hide. Every one of them is tried here against the table read as a plain list.
// Plants: `cp >= last` or `cp <= first` in the search each fail here.
const table = JSON.parse(readFileSync(new URL("../../contracts/unicode/bidi-r-al.json", import.meta.url), "utf8")) as { ranges: Array<[number, number]> };
const inTable = (cp: number) => table.ranges.some(([first, last]) => first <= cp && cp <= last);

describe("the bidi class R and AL lookup (push.ts), at every range's ends", () => {
  it("reads the table's ranges as sorted and apart", () => {
    // 55 at Unicode 15.1: the right-to-left blocks are whole, their unassigned code points in them by @missing.
    expect(table.ranges.length).toBeGreaterThan(40);
    expect(inTable(0x05d0) && inTable(0x0627) && inTable(0x05c8) && !inTable(0x0660)).toBe(true);
    table.ranges.forEach(([first, last], i) => {
      expect(first).toBeLessThanOrEqual(last);
      if (i > 0) expect(first).toBeGreaterThan((table.ranges[i - 1] as [number, number])[1] + 1);
    });
  });

  it("finds each range's first and last code point, and neither neighbour outside it", () => {
    const wrong: string[] = [];
    for (const [first, last] of table.ranges) {
      for (const cp of [first - 1, first, first + 1, last - 1, last, last + 1]) {
        if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) continue;
        if (holdsStrongRightToLeft(String.fromCodePoint(cp)) !== inTable(cp)) wrong.push(`U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
