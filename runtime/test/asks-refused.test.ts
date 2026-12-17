import { describe, expect, it } from "vitest";
import { askRefusedOff, ASK_REFUSED } from "../src/cloud/approval.js";

// KIFF asks the owner before some calls (its draft says gate "asks": an unreviewed irreversible call, a money-class call),
// and holds that ask only where a Card covering the call comes home (on_exceed "owner"). Beside a Card set to refuse alone,
// the ask is refused, so every call is: the lead-triage taf's board read, 16 Dec, refused as class_asks_owner on a reads Card.
const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
const card = (on_exceed: string, grants: unknown[]) => ({ id: "c", subject: "agt_t", domain: "gateway", on_exceed, grants, aggregates: [guard] });
const boards = { action: "trello_list_boards", tool_class: "irreversible", gate: "asks" };

describe("a Card that would refuse KIFF's ask", () => {
  it("refuses a call KIFF asks the owner for, on a Card set to refuse", () => {
    expect(askRefusedOff([card("refuse", [boards, { action: "trello_get_card", tool_class: "read" }])])).toEqual({ tool: "trello_list_boards" });
  });

  it("signs it where a Card covering the call holds it for the owner", () => {
    expect(askRefusedOff([card("owner", [boards])])).toBeUndefined();
    // Every Card covering a call applies (KIFF's mandate Request): one set to refuse refuses the ask, whatever another
    // that comes home would do, so the call goes only on Cards that all come home.
    expect(askRefusedOff([card("refuse", [boards]), card("owner", [boards])])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([card("owner", [boards]), card("owner", [boards])])).toBeUndefined();
  });

  // KIFF reads a Card with no on_exceed, or one it doesn't know, as refusing: it doesn't come home, so its ask is refused.
  it("refuses the ask on a Card with no on_exceed, or one KIFF doesn't know, as KIFF reads it", () => {
    const { on_exceed: _none, ...bare } = card("owner", [boards]);
    expect(askRefusedOff([bare])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([card("", [boards])])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([card("later", [boards])])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([bare, card("owner", [boards])])).toEqual({ tool: "trello_list_boards" });
  });

  it("reads only KIFF's own word on the grant: a call KIFF runs, or closes, asks nothing", () => {
    expect(askRefusedOff([card("refuse", [{ action: "trello_get_card", tool_class: "read" }])])).toBeUndefined();
    expect(askRefusedOff([card("refuse", [{ ...boards, gate: "runs" }])])).toBeUndefined();
    expect(askRefusedOff([card("refuse", [{ ...boards, gate: undefined }])])).toBeUndefined();
  });

  it("counts a tool that asks only on the calls that don't hand out access, as KIFF's draft says it", () => {
    const share = { action: "drive_share_x1y2", tool_class: "write", gate_why: "access", gate_else: "asks" };
    expect(askRefusedOff([card("refuse", [share])])).toEqual({ tool: "drive_share_x1y2" });
    expect(askRefusedOff([card("refuse", [{ ...share, gate_else: "runs" }])])).toBeUndefined();
  });

  it("tells Coach the fix in the Card's own terms", () => {
    expect(ASK_REFUSED("trello_list_boards")).toContain('only on Cards whose on_exceed is "owner": every Card covering a call applies');
    expect(ASK_REFUSED("trello_list_boards")).toContain("trello_list_boards");
  });
});
