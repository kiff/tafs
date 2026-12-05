import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { errorKind, MAX_KIND } from "../src/cloud/logsafe.js";
import { AgentsError } from "../src/cloud/agents.js";

// Text a person wrote: the kind an error can quote.
const MESSAGE = "Hi Anna, the invoice for 12 rue Exemple is attached, call me on +33 6 12 34 56 78";
const WORDS = MESSAGE.split(/[\s,]+/).filter((w) => w.length > 2);

describe("errorKind", () => {
  it("never carries an error's words", () => {
    const cases: unknown[] = [
      new Error(MESSAGE),
      new TypeError(`Cannot read "${MESSAGE}"`),
      new Error("outer", { cause: new Error(MESSAGE) }),
      new AggregateError([new Error(MESSAGE)], MESSAGE),
      new AgentsError(409, MESSAGE, undefined, "halted"),
      Object.assign(new Error(MESSAGE), { name: "ConditionalCheckFailedException", $metadata: { httpStatusCode: 400 } }),
      Object.assign(new Error(MESSAGE), { code: MESSAGE }),
      MESSAGE,
      { message: MESSAGE },
      { name: MESSAGE },
      new Error("outer", { cause: { name: MESSAGE, message: MESSAGE } }),
    ];
    for (const err of cases) {
      const kind = errorKind(err);
      for (const w of WORDS) expect(kind, `${kind} carries "${w}"`).not.toContain(w);
      expect(kind.length).toBeLessThanOrEqual(MAX_KIND);
      expect(kind).toMatch(/^[A-Za-z0-9_.=: -]+$/);
    }
  });

  it("says what the error is", () => {
    expect(errorKind(new AgentsError(409, MESSAGE, undefined, "halted"))).toBe("AgentsError status=409 code=halted");
    expect(errorKind(Object.assign(new Error(MESSAGE), { name: "ConditionalCheckFailedException", $metadata: { httpStatusCode: 400 } })))
      .toBe("ConditionalCheckFailedException http=400");
    expect(errorKind(Object.assign(new Error("x"), { code: "ECONNRESET" }))).toBe("Error code=ECONNRESET");
    expect(errorKind(new Error("outer", { cause: new TypeError("inner") }))).toBe("Error TypeError");
    expect(errorKind(undefined)).toBe("none");
  });
});

/** Every .ts file of tafs cloud, tests aside. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
  });
}

/** The arguments of each console call in src, from its "(" to the matching ")". */
function consoleCalls(src: string): { at: number; args: string }[] {
  const out: { at: number; args: string }[] = [];
  const re = /console\.(log|warn|error|info|debug)\(/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1, i = re.lastIndex;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")") depth--;
    }
    out.push({ at: src.slice(0, m.index).split("\n").length, args: src.slice(re.lastIndex, i - 1) });
  }
  return out;
}

describe("tafs cloud's log lines", () => {
  // No console call takes an error or its words: an error goes through
  // errorKind, whose own calls are taken out before the check.
  it("never take an error's words", () => {
    const root = join(__dirname, "../src/cloud");
    const found: string[] = [];
    for (const file of sources(root)) {
      if (file.endsWith("logsafe.ts")) continue;
      for (const { at, args } of consoleCalls(readFileSync(file, "utf8"))) {
        // What's left can't carry an error's words: errorKind's, a typed status or code, a class check, a
        // report's message id, and two reasons typed as fixed codes (APIRequestReason, and the alert list's
        // "reader" or "capabilities").
        const rest = args.replace(/errorKind\([^()]*\)|codeOf\([^()]*\)|errorCode\(err\)|\berr instanceof \w+|\berr\.(status|code)\b|\breport\.message\b|\breason: (moved\.reason|unsure)\b/g, "");
        // A reason, detail or why is a literal, or one of the above: words renamed on their way to a log line
        // ("reason: fired.reason") are words all the same.
        if (/\b(err|e)\b(?!:)|\.message\b|\bres\.text\(|\btext\b|\b(reason|detail|why)\s*:(?!\s*(["'`]|[,})]|$))/.test(rest)) found.push(`${relative(root, file)}:${at}: ${args.slice(0, 120)}`);
      }
    }
    expect(found, found.join("\n")).toEqual([]);
  });
});
