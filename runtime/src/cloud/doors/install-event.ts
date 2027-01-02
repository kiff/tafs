/**
 * One yes for a version and the one app event it wakes on: the install's own signature carries planque's subscription to
 * that event, as a Slack door's install carries its channel's (install-door.ts). The install's KIFF signature is a v3 whose
 * `with` is the SHA-256 of planque's own message for exactly this subscribe body (checkPair), so what the person's one
 * fingerprint signed is what planque subscribes, byte for byte, filters included. Checked before anything is made: the
 * body is planque's app-event form alone ({account, slug, config}), for an event this version wakes on, through that wake's
 * own connection, with exactly that wake's filters. An install that carries no event meets today's second card, unchanged.
 */
import { PairError, subscribePath } from "./install-door.js";
import type { Trigger } from "../triggers.js";

type Fetch = typeof fetch;

/** The install body's `event`: which of the version's app events (its stop), its connection, and planque's subscribe body. */
export interface EventPair {
  /** The stop, as the dial and POST …/knob/subscriptions name it: `trg_event_<n>`, the version's n-th app event. */
  trigger: string;
  /** The connection the event is heard through (planque's grant). */
  grant: string;
  /** planque's subscribe body, byte for byte as the phone signed it, and its Planque-Subscribe-Signature. */
  subscribe: string;
  signature: string;
}

const GRANT = /^[A-Za-z0-9_-]{1,128}$/;
const STOP = /^trg_event_([1-9][0-9]{0,3})$/;
const EVENT = /^[A-Za-z0-9_.-]{1,128}$/;

/** The install body's `event`, or undefined when it has none. An `event` that isn't a well-formed pair is refused. */
export function eventPairOf(v: unknown, signature: string | undefined): EventPair | undefined {
  if (v === undefined) return undefined;
  const d = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const trigger = typeof d.trigger === "string" ? d.trigger : "";
  const grant = typeof d.grant === "string" ? d.grant : "";
  const subscribe = typeof d.subscribe === "string" ? d.subscribe : "";
  if (!STOP.test(trigger) || !GRANT.test(grant) || !subscribe || subscribe.length > 8192
    || Object.keys(d).some((k) => !["trigger", "grant", "subscribe"].includes(k))) {
    throw new PairError("event_pair_invalid", "an event at install names its stop, its connection and planque's subscribe body");
  }
  if (!signature || signature.length > 4096) throw new PairError("event_pair_unsigned", "an event at install comes with planque's subscription, signed with the install");
  return { trigger, grant, subscribe, signature };
}

/** The same JSON value, whatever its keys' order: filters compared as values, never as a string a client spelled. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/**
 * The subscribe body, read against the version it's installed with: planque's app-event form only ({account, slug,
 * config}), for the version's own n-th app event (the stop), through that wake's connection, its slug that wake's event,
 * and its filters exactly that wake's, no wider and no other. Anything else is refused before anything is made.
 */
export function eventSubscribeOf(pair: EventPair, wakes: readonly Trigger[]): { wake: Trigger; account: string } {
  const events = wakes.filter((t) => t.kind === "app_event");
  const wake = events[Number(STOP.exec(pair.trigger)?.[1] ?? "0") - 1];
  if (!wake || !wake.grant || !wake.event) throw new PairError("event_not_woken", "this version doesn't wake on that event");
  let b: Record<string, unknown>;
  try {
    const v = JSON.parse(pair.subscribe) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    b = v as Record<string, unknown>;
  } catch {
    throw new PairError("event_pair_invalid", "planque's subscribe body isn't JSON");
  }
  const account = typeof b.account === "string" ? b.account : "";
  const slug = typeof b.slug === "string" ? b.slug : "";
  const config = b.config;
  if (Object.keys(b).some((k) => !["account", "slug", "config"].includes(k)) || !account || account.length > 256 || !EVENT.test(slug)
    || !config || typeof config !== "object" || Array.isArray(config)) {
    throw new PairError("event_pair_invalid", "the subscription is planque's app-event form: its account, its event and its filters");
  }
  if (pair.grant !== wake.grant || slug !== wake.event) throw new PairError("event_pair_mismatch", "the subscription isn't for this version's event through its connection");
  if (canonical(config) !== canonical(wake.config ?? {})) throw new PairError("event_pair_mismatch", "the subscription's filters aren't the ones this version wakes on");
  return { wake, account };
}

/**
 * planque's subscription, forwarded as signed, once the version is live: its answer is its trigger id, which is tafs cloud's
 * record that the event is subscribed. Never followed: a redirect would carry the signature elsewhere. A refusal is said by
 * its status alone, and the event then waits on its own card, as before.
 */
export async function forwardEvent(net: Fetch, planque: { base: string; tenant: string }, pair: EventPair):
  Promise<{ subscription: string } | { refused: number }> {
  let res: Response;
  try {
    res = await net(`${planque.base.replace(/\/+$/, "")}${subscribePath(planque.tenant, pair.grant)}`, {
      method: "POST", body: pair.subscribe, redirect: "manual",
      headers: { "content-type": "application/json", accept: "application/json", "Planque-Device-Signature": pair.signature },
    });
  } catch {
    return { refused: 502 };
  }
  if (res.status !== 201 && res.status !== 200) return { refused: res.status };
  const out = (await res.json().catch(() => ({}))) as { id?: unknown; trigger?: unknown };
  const id = typeof out.id === "string" ? out.id : typeof out.trigger === "string" ? out.trigger : "";
  return GRANT.test(id) ? { subscription: id } : { refused: 502 };
}
