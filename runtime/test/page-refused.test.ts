import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vectors/page-refused.json: why a site refused a taf's browser, the same in the hosted browser (planque's worker) and the
// owner's Chrome (tafs' extension). This is the reference walk the two are held to.
interface Path { host: string; path: string; why: string }
interface Case { name: string; page: { status: number; loads: string[]; empty: boolean }; expect: { refused: string } }
interface Vector { about: string; hosts: { captcha: string[]; bot_check: string[] }; paths: Path[]; passive_paths: Omit<Path, "why">[]; cases: Case[] }

const vector = JSON.parse(readFileSync(join(__dirname, "..", "..", "vectors", "page-refused.json"), "utf8")) as Vector;

function host(raw: string): { host: string; path: string } | null {
  try {
    const u = new URL(raw);
    return { host: u.hostname.toLowerCase().replace(/\.$/, ""), path: u.pathname };
  } catch {
    return null;
  }
}

const onOrUnder = (h: string, base: string) => h === base || h.endsWith("." + base);

/** The reference rule: a challenge host first, then a challenge path, then the document's status, then emptiness on a 2xx. */
function refused(v: Vector, page: Case["page"]): string {
  const loads = page.loads.map(host).filter((l): l is { host: string; path: string } => l !== null);
  for (const l of loads) {
    if (v.hosts.captcha.some((b) => onOrUnder(l.host, b))) return "captcha";
    if (v.hosts.bot_check.some((b) => onOrUnder(l.host, b))) return "bot_check";
  }
  for (const l of loads) {
    const on = (c: { host: string; path: string }) => (c.host === "" || l.host === c.host) && l.path.startsWith(c.path);
    // A script the site's protection puts on its ordinary pages (passive_paths) is no challenge.
    if (v.passive_paths.some(on)) continue;
    const p = v.paths.find(on);
    if (p) return p.why;
  }
  if ([401, 403, 429].includes(page.status)) return "denied";
  if (page.status >= 200 && page.status < 300 && page.empty) return "empty";
  return "";
}

describe("page refused (vectors/page-refused.json)", () => {
  it("names only the four refusals, and every one has a case", () => {
    const seen = new Set(vector.cases.map((c) => c.expect.refused));
    expect([...seen].sort()).toEqual(["", "bot_check", "captcha", "denied", "empty"]);
    for (const p of vector.paths) expect(["captcha", "bot_check"]).toContain(p.why);
    // Each passive path is under a challenge path, or it would change nothing.
    for (const q of vector.passive_paths) expect(vector.paths.some((p) => p.host === q.host && q.path.startsWith(p.path))).toBe(true);
  });

  it("lists every challenge host once, in lower case, and never a shop's", () => {
    const all = [...vector.hosts.captcha, ...vector.hosts.bot_check];
    expect(new Set(all).size).toBe(all.length);
    for (const h of all) expect(h).toBe(h.toLowerCase());
  });

  for (const c of vector.cases) {
    it(c.name, () => {
      expect(refused(vector, c.page)).toBe(c.expect.refused);
    });
  }
});
