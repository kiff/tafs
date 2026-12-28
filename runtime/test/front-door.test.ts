import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FRONT_DOOR_KEPT_MS, FRONT_DOOR_RETRY_MS, frontDoorKeys, type FrontDoor } from "../src/cloud/front-door.js";
import { handle, handleStream, type Deps, type HTTPEvent } from "../src/cloud/handler.js";

const NOW = "n".repeat(40);
const BEFORE = "b".repeat(40);
const lines: Record<string, unknown>[] = [];
beforeEach(() => {
  lines.length = 0;
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((l: unknown) => { try { lines.push(JSON.parse(String(l)) as Record<string, unknown>); } catch { lines.push({ said: String(l) }); } });
});
afterEach(() => { vi.restoreAllMocks(); });

const me = { tenant_id: "t_acme", subject: "u_ana", capabilities: ["cards.manage"], time_zone: "America/Sao_Paulo" };
const deps = (frontDoor?: FrontDoor, asked: string[] = []): Deps => ({
  fetch: async (url: string) => { asked.push(url); return new Response(JSON.stringify(me)); },
  ...(frontDoor ? { frontDoor } : {}),
}) as unknown as Deps;
const call = (headers: Record<string, string> = {}, path = "/v1/account/time-zone"): HTTPEvent =>
  ({ rawPath: path, headers: { authorization: "Bearer kiff_session", ...headers }, body: "{}", requestContext: { http: { method: "POST" } } });
const door = (keys: string[] | undefined, only = false): FrontDoor => ({ keys: async () => keys, only });
const past = () => lines.filter((l) => l.event === "past_front_door");

describe("a call that came through the front door", () => {
  it("is one with either key, the one before it included while it changes, and says nothing", async () => {
    for (const key of [NOW, BEFORE]) expect((await handle(call({ "x-kiff-origin": key }), deps(door([NOW, BEFORE], true)))).statusCode).toBe(200);
    expect(past()).toEqual([]);
  });

  it("says once an hour which of CloudFront's own headers it came without, and never what one held", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-28T10:59:00Z"), toFake: ["Date"] });
    try {
      const d = deps(door([NOW])), left = () => lines.filter((l) => l.event === "front_door_left_out").map((l) => l.header);
      const from = async (country: string, address: string, key = NOW) => { await handle(call({ "x-kiff-origin": key, "cloudfront-viewer-country": country, "cloudfront-viewer-address": address }), d); return left(); };
      expect(await from("FR", "203.0.113.9:4711")).toEqual([]);
      // Past the front door anybody writes them, so one that's missing there says nothing of it.
      expect(await from("", "", "x".repeat(40))).toEqual([]);
      const country = "cloudfront-viewer-country", address = "cloudfront-viewer-address";
      expect(await from("", "203.0.113.9:4711")).toEqual([country]);
      expect(await from("FR", "")).toEqual([country, address]);
      // One and then the other, over again: each has been said this hour.
      for (const [c, a] of [["", "203.0.113.9:4711"], ["FR", ""], ["", ""]] as const) expect(await from(c, a)).toEqual([country, address]);
      vi.setSystemTime(new Date("2026-12-28T11:00:00Z"));
      expect(await from("", "")).toEqual([country, address, country, address]);
      expect(JSON.stringify(lines)).not.toContain("203.0.113");
    } finally { vi.useRealTimers(); }
  });

  it("is counted without the header, or with another: by its route with the caller's own parts left out, and goes on", async () => {
    const address = "203.0.113.9:4711";
    for (const headers of [{}, { "x-kiff-origin": "x".repeat(40) }] as Record<string, string>[]) {
      expect((await handle(call({ ...headers, "cloudfront-viewer-address": address }), deps(door([NOW])))).statusCode).toBe(200);
    }
    await handle(call({ via: "1.1 abc.cloudfront.net (CloudFront)" }, "/v1/tafs/taf_of_ana/messages"), deps(door([NOW])));
    expect(past()).toEqual([
      { event: "past_front_door", method: "POST", route: "/v1/account/time-zone", header: "none", by: "another" },
      { event: "past_front_door", method: "POST", route: "/v1/account/time-zone", header: "wrong", by: "another" },
      { event: "past_front_door", method: "POST", route: "/v1/tafs/:x/messages", header: "none", by: "cloudfront" },
    ]);
    const all = JSON.stringify(lines);
    for (const never of [address, "203.0.113", "x".repeat(40), NOW, "taf_of_ana", "kiff_session"]) expect(all).not.toContain(never);
  });

  it("is the only one a person's route takes once the setting says so, before KIFF is asked who they are", async () => {
    for (const headers of [{}, { "x-kiff-origin": "x".repeat(40) }] as Record<string, string>[]) {
      const asked: string[] = [];
      const r = await handle(call(headers), deps(door([NOW], true), asked));
      expect([r.statusCode, JSON.parse(r.body)]).toEqual([403, { error: "this address isn't tafs cloud's: use the one the app has", code: "front_door" }]);
      expect(asked).toEqual([]);
    }
  });

  it("isn't told while the keys can't be read: nobody is refused for it, and nobody is counted", async () => {
    expect((await handle(call(), deps(door(undefined, true)))).statusCode).toBe(200);
    expect(past()).toEqual([]);
  });

  it("isn't asked with nothing set, nor of the stream, which has an address of its own", async () => {
    expect((await handle(call(), deps())).statusCode).toBe(200);
    const r = await handleStream(call({}, "/v1/tafs/taf_1/messages/stream"), deps(door([NOW], true)));
    expect(r.statusCode).not.toBe(403);
    expect(past()).toEqual([]);
  });
});

