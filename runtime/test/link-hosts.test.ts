// vectors/link-hosts.json: how a link's host shows when an app asks "Open this link?", the same on every app.
import { readFileSync } from "node:fs";
import { domainToUnicode } from "node:url";
import { describe, expect, it } from "vitest";

const vector = JSON.parse(readFileSync(new URL("../../vectors/link-hosts.json", import.meta.url), "utf8")) as {
  scripts: Record<string, [string, string][]>;
  neutral: [string, string][];
  cases: { address: string; shown: string; why: string }[];
};

const point = (u: string) => Number.parseInt(u.slice(2), 16);
const within = (c: number, ranges: [string, string][]) => ranges.some(([a, b]) => c >= point(a) && c <= point(b));
// A label's scripts, as every app's ChatLinks.singleScript reads them: every character's, apart from the neutral ones; one in no listed script is "other".
const scriptsOf = (label: string) =>
  new Set([...label].map((ch) => ch.codePointAt(0)!).filter((c) => !within(c, vector.neutral)).map((c) => Object.keys(vector.scripts).find((s) => within(c, vector.scripts[s])) ?? "other"));
const oneScript = (label: string) => {
  const s = scriptsOf(label);
  return s.size <= 1 && !s.has("other");
};

// A reference walk of the rule: letters and punycode only when every label is one listed script, else punycode alone.
function shownHost(ascii: string): string {
  const letters = domainToUnicode(ascii);
  if (letters === ascii || !letters.split(".").every(oneScript)) return ascii;
  return `${letters} (${ascii})`;
}

function shown(address: string): string {
  const u = new URL(address);
  const ascii = u.hostname;
  const host = shownHost(ascii);
  if (host === ascii) return u.href;
  const at = u.href.indexOf(ascii, u.protocol.length);
  return `${u.href.slice(0, at)}${domainToUnicode(ascii)}${u.href.slice(at + ascii.length)} (${ascii})`;
}

describe("a link's host as every app shows it (vectors/link-hosts.json)", () => {
  it("gives each case the shown form the rule gives it", () => {
    for (const c of vector.cases) expect(shown(c.address), `${c.address}: ${c.why}`).toBe(c.shown);
  });

  it("has a case for every script it lists, shown as letters", () => {
    for (const script of Object.keys(vector.scripts)) {
      const shownAsLetters = vector.cases.some((c) => c.shown.endsWith(")") && [...domainToUnicode(new URL(c.address).hostname)].some((ch) => within(ch.codePointAt(0)!, vector.scripts[script])));
      expect(shownAsLetters, script).toBe(true);
    }
  });

  it("never shows the letters of a label that mixes scripts, or of a script it doesn't list", () => {
    for (const c of vector.cases) {
      const letters = domainToUnicode(new URL(c.address).hostname);
      if (!letters.split(".").every(oneScript)) expect(c.shown, c.address).toBe(new URL(c.address).href);
    }
    expect(vector.cases.some((c) => scriptsOf(domainToUnicode(new URL(c.address).hostname).split(".")[0]).has("other"))).toBe(true);
  });

  it("lists the same scripts, in the same ranges, as the iPad's ChatLinks.singleScript", () => {
    const swift = readFileSync(new URL("../../ios/Tafs/Design/ChatLinks.swift", import.meta.url), "utf8");
    const body = swift.slice(swift.indexOf("private static func script("));
    const groups = [...body.slice(0, body.indexOf("default:")).matchAll(/case ([^:]+): return (\d+)/g)].map((m) =>
      [...m[1].matchAll(/0x([0-9A-Fa-f]+)\.\.\.0x([0-9A-Fa-f]+)/g)].map((r) => [Number.parseInt(r[1], 16), Number.parseInt(r[2], 16)]),
    );
    const listed = Object.values(vector.scripts).map((rs) => rs.map(([a, b]) => [point(a), point(b)]));
    expect(listed).toEqual(groups);
  });

  it("holds neutral to ASCII that isn't a letter, the one thing ChatLinks.singleScript skips", () => {
    const swift = readFileSync(new URL("../../ios/Tafs/Design/ChatLinks.swift", import.meta.url), "utf8");
    const body = swift.slice(swift.indexOf("static func singleScript("));
    expect(body.slice(0, body.indexOf("guard let script"))).toMatch(/if s\.isASCII && !s\.properties\.isAlphabetic \{ continue \}/);
    const asciiNonLetters = Array.from({ length: 0x80 }, (_, c) => c).filter((c) => !/[A-Za-z]/.test(String.fromCodePoint(c)));
    const neutral = Array.from({ length: 0x110000 }, (_, c) => c).filter((c) => within(c, vector.neutral));
    expect(neutral).toEqual(asciiNonLetters);
  });
});
