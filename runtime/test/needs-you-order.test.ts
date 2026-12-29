import { describe, expect, it } from "vitest";
import { needsYouOrder } from "../src/cloud/needs-you-order.js";

describe("Needs you's one order", () => {
  it("puts the newest first whatever its list, then what has no time in the order it came, each once", () => {
    const out = needsYouOrder([
      { list: "your_steps", id: "ho_1", since: "2026-11-16T07:00:00Z" },
      { list: "sign_ins", id: "g_signin" },
      { list: "kiff_held", id: "h_2", since: "2026-11-16T09:00:00Z" },
      { list: "coach_waiting", id: "s_3", since: "2026-11-16T08:00:00Z" },
      { list: "reconnects", id: "r_1" },
      { list: "kiff_held", id: "h_2", since: "2026-11-16T09:00:00Z" },
      { list: "refusals", id: "", since: "2026-11-16T10:00:00Z" },
    ]);
    expect(out).toEqual([
      { list: "kiff_held", id: "h_2" },
      { list: "coach_waiting", id: "s_3" },
      { list: "your_steps", id: "ho_1" },
      { list: "sign_ins", id: "g_signin" },
      { list: "reconnects", id: "r_1" },
    ]);
  });

  it("tells apart the same id in two lists", () => {
    const out = needsYouOrder([{ list: "your_turns", id: "hand_1", since: "2026-11-16T07:00:00Z" }, { list: "held_sends", id: "hand_1", since: "2026-11-16T08:00:00Z" }]);
    expect(out).toEqual([{ list: "held_sends", id: "hand_1" }, { list: "your_turns", id: "hand_1" }]);
  });
});
