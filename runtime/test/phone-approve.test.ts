import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonical } from "../src/cloud/jcs.js";
import { PHONE_NOTICE_V, phoneApproveDraft, phoneApproveStep, phoneCardID, phoneClaimCardID, phoneReleaseCardID, type PhoneProposal } from "../src/cloud/doors/phone-connect.js";
import { en } from "../src/cloud/words/en.js";
import { contract } from "./contract.js";
import { HOLD_EXPIRY_DEFAULT } from "../src/cloud/card-grammar.js";

/*
 * One approval for a phone line: the notice, the relay's two connections and the line's Cards, on one sheet the person
 * signs once. These pin the served `approve` step, its Cards and what the one signature covers.
 */

const taf = { id: "taf-support", name: "KIFF support", kiffAgent: "agent-support" };
const url = "https://tafs.example/v1/doors/phone/mcp";
const p: PhoneProposal = { number: "+5716015524", country: "CO", type: "local", credits: 2000, until: "2026-12-17T14:30:00.000Z" };
const hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

describe("the phone line's one approval", () => {
  it("serves one approve step: the notice in full, the last four, the Card's lines, the batch and the Cards, and what is signed", () => {
    const s = phoneApproveStep(taf, url, [], p, "en");
    expect(s.step).toBe("approve");
    expect(s.line).toEqual({ number: p.number, last4: "5524", country: "CO", type: "local", credits: 2000, until: p.until });
    expect(s.notice).toEqual({ text: en.pl_one_notice, v: PHONE_NOTICE_V, lang: "en" });
    expect(s.lines).toEqual([en.pl_one_claim(taf.name, 2000), en.pl_release]);
    expect(s.words).toEqual({ title: en.pl_title(taf.name), intro: en.pl_one_intro(2000, taf.name), claim_button: en.pl_claim_button });
    // One fingerprint claims it: the sheet never says the claim asks again, and the notice is confirmed by approving, not a press.
    expect(s.words.intro).not.toMatch(/asks you/);
    expect(s.notice.text).toMatch(/Approving confirms/);
    expect(s.lines[0]).toMatch(/this month/);
    expect(s.connect?.connections.map((c) => (c as { tool: string }).tool)).toEqual(["phone_number_claim", "phone_number_release"]);
    expect(s.draft).toEqual(phoneApproveDraft(taf, p));
    // What the one signature covers: KIFF's batch body, with the Cards and the notice's words as their digest, so a sheet
    // showing other words, or Cards for another number, doesn't verify.
    expect(s.sign).toMatchObject({ method: "POST", path: "/v1/connections/batch" });
    expect(s.sign.request).toBe(canonical({ connections: s.connect!.connections, draft: s.draft,
      notice: { v: PHONE_NOTICE_V, digest: hex(canonical({ lang: "en", text: s.notice.text, v: PHONE_NOTICE_V })) } }));
    expect(s.sign.digest).toBe(hex(s.sign.request));
    // KIFF's digests from its preview go into the draft as signed.
    const worded = phoneApproveStep(taf, url, [], p, "en", { contract_digest: "c1", openings_digest: "o1" });
    expect(JSON.parse(worded.sign.request).draft).toMatchObject({ contract_digest: "c1", openings_digest: "o1" });
  });

  it("asks for no connection the account already has at this server, and signs an empty batch then", () => {
    const there = [{ name: "phone_number_claim", url }, { name: "phone_number_release", url }];
    const s = phoneApproveStep(taf, url, there, p, "en");
    expect(s.connect).toBeUndefined();
    expect(JSON.parse(s.sign.request).connections).toEqual([]);
    const half = phoneApproveStep(taf, url, [{ name: "phone_number_claim", url }, { name: "phone_number_release", url: "https://other.example/x" }], p, "en");
    expect(half.connect?.connections.map((c) => (c as { tool: string }).tool)).toEqual(["phone_number_release"]);
  });

  it("changes the digest when the notice's words, the number or the language change", () => {
    const a = phoneApproveStep(taf, url, [], p, "en");
    expect(phoneApproveStep(taf, url, [], { ...p, number: "+5716015525" }, "en").sign.digest).not.toBe(a.sign.digest);
    expect(phoneApproveStep(taf, url, [], p, "en", {}, { ...en, pl_one_notice: `${en.pl_one_notice} ` }).sign.digest).not.toBe(a.sign.digest);
    expect(phoneApproveStep(taf, url, [], p, "fr").sign.digest).not.toBe(a.sign.digest);
  });

  it("records the notice in the language its text is in: English where a language has no phone words of its own", () => {
    const de = phoneApproveStep(taf, url, [], p, "de");
    expect(de.notice.lang).toBe("de");
    expect(de.notice.text).not.toBe(en.pl_one_notice);
    // Azerbaijani serves English phone words: the person reads English and signs English, never a notice recorded as Azerbaijani.
    const az = phoneApproveStep(taf, url, [], p, "az");
    expect(az.notice).toEqual({ text: en.pl_one_notice, v: PHONE_NOTICE_V, lang: "en" });
    expect(az.sign.digest).toBe(phoneApproveStep(taf, url, [], p, "en").sign.digest);
  });

  it("drafts the claim Card for the one number, once, within the month's credits, the count the owner's; release on its own Card, asked every call", () => {
    const d = phoneApproveDraft(taf, p);
    expect(d.agent_id).toBe(taf.kiffAgent);
    const [claim, release] = d.cards as Array<Record<string, unknown>>;
    // Ends with the offer: a claim after the lapse is outside the Card, so it asks.
    // Never the step-by-step flow's Card id: a Card signed there confirmed no notice with it.
    expect(phoneClaimCardID(taf.id)).not.toBe(phoneCardID(taf.id));
    expect(phoneReleaseCardID(taf.id)).not.toBe(phoneCardID(taf.id));
    expect(claim).toMatchObject({ id: phoneClaimCardID(taf.id), subject: taf.kiffAgent, on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT, valid_until: p.until });
    // Marked within: KIFF runs the one claim on its own only on a money opening the owner signed so, with the call's credits
    // capped and an owner's total above 0 (BoundedMoney); unmarked, the claim would ask again after the one approval.
    expect(claim.grants).toEqual([{ action: "phone_number_claim", opens: [{ class: "money", within: true }], resources: { parameter: "number", values: [p.number] },
      per_action_max: [{ quantity: "sum(credits)", max: 2000 }] }]);
    // One claim over the Card's whole life, never one a day.
    expect(claim.aggregates).toEqual([{ quantity: "count", limit: 1, window: "lifetime", per: "number" }]);
    // Never KIFF's guard: a count the owner set, so a second claim asks.
    expect(JSON.stringify(claim)).not.toContain("guard");
    expect(release).toMatchObject({ id: phoneReleaseCardID(taf.id), subject: taf.kiffAgent, on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT });
    expect(release.valid_until).toBeUndefined();
    expect(release.grants).toEqual([{ action: "phone_number_release", opens: [{ class: "money" }], resources: { parameter: "number", values: [p.number] } }]);
    expect(release.aggregates).toEqual([{ quantity: "count", limit: 0, window: "calendar_day" }]);
    // Release is never within: it has no bound on its call, so every release asks.
    expect(JSON.stringify(release)).not.toContain("within");
    // The claim Card never opens release.
    expect(JSON.stringify(claim.grants)).not.toContain("phone_number_release");
  });
});

