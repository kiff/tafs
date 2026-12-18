import { describe, expect, it } from "vitest";
import { extensionOrigin, extensionPreflight, withExtensionCORS } from "../src/cloud/extension-cors.js";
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
  const WEB_ROUTES = ["/v1/home", "/v1/setup", "/v1/tafs/taf-1/conversation",
    "/v1/tafs/taf-1/conversation/s-1", "/v1/tafs/taf-1/messages", "/v1/tafs/taf-1/steer", "/v1/tafs/taf-1/components/c-1/answer", "/v1/me/ai-consent"];

  it("answer its preflight from its one address: 204, GET and POST, its bearer, JSON, its zone and app headers, no credentials", () => {
    for (const path of WEB_ROUTES) {
      expect(extensionPreflight(ev("OPTIONS", path, WEB)), path).toEqual({
        statusCode: 204,
        headers: {
          "access-control-allow-origin": WEB, "access-control-allow-methods": "GET, POST",
          "access-control-allow-headers": "authorization, content-type, x-time-zone, x-tafs-app", "access-control-max-age": "600", vary: "Origin",
        },
        body: "",
      });
      const r = withExtensionCORS(ev("GET", path, WEB), answer());
      expect(r.headers["access-control-allow-origin"], path).toBe(WEB);
      expect(r.headers["access-control-allow-credentials"], path).toBeUndefined();
    }
  });

  it("never for another address, nor on a route it doesn't call, and it isn't the extension", () => {
    for (const o of ["https://tafs.kiff.dev.evil.example", "http://tafs.kiff.dev", "https://tafs.kiff.dev:8443", "https://x.tafs.kiff.dev", "https://kiff.dev", "null", ""]) {
      expect(extensionPreflight(ev("OPTIONS", "/v1/home", o)), o).toBeUndefined();
      expect(withExtensionCORS(ev("GET", "/v1/home", o), answer()).headers["access-control-allow-origin"], o).toBeUndefined();
    }
    // Nor a route the web doesn't call yet: the batch that first calls it adds it.
    for (const path of ["/v1/recipes", "/v1/usage/balance", "/v1/halt", "/v1/tafs/taf-1/chats", "/v1/tafs/taf-1/attachments", "/v1/tafs/taf-1/chats/s-1/archive", "/v1/connect/grants/g/check", "/v1/me/ai-consent/x"]) {
      expect(extensionPreflight(ev("OPTIONS", path, WEB)), path).toBeUndefined();
      expect(withExtensionCORS(ev("GET", path, WEB), answer()).headers["access-control-allow-origin"], path).toBeUndefined();
    }
    // The language rule for a request from the extension (its browser's language says nothing) isn't the web's.
    expect(extensionOrigin(ev("GET", "/v1/setup", WEB))).toBeUndefined();
  });
});
