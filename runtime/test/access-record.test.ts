import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConditionalCheckFailedException, type PutItemCommand } from "@aws-sdk/client-dynamodb";
import { ACCESS_KEPT_DAYS, accessRecords, accessTable, type AccessItem } from "../src/cloud/access-record.js";
import { handle, type Deps, type HTTPEvent } from "../src/cloud/handler.js";

const KEY = "n".repeat(40);
const IP = "203.0.113.9", PORT = "4711";
const said: string[] = [];
beforeEach(() => {
  said.length = 0;
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...l: unknown[]) => { said.push(l.map(String).join(" ")); });
});
afterEach(() => { vi.restoreAllMocks(); });

const ana = { tenant_id: "t_acme", subject: "u_ana", capabilities: ["cards.manage"], time_zone: "America/Sao_Paulo" };
/** tafs cloud with its front door, and a table that keeps one item for each key, as DynamoDB does under the writer's condition. */
function world(opts: { put?: (item: AccessItem) => Promise<"kept" | "there">; me?: Record<string, unknown>; knownMax?: number } = {}) {
  const clock = { at: new Date("2026-12-28T06:59:30.250Z") };
  const items = new Map<string, AccessItem>();
  const tried: AccessItem[] = [];
  const put = opts.put ?? (async (i: AccessItem) => { const k = `${i.pk}|${i.sk}`; if (items.has(k)) return "there" as const; items.set(k, i); return "kept" as const; });
  const instance = () => accessRecords({ put: async (i) => { tried.push(i); return put(i); }, now: () => clock.at }, opts.knownMax);
  const deps = (access = instance()) => ({
    fetch: async () => new Response(JSON.stringify(opts.me ?? ana)), frontDoor: { keys: async () => [KEY], only: false }, access,
  }) as unknown as Deps;
  return { clock, items, tried, deps };
}
const call = (headers: Record<string, string> = {}): HTTPEvent => ({ rawPath: "/v1/account/time-zone", body: "{}", requestContext: { http: { method: "POST" } },
  headers: { authorization: "Bearer kiff_session", "x-kiff-origin": KEY, "cloudfront-viewer-country": "BR", "cloudfront-viewer-address": `${IP}:${PORT}`, ...headers } });

