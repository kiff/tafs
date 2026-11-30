import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/cloud/jcs.js";
import { type DoorSender, inReplyToRefusal, mailOf, serveDoorMCP, toRefusal } from "../src/cloud/doors/send.js";
import type { OutgoingEmail } from "../src/cloud/doors/email.js";
import { doorKeys } from "../src/cloud/doors/model.js";
import { type Deps, handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryCoach, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

const ISSUER = "https://kiff.test";
const AUD = "https://tafs.test/v1/doors/mcp";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const keys = async (kid: string) => {
  if (kid !== "k1") throw new Error("unknown key");
  return publicKey;
};
const NOW = new Date("2026-11-30T12:00:00Z");
const LINE = "Written by an AI agent on behalf of Kiff Agents OÜ.";
const FR = "Rédigé par un agent d'IA pour le compte de Kiff Agents OÜ.";
const sender: DoorSender = {
  address: "permission-desk@tafs.example",
  line: LINE,
  lines: { fr: FR },
  answer: (id, lang) => (id === "ack" && lang === "fr" ? { subject: "Bien reçu", text: "Nous avons bien reçu votre message." } : undefined),
};

let jti = 0;
function permit(tool: string, args: Record<string, unknown>, over: { sub?: string; op?: string; jti?: string } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(NOW.getTime() / 1000);
  const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
  const c = enc({
    iss: ISSUER, aud: AUD, sub: over.sub ?? "agt_desk", iat, exp: iat + 60, jti: over.jti ?? `jti_${++jti}`,
    authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: "t_desk", tool, args_sha256: sha256(args), op: over.op ?? (args.op as string) }],
  });
  return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
}

function world() {
  const sent: OutgoingEmail[] = [];
  const cfg = {
    audience: AUD, issuer: ISSUER, keys, store: memoryCoach(() => NOW), now: () => NOW,
    email: { received: async () => { throw new Error("unused"); }, send: async (e: OutgoingEmail) => { sent.push(e); } },
    senderOf: async (tenant: string, agent: string) => (tenant === "t_desk" && agent === "agt_desk" ? sender : undefined),
  };
  const call = async (tool: string, args: Record<string, unknown>, token = permit(tool, args)) => {
    const r = await serveDoorMCP(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }), { "kiff-permit": token }, cfg);
    return (r.body as { result: { content: Array<{ text: string }>; isError: boolean } }).result;
  };
  return { sent, call };
}

describe("a door's own send: what it sends to", () => {
  // The address KIFF matched on the Card is the one sent to, so tafs cloud never rewrites it: anything but one bare,
  // lowercase ASCII address is refused, and a list never slips past a list of one.
  it("takes one bare, lowercase ASCII address, and refuses every other form", () => {
    expect(toRefusal("operator@desk.example")).toBeUndefined();
    expect(toRefusal("first.last+tag@mail.desk.example")).toBeUndefined();
    for (const to of ["Operator@desk.example", "operator@desk.example ", " operator@desk.example", "operator@desk.example, other@else.example",
      "Operator <operator@desk.example>", "opеrator@desk.example", "operator@dеsk.example", ".op@desk.example", "op..x@desk.example",
      "op@desk", "op@-desk.example", "", "a".repeat(250) + "@x.example"]) {
      expect(toRefusal(to), to).toBeDefined();
    }
    expect(toRefusal(["operator@desk.example"])).toMatch(/never a list/);
    expect(toRefusal(undefined)).toBeDefined();
  });

  it("answers in reply to one Message-ID, never a header", () => {
    expect(inReplyToRefusal(undefined)).toBeUndefined();
    expect(inReplyToRefusal("<abc@desk.example>")).toBeUndefined();
    for (const v of ["abc@desk.example", "<a@x>\r\nBcc: someone@else.example", "<a b@x>", "<<a@x>>", ""]) expect(inReplyToRefusal(v), v).toBeDefined();
  });

  it("sends a library answer with the AI line on top, and refuses a language the library hasn't it in", () => {
    expect(mailOf("door_answer", { answer_id: "ack", lang: "fr", to: "operator@desk.example" }, sender).mail)
      .toEqual({ to: "operator@desk.example", subject: "Bien reçu", text: `${FR}\n\nNous avons bien reçu votre message.` });
    expect(mailOf("door_answer", { answer_id: "ack", lang: "de", to: "operator@desk.example" }, sender).refused).toMatch(/has no answer "ack" in "de"/);
  });

  it("sends a written mail only with the AI line at the top, and no line break in its subject", () => {
    const ok = { to: "operator@desk.example", subject: "Votre demande", text: `${LINE}\n\nBonjour.` };
    expect(mailOf("door_send", ok, sender).mail).toEqual(ok);
    expect(mailOf("door_send", { ...ok, text: `${FR}\n\nBonjour.` }, sender).mail).toBeDefined();
    expect(mailOf("door_send", { ...ok, text: "Bonjour." }, sender).refused).toMatch(/AI line/);
    expect(mailOf("door_send", { ...ok, subject: "Hi\r\nBcc: someone@else.example" }, sender).refused).toMatch(/one line/);
    expect(mailOf("door_send", { ...ok, subject: "" }, sender).refused).toMatch(/1 to 200/);
  });
});