describe("frontDoorKeys", () => {
  it("takes one key, or two while it changes, and nothing else for a key", async () => {
    const read = (text: string | undefined) => frontDoorKeys(async () => text)();
    expect(await read(NOW)).toEqual([NOW]);
    expect(await read(` ${NOW}\n${BEFORE} `)).toEqual([NOW, BEFORE]);
    for (const no of [undefined, "", "short", `${NOW} ${BEFORE} ${"c".repeat(40)}`, `${NOW} short`, `${"n".repeat(39)}é`]) expect(await read(no), String(no)).toBeUndefined();
    expect(lines.filter((l) => l.event === "front_door_unread")).toHaveLength(6);
    expect(JSON.stringify(lines)).not.toContain(NOW);
  });

  it("reads again after a while, and keeps the ones it has when that read fails", async () => {
    let at = 0, reads = 0;
    let answer: () => Promise<string | undefined> = async () => NOW;
    const keys = frontDoorKeys(() => { reads++; return answer(); }, () => at);
    await Promise.all([keys(), keys()]);
    expect(reads).toBe(1);
    answer = async () => `${BEFORE} ${NOW}`;
    at = FRONT_DOOR_KEPT_MS - 1;
    expect(await keys()).toEqual([NOW]);
    at = FRONT_DOOR_KEPT_MS;
    expect(await keys()).toEqual([BEFORE, NOW]);
    answer = async () => { throw new Error(NOW); };
    at += FRONT_DOOR_KEPT_MS;
    expect(await keys()).toEqual([BEFORE, NOW]);
    // A read that fails isn't made again by every call: the next one is a minute on.
    expect(await keys()).toEqual([BEFORE, NOW]);
    expect(reads).toBe(3);
    answer = async () => NOW;
    at += FRONT_DOOR_RETRY_MS;
    expect(await keys()).toEqual([NOW]);
    expect(lines.filter((l) => l.event === "front_door_unread")).toEqual([{ event: "front_door_unread", error: "Error" }]);
  });
});

describe("infra/aws.sh", () => {
  it("grants the function its read of the front door's secret alone, by its own name", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    expect(script).toMatch(/FRONT_DOOR_ARN=\$\([^\n]*describe-secret --secret-id "\$FRONT_DOOR_SECRET_ID"/);
    expect(script).toMatch(/\\"Action\\": \\"secretsmanager:GetSecretValue\\", \\"Resource\\": \[\\"\$FRONT_DOOR_ARN\\"\]/);
    expect(script).toMatch(/\$SEALED_CLAIM_READ\$FRONT_DOOR_READ\$/);
    expect(script).toContain("$SEALED_CLAIM_ENV$FRONT_DOOR_ENV$KEPT_ENV");
  });
});
