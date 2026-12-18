// The local fake of KIFF and tafs cloud that tafs on the web previews and is tested against (docs/web.md, "Preview and
// tests"). It serves the repository's files (web/, chrome/src, app/strings, contracts) and answers, under /fake/kiff and
// /fake/cloud, the calls the web makes, from contracts/ fixtures. Its sign-in checks PKCE, the way back and the Terms as
// KIFF's app sign-in does, and its signed reads are checked against the key the sign-in sent, as KIFF checks them. It
// listens on this machine only, and reaches nothing.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { createHash, createPublicKey, createVerify } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SERVED = ["web/", "chrome/src/", "app/strings/", "contracts/"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

export function fakeState() {
  return { codes: new Map(), sessions: new Map(), home: "home.json", terms: "2026-12-01", calls: [], tokens: [], mode: "view" };
}

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

/** KIFF's check of `KIFF-Device-Signature` on a read, over `kiff.request.v1`, against the key the sign-in sent. */
function signedBy(req, session, pathAndQuery, raw) {
  const m = /^t=([^,]+),v1=(.+)$/.exec(req.headers["kiff-device-signature"] ?? "");
  if (!m) return false;
  const hash = createHash("sha256").update(raw).digest("hex");
  const message = ["kiff.request.v1", session.tenant, req.method, pathAndQuery, hash, m[1]].join("\n");
  const key = createPublicKey({ key: Buffer.from(session.pub, "base64url"), format: "der", type: "spki" });
  return createVerify("SHA256").update(message).verify(key, Buffer.from(m[2], "base64"));
}

export function handler(state) {
  return async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    const raw = req.method === "GET" ? "" : await body(req);
    if (p.startsWith("/fake/")) state.calls.push(`${req.method} ${p}`);
    if (p === "/fake/kiff/v1/auth/app/terms") return json(res, 200, { terms_version: state.terms });
    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");

    if (p === "/fake/revoke") {
      state.sessions.clear();
      return json(res, 200, {});
    }
    if (p === "/fake/set") {
      for (const [k, v] of url.searchParams) state[k] = v;
      return json(res, 200, {});
    }

    // KIFF's sign-in page, as a stand-in: the person's tap is the link, which goes back with a code bound to this trip.
    if (p === "/fake/kiff/oauth/authorize") {
      const q = url.searchParams;
      if (q.get("client_id") !== "tafs-app" || q.get("code_challenge_method") !== "S256" || !q.get("state") || !q.get("code_challenge")) return json(res, 400, { error: "invalid_request" });
      const code = "code_" + Math.random().toString(36).slice(2);
      state.codes.set(code, { challenge: q.get("code_challenge"), redirect: q.get("redirect_uri") });
      const back = new URL(q.get("redirect_uri"));
      back.searchParams.set("code", code);
      back.searchParams.set("state", q.get("state"));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><title>KIFF (fake)</title><a id="approve" href="${back.href.replace(/&/g, "&amp;")}">Approve (fake KIFF)</a>`);
      return;
    }
    if (p === "/fake/kiff/v1/auth/app/token" && req.method === "POST") {
      const t = JSON.parse(raw || "{}");
      state.tokens.push(t);
      const c = state.codes.get(t.code);
      state.codes.delete(t.code);
      const challenge = createHash("sha256").update(t.code_verifier ?? "").digest("base64url");
      if (!c || t.client_id !== "tafs-app" || c.challenge !== challenge || c.redirect !== t.redirect_uri) return json(res, 400, { error: "invalid_grant" });
      if (t.terms_version !== state.terms) return json(res, 409, { error: "terms_outdated", terms_version: state.terms });
      if (t.platform !== "web" || t.approval !== "passkey" || t.key_store !== "software" || t.approval_public_key) return json(res, 400, { error: "invalid_request" });
      const token = "tok_" + Math.random().toString(36).slice(2);
      const pub = Buffer.from(t.public_key, "base64").toString("base64url");
      state.sessions.set(token, { tenant: "01faketenant0000000000000", pub });
      return json(res, 200, { access_token: token, token_type: "Bearer", expires_in: 0, tenant: "01faketenant0000000000000", subject: "sub_fake", approval_mode: state.mode });
    }
    if (p === "/fake/kiff/v1/auth/device/logout") {
      state.sessions.delete(bearer);
      res.writeHead(204).end();
      return;
    }
    if (p === "/fake/kiff/v1/me") {
      const s = state.sessions.get(bearer);
      if (!s) return json(res, 401, { error: "invalid_token" });
      if (!signedBy(req, s, "/v1/me", raw)) return json(res, 401, { error: "bad_signature" });
      return json(res, 200, { subject: "sub_fake", tenant: s.tenant, approval_mode: "view" });
    }
    if (p === "/fake/cloud/v1/home") {
      if (!state.sessions.has(bearer)) return json(res, 401, { error: "unauthorized", words: "KIFF did not accept this sign-in" });
      const fixture = JSON.parse(await readFile(path.join(ROOT, "contracts", state.home), "utf8"));
      return json(res, 200, fixture.answer);
    }
    if (p.startsWith("/fake/")) return json(res, 404, { error: "not_found" });

    // The repository's files the page reads, and nothing else.
    const rel = decodeURIComponent(p.replace(/^\/+/, ""));
    const file = path.resolve(ROOT, rel.endsWith("/") ? rel + "index.html" : rel);
    if (!file.startsWith(ROOT + path.sep) || !SERVED.some((s) => path.relative(ROOT, file).startsWith(s))) return json(res, 404, {});
    try {
      const data = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      res.end(data);
    } catch {
      json(res, 404, {});
    }
  };
}

export function serve(port = 0, state = fakeState()) {
  return new Promise((resolve) => {
    const server = http.createServer(handler(state));
    server.listen(port, "127.0.0.1", () => resolve({ server, state, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.env.PORT ?? 8787));
  console.log(`tafs on the web, against the fake: ${url}/web/?fake`);
}
