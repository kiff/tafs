import { describe, expect, it, vi } from "vitest";
import { logRequest, type HTTPEvent } from "../src/cloud/handler.js";
import { CLOUD_ROUTES } from "./routes.js";
import { changeNotification, type Device, tellChange } from "../src/cloud/push.js";
import { fcmMessage } from "../src/cloud/fcm.js";

const phone = (token: string): Device => ({ token, environment: "production", subject: "u", answers: true, at: "" });

describe("live updates for the whole account", () => {
  it("a change is a silent push with only its kind and the taf, on both push services", () => {
    const n = changeNotification("taf", "taf-abc");
    expect(n).toEqual({ kind: "background", payload: { aps: { "content-available": 1 }, change: "taf", taf_id: "taf-abc" } });
    expect(fcmMessage(n, new Date()).data).toMatchObject({ kind: "background", change: "taf", taf_id: "taf-abc" });
  });

  it("goes to every phone of the account, once every few seconds for the same change", async () => {
    const sent: string[] = [];
    const deps = {
      push: { get: async () => ({ devices: [phone("a"), phone("b")], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
      apns: { send: async (d: Device) => { sent.push(d.token); return "sent" as const; } },
    };
    await tellChange("t_live", "halted", "taf-1", deps);
    await tellChange("t_live", "halted", "taf-1", deps);
    await tellChange("t_live", "halted", "taf-2", deps);
    expect(sent).toEqual(["a", "b", "a", "b"]);
  });

  it("logs one line per request, its ids masked, never a body or a token", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const event = { rawPath: "/v1/tafs/taf-aaaa0000000000000000/runs/9f2c41ab77/stream", requestContext: { http: { method: "get" } }, headers: { authorization: "Bearer secret" }, body: "{\"text\":\"hi\"}" } as HTTPEvent;
    logRequest(event, 200, 12);
    const line = log.mock.calls[0]![0] as string;
    log.mockRestore();
    expect(JSON.parse(line)).toEqual({ event: "request", method: "GET", route: "/v1/tafs/:x/runs/:x/stream", status: 200, ms: 12 });
    expect(line).not.toContain("secret");
    expect(line).not.toContain("hi");
    // An address or a note's name in the path is masked like an id.
    const log2 = vi.spyOn(console, "log").mockImplementation(() => undefined);
    logRequest({ ...event, rawPath: "/v1/tafs/taf-a/doors/email/keys/ana%40acme.example" } as HTTPEvent, 200, 3);
    logRequest({ ...event, rawPath: "/v1/tafs/taf-a/memory/%40ana" } as HTTPEvent, 200, 3);
    // Also a note whose name is a word that a route has.
    logRequest({ ...event, rawPath: "/v1/tafs/taf-a/memory/balance" } as HTTPEvent, 200, 3);
    const lines = log2.mock.calls.map((c) => JSON.parse(c[0] as string).route);
    log2.mockRestore();
    expect(lines).toEqual(["/v1/tafs/:x/doors/email/keys/:x", "/v1/tafs/:x/memory/:x", "/v1/tafs/:x/memory/:x"]);
  });

  // The Calendar's calls stood in the log as "/v1/:x", like any address nobody knows: how long each took couldn't be told.
  it("names each address tafs cloud answers by its own words, and masks nothing but what's the caller's", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    for (const { path } of CLOUD_ROUTES) logRequest({ rawPath: path, requestContext: { http: { method: "get" } } } as HTTPEvent, 200, 1);
    const said = log.mock.calls.map((c) => (JSON.parse(c[0] as string) as { route: string }).route);
    log.mockRestore();
    expect(said).toEqual(CLOUD_ROUTES.map((r) => r.path.replace(/\{[^/]+\}/g, ":x")));
  });

  it("says a 5xx's typed code, never its words", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const event = { rawPath: "/v1/tafs/taf-a/components/c1/approval/ask1", requestContext: { http: { method: "post" } } } as HTTPEvent;
    logRequest(event, 503, 40, "cards_unread");
    logRequest(event, 200, 4, "not_logged_for_a_2xx");
    const [bad, ok] = log.mock.calls.map((c) => JSON.parse(c[0] as string));
    log.mockRestore();
    expect(bad.code).toBe("cards_unread");
    expect(bad.why).toBeUndefined();
    expect(ok.code).toBeUndefined();
  });
});

describe("a door's words", () => {
  it("say where it stands, what a tap does, and that its settings are below", async () => {
    const { doorWords } = await import("../src/cloud/doors/doors.js");
    const door = { id: "email", kind: "email" as const, app: "email", open: true, address: "refunds@tafs.example", route: "r", keys: [], created: "" };
    const app = { id: "email", label: "Email", kind: "email" as const, proof: "proven" as const, how: "" };
    // Each switch's ⓘ sheet comes with it, checked word for word in doors.test.ts ("a door's switch sheets").
    expect(doorWords(door, app)).toMatchObject({
      state: "Open: messages from you and paired senders to refunds@tafs.example start work.",
      tap: "Tap to close the email door.",
      settings: "Paired senders and today's limits are below.",
      // An email door that proves who writes: its two settings' lines, for the apps' switches.
      proven_senders: { title: "Answers any proven address",
        line: "Mail from someone you haven't paired runs the taf when their address is proven. Automatic mail never does, and each address gets at most 3 a day.",
        on_prompt: "Let this taf answer anyone whose address is proven" },
      replies: { title: "Sends its replies by itself", line: "Replies to your paired senders go out without waiting for you, up to 20 a day. Replies to anyone else, and any over the day's limit, wait for you. So does a reply that links a document, names an app or names another sender.",
        on_prompt: "Let this taf send its replies by itself" },
    });
    expect(doorWords({ ...door, open: false }, app).tap).toBe("Tap to open the email door.");
  });
});
