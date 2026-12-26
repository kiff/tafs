import { createHash, timingSafeEqual } from "node:crypto";
import { errorKind } from "./logsafe.js";

/**
 * Whether a call came through tafs cloud's front door, CloudFront. The function has an address of its own that anybody can
 * call, and there a caller writes every header by themselves, `CloudFront-Viewer-Address` with the rest. So the front door
 * adds a key to each call it passes on (`X-Kiff-Origin`, over whatever a caller sent by that name), and what CloudFront says
 * of a call is believed only beside that key.
 */
export interface FrontDoor {
  /** The keys the front door may send now: one, or two while it changes. Undefined: they couldn't be read. */
  keys(): Promise<readonly string[] | undefined>;
  /** A person's route takes a call that came through the front door, and no other. Off: the others are counted, and go on. */
  only: boolean;
}

export const FRONT_DOOR_HEADER = "x-kiff-origin";

/** `through`: with the front door's key. `past`: without it. `unread`: it can't be told now. */
export type CameBy = "through" | "past" | "unread";

/** How a call came, and what its key was: none at all, or one that isn't the front door's. */
export async function cameBy(sent: string, door: FrontDoor): Promise<{ by: CameBy; header?: "none" | "wrong" }> {
  const keys = await door.keys();
  if (!keys) return { by: "unread" };
  const got = createHash("sha256").update(sent).digest();
  let found = false;
  // Compared over their hashes and every key each time, so how long it takes says neither a length nor which one it was.
  for (const k of keys) if (timingSafeEqual(got, createHash("sha256").update(k).digest())) found = true;
  return found ? { by: "through" } : { by: "past", header: sent ? "wrong" : "none" };
}

/** How long the keys are kept once read, so that a change of key reaches a running function by itself. */
export const FRONT_DOOR_KEPT_MS = 5 * 60_000;
/** How long after a read that failed the next one is made: never by each call. */
export const FRONT_DOOR_RETRY_MS = 60_000;

/** The most keys at once: the one the front door sends, and the one before it. */
const MAX_KEYS = 2;
const KEY = /^[A-Za-z0-9_-]{32,128}$/;

/**
 * The front door's keys, from their own secret (`FRONT_DOOR_SECRET_ID`): one, or two with a space between them while it
 * changes. A read that fails keeps the keys it had. No value is ever logged.
 */
export function frontDoorKeys(read: () => Promise<string | undefined>, now: () => number = Date.now): FrontDoor["keys"] {
  let last: readonly string[] | undefined;
  let kept: { until: number; keys: Promise<readonly string[] | undefined> } | undefined;
  return () => {
    if (!kept || now() >= kept.until) {
      const mine = { until: now() + FRONT_DOOR_KEPT_MS, keys: Promise.resolve(last) };
      const unread = (error: string) => {
        console.warn(JSON.stringify({ event: "front_door_unread", error }));
        mine.until = now() + FRONT_DOOR_RETRY_MS;
        return last;
      };
      mine.keys = read().then((text) => {
        const keys = (text ?? "").split(/\s+/).filter(Boolean);
        if (!keys.length || keys.length > MAX_KEYS || !keys.every((k) => KEY.test(k))) return unread("no_key");
        return (last = keys);
      }).catch((err: unknown) => unread(errorKind(err)));
      kept = mine;
    }
    return kept.keys;
  };
}
