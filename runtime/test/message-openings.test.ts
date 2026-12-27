import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MESSAGE_OPENINGS, ownerWords } from "../src/cloud/improve.js";

/**
 * A message tafs cloud wrote something into has a part its person wrote, and the rest is no word of theirs: a stranger's
 * message at a door, a Card's figures. The chat shows that part, and kiff/agents holds an address or a figure to it, by the
 * same file (agent/testdata/message-openings.json there).
 */
describe("the person's part of a message tafs cloud opened", () => {
  const shared = JSON.parse(readFileSync(new URL("./fixtures/message-openings.json", import.meta.url), "utf8")) as
    { openings: string[]; cases: Array<{ name: string; sent: string; own: string }> };

  it("knows the openings that kiff/agents knows, each with a case", () => {
    expect([...MESSAGE_OPENINGS]).toEqual(shared.openings);
    for (const o of shared.openings) expect(shared.cases.some((c) => c.sent.startsWith(o)), o).toBe(true);
  });

  it.each(shared.cases)("$name", ({ sent, own }) => expect(ownerWords(sent)).toBe(own));
});
