import { describe, expect, it } from "vitest";
import { defang } from "../src/cloud/doors/doors.js";
import { concernsOf, hostsIn } from "../src/cloud/doors/guard.js";
import { hasLongLinkRun, LINK_RUN_MAX } from "../src/cloud/linkruns.js";
import { whyOf } from "../src/cloud/steps.js";

// Each 100,000 characters long: runs a link pattern would start a try in at every word, and spaces.
const LONG = {
  dots: "a.".repeat(50_000),
  dashes: "a-".repeat(50_000),
  letters: "a".repeat(100_000),
  spaces: `x${" ".repeat(100_000)}x`,
  tabs: `x ${" \t".repeat(50_000)}y`,
  // Runs one short of the bound, read the usual way: the slowest text that is.
  justUnder: `${"a.".repeat(127)} `.repeat(392),
};

const quick = (f: () => unknown) => {
  const at = performance.now();
  f();
  return performance.now() - at;
};

describe("a long run of link characters reads in linear time", () => {
  it("is a run longer than the bound, and nothing shorter", () => {
    expect(hasLongLinkRun("a".repeat(LINK_RUN_MAX))).toBe(false);
    expect(hasLongLinkRun(`${"a".repeat(LINK_RUN_MAX)} ${"a".repeat(LINK_RUN_MAX)}`)).toBe(false);
    expect(hasLongLinkRun("a".repeat(LINK_RUN_MAX + 1))).toBe(true);
    expect(hasLongLinkRun(`see ${"x.".repeat(200)}example`)).toBe(true);
  });

  for (const [name, text] of Object.entries(LONG)) {
    it(`defangs, reads hosts in, checks and words a reason from 100,000 characters of ${name} in well under a second`, () => {
      expect(quick(() => defang(text, { hosts: ["acme.example"], writer: "maya@acme.example" }))).toBeLessThan(500);
      expect(quick(() => defang(text))).toBeLessThan(500);
      expect(quick(() => hostsIn(text))).toBeLessThan(500);
      expect(quick(() => concernsOf(text, { to: "ben@partner.example", others: ["maya@acme.example"], allowHosts: ["acme.example"] }))).toBeLessThan(500);
      expect(quick(() => whyOf(text))).toBeLessThan(500);
    });
  }

  it("leaves no link live in text with a long run, allowed host or not", () => {
    const pad = "z".repeat(300);
    const text = `${pad}http://1.2.3.4/x and https://acme.example/y and evil.example`;
    for (const out of [defang(text), defang(text, { hosts: ["acme.example"] })]) {
      expect(out).not.toMatch(/:\/\//);
      expect(out).not.toMatch(/[a-z0-9-]\.[a-z0-9-]/i);
      expect(out).toContain("[:]//");
      expect(out).toContain("evil[.]example");
    }
  });

  it("reads no host from text with a long run, so a door reply with one is held", () => {
    const text = `${"z".repeat(300)} see acme.example`;
    expect(hostsIn(text)).toEqual(["?"]);
    expect(hostsIn(`${"a[dot]".repeat(200)}example`)).toEqual(["?"]);
    expect(concernsOf(text, { to: "ben@partner.example", others: [], allowHosts: ["acme.example"] })).toContainEqual({ code: "off_list_link", host: "?" });
  });

  it("still holds a SharePoint link, its site's name read or not", () => {
    for (const link of ["https://acme.sharepoint.com/sites/x", "acme-my.sharepoint.com/personal/x", "sharepoint.com/x", "https://a.b.sharepoint.com/x"]) {
      expect(concernsOf(`see ${link}`, { to: "ben@partner.example", others: [] })).toContainEqual({ code: "doc_link" });
    }
    expect(concernsOf("see xsharepoint.com/x", { to: "ben@partner.example", others: [] })).toEqual([]);
  });

  it("still reads a host across a run of spaces", () => {
    expect(hostsIn(`acme  [dot]   example`)).toEqual(["acme.example"]);
    expect(hostsIn(`acme \t . \t example`)).toEqual(["acme.example"]);
  });

  it("leaves a long run out of a reason whole", () => {
    expect(whyOf(`Refused: ${"a.".repeat(200)} is not allowed`)).toBe("Refused: it is not allowed");
  });
});
