import { describe, expect, it, vi } from "vitest";
import { currentTrace, outgoingTraceparent, parseTraceparent, withTrace } from "../src/cloud/trace.js";
import { Agents } from "../src/cloud/agents.js";
import { handle, type HTTPEvent, type Deps } from "../src/cloud/handler.js";

// work's design/what-may-be-logged.md §3 and §5: a request's W3C trace is taken only in its shape, logged on the request
// line as `trace`, `span` and `parent`, and sent on to kiff/agents, signed, with this hop's span as the parent. Anything
// else makes a new trace, and the raw header appears nowhere.

const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
const PARENT = "00f067aa0ba902b7";

describe("the trace header's shape", () => {
  it("takes only version 00 with a trace id, a parent id and the flags, none of them all zeros", () => {
    expect(parseTraceparent(`00-${TRACE}-${PARENT}-01`)).toEqual({ trace: TRACE, parent: PARENT });
    for (const bad of [undefined, "", `01-${TRACE}-${PARENT}-01`, `00-${TRACE.toUpperCase()}-${PARENT}-01`, `00-${"0".repeat(32)}-${PARENT}-01`,
      `00-${TRACE}-${"0".repeat(16)}-01`, `00-${TRACE}-${PARENT}-1`, `00-${TRACE}-${PARENT}-01-extra`, ` 00-${TRACE}-${PARENT}-01`]) {
      expect(parseTraceparent(bad)).toBeUndefined();
    }
  });

  it("makes a new trace and a new span for a request without one, and sends this hop's span as the parent", async () => {
    await withTrace(undefined, async () => {
      const t = currentTrace()!;
      expect(t.trace).toMatch(/^[0-9a-f]{32}$/);
      expect(t.span).toMatch(/^[0-9a-f]{16}$/);
      expect(t.parent).toBeUndefined();
      expect(outgoingTraceparent()).toBe(`00-${t.trace}-${t.span}-01`);
    });
    expect(currentTrace()).toBeUndefined();
    expect(outgoingTraceparent()).toBeUndefined();
  });
});

describe("a request's trace, from the app to kiff/agents", () => {
  const event = (headers: Record<string, string>): HTTPEvent => ({ rawPath: "/v1/health-nothing", requestContext: { http: { method: "GET" } }, headers } as unknown as HTTPEvent);

  it("is logged on the request line with this hop's span, and a malformed header's raw value appears nowhere", async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((s: unknown) => { lines.push(String(s)); });
    try {
      await handle(event({ traceparent: `00-${TRACE}-${PARENT}-01` }), {} as Deps);
      await handle(event({ traceparent: "00-ben@example.com-x-01" }), {} as Deps);
    } finally {
      spy.mockRestore();
    }
    const reqs = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === "request");
    expect(reqs[0]).toMatchObject({ trace: TRACE, parent: PARENT });
    expect(reqs[0]!.span).toMatch(/^[0-9a-f]{16}$/);
    expect(reqs[1]!.trace).toMatch(/^[0-9a-f]{32}$/);
    expect(reqs[1]!.trace).not.toBe(TRACE);
    expect(reqs[1]).not.toHaveProperty("parent");
    expect(lines.join("\n")).not.toContain("ben@example.com");
  });

  it("is sent to kiff/agents as one of the signed headers, with this hop's span as the parent", async () => {
    const sent: Array<Record<string, string>> = [];
    const client = new Agents({
      url: "https://agents.test", region: "eu-west-1", credentials: { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret" },
      fetch: (async (_u: string, init?: RequestInit) => { sent.push(init?.headers as Record<string, string>); return new Response(JSON.stringify({ halted: false, own: false, tenant: false }), { status: 200 }); }) as typeof fetch,
    } as never);
    await withTrace(`00-${TRACE}-${PARENT}-01`, async () => {
      const span = currentTrace()!.span;
      await client.halted("t_fixture", undefined).catch(() => undefined);
      expect(sent[0]!.traceparent).toBe(`00-${TRACE}-${span}-01`);
      expect(String(sent[0]!.authorization)).toMatch(/SignedHeaders=[^,]*traceparent/);
      expect(sent[0]).not.toHaveProperty("tracestate");
    });
    // Outside a request, nothing is made up.
    await client.halted("t_fixture", undefined).catch(() => undefined);
    expect(sent[1]).not.toHaveProperty("traceparent");
  });
});
