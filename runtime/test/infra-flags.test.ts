import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GROUPS } from "../src/cloud/tick.js";

/** Every TAFS_ and DOORS_ variable the code reads, from its sources. */
function flagsRead(dir: string): Set<string> {
  const out = new Set<string>();
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) flagsRead(path).forEach((f) => out.add(f));
    else if (name.endsWith(".ts")) for (const m of readFileSync(path, "utf8").matchAll(/process\.env\.((?:TAFS|DOORS)_[A-Z_]+)|\benv\.(TAFS_(?:VOICE|CHAT_HANDLING|CHAT_STATE_LINES|DOOR_STEER|TEST_TENANTS)[A-Z_]*)/g)) out.add((m[1] ?? m[2])!);
  }
  return out;
}

describe("infra/aws.sh", () => {
  // A rerun writes the function's whole environment: a flag it doesn't name would be turned off without a word.
  it("keeps every feature flag and door setting the code reads across a rerun", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    // Every loop that keeps TAFS_ or DOORS_ settings: the one secret's, the flags' and the doors'.
    const kept = [...script.matchAll(/for v in ((?:(?:TAFS|DOORS)_[A-Z_]+ ?)+); do/g)].flatMap((m) => m[1]!.trim().split(/\s+/));
    const read = [...flagsRead(new URL("../src", import.meta.url).pathname)].filter((f) => f !== "TAFS_PUBLIC_URL");
    expect(read.length).toBeGreaterThan(0);
    for (const flag of read) expect(kept, `${flag} isn't kept by infra/aws.sh`).toContain(flag);
    expect(script).toContain("$FLAGS_ENV}");
    expect(script).toContain("$DOORS_ENV");
  });

  // The other way round: a name nobody reads is kept on the function for ever, and says a switch still does something.
  it("names no flag or door setting that the code no longer reads", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    const kept = [...script.matchAll(/for v in ((?:(?:TAFS|DOORS)_[A-Z_]+ ?)+); do/g)].flatMap((m) => m[1]!.trim().split(/\s+/));
    const src = new URL("../src", import.meta.url).pathname;
    const code = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(src, f), "utf8")).join("\n");
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.filter((v) => !new RegExp(`\\benv(?:\\.|\\[")${v}\\b`).test(code)), "named in infra/aws.sh and read by nothing").toEqual([]);
  });

  // A flag read as accounts joined with "+" can't hold "," or "=": the script passes the function's environment as a
  // comma-separated list, so a comma would split it into settings of its own. Each such flag keeps its check, so a merge
  // that drops one fails here, not at a reviewer's read.
  it("refuses \",\" and \"=\" in every flag read as accounts joined with \"+\"", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    const joined = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { walk(path); continue; }
        if (!name.endsWith(".ts")) continue;
        const lines = readFileSync(path, "utf8").split("\n");
        lines.forEach((line, i) => {
          for (const m of line.matchAll(/process\.env\.(TAFS_[A-Z_]+)/g)) {
            if (lines.slice(i, i + 6).some((l) => /\.split\([^)]*\+/.test(l))) joined.add(m[1]!);
          }
        });
      }
    };
    walk(new URL("../src", import.meta.url).pathname);
    expect([...joined]).toEqual(expect.arrayContaining(["TAFS_PHONE_TENANTS"]));
    for (const flag of joined) {
      expect(script, `${flag} has no check refusing "," and "=" in infra/aws.sh`).toMatch(new RegExp(`case "\\$\\{${flag}:-\\}" in\\n  \\*,\\*\\|\\*=\\*\\)`));
    }
  });

  // The 5-minute rule's targets are the tick's groups, one each; the one target that ran every sweep is gone,
  // or a rerun would put it back beside them and every sweep would run twice.
  it("puts one tick target per group and removes the all-sweeps one", () => {
    const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");
    const loop = script.match(/for g in ((?:tick-\d+ ?)+); do/);
    expect(loop?.[1]!.trim().split(/\s+/)).toEqual(Object.keys(GROUPS));
    expect(script).toContain("remove-targets --rule \"tafs-cloud$S-deletions\" --ids tafs-cloud ");
    expect(script).not.toMatch(/sweep\\+":\\+"deletions/);
  });
});
