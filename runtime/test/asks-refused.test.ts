import { describe, expect, it } from "vitest";
import { askCovering, askRefusedOff, ASK_REFUSED } from "../src/cloud/approval.js";

// KIFF asks the owner before some calls (its draft says gate "asks": an unreviewed irreversible call, a money-class call),
// and holds that ask on a Card covering the call that comes home (on_exceed "owner"); a Card set to refuse beside it takes no
// ask (kiff/cloud#690, mandate withOwnerAsk). Where every covering Card is set to refuse, the ask is refused, so every call
// is: the lead-triage taf's board read, 16 Dec, refused as class_asks_owner on a reads Card.
const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
const card = (on_exceed: string, grants: unknown[]) => ({ id: "c", subject: "agt_t", domain: "gateway", on_exceed, grants, aggregates: [guard] });
const boards = { action: "trello_list_boards", tool_class: "irreversible", gate: "asks" };

describe("a Card that would refuse KIFF's ask", () => {
  // The owner's (d), 21 Dec (kiff/cloud#879): a refund capped per call and counted once per charge, for ever, is bounded, so
  // KIFF serves its gate "limits" on such a refusing Card, on the accounts it names. tafs cloud reads KIFF's served gate alone:
  // that Card is signed with no ask_refused, and where KIFF still serves "asks" (another account) it is refused as before.
  it("follows KIFF's served gate for a refund capped per call and counted once per charge", () => {
    const onceACharge = { quantity: "count", limit: 1, window: "lifetime", per: "charge", origin: "data" };
    const refunds = (gate: string) => ({ ...card("refuse", [{ action: "create_refund_k3", tool_class: "money", gate, per_action_max: [{ quantity: "sum(amount)", max: 500 }] }]), aggregates: [guard, onceACharge] });
    expect(askRefusedOff([refunds("limits")])).toBeUndefined();
    expect(askRefusedOff([refunds("asks")])).toEqual({ tool: "create_refund_k3" });
  });

  it("refuses a call KIFF asks the owner for, on a Card set to refuse", () => {
    expect(askRefusedOff([card("refuse", [boards, { action: "trello_get_card", tool_class: "read" }])])).toEqual({ tool: "trello_list_boards" });
  });

  it("signs it where a Card covering the call holds it for the owner", () => {
    expect(askRefusedOff([card("owner", [boards])])).toBeUndefined();
    // A Card that comes home takes KIFF's ask, and one set to refuse beside it takes none (kiff/cloud#690): a money tool's
    // held Card beside its ceilings, as the owner's rules give them (the Setup Eval 49973540407), in either order.
    expect(askRefusedOff([card("refuse", [boards]), card("owner", [boards])])).toBeUndefined();
    expect(askRefusedOff([card("owner", [boards]), card("refuse", [boards])])).toBeUndefined();
    // Only for the tool the Card that comes home covers: another tool on the Card set to refuse alone is still refused.
    const sync = { action: "trello_sync", tool_class: "irreversible", gate: "asks" };
    expect(askRefusedOff([card("refuse", [boards, sync]), card("owner", [boards])])).toEqual({ tool: "trello_sync" });
    expect(askRefusedOff([card("owner", [boards]), card("owner", [boards])])).toBeUndefined();
  });

  // KIFF reads a Card with no on_exceed, or one it doesn't know, as refusing: it doesn't come home, so its ask is refused.
  it("refuses the ask on a Card with no on_exceed, or one KIFF doesn't know, as KIFF reads it", () => {
    const { on_exceed: _none, ...bare } = card("owner", [boards]);
    expect(askRefusedOff([bare])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([card("", [boards])])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([card("later", [boards])])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([bare, card("later", [boards])])).toEqual({ tool: "trello_list_boards" });
    expect(askRefusedOff([bare, card("owner", [boards])])).toBeUndefined();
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
    expect(ASK_REFUSED("trello_list_boards")).toContain('Add "trello_list_boards" to a Card whose on_exceed is "owner", beside the Cards there');
    // Never an instruction to take the tool off a Card set to refuse: that Card may be the owner's agreed limit.
    expect(ASK_REFUSED("trello_list_boards")).not.toContain("only on Cards");
    expect(ASK_REFUSED("trello_list_boards")).toContain("keeps refusing what goes past its own figures");
    expect(ASK_REFUSED("trello_list_boards")).toContain("trello_list_boards");
  });
});

// Bench 13, 20 Dec: ask_refused came back after Coach's redraft, and the trace couldn't show the drawn Cards. The refusal
// logs each Card covering the tool, by id, on_exceed and gate: ids and codes only.
describe("the Cards behind an ask refused", () => {
  it("names each Card covering the tool, by id, on_exceed and gate, and nothing else", () => {
    const cards = [card("refuse", [boards]), { ...card("owner", [{ action: "trello_get_card", gate: "none" }]), id: "c2" }, { ...card("refuse", [boards]), id: "c3", aggregates: [{ quantity: "count", window: "calendar_day", limit: 50 }] }];
    expect(askCovering(cards, "trello_list_boards")).toEqual([{ card: "c", on_exceed: "refuse", gate: "asks" }, { card: "c3", on_exceed: "refuse", gate: "asks" }]);
    expect(JSON.stringify(askCovering(cards, "trello_list_boards"))).not.toContain("50");
  });
});
