/**
 * How long tafs cloud waits for planque. A read of planque carried no bound of its own, so a list planque was slow to make
 * (29 Dec: it told KIFF every older connection again before it answered, some 50 s for one account) held each request
 * until the function was cut at 60 s, and the app said it couldn't reach anything. Past this bound the call fails as a
 * network error does, and every reader already answers that as a list that couldn't be read.
 */
export const PLANQUE_READ_MS = 15_000;

type Fetch = typeof fetch;

/**
 * `net`, with a deadline on each call to planque (`base`) that doesn't set its own signal. Any other call is `net`'s,
 * unchanged, so KIFF's and the engine's own bounds stay theirs.
 */
export function planqueBound(base: string | undefined, net: Fetch = fetch, ms = PLANQUE_READ_MS): Fetch {
  const root = (base ?? "").replace(/\/+$/, "");
  if (!root) return net;
  return ((input: Parameters<Fetch>[0], init?: Parameters<Fetch>[1]) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const toPlanque = url === root || url.startsWith(`${root}/`);
    return net(input, toPlanque && !init?.signal ? { ...init, signal: AbortSignal.timeout(ms) } : init);
  }) as Fetch;
}
