/**
 * The browser clients that call tafs cloud from their own origin, each a CORS request with a preflight first: the tafs Chrome
 * extension's side panel (chrome/src/coach.js), with no host permission for tafs cloud (docs/chrome.md: none is asked at
 * install), and tafs on the web at its one address, a view-only KIFF device in a browser tab (web/). Each carries a bearer
 * and, on a send, a JSON body. A browser is let read the answers of a client's own routes alone, and only from that client's
 * origin: never `*` and never with credentials (the bearer rides in its header, not a cookie). The origin is the CORS gate
 * only: the view-only KIFF session's bearer, and everything tafs cloud checks behind it, stay the checks.
 */

import webRoutes from "../../../contracts/web-cloud-routes.json" with { type: "json" };
import type { HTTPEvent, HTTPResult } from "./handler.js";

/** A Chrome extension's origin: the scheme, and an id of 32 letters a to p, as Chrome makes them, with nothing after. */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

/**
 * The routes the side panel calls: the account's Coach, its live conversation or one chat of it, its list of chats
 * (Previous conversations), a message to it, and a file declared for one (its bytes go straight to storage). Reads and a
 * send only: archiving a chat stays the apps'.
 */
const EXTENSION_ROUTES = [
  /^\/v1\/setup$/,
  // The account's tafs, for the panel to name the tafs that work in this Chrome (docs/chrome-panel.md).
  /^\/v1\/tafs$/,
  /^\/v1\/tafs\/[^/]+\/conversation$/,
  /^\/v1\/tafs\/[^/]+\/conversation\/[^/]+$/,
  /^\/v1\/tafs\/[^/]+\/chats$/,
  /^\/v1\/tafs\/[^/]+\/messages$/,
  /^\/v1\/tafs\/[^/]+\/attachments$/,
];

/** tafs on the web: its one address, exactly (no other subdomain, no port, no path). */
const WEB_ORIGIN = "https://tafs.kiff.dev";

/** A route of contracts/web-cloud-routes.json as a pattern: each `{name}` is one path segment, the rest as written. */
export function routePattern(path: string): RegExp {
  const parts = path.split("/").map((seg) => (/^\{[a-z_]+\}$/.test(seg) ? "[^/]+" : seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  return new RegExp(`^${parts.join("\\/")}$`);
}

/**
 * The routes tafs on the web calls, and no more, each with only the methods the web uses on it, so a route it only reads is
 * never posted to from it: contracts/web-cloud-routes.json, which the web's fake also holds the page to (a call to a route
 * that isn't there fails the web's e2e), so a route goes on the list with the web change that first calls it.
 */
const WEB_ROUTES: Array<[RegExp, string]> = webRoutes.routes.map((r) => [routePattern(r.path), r.methods.join(", ")]);

/**
 * The one route the web may send this browser's planque proof on: a taf's setup, read with GET, which forwards it to
 * planque's grants read alone (`setupGrants`). The proof is signed over that GET of planque's and nothing broader, so it
 * can't stand for a write; and no other route, nor any write, lets the header through from the web's origin.
 */
const WEB_PROOF_ROUTE = routePattern("/v1/tafs/{taf}/setup");
const WEB_PROOF_HEADER = "planque-device-signature";

/**
 * Each browser client: whose origin it is, its routes with the methods allowed on each, and the request headers its preflight
 * allows. The extension's routes take GET and POST, as they always have.
 */
const CLIENTS: Array<{ origin: (o: string) => boolean; routes: Array<[RegExp, string]>; headers: string }> = [
  { origin: (o) => EXTENSION_ORIGIN.test(o), routes: EXTENSION_ROUTES.map((r) => [r, "GET, POST"]), headers: "authorization, content-type" },
  { origin: (o) => o === WEB_ORIGIN, routes: WEB_ROUTES, headers: "authorization, content-type, x-time-zone, x-tafs-app" },
];

function origin(event: HTTPEvent): string {
  const h = event.headers ?? {};
  return (h.origin ?? h.Origin ?? "").trim();
}

/** An extension's origin, when the request is from one, to one of the side panel's routes; else undefined. */
export function extensionOrigin(event: HTTPEvent): string | undefined {
  const o = origin(event);
  return EXTENSION_ORIGIN.test(o) && EXTENSION_ROUTES.some((r) => r.test(event.rawPath)) ? o : undefined;
}

/**
 * The client a request comes from, when its origin is one, the route is one of that client's, and the method is one that
 * route allows (for a preflight, the method it asks for); else undefined.
 */
function clientOf(event: HTTPEvent): { origin: string; headers: string; methods: string } | undefined {
  const o = origin(event);
  const m = event.requestContext.http.method.toUpperCase();
  const h = event.headers ?? {};
  const asked = (m === "OPTIONS" ? (h["access-control-request-method"] ?? h["Access-Control-Request-Method"] ?? "") : m).trim().toUpperCase();
  for (const c of CLIENTS) {
    if (!c.origin(o)) continue;
    const route = c.routes.find(([r]) => r.test(event.rawPath));
    if (!route || !route[1].split(", ").includes(asked)) continue;
    const proof = o === WEB_ORIGIN && asked === "GET" && WEB_PROOF_ROUTE.test(event.rawPath);
    return { origin: o, headers: proof ? `${c.headers}, ${WEB_PROOF_HEADER}` : c.headers, methods: route[1] };
  }
  return undefined;
}

/**
 * A browser client's preflight for one of its routes from its origin, for a method that route allows: 204, the route's
 * methods, with its bearer and a JSON body.
 * Undefined for anything else, which goes on as any request does. It reads and writes nothing.
 */
export function extensionPreflight(event: HTTPEvent): HTTPResult | undefined {
  if (event.requestContext.http.method.toUpperCase() !== "OPTIONS") return undefined;
  const c = clientOf(event);
  if (!c) return undefined;
  return {
    statusCode: 204,
    headers: {
      "access-control-allow-origin": c.origin,
      "access-control-allow-methods": c.methods,
      "access-control-allow-headers": c.headers,
      "access-control-max-age": "600",
      vary: "Origin",
    },
    body: "",
  };
}

/** The answer readable by the client that asked, on its own route: its origin echoed, and Vary: Origin on any client's route. */
export function withExtensionCORS(event: HTTPEvent, r: HTTPResult): HTTPResult {
  if (!CLIENTS.some((c) => c.routes.some(([x]) => x.test(event.rawPath)))) return r;
  const headers: Record<string, string> = { ...r.headers, vary: r.headers.vary ? `${r.headers.vary}, Origin` : "Origin" };
  const c = clientOf(event);
  if (c) headers["access-control-allow-origin"] = c.origin;
  return { ...r, headers };
}
