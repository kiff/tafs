import { describe, expect, it } from "vitest";
import webRoutes from "../../contracts/web-cloud-routes.json" with { type: "json" };
import { extensionOrigin, extensionPreflight, routePattern, withExtensionCORS } from "../src/cloud/extension-cors.js";
import { handle, type Deps, type HTTPEvent, type HTTPResult } from "../src/cloud/handler.js";

// The Chrome extension's side panel talks to Coach from its own origin with no host permission for tafs cloud, so Chrome
// asks first (22 Nov, the owner's Chrome: the preflight got 401). Only an extension's origin, on the panel's routes,
// is let read the answers: never `*`, never with credentials.
const EXT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const ev = (method: string, path: string, origin?: string): HTTPEvent => ({
  rawPath: path,
  requestContext: { http: { method } },
  headers: origin === undefined ? {} : { origin, "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" },
});
const answer = (): HTTPResult => ({ statusCode: 401, headers: { "content-type": "application/json" }, body: `{"error":"sign in"}` });
const ROUTES = ["/v1/setup", "/v1/tafs", "/v1/tafs/taf-1/conversation", "/v1/tafs/taf-1/conversation/s-1", "/v1/tafs/taf-1/chats", "/v1/tafs/taf-1/messages", "/v1/tafs/taf-1/attachments"];

describe("the Chrome extension's side panel routes (extension-cors.ts)", () => {
  it("answer Chrome's preflight from an extension's origin: 204, GET and POST, its bearer and a JSON body, no credentials", () => {
    for (const path of ROUTES) {
      const r = extensionPreflight(ev("OPTIONS", path, EXT));
      expect(r, path).toEqual({
        statusCode: 204,
        headers: {
          "access-control-allow-origin": EXT, "access-control-allow-methods": "GET, POST",
          "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "600", vary: "Origin",
        },
        body: "",
      });
      // The call itself is no preflight: it goes on to the route.
      for (const method of ["GET", "POST"]) expect(extensionPreflight(ev(method, path, EXT)), `${method} ${path}`).toBeUndefined();
    }
  });

  it("echo that origin on the answers themselves, refusals included, with Vary: Origin, and never Allow-Credentials", () => {
    for (const path of ROUTES) {
      const r = withExtensionCORS(ev("GET", path, EXT), answer());
      expect(r.headers["access-control-allow-origin"]).toBe(EXT);
      expect(r.headers.vary).toBe("Origin");
      expect(r.headers["access-control-allow-credentials"]).toBeUndefined();
      expect(r.statusCode).toBe(401);
      expect(r.body).toBe(answer().body);
    }
  });

  it("say nothing to any other origin: a web page, another scheme, an id not Chrome's shape, a look-alike, null, none", () => {
    for (const origin of ["https://evil.example", "moz-extension://abcdefghijklmnopabcdefghijklmnop", "chrome-extension://abcdefghijklmnopabcdefghijklmnoz",
      "chrome-extension://abcdefghijklmnopabcdefghijklmnop.evil.example", "chrome-extension://abcdefghijklmnopabcdefghijklmnop/x", "chrome-extension://short", "null", ""]) {
      expect(extensionPreflight(ev("OPTIONS", "/v1/setup", origin)), origin).toBeUndefined();
      expect(withExtensionCORS(ev("GET", "/v1/setup", origin), answer()).headers["access-control-allow-origin"], origin).toBeUndefined();
      expect(extensionOrigin(ev("GET", "/v1/setup", origin)), origin).toBeUndefined();
    }
  });

  it("only on those routes: any other route gets no preflight answer and no CORS header", () => {
    for (const path of ["/v1/tafs/taf-1/chats/s-1/archive", "/v1/tafs/taf-1/chats/archived", "/v1/tafs/taf-1/conversation/s-1/x", "/v1/tafs/", "/v1/tafs/taf-1", "/v1/tafs/taf-1/messages/stream", "/v1/tafs/taf-1/attachments/att_1", "/v1/connect/grants/g/check", "/v1/setup/x", "/v1/home"]) {
      expect(extensionPreflight(ev("OPTIONS", path, EXT)), path).toBeUndefined();
      expect(withExtensionCORS(ev("GET", path, EXT), answer()).headers["access-control-allow-origin"], path).toBeUndefined();
    }
  });

  it("answer the preflight in handle() before anything is read, and the rest as before, with the origin", async () => {
    // Any read of the services fails the test: the preflight touches none.
    const untouched = new Proxy({}, { get: (_t, k) => { throw new Error(`the preflight read deps.${String(k)}`); } }) as Deps;
    const pre = await handle(ev("OPTIONS", "/v1/tafs/taf-1/messages", EXT), untouched);
    expect(pre.statusCode).toBe(204);
    expect(pre.headers["access-control-allow-origin"]).toBe(EXT);
    expect(pre.headers["strict-transport-security"]).toBeDefined();
    // An OPTIONS from a web page goes on as any request does: no CORS answer.
    const web = await handle(ev("OPTIONS", "/v1/setup", "https://evil.example"), {} as Deps).catch((e) => e);
    expect(web.headers?.["access-control-allow-origin"]).toBeUndefined();
  });
});

