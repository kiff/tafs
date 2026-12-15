import { describe, expect, it } from "vitest";
import { callArrival, callProvider, parseCall, UNHEARD } from "../src/cloud/doors/phone.js";
import { offered } from "../src/cloud/doors/doors.js";
import { APPS } from "../src/cloud/doors/apps.js";

const ID = "3f1c2a4e-0000-4000-8000-000000000001";
const raw = {
  object: "call", id: ID, door: "+5716011234", caller_last4: "4567", created_at: "2026-12-16T10:00:00.000Z",
  seconds: 42, heard: true, transcript: "Quiero saber qué datos tienen de mí.", language: "es-US",
};

describe("a phone door's call, as chutchut gives it", () => {
  it("reads the call's record with the caller's last 4 digits, defensively", () => {
    expect(parseCall(raw)).toEqual({ id: ID, door: "+5716011234", callerLast4: "4567", at: "2026-12-16T10:00:00.000Z", seconds: 42, heard: true, transcript: "Quiero saber qué datos tienen de mí.", language: "es-US" });
    expect(parseCall({ id: ID, door: "+5716011234" })).toEqual({ id: ID, door: "+5716011234", callerLast4: "", at: "", seconds: 0, heard: false, transcript: "" });
  });

  it("is read from the provider's /calls/{id} with the deployment's key, and a name that isn't a call's is refused before any request", async () => {
    const asked: Array<{ url: string; auth: string }> = [];
    const doFetch = (async (url: string | URL, init?: RequestInit) => {
      asked.push({ url: String(url), auth: String((init?.headers as Record<string, string>).authorization) });
      return new Response(JSON.stringify(raw), { status: 200 });
    }) as typeof fetch;
    const p = callProvider("key", doFetch, "https://inbox.example");
    expect((await p.received(ID)).transcript).toBe(raw.transcript);
    expect(asked).toEqual([{ url: `https://inbox.example/calls/${ID}`, auth: "Bearer key" }]);
    await expect(p.received("../emails")).rejects.toThrow();
    expect(asked).toHaveLength(1);
    const gone = callProvider("key", (async () => new Response("{}", { status: 404 })) as typeof fetch, "https://inbox.example");
    await expect(gone.received(ID)).rejects.toMatchObject({ status: 404 });
  });
});

describe("a call's arrival at its door", () => {
  it("comes to the door of the number called, from the caller's last 4 digits only, never proven", () => {
    const a = callArrival(parseCall(raw));
    expect(a).toMatchObject({ route: "phone:+5716011234", id: ID, from: "…4567", proven: false, text: raw.transcript, attachments: 0, threadKey: `call:${ID}`, at: raw.created_at });
    expect(JSON.stringify(a)).not.toMatch(/573001234567/);
  });

  it("knocks with a line saying nothing could be heard, so a person still calls back", () => {
    const a = callArrival(parseCall({ ...raw, heard: false, transcript: "" }));
    expect(a.text).toBe(UNHEARD);
  });

  it("names a withheld caller as such, never a guess", () => {
    expect(callArrival(parseCall({ ...raw, caller_last4: "" })).from).toBe("withheld");
  });
});

describe("the phone door's app", () => {
  it("can't prove who calls, so every call knocks and no caller is paired", () => {
    expect(APPS.find((a) => a.id === "phone")).toMatchObject({ kind: "phone", proof: "none" });
  });

  it("is never offered among the doors a person adds: a phone door comes only from a claimed number", () => {
    const cfg = { publicURL: "https://tafs.example", secretsPrefix: "p/", emailDomain: "tafs.example", email: {} as never, whatsapp: {} as never, planqueHandoffSecret: "s" };
    expect(offered(cfg).map((a) => a.id)).not.toContain("phone");
    expect(offered({ publicURL: "https://tafs.example", secretsPrefix: "p/", whatsapp: {} as never }).map((a) => a.id)).toEqual(["whatsapp"]);
  });
});
