import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ApprovalError, checkSigned, type SignStep, takesOf } from "../src/cloud/approval.js";

// contracts/flows/approval.json: how an approval card is approved, one file every app runs. tafs cloud's part is what a card
// carries as `signs.takes` and whether a signed report is taken or refused, with which code; what a phone or a computer then
// does is each app's own runner. A case added to the file fails here until tafs cloud does as it says.
type Card = { id: string; given: { step: SignStep; confirm_key?: "window" | "critical" | null }; expect: { takes: "tap" | "fingerprint" | null; phone: string } };
type Report = {
  id: string;
  given: { asked: "window" | "critical" | "approval"; sent?: "both" | "neither" | "passkey"; kiff?: { status: number; answer: Record<string, unknown> } };
  expect: { code: string | null; phone?: string };
};
const flow = JSON.parse(readFileSync(new URL("../../contracts/flows/approval.json", import.meta.url), "utf8")) as {
  flow: string;
  cards: Card[];
  reports: Report[];
  open: { id: string; question: string }[];
};

/** The code tafs cloud answers a report with, or null when it takes it; KIFF is asked only through `fetch`. */
async function codeOf(r: Report): Promise<{ code: string | null; asked: number }> {
  let asked = 0;
  const sent = r.given.sent;
  const signed = {
    method: "POST",
    uri: "/v1/approvals/a1/report",
    body: "{}",
    signature: sent === "passkey" || sent === "neither" ? "" : "sig",
    ...(sent === "both" || sent === "passkey" ? { passkey: "assertion" } : {}),
  };
  const fetch = (async () => {
    asked++;
    const k = r.given.kiff ?? { status: 500, answer: {} };
    return new Response(JSON.stringify(k.answer), { status: k.status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  try {
    await checkSigned({ signed, fetch, kiffBase: "https://kiff.test", token: "t", lang: "en" }, r.given.asked);
    return { code: null, asked };
  } catch (e) {
    if (!(e instanceof ApprovalError)) throw e;
    return { code: e.code ?? null, asked };
  }
}

describe("contracts/flows/approval.json, as tafs cloud marks a card and checks its report", () => {
  it("is the approval flow, and every case has an id of its own", () => {
    expect(flow.flow).toBe("approval");
    const ids = [...flow.cards, ...flow.reports, ...flow.open].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const c of flow.cards) {
    it(`card: ${c.id}`, () => {
      // `confirm_key` absent is a draft KIFF's answer didn't reach in time: undefined, never null.
      const key = "confirm_key" in c.given ? c.given.confirm_key : undefined;
      expect(takesOf(c.given.step, key) ?? null).toBe(c.expect.takes);
      // Not a check of tafs cloud's code: the `phone` column is for the apps' runners, and this only keeps it in step with the
      // file's own rule (a phone taps only on "tap").
      expect(c.expect.phone).toBe(c.expect.takes === "tap" ? "tap" : "fingerprint");
    });
  }

  for (const r of flow.reports) {
    it(`report: ${r.id}`, async () => {
      const { code, asked } = await codeOf(r);
      expect(code).toBe(r.expect.code);
      // A report carrying both proofs, or neither, is refused before KIFF is asked.
      expect(asked).toBe(r.given.sent === "both" || r.given.sent === "neither" ? 0 : 1);
    });
  }

  it("says what a phone does after every refusal that sends it back to its fingerprint", () => {
    for (const r of flow.reports) if (r.expect.code === "critical_key_required") expect(r.expect.phone, r.id).toBe("fingerprint");
  });

  // The flow's answer to what a phone does after tafs cloud's own `window_required` (the window ended before the report):
  // it signs nothing again, and the owner taps Approve again. Its key, so no runner reads an unknown one.
  it("says a phone approves again after tafs cloud's window_required, and names only the moves it knows", () => {
    const ended = flow.reports.filter((r) => r.expect.code === "window_required");
    expect(ended.length).toBeGreaterThan(0);
    for (const r of ended) expect(r.expect.phone, r.id).toBe("approve_again");
    for (const r of flow.reports) if (r.expect.phone !== undefined) expect(["fingerprint", "approve_again"], r.id).toContain(r.expect.phone);
  });

  it("leaves the open cases to the file: each names its question", () => {
    for (const o of flow.open) expect(o.question.length, o.id).toBeGreaterThan(0);
  });
});
