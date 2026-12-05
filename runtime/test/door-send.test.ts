import { LANGUAGES, wordsIn } from "../src/cloud/words/index.js";
import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256 } from "../src/cloud/jcs.js";
import { DOOR_ANSWER_PER_DAY, DOOR_SCOPE_MAX, type DoorSender, doorCardID, doorCardsDraft, doorSendConnect, doorToolName, inReplyToRefusal, mailOf, serveDoorMCP, toRefusal } from "../src/cloud/doors/send.js";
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
  paired: ["operator@desk.example"],
};

let jti = 0;
function permit(tool: string, args: Record<string, unknown>, over: { sub?: string; op?: string; jti?: string; approval?: string | null } = {}): string {
  const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const iat = Math.floor(NOW.getTime() / 1000);
  const h = enc({ alg: "Ed25519", typ: "kiff-permit+jwt", kid: "k1" });
  const c = enc({
    iss: ISSUER, aud: AUD, sub: over.sub ?? "agt_desk", iat, exp: iat + 60, jti: over.jti ?? `jti_${++jti}`,
    authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: "t_desk", tool, args_sha256: sha256(args), op: over.op ?? (args.op as string),
      // A written mail's permit comes from the owner's approval of its held call.
      ...((over.approval === undefined ? (tool === "door_send" ? "hold_1" : null) : over.approval) ? { approval: over.approval ?? "hold_1" } : {}) }],
  });
  return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
}

function world(failSends = 0) {
  const sent: OutgoingEmail[] = [];
  let failing = failSends;
  const cfg = {
    audience: AUD, issuer: ISSUER, keys, store: memoryCoach(() => NOW), now: () => NOW,
    email: { received: async () => { throw new Error("unused"); }, send: async (e: OutgoingEmail) => { if (failing > 0) { failing -= 1; throw new Error("provider down"); } sent.push(e); } },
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
      .toEqual({ to: "operator@desk.example", subject: "Bien reçu", text: `${FR}\n\nNous avons bien reçu votre message.`, outbound: true });
    expect(mailOf("door_answer", { answer_id: "ack", lang: "de", to: "operator@desk.example" }, sender).refused).toMatch(/has no answer "ack" in "de"/);
  });

  it("sends a written mail only with the AI line at the top, and no line break in its subject", () => {
    const ok = { to: "operator@desk.example", subject: "Votre demande", text: `${LINE}\n\nBonjour.` };
    expect(mailOf("door_send", ok, sender).mail).toEqual({ ...ok, outbound: true });
    expect(mailOf("door_send", { ...ok, text: `${FR}\n\nBonjour.` }, sender).mail).toBeDefined();
    expect(mailOf("door_send", { ...ok, text: "Bonjour." }, sender).refused).toMatch(/AI line/);
    expect(mailOf("door_send", { ...ok, subject: "Hi\r\nBcc: someone@else.example" }, sender).refused).toMatch(/one line/);
    expect(mailOf("door_send", { ...ok, subject: "" }, sender).refused).toMatch(/1 to 200/);
  });
});