// tafs on the web, a view-only KIFF device in a browser tab at its one address, calls tafs cloud as the extension does: its own
// origin exactly, its own routes, its bearer in a header, never `*`, never credentials.
describe("tafs on the web's routes (extension-cors.ts)", () => {
  const WEB = "https://tafs.kiff.dev";
  // Each route the web calls, with the methods it uses there (contracts/web-cloud-routes.json), a sample path for each:
  // what it only reads is never posted to from it.
  const sample = (path: string) => path.replace(/\{([a-z_]+)\}/g, (_m, name: string) => `${name}-1`);
  const WEB_ROUTES: Array<[string, string]> = webRoutes.routes.map((r) => [sample(r.path), r.methods.join(", ")]);
  const pre = (path: string, method: string, o = WEB): HTTPEvent => ({ rawPath: path, requestContext: { http: { method: "OPTIONS" } },
    headers: { origin: o, "access-control-request-method": method, "access-control-request-headers": "authorization,content-type" } });
  const call = (path: string, method: string, o = WEB): HTTPEvent => ({ rawPath: path, requestContext: { http: { method } }, headers: { origin: o } });

  it("the list is the reviewed set: each route once, its methods its own and in order, nothing that signs, approves, archives or files", () => {
    const paths = webRoutes.routes.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const r of webRoutes.routes) {
      expect(r.path, r.path).toMatch(/^\/v1(\/([a-z0-9-]+|\{[a-z_]+\}))+$/);
      expect(r.methods.length, r.path).toBeGreaterThan(0);
      expect(new Set(r.methods).size, r.path).toBe(r.methods.length);
      for (const m of r.methods) expect(["GET", "POST", "PUT", "DELETE"], `${m} ${r.path}`).toContain(m);
    }
    // The apps' alone, never the web's: a version made live, a trial installed, a removal or a discard (each
    // signed by the approving device), a draft's claim, archiving, files and attachments, a door's pair, and Coach's start as a
    // POST. None is on the list in any form.
    for (const p of paths) {
      expect(p, p).not.toMatch(/\/(versions|install|live|claim|archive|archived|chats|files|attachments|doors|pair|drafts|discard|knobs|switch)(\/|$)/);
    }
    expect(paths).not.toContain("/v1/tafs/{taf}");
    expect(webRoutes.routes.find((r) => r.path === "/v1/setup")?.methods).toEqual(["GET"]);
    // Each write names its one method: a route the web only writes to is never read from it, and the other way.
    const writes = Object.fromEntries(webRoutes.routes.filter((r) => r.methods.some((m) => m !== "GET")).map((r) => [r.path, r.methods.join(", ")]));
    expect(writes).toEqual({
      "/v1/brief/decisions/{decision}/later": "POST", "/v1/home/coach-waiting/set-aside": "POST", "/v1/home/coach-waiting/{session}/set-aside": "POST",
      "/v1/halt": "GET, POST", "/v1/me/ai-consent": "GET, POST, DELETE", "/v1/me/ai-consent/upgrade-seen": "POST",
      "/v1/me/data-export": "GET, POST", "/v1/needs-you/sign-in/{grant}/{site}/later": "POST", "/v1/record/{id}/report": "POST",
      "/v1/tafs/{taf}/messages": "POST", "/v1/tafs/{taf}/steer": "POST", "/v1/tafs/{taf}/components/{component}/answer": "POST",
      "/v1/tafs/{taf}/halt": "GET, POST", "/v1/tafs/{taf}/held-sign-in/skip": "POST", "/v1/tafs/{taf}/improve": "POST", "/v1/tafs/{taf}/memory/{note}": "DELETE", "/v1/tafs/{taf}/promise": "PUT",
      "/v1/tafs/{taf}/requests/{request}/deliveries/{delivery}/send": "POST", "/v1/tafs/{taf}/run": "POST", "/v1/tafs/{taf}/trial/messages": "POST",
    });
  });

  it("a {name} is one path segment, never more and never none", () => {
    const r = routePattern("/v1/tafs/{taf}/runs/{session}");
    expect(r.test("/v1/tafs/t-1/runs/s-1")).toBe(true);
    for (const p of ["/v1/tafs/t-1/runs/s-1/x", "/v1/tafs/t-1/runs/", "/v1/tafs//runs/s-1", "/v1/tafs/a/b/runs/s-1", "/x/v1/tafs/t-1/runs/s-1", "/v1/tafs/t-1/runs/s-1/"]) {
      expect(r.test(p), p).toBe(false);
    }
    // The rest is as written: a dot or a dash in it is that character, not a pattern.
    expect(routePattern("/v1/me/ai-consent").test("/v1/me/ai-consent")).toBe(true);
    expect(routePattern("/v1/a.b").test("/v1/aXb")).toBe(false);
  });

  it("answer its preflight from its one address, for each route's own methods: 204, its bearer, JSON, its zone and app headers, no credentials", () => {
    for (const [path, methods] of WEB_ROUTES) {
      for (const m of methods.split(", ")) {
        expect(extensionPreflight(pre(path, m)), `${m} ${path}`).toEqual({
          statusCode: 204,
          headers: {
            "access-control-allow-origin": WEB, "access-control-allow-methods": methods,
            // The browser's planque proof on a taf's setup read alone (GET), the plain list everywhere else.
            "access-control-allow-headers": `authorization, content-type, x-time-zone, x-tafs-app${m === "GET" && /^\/v1\/tafs\/[^/]+\/setup$/.test(path) ? ", planque-device-signature" : ""}`,
            "access-control-max-age": "600", vary: "Origin",
          },
          body: "",
        });
        const r = withExtensionCORS(call(path, m), answer());
        expect(r.headers["access-control-allow-origin"], `${m} ${path}`).toBe(WEB);
        expect(r.headers.vary, `${m} ${path}`).toBe("Origin");
        expect(r.headers["access-control-allow-credentials"], `${m} ${path}`).toBeUndefined();
      }
    }
  });

  it("never a method the route doesn't take from the web: Coach's start is read, never posted to (a draft key's claim)", () => {
    for (const [path, methods] of WEB_ROUTES) {
      for (const m of ["GET", "POST", "PUT", "DELETE", "PATCH"].filter((x) => !methods.split(", ").includes(x))) {
        expect(extensionPreflight(pre(path, m)), `${m} ${path}`).toBeUndefined();
        expect(withExtensionCORS(call(path, m), answer()).headers["access-control-allow-origin"], `${m} ${path}`).toBeUndefined();
      }
    }
    expect(extensionPreflight(pre("/v1/setup", "POST"))).toBeUndefined();
  });

  it("lets the browser's planque proof through on a taf's setup read alone: never another route, a write, or another origin", () => {
    const allowed = (path: string, m: string, o = WEB) => extensionPreflight(pre(path, m, o))?.headers["access-control-allow-headers"] ?? "";
    expect(allowed("/v1/tafs/taf-1/setup", "GET")).toContain("planque-device-signature");
    expect(extensionPreflight(pre("/v1/tafs/taf-1/setup", "GET"))?.headers["access-control-allow-origin"]).toBe(WEB);
    // Every other route the web calls, each of its methods (its writes too): the header isn't allowed, so the browser can't send it.
    for (const [path, methods] of webRoutes.routes.map((r) => [r.path.replace(/\{[a-z_]+\}/g, "x"), r.methods] as const)) {
      for (const m of methods) {
        if (path === "/v1/tafs/x/setup" && m === "GET") continue;
        expect(allowed(path, m), `${m} ${path}`).not.toContain("planque-device-signature");
      }
    }
    // A POST or DELETE on the setup route gets no answer at all from the web's origin, and the extension never gets the header.
    for (const m of ["POST", "PUT", "DELETE"]) expect(extensionPreflight(pre("/v1/tafs/taf-1/setup", m)), m).toBeUndefined();
    expect(allowed("/v1/tafs/taf-1/messages", "POST", EXT)).not.toContain("planque-device-signature");
  });

  it("never for another address, on any of its routes: a look-alike, http, a port, a subdomain, the parent, null, none", () => {
    for (const o of ["https://tafs.kiff.dev.evil.test", "https://tafs.kiff.dev.evil.example", "http://tafs.kiff.dev", "https://tafs.kiff.dev:8443",
      "https://x.tafs.kiff.dev", "https://kiff.dev", "https://TAFS.KIFF.DEV", "https://tafs.kiff.dev/", "null", "", "*"]) {
      for (const [path, methods] of WEB_ROUTES) {
        const m = methods.split(", ")[0]!;
        expect(extensionPreflight(pre(path, m, o)), `${o} ${m} ${path}`).toBeUndefined();
        expect(withExtensionCORS(call(path, m, o), answer()).headers["access-control-allow-origin"], `${o} ${m} ${path}`).toBeUndefined();
      }
    }
  });

  it("never on a route it doesn't call, nor under one it does, and it isn't the extension", () => {
    // Nor a route the web doesn't call (the change that first calls it adds it), nor a route under one of its own: Home's
    // discard and a taf's archive are the apps' (each pattern is anchored at both ends).
    for (const path of ["/v1/tafs/taf-1", "/v1/tafs/taf-1/chats", "/v1/tafs/taf-1/attachments", "/v1/tafs/taf-1/versions/3/live",
      "/v1/tafs/taf-1/trial/install", "/v1/tafs/taf-1/chats/s-1/archive", "/v1/connect/grants/g/check", "/v1/me/ai-consent/x", "/v1/home/coach-waiting",
      "/v1/home/setting-up/t-1/discard", "/v1/home/", "/x/v1/home", "/v1/setup/claim", "/v1/tafs/taf-1/steer/x", "/v1/files", "/v1/logos/abc",
      "/v1/me/data-export/x", "/v1/record/r-1/report/x", "/v1/halt/x"]) {
      for (const m of ["GET", "POST", "PUT", "DELETE"]) {
        expect(extensionPreflight(pre(path, m)), `${m} ${path}`).toBeUndefined();
        expect(withExtensionCORS(call(path, m), answer()).headers["access-control-allow-origin"], `${m} ${path}`).toBeUndefined();
      }
    }
    // The account's tafs, which the web only reads (a taf's whole job, its next run): never made, changed or removed from it.
    for (const m of ["POST", "PUT", "DELETE"]) {
      expect(extensionPreflight(pre("/v1/tafs", m)), `${m} /v1/tafs`).toBeUndefined();
      expect(withExtensionCORS(call("/v1/tafs", m), answer()).headers["access-control-allow-origin"], `${m} /v1/tafs`).toBeUndefined();
    }
    // The language rule for a request from the extension (its browser's language says nothing) isn't the web's.
    expect(extensionOrigin(ev("GET", "/v1/setup", WEB))).toBeUndefined();
    // And the extension's own routes are as they were: the web's list adds nothing to its origin.
    expect(extensionPreflight(ev("OPTIONS", "/v1/home", EXT))).toBeUndefined();
    expect(extensionPreflight(ev("OPTIONS", "/v1/halt", EXT))).toBeUndefined();
  });
});
