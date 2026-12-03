import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The shared vector for reading tafs cloud's Get tafs ready (vectors/ready-read.json): what Home draws from GET /v1/ready's
 * answer. Each app's checklist runs its cases; this reference walk runs them here too, so a case that says the wrong thing
 * fails in tafs cloud's CI before an app's, and tafs cloud's answers pinned in contracts/ are where every case starts.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Drawn { id: string; done: boolean; optional: boolean }
interface Case {
  name: string; contract: string; set?: Record<string, Json>; remove?: string[];
  expect: { steps: Drawn[] | null; done: number; total: number; complete: boolean; shows: boolean };
}

const root = new URL("../../", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf8")) as Record<string, Json>;
const vector = read("vectors/ready-read.json") as unknown as { known: string[]; cases: Case[] };

/** Splits an RFC 6901 pointer into its tokens. */
const tokens = (pointer: string) => pointer.split("/").slice(1).map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));

/** Walks to the parent of a pointer's last token in a copy of the document. */
function parent(doc: Json, pointer: string): [Json[] | { [k: string]: Json }, string] {
  const path = tokens(pointer);
  let at = doc;
  for (const t of path.slice(0, -1)) {
    at = Array.isArray(at) ? at[Number(t)]! : (at as { [k: string]: Json })[t]!;
    if (typeof at !== "object" || at === null) throw new Error(`no ${pointer}`);
  }
  return [at as Json[] | { [k: string]: Json }, path[path.length - 1]!];
}

function apply(answer: Json, c: Case): Json {
  const doc = structuredClone(answer);
  for (const [pointer, value] of Object.entries(c.set ?? {})) {
    const [p, key] = parent(doc, pointer);
    if (Array.isArray(p)) {
      if (Number(key) > p.length) throw new Error(`no ${pointer}`);
      p[Number(key)] = value;
    } else p[key] = value;
  }
  for (const pointer of c.remove ?? []) {
    const [p, key] = parent(doc, pointer);
    if (Array.isArray(p)) {
      if (Number(key) >= p.length) throw new Error(`no ${pointer}`);
      p.splice(Number(key), 1);
    } else {
      if (!(key in p)) throw new Error(`no ${pointer}`);
      delete p[key];
    }
  }
  return doc;
}

/** The reference rule, as the apps draw Get tafs ready. */
function ready(answer: Json) {
  const listed = answer !== null && typeof answer === "object" && !Array.isArray(answer) ? answer.steps : undefined;
  if (!Array.isArray(listed)) return { steps: null, done: 0, total: 0, complete: false, shows: false };
  const steps: Drawn[] = [];
  for (const s of listed) {
    if (s === null || typeof s !== "object" || Array.isArray(s)) continue;
    const id = s.id;
    if (typeof id !== "string" || !vector.known.includes(id) || steps.some((t) => t.id === id)) continue;
    steps.push({ id, done: s.state === "done", optional: s.optional === true });
  }
  const counted = steps.filter((s) => !s.optional);
  const done = counted.filter((s) => s.done).length;
  const complete = counted.length > 0 && done === counted.length;
  return { steps, done, total: counted.length, complete, shows: counted.length > 0 && !complete };
}

describe("Get tafs ready, as the apps draw it from tafs cloud's answer", () => {
  // Invariant: each known step is drawn once, ticked only on tafs cloud's done, and the count is the app's own
  // Category: integrity
  // Attack: a repeated or unknown id, a state that isn't done, or a `left` that disagrees with the steps
  // Refused: a second row for one id, an unknown id guessed at, a tick on anything but done, a checklist with nothing counted
  for (const c of vector.cases) {
    it(c.name, () => {
      expect(ready(apply(read(c.contract).answer as Json, c))).toEqual(c.expect);
    });
  }

  it("covers a repeated id, an unknown id, an empty list, steps that aren't a list, and a checklist that leaves Home", () => {
    const names = vector.cases.map((c) => c.name).join("\n");
    for (const word of ["repeated id", "doesn't know", "No steps:", "aren't a list", "leaves Home"]) expect(names).toContain(word);
    expect(vector.cases.some((c) => c.expect.shows) && vector.cases.some((c) => !c.expect.shows)).toBe(true);
    // Nothing counted is never complete: an empty list doesn't read as a checklist finished.
    expect(vector.cases.some((c) => c.expect.total === 0 && !c.expect.complete)).toBe(true);
  });

  it("knows the ids tafs cloud answers, and no other", () => {
    const answered = (read("contracts/tafs-ready.json").answer as { steps: { id: string }[] }).steps.map((s) => s.id);
    expect([...vector.known].sort()).toEqual([...answered].sort());
  });
});