describe("a door's own send: who it may reach, whatever the Card says", () => {
  // A support Card lists no recipients (its customers can't be listed ahead), so tafs cloud binds `to` itself: a paired
  // address gets an outbound mail; anyone else only a reply to their own message, which the provider sends only to that
  // message's writer.
  it("sends an outbound mail to a paired address, and only a reply to anyone else", () => {
    const base = { answer_id: "ack", lang: "fr" };
    expect(mailOf("door_answer", { ...base, to: "operator@desk.example" }, sender).mail?.outbound).toBe(true);
    expect(mailOf("door_answer", { ...base, to: "customer@else.example" }, sender).refused).toMatch(/isn't paired on this door/);
    const reply = mailOf("door_answer", { ...base, to: "customer@else.example", in_reply_to: "<m1@else.example>" }, sender).mail;
    expect(reply).toMatchObject({ to: "customer@else.example", inReplyTo: "<m1@else.example>", outbound: false });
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

  // KIFF mints one permit per operation, so a send that failed is tried again under the same permit, and goes once.
  it("sends a mail whose send failed once again under the same permit, and only once", async () => {
    const w = world(1);
    const token = permit("door_answer", { ...args, op: "op_r" });
    expect((await w.call("door_answer", { ...args, op: "op_r" }, token)).content[0]!.text).toMatch(/try again/);
    expect((await w.call("door_answer", { ...args, op: "op_r" }, token)).isError).toBe(false);
    expect((await w.call("door_answer", { ...args, op: "op_r" }, token)).isError).toBe(false);
    expect(w.sent).toHaveLength(1);
  });

  // A written mail's hold rests on KIFF's permit, not only on how the Card was drafted: no owner's approval, no mail.
  it("sends a written mail only on the owner's approval of its held call", async () => {
    const w = world();
    const mail = { to: "operator@desk.example", subject: "Votre demande", text: `${LINE}\n\nBonjour.`, op: "op_w" };
    expect((await w.call("door_send", mail, permit("door_send", mail, { approval: null }))).content[0]!.text).toMatch(/owner approved it/);
    expect(w.sent).toHaveLength(0);
    expect((await w.call("door_send", { ...mail, op: "op_w2" })).isError).toBe(false);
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
    const held = new Map<string, unknown>([[doorKeys.doors(T, DESK), { doors: [{ id: "email", kind: "email", app: "email", open: door.open, address: "permission-desk@tafs.example", route: "r1", keys: [{ id: "operator@desk.example", added: "2026-11-30T09:00:00Z" }], created: "2026-11-30T09:00:00Z" }] }]]);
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
        authorization_details: [{ type: "https://kiff.dev/permits/tool-call", tenant: T, tool, args_sha256: sha256(args), op: args.op, ...(tool === "door_send" ? { approval: "hold_1" } : {}) }] });
      return `${h}.${c}.${sign(null, Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
    };
    const raw = async (tool: string, args: Record<string, unknown>, extra: Record<string, string> = {}) => {
      const r = await handle({ rawPath: "/v1/doors/mcp", requestContext: { http: { method: "POST" } }, headers: { host: HOST, ...extra, "kiff-permit": mint(tool, args) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) } as HTTPEvent, deps);
      return { status: r.statusCode, body: JSON.parse(r.body) as { error?: string; result: { content: Array<{ text: string }>; isError: boolean } } };
    };
    const call = async (tool: string, args: Record<string, unknown>, extra: Record<string, string> = {}) => (await raw(tool, args, extra)).body.result;
    return { sent, call, raw, deps };
  }

  it("is reached only through KIFF's gateway: a valid permit without its control transport sends nothing", async () => {
    const w = handlerWorld();
    w.deps.controlTransport = async () => "control-transport-0123456789";
    const line = "Written by an AI agent on behalf of Kiff Agents OÜ.";
    const mail = (op: string) => ({ to: "operator@desk.example", subject: "Votre demande", text: `${line}\n\nBonjour.`, op });
    for (const extra of [{}, { "kiff-control-transport": "control-transport-0123456788" }]) {
      const r = await w.raw("door_send", mail(`op_ct_${Object.keys(extra).length}`), extra);
      expect(r.status).toBe(401);
      expect(r.body.error).toBe("reached only through KIFF's gateway");
    }
    expect(w.sent).toHaveLength(0);
    const ok = await w.call("door_send", mail("op_ct_ok"), { "KIFF-Control-Transport": "control-transport-0123456789" });
    expect(ok.isError, ok.content[0]!.text).toBe(false);
    expect(w.sent).toHaveLength(1);
  });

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

describe("a door's own send: what the owner gives to connect it (send_connect)", () => {
  const URL = "https://tafs.test/v1/doors/mcp";
  const desk = { id: "taf-de5c0000000000000000", name: "Permission desk", kiffAgent: "desk-ab12" };
  const OPS = ["ops@vendor.example", "legal@vendor.example"];
  const toolsOf = (c: { connections: unknown[] }) => (c.connections as Array<{ tool: string }>).map((x) => x.tool);

  it("offers each door tool not connected at this server, in verify mode, with to as what its Card scopes", () => {
    const c = doorSendConnect(desk, URL, [], OPS)!;
    expect(c.connect!.body.connections).toEqual([
      { name: "door_answer_de5c0000000000000000", url: URL, tool: "door_answer", mode: "verify", audience: URL, control: true, idempotency_argument: "op", resource_argument: "to" },
      { name: "door_send_de5c0000000000000000", url: URL, tool: "door_send", mode: "verify", audience: URL, control: true, idempotency_argument: "op", resource_argument: "to" },
    ]);
    for (const n of (c.connect!.body.connections as Array<{ name: string }>).map((x) => x.name)) expect(n).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
    expect(c.words.title).toBe("Let Permission desk write from its email door");
    expect(c.connect!.lines).toHaveLength(2);
    expect(c.cards).toBeUndefined();
  });

  it("offers only what's missing here, never counts a same-named tool at another server, and names the Cards once both are connected", () => {
    const answer = { name: doorToolName("door_answer", desk.id), url: URL };
    expect(toolsOf(doorSendConnect(desk, URL, [answer], OPS)!.connect!.body)).toEqual(["door_send"]);
    expect(toolsOf(doorSendConnect(desk, URL, [{ ...answer, url: "https://elsewhere.example/mcp" }], OPS)!.connect!.body)).toEqual(["door_answer", "door_send"]);
    const both = doorSendConnect(desk, URL, [answer, { name: doorToolName("door_send", desk.id), url: URL }], OPS)!;
    expect(both.connect).toBeUndefined();
    expect(both.cards).toEqual(["door_answer", "door_send"]);
  });

  it("offers door_answer only with addresses for its Card to list: none, or more than KIFF takes, leaves door_send alone", () => {
    expect(toolsOf(doorSendConnect(desk, URL, [], [])!.connect!.body)).toEqual(["door_send"]);
    const many = Array.from({ length: DOOR_SCOPE_MAX + 1 }, (_, i) => `p${i}@vendor.example`);
    expect(toolsOf(doorSendConnect(desk, URL, [], many)!.connect!.body)).toEqual(["door_send"]);
    expect(toolsOf(doorSendConnect(desk, URL, [], many.slice(0, DOOR_SCOPE_MAX))!.connect!.body)).toEqual(["door_answer", "door_send"]);
  });

  // The words say door_answer writes only to the addresses its Card lists, and anything else waits for the owner: the
  // Cards are tafs cloud's, so that holds by construction, never by what Coach drafts.
  it("drafts the Cards itself: door_answer scoped to the paired addresses and held past its room, door_send holding every call", () => {
    const draft = doorCardsDraft(desk, OPS, ["door_answer", "door_send"]);
    expect(draft).toEqual({ agent_id: "desk-ab12", label: "Permission desk", cards: [
      { id: "door-answer-de5c0000000000000000", subject: "desk-ab12", domain: "gateway", on_exceed: "owner", hold_expiry: "10m",
        grants: [{ action: "door_answer_de5c0000000000000000", opens: [{ class: "irreversible" }], resources: { parameter: "to", values: OPS } }],
        aggregates: [{ quantity: "count", limit: DOOR_ANSWER_PER_DAY, window: "calendar_day" }] },
      { id: "door-send-de5c0000000000000000", subject: "desk-ab12", domain: "gateway", on_exceed: "owner", hold_expiry: "10m",
        grants: [{ action: "door_send_de5c0000000000000000", opens: [{ class: "irreversible" }] }],
        aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] },
    ] });
    expect(doorCardsDraft(desk, OPS, ["door_send"]).cards).toHaveLength(1);
    expect(doorCardID("door_answer", desk.id)).toBe("door-answer-de5c0000000000000000");
  });

  it("says it in the owner's words, the taf named in its own", () => {
    const fr = wordsIn("fr");
    const c = doorSendConnect(desk, URL, [], OPS, fr)!;
    expect(c.words).toEqual({ title: fr.ds_title("Permission desk"), intro: fr.ds_intro("Permission desk"), other: fr.ds_other,
      rule: fr.ds_cards_rule("{count}") });
    expect(c.connect!.lines).toEqual([fr.ds_door_answer, fr.ds_door_send]);
  });

  // The rule is what door_answer's Card sets, with the Card's own count: answers to the paired addresses go within it,
  // any other send asks. Without door_answer there's no count to name, so only `other` is said.
  it("says door_answer's rule with a {count} slot the app fills from the Card it signs, and nothing of it without door_answer", () => {
    const c = doorSendConnect(desk, URL, [], OPS)!;
    expect(c.words.rule).toBe("Answers to these addresses, up to {count} a day, go without asking; any other send asks you.");
    // Filled from the Card as drafted, or as the owner set it before signing (the vector accepts another room).
    const card = doorCardsDraft(desk, OPS, ["door_answer"]).cards[0] as { aggregates: Array<{ limit: number }> };
    for (const limit of [card.aggregates[0]!.limit, 25]) expect(c.words.rule!.replace("{count}", String(limit))).toContain(`up to ${limit} a day`);
    for (const ps of [[], Array.from({ length: DOOR_SCOPE_MAX + 1 }, (_, i) => `p${i}@vendor.example`)]) {
      expect(doorSendConnect(desk, URL, [], ps)!.words.rule).toBeUndefined();
    }
    // Every language with door words keeps the slot exactly once, so every app can fill it.
    for (const lang of LANGUAGES) {
      const rule = doorSendConnect(desk, URL, [], OPS, wordsIn(lang))!.words.rule!;
      expect(rule.split("{count}").length - 1, lang).toBe(1);
    }
  });
});
