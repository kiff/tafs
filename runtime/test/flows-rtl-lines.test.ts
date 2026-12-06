import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Device, inDirectionFor, type Notification } from "../src/cloud/push.js";

// contracts/flows/rtl-lines.json: when a line starts with U+200F, one file every app runs. tafs cloud sets the direction of
// an iPhone, iPad or Mac alert's lines itself (the app runs no code before iOS lays a notification out), so each case goes
// through the alert it sends. A case added to the file fails here until tafs cloud draws it as the file says.
type Case = { id: string; lang: string; line: string; expect: string };
type Open = { id: string; lang: string; line: string; question: string };
const flow = JSON.parse(readFileSync(new URL("../../contracts/flows/rtl-lines.json", import.meta.url), "utf8")) as { flow: string; cases: Case[]; open: Open[] };

const apple = (lang: string): Device => ({ token: "ab", platform: "ios", environment: "production", subject: "u", answers: true, lang, at: "2026-12-06T00:00:00Z" });
const sent = (lang: string, line: string): string => {
  const n: Notification = { kind: "alert", payload: { aps: { alert: { title: line, body: line, subtitle: line } } } };
  const alert = (inDirectionFor(apple(lang), n).payload.aps as { alert: Record<string, string> }).alert;
  // The three lines of one alert follow the same rule.
  expect(new Set([alert.title, alert.body, alert.subtitle]).size).toBe(1);
  return alert.title;
};

describe("contracts/flows/rtl-lines.json, as tafs cloud sends an alert's lines", () => {
  it("is the rtl-lines flow, and every case has an id of its own", () => {
    expect(flow.flow).toBe("rtl-lines");
    const ids = [...flow.cases, ...flow.open].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const c of flow.cases) {
    it(c.id, () => {
      expect(sent(c.lang, c.line)).toBe(c.expect);
      // Sent again, a line that already holds its mark doesn't change.
      expect(sent(c.lang, c.expect)).toBe(c.expect);
    });
  }

  it("leaves the open cases to the file: each names its question, and none is decided here", () => {
    for (const o of flow.open) expect(o.question.length, o.id).toBeGreaterThan(0);
  });
});
