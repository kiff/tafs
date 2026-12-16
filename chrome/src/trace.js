// The W3C trace each request to our own services carries (docs/chrome.md, "The trace on each request"), so one request can
// be followed through planque, KIFF and tafs cloud: `traceparent: 00-<32 lowercase hex>-<16 lowercase hex>-01`, a fresh
// trace id and parent id for every request, from the system's secure random, neither all zeros. Only to planque, KIFF's API
// and tafs cloud, over https on the default port with no user in the address; never to storage, a page's host or any other
// host. Never logged and never in an address. `tracestate` and `baggage` go nowhere: either can carry a vendor's data.

export const HEADER = "traceparent";

/** Taken off every request before it goes, wherever it goes: only a fresh `traceparent` of ours is ever sent. */
export const NEVER_PASSED_ON = Object.freeze([HEADER, "tracestate", "baggage"]);

/** Our own services' hosts: planque, KIFF's API and tafs cloud. */
export const OUR_HOSTS = Object.freeze(["planque.kiff.dev", "api.kiff.dev", "cloud.tafs.kiff.dev"]);

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

function drawn(size, fill) {
  const bytes = new Uint8Array(size);
  do fill(bytes);
  while (bytes.every((b) => b === 0));
  return hex(bytes);
}

/** A fresh header value. `fill` fills its bytes with random ones (the system's secure random unless a test gives one). */
export function newTraceparent(fill = (bytes) => crypto.getRandomValues(bytes)) {
  return `00-${drawn(16, fill)}-${drawn(8, fill)}-01`;
}

/** Whether a request to `url` carries one: https, on exactly one of our hosts, on the default port, with no user. */
export function goesTo(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  return u.protocol === "https:" && u.port === "" && u.username === "" && u.password === "" && OUR_HOSTS.includes(u.hostname);
}

/**
 * `fetchFn` with the trace: every trace header taken off every request, and a fresh `traceparent` put on one to our own
 * hosts. A request to our hosts follows no redirect (`redirect: "error"` unless it asked for `manual`), since a redirect
 * keeps a request's headers and could take the trace to a host that isn't ours. Any other request with no trace header
 * goes exactly as it was given.
 */
export function traced(fetchFn, fill) {
  const wrapped = (input, init) => {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input && input.url;
    const ours = goesTo(url);
    const given = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
    if (!ours && !NEVER_PASSED_ON.some((name) => given.has(name))) return fetchFn(input, init);
    for (const name of NEVER_PASSED_ON) given.delete(name);
    const next = { ...(init || {}), headers: given };
    if (ours) {
      given.set(HEADER, newTraceparent(fill));
      const asked = (init && init.redirect) || (input instanceof Request ? input.redirect : undefined);
      next.redirect = asked === "manual" ? "manual" : "error";
    }
    return fetchFn(input instanceof Request ? new Request(input, next) : input, next);
  };
  wrapped.traced = true;
  return wrapped;
}

/** Puts the trace on `scope.fetch` once (the service worker's and the side panel's own), so every request there has it. */
export function installTrace(scope = globalThis) {
  if (!scope.fetch.traced) scope.fetch = traced(scope.fetch.bind(scope));
  return scope.fetch;
}