describe("a door's own send, through its server", () => {
  const args = { answer_id: "ack", lang: "fr", to: "operator@desk.example", op: "op_1" };

  it("sends from the taf's own door, once per KIFF operation", async () => {
    const w = world();
    const r = await w.call("door_answer", args);
    expect(r.isError).toBe(false);
    expect(w.sent).toEqual([expect.objectContaining({ from: "permission-desk@tafs.example", to: "operator@desk.example", subject: "Bien reçu",
      idempotencyKey: "door-send:t_desk:op_1", outbound: true })]);
    // The same operation again, under a fresh permit: its kept answer, and nothing sent twice.
    expect((await w.call("door_answer", args)).isError).toBe(false);
    expect(w.sent).toHaveLength(1);
  });

  it("sends nothing without KIFF's permit for exactly this call, or with one used already", async () => {
    const w = world();
    expect((await w.call("door_answer", args, "")).content[0]!.text).toMatch(/^Refused by tafs/);
    // A permit for another recipient doesn't cover this one.
    expect((await w.call("door_answer", args, permit("door_answer", { ...args, to: "other@else.example" }))).content[0]!.text).toMatch(/other arguments/);
    const once = permit("door_answer", { ...args, op: "op_2" }, { jti: "jti_fixed" });
    expect((await w.call("door_answer", { ...args, op: "op_2" }, once)).isError).toBe(false);
    expect((await w.call("door_answer", { ...args, op: "op_3" }, permit("door_answer", { ...args, op: "op_3" }, { jti: "jti_fixed" }))).content[0]!.text).toMatch(/used already/);
    expect(w.sent).toHaveLength(1);
  });

  it("sends only for a taf with an email door, and a fixed answer takes no words of the taf's", async () => {
    const w = world();
    expect((await w.call("door_answer", args, permit("door_answer", args, { sub: "agt_other" }))).content[0]!.text).toMatch(/open email door/);
    const words = { ...args, text: "We accept your fee." };
    expect((await w.call("door_answer", words)).content[0]!.text).toMatch(/takes no text/);
    expect(w.sent).toHaveLength(0);
  });

  it("refuses a recipient KIFF couldn't have matched, and sends nothing", async () => {
    const w = world();
    for (const to of ["Operator@desk.example", "operator@desk.example, other@else.example", "opеrator@desk.example"]) {
      expect((await w.call("door_answer", { ...args, to, op: `op_${to.length}` })).isError, to).toBe(true);
    }
    expect(w.sent).toHaveLength(0);
  });
});