describe("the one approval's contract (contracts/flows/phone-approve.json)", () => {
  it("is the step tafs cloud serves, with the cases each app refuses to sign", () => {
    const approve = phoneApproveStep(taf, url, [], p, "en");
    const req = JSON.parse(approve.sign.request) as Record<string, unknown>;
    const refused = (name: string, request: Record<string, unknown>, digest?: string) => {
      const r = canonical(request);
      return { name, sign: { method: "POST", path: "/v1/connections/batch", request: r, digest: digest ?? hex(r) } };
    };
    contract("flows/phone-approve", "A taf's phone line, approved once: `phone_connect` as the doors read serves it. `approve` is the one sheet: the app checks `sign.request`, KIFF's batch body, against `line`, `connect` and `draft`, and its `notice.digest` against the notice it shows (the sha256 of the JCS of `{lang, text, v}`); recomputes `sha256(sign.request)` (the request is RFC 8785 JCS), requires it to equal `sign.digest`, and sends `sign.request` as the body of `sign.method` to `sign.path` at KIFF's gateway with its device approval, once. Each of `refuse` is that step with another `sign`: the app signs none of them. After the approval, `claimed` until the doors read shows the number; a claim that didn't go through comes back as `claim_failed`, with no retry.", {
      approve,
      refuse: [
        refused("Cards for another number than the line's", { ...req, draft: phoneApproveDraft(taf, { ...p, number: "+5716015525" }) }),
        refused("another notice version than the one shown", { ...req, notice: { ...(req.notice as object), v: PHONE_NOTICE_V + 1 } }),
        refused("other notice words than the ones shown", { ...req, notice: { v: PHONE_NOTICE_V, digest: hex(canonical({ lang: "en", text: "Callers are told nothing.", v: PHONE_NOTICE_V })) } }),
        refused("a claim Card over the month's credits", { ...req, draft: phoneApproveDraft(taf, { ...p, credits: 4000 }) }),
        refused("a digest that isn't the request's", req, "0".repeat(64)),
      ],
      claimed: { step: "claimed", line: approve.line },
      // Two presses at once (a double tap, two devices): one starts the claim's run, the other gets this 409. The app
      // reads it as claimed, never as an error: the claim is under way and waits in Needs you.
      claim_started: { status: 409, code: "phone_claim_started", read_as: "claimed" },
    });
  });
});