describe("the record of a person's use from Brazil, which its law asks for", () => {
  it("holds who, when, from where and which service, and nothing else, for 184 days", async () => {
    const w = world();
    expect((await handle(call(), w.deps())).statusCode).toBe(200);
    expect([...w.items.values()]).toEqual([{
      pk: "acct#t_acme", sk: `2026-12-28T06#u_ana#tafs#${IP}:${PORT}`, person: "u_ana", at: "2026-12-28T06:59:30Z", ip: IP, port: 4711, edge: "tafs",
      ttl: Date.parse("2026-12-28T06:59:30Z") / 1000 + ACCESS_KEPT_DAYS * 86400,
    }]);
    expect(ACCESS_KEPT_DAYS).toBe(184);
  });

  it("is one for each hour, address and connection, with its first time, over every copy of tafs cloud", async () => {
    const w = world();
    const one = w.deps(), another = w.deps();
    for (const d of [one, one, another]) await handle(call(), d);
    expect(w.items.size).toBe(1);
    // A copy asks the table once for what it has written already.
    expect(w.tried).toHaveLength(2);
    await handle(call({ "cloudfront-viewer-address": "198.51.100.7:4711" }), one);
    await handle(call({ "cloudfront-viewer-address": `${IP}:4712` }), one);
    expect(w.items.size).toBe(3);
    w.clock.at = new Date("2026-12-28T07:00:00Z");
    await handle(call(), one);
    expect(w.items.size).toBe(4);
  });

  it("takes an IPv6 address whole, as CloudFront writes it", async () => {
    const w = world();
    await handle(call({ "cloudfront-viewer-address": "2001:db8:85a3::8a2e:370:7334:46532" }), w.deps());
    expect([...w.items.values()][0]).toMatchObject({ ip: "2001:db8:85a3::8a2e:370:7334", port: 46532 });
  });

  it("isn't kept from another country, nor on a caller's own word, nor where the address can't be read", async () => {
    const w = world();
    for (const h of [{ "cloudfront-viewer-country": "FR" }, { "cloudfront-viewer-country": "" }, { "x-kiff-origin": "" }, { "x-kiff-origin": "x".repeat(40) }] as Record<string, string>[]) await handle(call(h), w.deps());
    expect(w.tried).toEqual([]);
    for (const address of ["", "203.0.113.9", "203.0.113.9:", "203.0.113.9:0", "203.0.113.9:70000", "somewhere:4711"]) {
      expect((await handle(call({ "cloudfront-viewer-address": address }), w.deps())).statusCode, address).toBe(200);
    }
    expect(w.tried.filter((i) => i.pk.startsWith("acct#"))).toEqual([]);
  });

  it("says once an hour which header the front door left out, since no country would look like nobody from there", async () => {
    const w = world(), d = w.deps(), unsaid = () => said.filter((l) => l.includes("front_door_left_out")).length;
    const from = async (country: string) => { await handle(call({ "cloudfront-viewer-country": country }), d); return unsaid(); };
    expect(await from("FR")).toBe(0);
    expect(await from("")).toBe(1);
    expect(await from("")).toBe(1);
    w.clock.at = new Date("2026-12-28T07:00:00Z");
    expect(await from("")).toBe(2);
    expect(said.filter((l) => l.includes("left_out"))[0]).toBe(JSON.stringify({ event: "front_door_left_out", edge: "tafs", headers: ["cloudfront-viewer-country"] }));
    expect(w.tried).toEqual([]);
    await handle(call({ "cloudfront-viewer-country": "FR", "cloudfront-viewer-address": "" }), d);
    expect(said.filter((l) => l.includes("left_out")).at(-1)).toBe(JSON.stringify({ event: "front_door_left_out", edge: "tafs", headers: ["cloudfront-viewer-address"] }));
    // Where it can't be told whose word a header is, one that's missing says nothing of the front door.
    const other = world();
    await handle(call({ "cloudfront-viewer-country": "" }), { ...other.deps(), frontDoor: { keys: async () => undefined, only: false } } as unknown as Deps);
    expect(unsaid()).toBe(3);
  });

  it("leaves a gap, and a line in the log, where it can't be told that the front door said the address", async () => {
    const w = world();
    const d = { ...w.deps(), frontDoor: { keys: async () => undefined, only: true } } as unknown as Deps;
    expect((await handle(call(), d)).statusCode).toBe(200);
    expect(w.tried.map((i) => i.pk)).toEqual(["gap#tafs"]);
    expect(said.map((l) => { try { return JSON.parse(l) as unknown; } catch { return l; } })).toEqual(expect.arrayContaining([
      { event: "front_door_untold", method: "POST", route: "/v1/account/time-zone" }, { event: "access_record_failed", edge: "tafs", error: "front_door_unread" }]));
    for (const never of [IP, PORT, "u_ana", "t_acme", KEY]) expect(said.join("\n") + JSON.stringify(w.tried)).not.toContain(never);
  });

  it("leaves one gap a second at most, however many call, and over every copy of tafs cloud", async () => {
    const w = world();
    const untold = () => ({ ...w.deps(), frontDoor: { keys: async () => undefined, only: true } }) as unknown as Deps;
    const one = untold(), another = untold();
    for (const d of [one, one, one, another]) await handle(call(), d);
    // Each copy asks the table once for that second, and the table keeps one.
    expect(w.tried).toHaveLength(2);
    expect([...w.items.keys()]).toEqual(["gap#tafs|2026-12-28T06:59:30Z"]);
    w.clock.at = new Date("2026-12-28T06:59:31Z");
    await handle(call(), one);
    expect(w.items.size).toBe(2);
  });

  it("tries a gap again in its second where it couldn't be written", async () => {
    let broken = true;
    const w = world({ put: async () => { if (broken) throw new Error("no table"); return "kept"; } });
    const d = { ...w.deps(), frontDoor: { keys: async () => undefined, only: true } } as unknown as Deps;
    await handle(call(), d);
    expect(said.join("\n")).toContain("access_gap_failed");
    broken = false;
    for (let i = 0; i < 2; i++) await handle(call(), d);
    expect(w.tried).toHaveLength(2);
  });

  it("knows so many of its rows and no more, the oldest going first", async () => {
    const w = world({ knownMax: 2 });
    const d = w.deps();
    const from = async (port: number) => { const before = w.tried.length; await handle(call({ "cloudfront-viewer-address": `${IP}:${port}` }), d); return w.tried.length - before; };
    for (const port of [1001, 1002, 1003]) expect(await from(port)).toBe(1);
    expect(await from(1003)).toBe(0);
    expect(await from(1002)).toBe(0);
    // The first went for the third, so the table is asked for it again, and keeps the one it has.
    expect(await from(1001)).toBe(1);
    expect(w.items.size).toBe(3);
  });

  it("isn't kept of somebody who isn't signed in as a person", async () => {
    const w = world({ me: { ...ana, api_key: true, api_key_id: "key_1" } });
    const r = await handle(call(), w.deps());
    if (r.statusCode === 200) throw new Error("the stand-in's key was taken for a person");
    expect(w.tried).toEqual([]);
  });

  it("never holds a person up: a write that fails or hangs is said with no address, leaves a gap that names nobody, and is tried again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      for (const failing of [async () => { throw new Error(`no table for ${IP}`); }, () => new Promise<"kept">(() => undefined)]) {
        said.length = 0;
        let broken = true;
        const w = world({ put: async (i) => (i.pk.startsWith("gap#") ? "kept" : broken ? failing() : "kept") });
        const d = w.deps();
        const answer = handle(call(), d);
        await vi.advanceTimersByTimeAsync(5_000);
        expect((await answer).statusCode).toBe(200);
        const gap = w.tried.find((i) => i.pk.startsWith("gap#"))!;
        expect(Object.keys(gap).sort()).toEqual(["edge", "pk", "sk", "ttl"]);
        expect(gap).toMatchObject({ pk: "gap#tafs", edge: "tafs", sk: "2026-12-28T06:59:30Z" });
        expect(said.join("\n")).toContain("access_record_failed");
        for (const never of [IP, PORT, "u_ana", "t_acme"]) expect(said.join("\n") + JSON.stringify(gap)).not.toContain(never);
        broken = false;
        await handle(call(), d);
        expect(w.tried.filter((i) => i.pk === "acct#t_acme")).toHaveLength(2);
      }
    } finally { vi.useRealTimers(); }
  });

  it("is put where nothing stands, and never asks for what stands there, a gap as well", async () => {
    const sent: PutItemCommand[] = [];
    const table = accessTable("records", async (p) => { sent.push(p); });
    await table.put({ pk: "acct#t", sk: "h#p", person: "p", at: "a", ip: IP, port: 4711, edge: "tafs", ttl: 9 });
    await table.put({ pk: "gap#tafs", sk: "s", edge: "tafs", ttl: 9 });
    for (const p of sent) expect(p.input).toMatchObject({ TableName: "records", ConditionExpression: "attribute_not_exists(pk)", ReturnValues: "NONE", ReturnValuesOnConditionCheckFailure: "NONE" });
    expect(sent[0]!.input.Item).toEqual({ pk: { S: "acct#t" }, sk: { S: "h#p" }, person: { S: "p" }, at: { S: "a" }, ip: { S: IP }, port: { N: "4711" }, edge: { S: "tafs" }, ttl: { N: "9" } });
    const refusing = accessTable("records", async () => { throw new ConditionalCheckFailedException({ message: "there", $metadata: {} }); });
    expect(await refusing.put({ pk: "a", sk: "b", edge: "tafs", ttl: 9 })).toBe("there");
  });

  it("is a table its function may put to and do nothing else with, and the stream is told nothing of it", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    const grant = script.slice(script.indexOf('ACCESS_RECORDS_PUT=",'), script.indexOf("# tafs cloud may read that one secret"));
    expect(grant.match(/dynamodb:[A-Za-z]+/g)).toEqual(["dynamodb:PutItem", "dynamodb:ReturnValues"]);
    expect(grant).toContain('\\"Resource\\": \\"$ACCESS_RECORDS_ARN\\"');
    expect(script).toContain("$FRONT_DOOR_READ$ACCESS_RECORDS_PUT,");
    // It's looked for where the function writes: in the data's own region.
    expect(script).toContain('ACCESS_RECORDS_ARN=$(data dynamodb describe-table --table-name "$ACCESS_RECORDS_TABLE"');
    // Its name goes with the front door's own settings, which the stream's function is given none of.
    expect(script).toContain("for v in FRONT_DOOR_SECRET_ID FRONT_DOOR_SECRET_REGION ACCESS_RECORDS_TABLE; do");
    expect(script).toContain('STREAM_ENV=${ENV/"$FRONT_DOOR_ENV"/}');
  });

  it("is nothing where it isn't on", async () => {
    const w = world();
    const { access: _off, ...rest } = w.deps() as unknown as Record<string, unknown>;
    expect((await handle(call(), rest as unknown as Deps)).statusCode).toBe(200);
    expect(w.tried).toEqual([]);
  });
});
