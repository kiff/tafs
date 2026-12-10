import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkPair, doorPairOf, forwardSubscribe, PairError, planqueMessage, subscribeOf, subscribePath } from "../src/cloud/doors/install-door.js";

const BASE = "https://planque.example";
const TENANT = "t_acme";
const AT = "2026-12-10T16:00:00Z";
const subscribe = JSON.stringify({ account: "ca_1", slug: "SLACKBOT_CHANNEL_MESSAGE_RECEIVED", channels: ["C0CMD9MCXT3"] });
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const planqueSum = (body = subscribe, at = AT, grant = "grt_bot") => sha(planqueMessage(BASE, TENANT, "POST", subscribePath(TENANT, grant), body, at));
// One fingerprint over both: the same signature, each service's header naming the other's message.
const kiffHeader = (withSum = planqueSum(), at = AT, sig = "c2ln") => `t=${at},v3=${sig},with=sha256:${withSum}`;
const planqueHeader = (at = AT, sig = "c2ln") => `t=${at},v3=${sig},with=sha256:${"a".repeat(64)}`;
const wakes = [{ kind: "app_event", grant: "grt_bot", event: "SLACKBOT_CHANNEL_MESSAGE_RECEIVED" }];
const pairOf = (over: Record<string, unknown> = {}, sig = planqueHeader()) =>
  doorPairOf({ grant: "grt_bot", channel: "C0CMD9MCXT3", subscribe, ...over }, sig)!;
const code = (f: () => unknown) => { try { f(); } catch (err) { return err instanceof PairError ? err.code : String(err); } return "none"; };

describe("a Slack door made at install: the pair", () => {
  it("is none when the install carries no door, and refused when it's malformed or unsigned", () => {
    expect(doorPairOf(undefined, undefined)).toBeUndefined();
    expect(code(() => doorPairOf({ grant: "grt_bot", channel: "#all", subscribe }, planqueHeader()))).toBe("door_pair_invalid");
    expect(code(() => doorPairOf({ grant: "grt_bot", channel: "C0CMD9MCXT3", subscribe, extra: 1 }, planqueHeader()))).toBe("door_pair_invalid");
    expect(code(() => doorPairOf({ grant: "grt_bot", channel: "C0CMD9MCXT3", subscribe }, undefined))).toBe("door_pair_unsigned");
  });

  it("holds only when the install's signature names planque's own message for exactly this subscribe, with the same signature", () => {
    const pair = pairOf();
    expect(code(() => checkPair(pair, { signature: kiffHeader() }, { base: BASE, tenant: TENANT }))).toBe("none");
    // One byte changed in the subscribe: its message isn't the one signed.
    expect(code(() => checkPair(pairOf({ subscribe: subscribe.replace("C0CMD9MCXT3", "C0CMD9MCXT4") }), { signature: kiffHeader() }, { base: BASE, tenant: TENANT }))).toBe("door_pair_mismatch");
    // Another connection's path, another account, another time: not this pair.
    expect(code(() => checkPair(pairOf({ grant: "grt_other" }), { signature: kiffHeader() }, { base: BASE, tenant: TENANT }))).toBe("door_pair_mismatch");
    expect(code(() => checkPair(pair, { signature: kiffHeader() }, { base: BASE, tenant: "t_other" }))).toBe("door_pair_mismatch");
    expect(code(() => checkPair(pair, { signature: kiffHeader(planqueSum(subscribe, "2026-12-10T16:00:01Z")) }, { base: BASE, tenant: TENANT }))).toBe("door_pair_mismatch");
    // planque's header carries another signature, or another time: not signed together.
    expect(code(() => checkPair(pairOf({}, planqueHeader(AT, "b3RoZXI=")), { signature: kiffHeader() }, { base: BASE, tenant: TENANT }))).toBe("door_pair_mismatch");
    expect(code(() => checkPair(pairOf({}, planqueHeader("2026-12-10T16:00:01Z")), { signature: kiffHeader() }, { base: BASE, tenant: TENANT }))).toBe("door_pair_mismatch");
    // A signature of one request alone (v1, v2), or none: never a pair.
    expect(code(() => checkPair(pair, { signature: `t=${AT},v1=c2ln` }, { base: BASE, tenant: TENANT }))).toBe("door_pair_unsigned");
    // Exactly one approval-key signature over the pair: a v3 beside a v1 or v2, or two v3 parts, is never one, on either side.
    const both = `t=${AT},v1=c2ln,v3=c2ln,with=sha256:${planqueSum()}`;
    const twoV3 = `t=${AT},v3=c2ln,v3=b3RoZXI=,with=sha256:${planqueSum()}`;
    for (const header of [both, `t=${AT},v2=c2ln,v3=c2ln,with=sha256:${planqueSum()}`, twoV3]) {
      expect(code(() => checkPair(pair, { signature: header }, { base: BASE, tenant: TENANT })), header).toBe("door_pair_unsigned");
      expect(code(() => checkPair(pairOf({}, header), { signature: kiffHeader() }, { base: BASE, tenant: TENANT })), header).toBe("door_pair_unsigned");
    }
    expect(code(() => checkPair(pair, { signature: "" }, { base: BASE, tenant: TENANT }))).toBe("door_pair_unsigned");
    expect(code(() => checkPair(pairOf({}, `t=${AT},v1=c2ln`), { signature: kiffHeader() }, { base: BASE, tenant: TENANT }))).toBe("door_pair_unsigned");
  });

  it("subscribes exactly the door's channel, in planque's door form, to an event the version wakes on through that connection", () => {
    expect(subscribeOf(pairOf(), wakes)).toEqual({ account: "ca_1", slug: "SLACKBOT_CHANNEL_MESSAGE_RECEIVED" });
    const body = (b: Record<string, unknown>) => pairOf({ subscribe: JSON.stringify(b) });
    const base = { account: "ca_1", slug: "SLACKBOT_CHANNEL_MESSAGE_RECEIVED", channels: ["C0CMD9MCXT3"] };
    // Another channel than the one shown, or more than it: never built.
    expect(code(() => subscribeOf(body({ ...base, channels: ["C0OTHER"] }), wakes))).toBe("door_pair_mismatch");
    expect(code(() => subscribeOf(body({ ...base, channels: ["C0CMD9MCXT3", "C0OTHER"] }), wakes))).toBe("door_pair_mismatch");
    // An app event's filters, or a confirm: not a door's form.
    expect(code(() => subscribeOf(body({ ...base, config: {} }), wakes))).toBe("door_pair_mismatch");
    expect(code(() => subscribeOf(body({ ...base, confirm: true }), wakes))).toBe("door_pair_mismatch");
    expect(code(() => subscribeOf(pairOf({ subscribe: "not json" }), wakes))).toBe("door_pair_invalid");
    // An event the version doesn't wake on, or not through this connection.
    expect(code(() => subscribeOf(body({ ...base, slug: "SLACKBOT_DIRECT_MESSAGE_RECEIVED" }), wakes))).toBe("door_not_in_version");
    expect(code(() => subscribeOf(pairOf(), [{ ...wakes[0], grant: "grt_person" }]))).toBe("door_not_in_version");
    expect(code(() => subscribeOf(pairOf(), [{ kind: "schedule" }]))).toBe("door_not_in_version");
  });
});

