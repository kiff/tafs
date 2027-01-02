import { createHash } from "node:crypto";
import type { Fetch } from "../kiff.js";

/**
 * A Slack door made by the person's install (docs/doors.md, "A door made at install"): the version wakes on an event planque
 * serves as a door, and the install carries planque's subscription for its channel, signed by the same fingerprint as the
 * install (`kiff.requests.v1`). tafs cloud checks the pair, forwards the subscription to planque at once, and makes the door
 * with the trigger planque answers. Nothing signed is kept or logged: only the trigger's id and the link's code.
 */
export interface DoorPair {
  /** The taf's Slack bot connection (planque's grant) and the channel, as the app read them from that connection. */
  grant: string;
  channel: string;
  /** planque's subscribe body, byte for byte as the phone signed it, and its Planque-Device-Signature. */
  subscribe: string;
  signature: string;
  /** The channel's and the Slack app's names, as Slack shows them, for the door's lines only: signed with the install. */
  channelName?: string;
  appName?: string;
  /**
   * Whether the Slack app is in the channel, as planque's channel list said when the person picked it (`member`), signed
   * with the install. false: the door starts at `bot_not_in_channel` until a message comes through it. Absent: unknown.
   */
  member?: boolean;
}

/** What a Slack door's links read: the first one missing, else that it's set up and waits for a message, else working. */
export type DoorLink = "door_missing" | "subscription_missing" | "bot_not_in_channel" | "no_event_yet" | "working" | "check_unreadable";

/** Why a pair is refused before anything is made: the whole install is refused with it. */
export class PairError extends Error {
  constructor(readonly code: "door_pair_invalid" | "door_pair_unsigned" | "door_pair_mismatch" | "door_not_in_version" | "door_not_slack_bot" | "door_taken" | "door_not_offered"
    | "event_pair_invalid" | "event_pair_unsigned" | "event_pair_mismatch" | "event_not_woken" | "event_not_own" | "one_pair_per_install", message: string) {
    super(message);
  }
}

const GRANT = /^[A-Za-z0-9_-]{1,128}$/;
/** A channel addDoor also takes (its `^[CGD][A-Z0-9]{2,30}$`, without direct messages): nothing passes here that it refuses. */
const CHANNEL = /^[CG][A-Z0-9]{2,30}$/;
const EVENT = /^[A-Za-z0-9_.-]{1,128}$/;

/** The install body's `door`, or undefined when it has none. A `door` that isn't a well-formed pair is refused. */
export function doorPairOf(v: unknown, signature: string | undefined): DoorPair | undefined {
  if (v === undefined) return undefined;
  const d = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const grant = typeof d.grant === "string" ? d.grant : "";
  const channel = typeof d.channel === "string" ? d.channel : "";
  const subscribe = typeof d.subscribe === "string" ? d.subscribe : "";
  const channelName = shownName(d.channel_name, true);
  const appName = shownName(d.app_name, false);
  if (!GRANT.test(grant) || !CHANNEL.test(channel) || !subscribe || subscribe.length > 4096 || channelName === null || appName === null
    || (d.member !== undefined && typeof d.member !== "boolean")
    || Object.keys(d).some((k) => !["grant", "channel", "subscribe", "channel_name", "app_name", "member"].includes(k))) {
    throw new PairError("door_pair_invalid", "a door at install names its Slack bot connection, its channel and planque's subscribe body");
  }
  if (!signature || signature.length > 4096) throw new PairError("door_pair_unsigned", "a door at install comes with planque's subscription, signed with the install");
  return { grant, channel, subscribe, signature, ...(channelName ? { channelName } : {}), ...(appName ? { appName } : {}),
    ...(typeof d.member === "boolean" ? { member: d.member } : {}) };
}

/**
 * A name a door's lines show (the channel's, the Slack app's): undefined when not given, null when it can't be shown.
 * Trimmed, a channel's leading # dropped, at most 80 characters, and no control, format (direction) or line-separator
 * character, so a name never reorders or breaks the line it's in.
 */
function shownName(v: unknown, channel: boolean): string | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== "string") return null;
  const name = (channel ? v.trim().replace(/^#/, "") : v).trim();
  if (!name || [...name].length > 80 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name)) return null;
  return name;
}

/** planque's request message (planque `internal/device` Message): what its subscribe's signature covers. */
export function planqueMessage(base: string, tenant: string, method: string, uri: string, body: string, signedAt: string): string {
  const sum = createHash("sha256").update(body, "utf8").digest("hex");
  return ["planque.request.v1", base.replace(/\/+$/, ""), tenant, method, uri, sum, signedAt].join("\n");
}

/** Where planque subscribes a grant's events. */
export function subscribePath(tenant: string, grant: string): string {
  return `/v1/accounts/${encodeURIComponent(tenant)}/grants/${encodeURIComponent(grant)}/triggers`;
}

/** A signature header's parts: t, the signature (v3), and `with` (sha256:<hex>). Undefined when it isn't a v3. */
export function v3Of(header: string): { at: string; signature: string; with: string } | undefined {
  let at = "", signature = "", w = "", v3 = 0, other = false;
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    const k = (i < 0 ? part : part.slice(0, i)).trim();
    const v = i < 0 ? "" : part.slice(i + 1).trim();
    if (k === "t") at = v;
    else if (k === "v3") { signature = v; v3++; }
    else if (k === "v1" || k === "v2") other = true;
    else if (k === "with") w = v;
  }
  const sum = w.startsWith("sha256:") ? w.slice(7) : "";
  if (other || v3 !== 1 || !at || !signature || !/^[0-9a-f]{64}$/.test(sum)) return undefined;
  return { at, signature, with: sum };
}

