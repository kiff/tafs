/**
 * How a person goes on with a request that was refused for want of their signature, as KIFF says it (`go_on`): sign it on
 * this device, ask their phone for it, add a phone, wait for the phone's app to draw it, or do it on the phone.
 *
 * KIFF has the one table of what a computer may ask a phone for, and knows this device and its person's phones. It puts the
 * word on its own refusals. tafs cloud refuses an unsigned request before KIFF hears of it, so it asks here, on every such
 * refusal and in one place (`withRefusalWords`): a new signed request has its word with nothing written for it, and tafs cloud
 * keeps no list of them.
 *
 * It never changes the refusal. That's made by now, and the question carries no signature, so its answer can't be a yes.
 */
import { createHash } from "node:crypto";

import { type Fetch, KIFF_API } from "./kiff.js";

/** The codes of a refusal that the person's own signature would have met, on a device that may sign. */
const UNSIGNED: ReadonlySet<unknown> = new Set(["view_only", "signature_required", "signature_missing", "fingerprint_needed"]);

/** KIFF's words. One it adds later goes out once it's here: a word nobody has read into the apps' table helps nobody. */
const WAYS: ReadonlySet<unknown> = new Set(["sign", "ask", "add_phone", "not_yet", "on_phone"]);

/** Whether a refusal is for want of the person's signature. */
export const wantsSignature = (status: number, code: unknown): boolean => status === 403 && UNSIGNED.has(code);

/** How long KIFF has to answer: the refusal waits for it, so not long. */
const GO_ON_MS = 3000;

/** The request that was refused, as its sender made it. */
export interface Refused { token: string; method: string; uri: string; body: string }

/** KIFF's word for how to go on with `refused`, or undefined when it says none or doesn't answer: the refusal then goes as it is. */
export async function goOnWith(refused: Refused, net: Fetch, base: string = KIFF_API): Promise<string | undefined> {
  try {
    const res = await net(`${base}/v1/me/device-signature`, {
      method: "POST",
      headers: { authorization: `Bearer ${refused.token}`, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ method: refused.method, uri: refused.uri, body_sha256: createHash("sha256").update(refused.body, "utf8").digest("hex") }),
      signal: AbortSignal.timeout(GO_ON_MS),
    });
    if (res.status !== 403) return undefined;
    const { go_on: word } = (await res.json()) as { go_on?: unknown };
    return WAYS.has(word) ? (word as string) : undefined;
  } catch {
    return undefined;
  }
}
