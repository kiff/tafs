import { describe, expect, it } from "vitest";
import { EARLY_EVENT_KEPT_MS } from "../src/cloud/doors/doors.js";
import { HOLD, keptUntil } from "../src/cloud/doors/hold.js";

// The periods tafs Privacy states for an app's event, pinned to the code that keeps them. Changing one of these
// changes what the page promises: change the page in the same release, in every language, then this test.
describe("the periods tafs Privacy states (App events)", () => {
  it("an event that comes before the taf is ready to read it waits up to 10 minutes", () => {
    expect(EARLY_EVENT_KEPT_MS).toBe(10 * 60_000);
  });

  it("one that comes with no credits, or while the taf waits for AI consent, waits up to 48 hours", () => {
    expect(HOLD.hours).toBe(48);
  });

  it("then is said unanswered and deleted within a day after", () => {
    const at = "2026-12-07T12:00:00.000Z";
    expect(keptUntil(at).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });
});
