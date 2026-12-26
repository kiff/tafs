import { generateKeyPairSync, sign } from "node:crypto";
import { OP_ARG } from "../src/cloud/coach.js";
import { SETUP_JOB } from "../src/cloud/definition-of.js";
import { type Deps, handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { sha256 } from "../src/cloud/jcs.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs, removalSig } from "./fakes.js";

/**
 * Coach's tools as KIFF's gateway reaches them: an account with Refunds and Coach's own taf, KIFF's permit for exactly
 * each call, and the handler with every service faked. Shared by Coach's tool tests and the recorded-turn replays.
 */
export const T = "t_acme";
export const ISSUER = "https://kiff.test";
export const HOST = "tafs.test";
export const AUD = `https://${HOST}/v1/mcp`;
export const RAE = "taf-aaaa0000000000000000";
export const SETUP = "taf-5e700000000000000000";
export const { publicKey, privateKey } = generateKeyPairSync("ed25519");
export const ME = { tenant_id: T, subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };

export function world() {
  const agents = fakeAgents();
  const tafs = memoryTafs();
  const coach = memoryCoach();
  for (const taf of [
    { id: RAE, name: "Refunds", job: "refunds", kiffAgent: "agent_rae", nameClaim: "c1", created: "2026-10-15T09:00:00Z" },
    { id: SETUP, name: "Setup", job: SETUP_JOB, kiffAgent: "agent_coach", nameClaim: "c2", created: "2026-10-15T09:00:00Z" },
  ] as Taf[]) {
    tafs.held.set(`${T}#${taf.id}`, taf);
    void agents.api.putAgent(T, taf.id, {} as never);
  }
  void agents.api.createSchedule(T, { id: RAE, agent: RAE, cron: "*/30 * * * *", input: "Work the refund queue.", enabled: true });
  agents.versions.set(`${T}|${RAE}`, [
    { n: 1, note: "As it was set up", by: "u_ana", created: "2026-10-15T09:00:00Z", digest: "d1", live: true },
    { n: 2, note: "Asks before refunds over 50", by: "setup", created: "2026-10-16T09:00:00Z", digest: "d2", live: false, draft: "drf_2" },
  ]);
  agents.calls.length = 0;
  let jti = 0;
  /** What was pushed to the account's one phone: what shows on it, and the silent word that something changed. */
  const pushed: Array<{ token: string; payload: Record<string, unknown> }> = [];
  const quiet: typeof pushed = [];
  const phone = { token: "a".repeat(64), environment: "production" as const, subject: "u_ana", answers: true, at: "" };
  const deps: Deps = {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
    removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [phone], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async (d, n) => { (n.kind === "background" ? quiet : pushed).push({ token: d.token, payload: n.payload }); return "sent" as const; } },
    forward: async () => undefined,
    coach, permitKeys: async (kid) => { if (kid !== "k1") throw new Error("unknown"); return publicKey; },
    kiffBase: ISSUER, now: () => new Date("2026-10-16T12:00:00Z"),
    fetch: (async (url: string, init?: RequestInit) => {
      if (url.endsWith("/v1/me")) return new Response(JSON.stringify(ME));
      if (url.endsWith("/v1/me/device-signature")) return new Response(JSON.stringify({ signed: true, key: "critical" }));
      if (url.endsWith("/v1/coach/act")) {
        // By default the person uses and manages Refunds, with a run grant for it.
        const body = JSON.parse(String(init?.body)) as { permit: string; agent?: string };
        const act = JSON.parse(Buffer.from(body.permit.split(".")[1]!, "base64url").toString()).act.sub as string;
        const may = { use: true, oversee: false, manage: true, grant: `krg_${act}` };
        return new Response(JSON.stringify(body.agent ? may : { agents: { agent_rae: may } }));
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch,
  };
  /** KIFF's permit for exactly this call, from `sub`. */
  const permit = (tool: string, args: Record<string, unknown>, sub = "agent_coach", tenant = T, act?: string) => {
    const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const iat = Math.floor(Date.parse("2026-10-16T12:00:00Z") / 1000);
    const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
    const c = enc({
      iss: ISSUER, aud: AUD, sub, iat, exp: iat + 60, jti: `jti_${++jti}`, ...(act ? { act: { sub: act } } : {}),
      authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant, tool, args_sha256: sha256(args), op: args[OP_ARG] }],
    });
    return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
  };
  let id = 0;
  /** Headers every call to /v1/mcp also carries, as KIFF's gateway sends them (its control transport). */
  const extra: Record<string, string> = {};
  const rpc = async (method: string, params?: unknown, token?: string) => {
    const event: HTTPEvent = {
      rawPath: "/v1/mcp", requestContext: { http: { method: "POST" } },
      headers: { host: HOST, ...extra, ...(token ? { "KIFF-Permit": token } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, ...(params ? { params } : {}) }),
    };
    const r = await handle(event, deps);
    return { status: r.statusCode, ...JSON.parse(r.body) } as { status: number; error?: string; result?: { content?: Array<{ text: string }>; isError?: boolean; tools?: Array<{ name: string; inputSchema: { required: string[] } }> } };
  };
  /** A tool call as KIFF forwards it: its operation id in the arguments, and the permit for exactly them. */
  const tool = async (name: string, args: Record<string, unknown>, opts: { op?: string; sub?: string; tenant?: string; token?: string; act?: string } = {}) => {
    const full = { ...args, [OP_ARG]: opts.op ?? `op_${name}_${++id}` };
    const r = await rpc("tools/call", { name, arguments: full }, opts.token ?? permit(name, full, opts.sub, opts.tenant, opts.act));
    const text = r.result?.content?.[0]?.text ?? "";
    return { isError: r.result?.isError === true, text, json: (() => { try { return JSON.parse(text); } catch { return undefined; } })() };
  };
  const send = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = await handle({ rawPath: path, requestContext: { http: { method } }, headers: { host: HOST, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...removalSig(method, path) }, body: body === undefined ? undefined : JSON.stringify(body) }, deps);
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : undefined };
  };
  return { agents, tafs, coach, deps, permit, rpc, tool, send, pushed, quiet, extra };
}

