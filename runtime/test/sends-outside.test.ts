import { describe, expect, it } from "vitest";
import { NOTE_CLAIM_MS, NOTE_RELEASE_MARGIN_MS, lineWhereNoWordsAre, notedNames, noteSendingOutside, notedSendingOutside, sendingOutside, sendingProfileOf, sendsOutsideKey, undisclosedSending } from "../src/cloud/sends-outside.js";
import { memoryCoach } from "./fakes.js";

const NOW = new Date("2026-11-09T12:00:00Z");
const op = (tool: string, effect: string, outside?: boolean) => ({ tool, kind: effect ? "write" : "read", ...(effect ? { effect } : {}), ...(outside !== undefined ? { resource: { noun: "message", outside } } : {}) });

describe("tools that send outside the company (gap 14)", () => {
  it("are the profile's operations that send, to a recipient who may be outside", () => {
    const profile = { v: "kiff.profile.v1", operations: [op("send_email", "sends", true), op("post_internal", "sends", false), op("send_sms", "sends"), op("refund", "moves_money"), op("list", ""), op("send_email", "sends", true)] };
    expect(sendingOutside(profile)).toEqual(["send_email"]);
    for (const none of [undefined, null, "x", {}, { operations: "x" }, { operations: [null, { effect: "sends", resource: { outside: true } }] }]) expect(sendingOutside(none)).toEqual([]);
  });

  // A draft reaches the people it's for once the owner sends it, as written: its tool carries the line by default, so a
  // forgotten mark still discloses, and a draft that stays out of it opts out explicitly with outside: false, as a draft
  // invoice does (the line is about who wrote a message; an invoice has its own legal rules). Fail closed.
  it("include every tool that drafts (none_until_approved) unless it says outside: false, as a draft invoice does", () => {
    const profile = { v: "kiff.profile.v1", operations: [op("drafts_create", "none_until_approved", true), op("draft_reply", "none_until_approved"), op("draft_invoice", "none_until_approved", false), op("update_record", "writes", true), op("send_email", "sends", true), op("post_internal", "sends")] };
    expect(sendingOutside(profile)).toEqual(["draft_reply", "drafts_create", "send_email"]);
    expect(undisclosedSending(sendingOutside(profile), ["drafts_create", "send_email"], ["send_email"])).toContain("disclose doesn't name drafts_create, which reaches people outside the company, a draft once it's sent included");
    expect(undisclosedSending(sendingOutside(profile), ["drafts_create", "send_email"], ["send_email", "drafts_create"])).toBeUndefined();
  });

  // Eval 43975057022, Replay run 2: a draft email on an API-key connection, which carries no profile, so nothing was
  // noted and the taf was made without the line. planque marks a key write's text fields from its schema: such a write
  // sends; one with none (a status) or a read doesn't, whatever the vendor's words or the asking agent say.
  it("on an API-key connection, are its writes with text fields, as planque read the schema", () => {
    const key = { api: { url: "https://desk.example/openapi.json" }, tools: [
      { tool: "createDraft", name: "create_draft_k3", text_fields: ["body", "subject"] },
      { tool: "setStatus", name: "set_status_k3" },
      { tool: "markRow", name: "mark_row_k3", text_fields: [] },
      { tool: "listTickets", name: "list_tickets_k3", read_only: true, text_fields: ["q"] },
      { tool: "readNotes", name: "read_notes_k3", setup_reads: true, text_fields: ["text"] },
      { tool: "addNote", text_fields: ["text"] },
    ] };
    expect(sendingOutside(sendingProfileOf(key))).toEqual(["addNote", "create_draft_k3"]);
    expect(undisclosedSending(sendingOutside(sendingProfileOf(key)), ["create_draft_k3", "set_status_k3"], [])).toContain("disclose doesn't name create_draft_k3");
    expect(undisclosedSending(sendingOutside(sendingProfileOf(key)), ["create_draft_k3", "set_status_k3"], ["create_draft_k3"])).toBeUndefined();
    // Not a key connection: text_fields count for nothing, the profile alone does.
    const managed = { profile: { operations: [op("send_email", "sends", true)] }, tools: [{ tool: "x", name: "x_k3", text_fields: ["body"] }] };
    expect(sendingOutside(sendingProfileOf(managed))).toEqual(["send_email"]);
    for (const none of [undefined, null, "x", {}, { api: {} }, { api: {}, tools: "x" }]) expect(sendingOutside(sendingProfileOf(none))).toEqual([]);
  });

  // 25 Dec: a refund by a key was refused for the line, and taken six seconds on with something else named. A line in front
  // of the charge's id would fail the first refund, after a yes: it goes in a field planque read as words, and in no other.
  it("by a key, are held to the fields that carry their words, and with none known, to any that can hold some", async () => {
    const key = { api: { url: "https://pay.example/openapi.json" }, tools: [
      { tool: "createDraft", name: "create_draft_k3", text_fields: ["body", "subject"] },
      { tool: "refund", name: "refund_k3", resource_argument: "charge", amount_argument: "amount",
        arguments: { charge: { path: "charge", type: "string" }, amount: { path: "amount", type: "integer" }, partial: { path: "partial", type: "boolean" },
          account: { path: "account", type: "string", one_of: { tool: "accounts", path: "id" } }, answer: { path: "answer", type: "string" } } },
      { tool: "cancel", name: "cancel_k3", wordless_fields: ["subscription", 7] },
      { tool: "listCharges", name: "list_charges_k3", read_only: true, text_fields: ["q"] },
    ] };
    expect(sendingProfileOf(key).fields).toEqual({ create_draft_k3: { words: ["body", "subject"] }, refund_k3: { never: ["account", "amount", "charge", "partial"] }, cancel_k3: { never: ["subscription"] }, list_charges_k3: { never: [] } });
    const store = memoryCoach(() => NOW);
    await noteSendingOutside(store, "t1", "rae", "g_key", sendingProfileOf(key), NOW);
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("send_email", "sends", true)] }, NOW);
    const { tools, fields } = await notedSendingOutside(store, "t1", "rae");
    expect(tools).toEqual(["create_draft_k3", "send_email"]);
    for (const right of [[], [{ tool: "create_draft_k3", fields: ["body"] }], [{ tool: "create_draft_k3", fields: ["subject", "body"] }], [{ tool: "send_email", fields: ["anything"] }],
      // A message in a field whose name planque doesn't know: with none marked it goes, since without it nobody is told.
      [{ tool: "refund_k3", fields: ["answer"] }]]) {
      expect(lineWhereNoWordsAre(fields, right)).toBeUndefined();
    }
    expect(lineWhereNoWordsAre(fields, [{ tool: "refund_k3", fields: ["charge"] }]))
      .toBe("disclose puts the line where its connection says no words are. charge of refund_k3 doesn't carry words that somebody reads: name the field that does, or, when refund_k3 sends nobody any words, take it out of disclose. Send the result again");
    const two = lineWhereNoWordsAre(fields, [{ tool: "create_draft_k3", fields: ["body", "to", "id"] }, { tool: "refund_k3", fields: ["amount", "partial", "account"] }]);
    expect(two).toContain("to, id of create_draft_k3 don't carry words that somebody reads. Its words go in body, subject; a subject or a title among them goes in fallback");
    expect(two).toContain("amount, partial, account of refund_k3 don't carry words");
    // A subject named apart is among the marked fields too, and one that isn't is refused the same way.
    expect(lineWhereNoWordsAre(fields, [{ tool: "create_draft_k3", fields: ["body"], fallback: ["subject"] }])).toBeUndefined();
    expect(lineWhereNoWordsAre(fields, [{ tool: "create_draft_k3", fields: ["body"], fallback: ["to"] }])).toContain("to of create_draft_k3 doesn't carry words that somebody reads");
    // Left out of disclose altogether, its fields are named at once, so the second try is the right one.
    expect(undisclosedSending(tools, ["create_draft_k3"], [], fields)).toContain("disclose doesn't name create_draft_k3 (its words go in body, subject; a subject or a title among them goes in fallback), which reaches people");
    // A connection approved again as a sign-in has no fields of its own to hold anybody to; a note from before them neither.
    await noteSendingOutside(store, "t1", "rae", "g_key", { operations: [] }, NOW);
    expect(await notedSendingOutside(store, "t1", "rae")).toEqual({ tools: ["send_email"], fields: {} });
    expect(await store.get(sendsOutsideKey("t1", "rae"))).not.toHaveProperty("fields");
  });

  it("are noted beside every tool's names, by connection, each Approve replacing its own", async () => {
    const store = memoryCoach(() => NOW);
    const shop = { tools: [{ tool: "PAY_LIST", name: "pay_list_3qa1" }] }, mail = { tools: [{ name: "send_k3f9" }] };
    const grown = { tools: [...shop.tools, { tool: "PAY_GET", name: "pay_get_3qa1" }] };
    expect(await notedNames(store, "t1", "rae")).toEqual([]);
    await noteSendingOutside(store, "t1", "rae", "g_shop", { operations: [], names: shop }, NOW);
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [], names: mail }, NOW);
    expect(await notedNames(store, "t1", "rae")).toEqual([{ grant: "g_shop", ...shop }, { grant: "g_mail", ...mail }]);
    await noteSendingOutside(store, "t1", "rae", "g_shop", { operations: [], names: grown }, NOW);
    expect((await notedNames(store, "t1", "rae")).find((c) => c.grant === "g_shop")).toEqual({ grant: "g_shop", ...grown });
    // A note from before the names has none; one that can't be read is said, never none.
    await store.put(sendsOutsideKey("t1", "max"), { grants: { g_mail: ["send"] }, at: "x" }, new Date("2027-01-01"));
    expect(await notedNames(store, "t1", "max")).toEqual([]);
    store.get = async () => { throw new Error("timeout"); };
    await expect(notedNames(store, "t1", "rae")).rejects.toThrow("timeout");
  });

  // A card is checked as it's shown on what its yes will be checked on: the note as the tap will leave it, never written by a read.
  it("are read as an Approve of given grants will leave them, with nothing written", async () => {
    const store = memoryCoach(() => NOW);
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("list", "")] }, NOW);
    await noteSendingOutside(store, "t1", "rae", "g_chat", { operations: [op("post", "sends", true)] }, NOW);
    const fields = { send_email: { words: ["body"] } };
    expect(await notedSendingOutside(store, "t1", "rae", { g_mail: { operations: [op("send_email", "sends", true)], fields } })).toEqual({ tools: ["post", "send_email"], fields });
    // The grant's own entry is replaced, never another's: a chat that no longer sends drops out.
    expect((await notedSendingOutside(store, "t1", "rae", { g_chat: { operations: [op("list", "")] } })).tools).toEqual([]);
    // A new agent, with nothing noted yet, as a new taf's card has.
    expect((await notedSendingOutside(store, "t1", "new", { g_mail: { operations: [op("send_email", "sends", true)] } })).tools).toEqual(["send_email"]);
    // Nothing was written by those reads.
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual(["post"]);
    expect((await notedSendingOutside(store, "t1", "new")).tools).toEqual([]);
  });

  it("are noted per grant for the taf's agent, each Approve replacing its own grant's, never another's", async () => {
    const store = memoryCoach(() => NOW);
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("send_email", "sends", true)] }, NOW);
    await noteSendingOutside(store, "t1", "rae", "g_chat", { operations: [op("post", "sends", true)] }, NOW);
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual(["post", "send_email"]);
    // The mail connection approved again with no sending tool: its entry goes, the chat's stays.
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("list", "")] }, NOW);
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual(["post"]);
    // Another agent and another account are their own.
    expect((await notedSendingOutside(store, "t1", "max")).tools).toEqual([]);
    expect((await notedSendingOutside(store, "t2", "rae")).tools).toEqual([]);
    expect(await store.get(sendsOutsideKey("t1", "rae"))).toMatchObject({ grants: { g_mail: [], g_chat: ["post"] } });
  });

  // On #606: two Approves of the same taf at once (two phones, two connections) never lose an entry.
  it("keep both entries when two Approves of the same taf note at once", async () => {
    const store = memoryCoach(() => NOW);
    const noWait = async () => undefined;
    await Promise.all([
      noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("send_email", "sends", true)] }, NOW, noWait),
      noteSendingOutside(store, "t1", "rae", "g_chat", { operations: [op("post", "sends", true)] }, NOW, noWait),
      noteSendingOutside(store, "t1", "rae", "g_sms", { operations: [op("send_sms", "sends", true)] }, NOW, noWait),
    ]);
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual(["post", "send_email", "send_sms"]);
    // Every claim is given back.
    expect([...store.held.keys()].filter((k) => k.endsWith("#claim"))).toEqual([]);
  });

  it("wait for a claim another write holds, give up past their tries, and pass a claim a dead write left once it expires", async () => {
    let clock = NOW;
    const store = memoryCoach(() => clock);
    const key = `${sendsOutsideKey("t1", "rae")}#claim`;
    await store.once(key, new Date(NOW.getTime() + NOTE_CLAIM_MS));
    const waits: number[] = [];
    await expect(noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("send_email", "sends", true)] }, NOW, async (ms) => { waits.push(ms); }))
      .rejects.toThrow("approve again");
    expect(waits).toEqual([50, 100, 150, 200, 250, 300]);
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual([]);
    // The write that held it died: past its expiry, the next one goes in.
    clock = new Date(NOW.getTime() + NOTE_CLAIM_MS + 1);
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("send_email", "sends", true)] }, clock, async () => undefined);
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual(["send_email"]);
  });

  it("leave a claim alone once the write took longer than its claim, since another write may hold it", async () => {
    const store = memoryCoach(() => NOW);
    const key = `${sendsOutsideKey("t1", "rae")}#claim`;
    let t = 0;
    // The write ran past its claim: the claim isn't given back, it expires on its own.
    const slow = () => { const at = t; t += NOTE_CLAIM_MS - NOTE_RELEASE_MARGIN_MS; return at; };
    await noteSendingOutside(store, "t1", "rae", "g_mail", { operations: [op("send_email", "sends", true)] }, NOW, async () => undefined, slow);
    expect(store.held.has(key)).toBe(true);
    expect((await notedSendingOutside(store, "t1", "rae")).tools).toEqual(["send_email"]);
  });

  it("refuse a result whose disclose leaves one out, naming each, among the tools the taf has", () => {
    expect(undisclosedSending(["send_email"], ["list", "send_email"], ["send_email"])).toBeUndefined();
    expect(undisclosedSending([], ["send_email"], [])).toBeUndefined();
    // Not among the taf's tools: not the taf's to disclose.
    expect(undisclosedSending(["send_email"], ["list"], [])).toBeUndefined();
    const one = undisclosedSending(["send_email"], ["send_email"], []);
    expect(one).toContain("disclose doesn't name send_email, which reaches people outside the company");
    expect(one).toContain("add it to disclose");
    // No tools named: every noted one counts.
    expect(undisclosedSending(["post", "send_email"], undefined, ["post"])).toContain("disclose doesn't name send_email,");
    expect(undisclosedSending(["post", "send_email"], [], [])).toContain("disclose doesn't name post, send_email, which reach people");
  });
});
