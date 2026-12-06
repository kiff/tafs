import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Device, inDirectionFor, type Notification } from "../src/cloud/push.js";

// contracts/flows/rtl-lines.json: when a line starts with U+200F, one file every app runs. tafs cloud sets the direction of
// an iPhone, iPad or Mac alert's lines itself (the app runs no code before iOS lays a notification out), so each case goes
// through the alert it sends. A case added to the file fails here until tafs cloud draws it as the file says.
type Case = { id: string; lang: string; line: string; marks: boolean[] };
type Open = { id: string; lang: string; line: string; question: string };
// The cases tafs cloud doesn't send as the file says yet, each with why. Each must still fail here, so the fix that closes one
// also takes it off this list.
const GAPS: Record<string, string> = {
  "latin-paragraph-then-arabic-paragraph": "inDirectionFor marks the start of an alert's whole line, not each paragraph",
  "two-paragraphs-each-with-a-right-to-left-letter": "the same: the second paragraph isn't marked",
};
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

  const unmarked = (s: string) => s.replace(/[\u200e\u200f\u061c]/gu, "");
  // A paragraph ends at bidi class B: a newline, a carriage return, U+001C to U+001E, U+0085 and U+2029.
  const marks = (s: string) => s.split(/[\n\r\u001c-\u001e\u0085\u2029]/u).map((p) => p.startsWith("\u200f"));
  const meets = (c: Case): boolean => {
    const out = sent(c.lang, c.line);
    // Each paragraph opens with U+200F exactly when the case says, nothing but direction marks changed, and sent again it
    // doesn't change.
    return JSON.stringify(marks(out)) === JSON.stringify(c.marks) && unmarked(out) === unmarked(c.line) && sent(c.lang, out) === out;
  };
  for (const c of flow.cases) {
    if (c.id in GAPS) {
      it(`${c.id} (a gap: ${GAPS[c.id]})`, () => expect(meets(c), "this gap is closed: take it off GAPS").toBe(false));
    } else {
      it(c.id, () => {
        const out = sent(c.lang, c.line);
        expect(marks(out), JSON.stringify(out)).toEqual(c.marks);
        expect(unmarked(out)).toBe(unmarked(c.line));
        expect(sent(c.lang, out)).toBe(out);
      });
    }
  }

  it("lists as gaps only cases the file has", () => {
    for (const id of Object.keys(GAPS)) expect(flow.cases.some((c) => c.id === id), id).toBe(true);
  });

  it("leaves the open cases to the file: each names its question, and none is decided here", () => {
    for (const o of flow.open) expect(o.question.length, o.id).toBeGreaterThan(0);
  });
});
