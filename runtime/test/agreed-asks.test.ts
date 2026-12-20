import { describe, expect, it } from "vitest";
import { kiffAsksOf, requestedTools } from "../src/cloud/agreed-asks.js";

// The full (B), 20 Dec: every reader of a rules notice tells where KIFF asks each call from the same two halves, the session's own
// planque requests (read-only) and KIFF's classes, so the gate lines are true when served and the three texts stay one.
const call = (id: string, tools: unknown[]) => ({ kind: "tool_call", body: { tool: "planque", call_id: id, input: { action: "request", tools } } });
const result = (id: string, text: string) => ({ kind: "tool_result", body: { tool: "planque", call_id: id, text } });

describe("where KIFF asks each call, as every reader tells it (agreed-asks.ts)", () => {
  const tools = [
    { tool: "read_charge", name: "read_charge", read_only: true },
    { tool: "create_refund", name: "create_refund" },
    { tool: "list_charges", name: "list_charges", read_only: true },
  ];

  it("reads the tools of a request planque granted, with its grant's suffix, and nothing else", () => {
    expect(requestedTools([call("c1", tools), result("c1", "grt_k3zz0001 pending")])).toEqual([
      { tool: "read_charge", name: "read_charge", readOnly: true, suffix: "_k3zz" },
      { tool: "create_refund", name: "create_refund", readOnly: false, suffix: "_k3zz" },
      { tool: "list_charges", name: "list_charges", readOnly: true, suffix: "_k3zz" },
    ]);
    // Refused, or not answered yet: no grant, so nothing is read from it.
    expect(requestedTools([call("c1", tools), result("c1", "failed: no such provider")])).toEqual([]);
    expect(requestedTools([call("c1", tools)])).toEqual([]);
    // Only planque's own request: a chat line or another tool naming read_only counts for nothing.
    expect(requestedTools([{ kind: "tool_call", body: { tool: "web_read", call_id: "c2", input: { action: "request", tools } } }, result("c2", "grt_x")])).toEqual([]);
  });

  it("asks for a read-only tool KIFF classes money, by its KIFF name, and a fill or click; never a write or a plain read", () => {
    const requested = requestedTools([call("c1", [...tools, { tool: "browse_act", name: "browse_act" }]), result("c1", "grt_k3zz0001")]);
    const { asks, unknown } = kiffAsksOf(requested, new Map([["read_charge_k3zz", "money"], ["list_charges_k3zz", "read"], ["create_refund_k3zz", "money"]]));
    expect([...asks].sort()).toEqual(["browse_act", "read_charge"]);
    expect([...unknown]).toEqual([]);
  });

  it("tells nothing of a read-only tool when KIFF's list couldn't be read: unknown, never \"goes ahead\"", () => {
    const requested = requestedTools([call("c1", tools), result("c1", "grt_k3zz0001")]);
    const { asks, unknown } = kiffAsksOf(requested, undefined);
    expect([...asks]).toEqual([]);
    expect([...unknown].sort()).toEqual(["list_charges", "read_charge"]);
  });
});