/**
 * The pair, checked before anything is made: the install's KIFF signature is a v3 whose `with` is the SHA-256 of planque's
 * own message for exactly this subscribe body, at the same signed_at, and planque's header carries that same signature.
 * KIFF then checks the signature itself (checkSigned, the approval key); planque checks its half when it's forwarded.
 */
export function checkPair(pair: Pick<DoorPair, "grant" | "subscribe" | "signature">, install: { signature: string }, planque: { base: string; tenant: string }): void {
  const kiff = v3Of(install.signature);
  const theirs = v3Of(pair.signature);
  if (!kiff || !theirs) throw new PairError("door_pair_unsigned", "the install and its door are signed together, with one fingerprint");
  const own = createHash("sha256").update(planqueMessage(planque.base, planque.tenant, "POST", subscribePath(planque.tenant, pair.grant), pair.subscribe, kiff.at), "utf8").digest("hex");
  if (kiff.with !== own || theirs.signature !== kiff.signature || theirs.at !== kiff.at) {
    throw new PairError("door_pair_mismatch", "this door isn't the one signed with the install");
  }
}

/**
 * The subscribe body, read against the door it makes: planque's door form only ({account, slug, channels}), exactly this
 * channel, and an event the version wakes on through this connection. Its slug is the event.
 */
export function subscribeOf(pair: DoorPair, wakes: ReadonlyArray<{ kind: string; grant?: string; event?: string }>): { account: string; slug: string } {
  let b: Record<string, unknown>;
  try {
    const v = JSON.parse(pair.subscribe) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    b = v as Record<string, unknown>;
  } catch {
    throw new PairError("door_pair_invalid", "planque's subscribe body isn't JSON");
  }
  const account = typeof b.account === "string" ? b.account : "";
  const slug = typeof b.slug === "string" ? b.slug : "";
  const channels = Array.isArray(b.channels) ? b.channels : [];
  if (Object.keys(b).some((k) => !["account", "slug", "channels"].includes(k)) || !account || account.length > 256 || !EVENT.test(slug)
    || channels.length !== 1 || channels[0] !== pair.channel) {
    throw new PairError("door_pair_mismatch", "the subscription isn't for this door's channel alone");
  }
  if (!wakes.some((t) => (t.kind === "app_event" || t.kind === "door") && t.grant === pair.grant && t.event === slug)) {
    throw new PairError("door_not_in_version", "this version doesn't wake on that event through that connection");
  }
  return { account, slug };
}

/**
 * Forwards the subscribe to planque as signed, at once (planque checks the time, the fingerprint and that it's used once).
 * The trigger's id when planque made it; otherwise its refusal's status only, never its body, and nothing signed is kept.
 */
export async function forwardSubscribe(net: Fetch, planque: { base: string; tenant: string }, pair: DoorPair):
  Promise<{ trigger: string } | { refused: number }> {
  let res: Response;
  try {
    res = await net(`${planque.base.replace(/\/+$/, "")}${subscribePath(planque.tenant, pair.grant)}`, {
      method: "POST", body: pair.subscribe, redirect: "manual",
      headers: { "content-type": "application/json", accept: "application/json", "Planque-Device-Signature": pair.signature },
    });
  } catch {
    return { refused: 502 };
  }
  if (res.status !== 201) return { refused: res.status };
  const out = (await res.json().catch(() => ({}))) as { trigger?: unknown; channels?: unknown };
  const trigger = typeof out.trigger === "string" && GRANT.test(out.trigger) ? out.trigger : "";
  const channels = Array.isArray(out.channels) ? out.channels : [];
  if (!trigger || channels.length !== 1 || channels[0] !== pair.channel) return { refused: 502 };
  return { trigger };
}

/**
 * Whether the Slack app is in the channel now, as planque's channel list says it (`member`, Slack's own `is_member` for the
 * app's token), read with the phone's read proof. undefined when it can't be told: the list unread, redirected or
 * unreadable, the channel not in it, or `member` not said. Never followed: a redirect would carry the phone's signature.
 */
export async function memberNow(net: Fetch, planque: { base: string; tenant: string }, grant: string, channel: string, proof: string): Promise<boolean | undefined> {
  if (!proof || proof.length > 4096 || !GRANT.test(grant)) return undefined;
  let res: Response;
  try {
    res = await net(`${planque.base.replace(/\/+$/, "")}/v1/accounts/${encodeURIComponent(planque.tenant)}/grants/${encodeURIComponent(grant)}/channels`,
      { headers: { accept: "application/json", "Planque-Device-Signature": proof }, redirect: "manual" });
  } catch {
    return undefined;
  }
  if (res.status !== 200) return undefined;
  const out = (await res.json().catch(() => ({}))) as { channels?: unknown };
  if (!Array.isArray(out.channels)) return undefined;
  const c = out.channels.find((x): x is { id: string; member?: unknown } => !!x && typeof x === "object" && (x as { id?: unknown }).id === channel);
  return typeof c?.member === "boolean" ? c.member : undefined;
}

/**
 * What Check again makes of a door's link: only a door that's set up and listening moves (bot_not_in_channel, no_event_yet,
 * check_unreadable). In the channel: no_event_yet, until a message comes. Not in it: bot_not_in_channel. Can't tell:
 * check_unreadable. A working door, or one missing its door or subscription, stays as it is: those take a message, or
 * the signed step.
 */
export function linkAfterCheck(link: DoorLink, member: boolean | undefined): DoorLink {
  if (link !== "bot_not_in_channel" && link !== "no_event_yet" && link !== "check_unreadable") return link;
  return member === true ? "no_event_yet" : member === false ? "bot_not_in_channel" : "check_unreadable";
}