describe("a Slack door made at install: planque's subscription", () => {
  const net = (status: number, out: unknown, seen: Array<{ url: string; init?: RequestInit }> = []) =>
    (async (url: string, init?: RequestInit) => { seen.push({ url, init }); return new Response(JSON.stringify(out), { status }); }) as typeof fetch;

  it("is forwarded as signed, byte for byte, and its trigger kept only when planque made it for this channel", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const pair = pairOf();
    expect(await forwardSubscribe(net(201, { trigger: "ti_1", channels: ["C0CMD9MCXT3"] }, seen), { base: BASE, tenant: TENANT }, pair)).toEqual({ trigger: "ti_1" });
    expect(seen[0].url).toBe(`${BASE}/v1/accounts/t_acme/grants/grt_bot/triggers`);
    expect(seen[0].init).toMatchObject({ method: "POST", body: subscribe, redirect: "manual" });
    expect((seen[0].init!.headers as Record<string, string>)["Planque-Device-Signature"]).toBe(planqueHeader());
    // A second forward of the same signature: planque says it's used, and no trigger comes of it.
    expect(await forwardSubscribe(net(409, { error: "signature_replayed" }), { base: BASE, tenant: TENANT }, pair)).toEqual({ refused: 409 });
    // An answer for another channel, or none: not this door's.
    expect(await forwardSubscribe(net(201, { trigger: "ti_1", channels: ["C0OTHER"] }), { base: BASE, tenant: TENANT }, pair)).toEqual({ refused: 502 });
    expect(await forwardSubscribe((async () => { throw new Error("down"); }) as typeof fetch, { base: BASE, tenant: TENANT }, pair)).toEqual({ refused: 502 });
  });
});