describe("a door's own send, through tafs cloud (POST /v1/doors/mcp)", () => {
  const HOST = "tafs.test";
  const T = "t_desk";
  const DESK = "taf-de5c0000000000000000";
  function handlerWorld(door: { open: boolean } = { open: true }) {
    const sent: OutgoingEmail[] = [];
    const tafs = memoryTafs();
    tafs.held.set(`${T}#${DESK}`, { id: DESK, name: "Permission desk", job: "custom", kiffAgent: "agt_desk", nameClaim: "c1", created: "2026-11-30T09:00:00Z", writesFor: "Kiff Agents OÜ" } as Taf);
    const held = new Map<string, unknown>([[doorKeys.doors(T, DESK), { doors: [{ id: "email", kind: "email", app: "email", open: door.open, address: "permission-desk@tafs.example", route: "r1", keys: [], created: "2026-11-30T09:00:00Z" }] }]]);
    const store = {
      get: async (k: string) => held.get(k), put: async (k: string, v: unknown) => { held.set(k, v); }, create: async () => true, remove: async (k: string) => { held.delete(k); },
      bump: async () => true, swap: async () => true,
    };
    const deps = {
      agents: fakeAgents().api, keys: memoryKeys(), accounts: memoryAccounts(), tafs, names: memoryNames(), slots: memorySlots(), claims: memoryClaims(),
      removals: memoryRemovals(), archived: memoryArchived(), coach: memoryCoach(() => NOW),
      permitKeys: keys, kiffBase: ISSUER, now: () => NOW,
      doors: { store, secrets: { get: async () => undefined, put: async () => undefined, remove: async () => undefined },
        config: async () => ({ publicURL: `https://${HOST}`, secretsPrefix: "", email: { received: async () => { throw new Error("unused"); }, send: async (e: OutgoingEmail) => { sent.push(e); } } }) },
    } as unknown as Deps;
    const mint = (tool: string, args: Record<string, unknown>) => {
      const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
      const iat = Math.floor(NOW.getTime() / 1000);
      const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
      const c = enc({ iss: ISSUER, aud: `https://${HOST}/v1/doors/mcp`, sub: "agt_desk", iat, exp: iat + 60, jti: `jti_h${++jti}`,
        authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: T, tool, args_sha256: sha256(args), op: args.op }] });
      return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
    };
    const call = async (tool: string, args: Record<string, unknown>) => {
      const r = await handle({ rawPath: "/v1/doors/mcp", requestContext: { http: { method: "POST" } }, headers: { host: HOST, "kiff-permit": mint(tool, args) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) } as HTTPEvent, deps);
      return (JSON.parse(r.body) as { result: { content: Array<{ text: string }>; isError: boolean } }).result;
    };
    return { sent, call };
  }

  it("sends a written mail from the taf's own door, and refuses one without its AI line", async () => {
    const w = handlerWorld();
    const line = "Written by an AI agent on behalf of Kiff Agents OÜ.";
    const ok = await w.call("door_send", { to: "operator@desk.example", subject: "Votre demande", text: `${line}\n\nBonjour.`, op: "op_h1" });
    expect(ok.isError, ok.content[0]!.text).toBe(false);
    expect(w.sent).toEqual([expect.objectContaining({ from: "permission-desk@tafs.example", to: "operator@desk.example", outbound: true })]);
    expect((await w.call("door_send", { to: "operator@desk.example", subject: "x", text: "Bonjour.", op: "op_h2" })).content[0]!.text).toMatch(/AI line/);
    // An id the library doesn't have (a card question has none, on purpose) goes to the owner.
    expect((await w.call("door_answer", { answer_id: "card-question", lang: "en", to: "operator@desk.example", op: "op_h3" })).content[0]!.text).toMatch(/has no answer "card-question"/);
    expect(w.sent).toHaveLength(1);
  });

  it("sends nothing from a door that's closed", async () => {
    const w = handlerWorld({ open: false });
    expect((await w.call("door_send", { to: "operator@desk.example", subject: "x", text: "Written by an AI agent on behalf of Kiff Agents OÜ.\n\nHi.", op: "op_h4" })).content[0]!.text).toMatch(/open email door/);
    expect(w.sent).toHaveLength(0);
  });
});
