import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { doorCardsDraft, doorSendConnect, doorToolName } from "../src/cloud/doors/send.js";

/*
 * The shared vector for a taf's door tools and their Cards (vectors/door-send-connect.json): the shape a phone checks
 * before it signs `send_connect.connect.body` or submits `send_connect.card.body`. Android, iOS and the desktops each run
 * its cases. This reference check runs them here too, and tafs cloud's own step must be the vector's offered bodies, so a
 * case that says the wrong thing, or a step that drifts from it, fails in tafs cloud's CI first.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const root = new URL("../../", import.meta.url);
const vector = JSON.parse(readFileSync(new URL("vectors/door-send-connect.json", root), "utf8")) as {
  base: string; taf: { id: string; name: string; kiff_agent: string }; paired: string[];
  connect: Json; card: Json; cases: Array<{ name: string; on: "connect" | "card"; set: Record<string, Json>; ok: boolean }>;
};

const isObject = (v: Json | undefined): v is { [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (o: { [k: string]: Json }, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const TOOLS = ["door_answer", "door_send"] as const;

/** The reference check of a connect batch, as the apps do it: `base` is the app's own, never the body's. */
function connectOK(body: Json, base: string, tafID: string): boolean {
  const url = `${base}/v1/doors/mcp`;
  if (!isObject(body) || !onlyKeys(body, ["connections"]) || !Array.isArray(body.connections) || !body.connections.length) return false;
  const seen = new Set<string>();
  return body.connections.every((c) => {
    if (!isObject(c) || !onlyKeys(c, ["name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "resource_argument"])) return false;
    const tool = TOOLS.find((t) => t === c.tool);
    if (!tool || seen.has(tool)) return false;
    seen.add(tool);
    return c.name === doorToolName(tool, tafID) && c.url === url && c.audience === url && c.mode === "verify" && c.control === true &&
      c.idempotency_argument === "op" && c.resource_argument === "to";
  });
}

/** The reference check of the Cards' draft: exactly what the step's words promise, nothing looser and nothing more. */
function cardOK(body: Json, tafID: string, paired: string[]): boolean {
  if (!isObject(body) || !Array.isArray(body.cards) || !body.cards.length) return false;
  const want = [...paired].map((a) => a.toLowerCase()).sort();
  const seen = new Set<string>();
  return body.cards.every((card) => {
    if (!isObject(card) || !onlyKeys(card, ["id", "subject", "domain", "on_exceed", "hold_expiry", "grants", "aggregates"])) return false;
    if (card.on_exceed !== "owner" || !Array.isArray(card.grants) || card.grants.length !== 1) return false;
    if (!Array.isArray(card.aggregates) || card.aggregates.length !== 1) return false;
    const [g] = card.grants;
    const [a] = card.aggregates;
    if (!isObject(g) || !onlyKeys(g, ["action", "opens", "resources"]) || !isObject(a) || !onlyKeys(a, ["quantity", "limit", "window"])) return false;
    const tool = TOOLS.find((t) => g.action === doorToolName(t, tafID));
    if (!tool || seen.has(tool)) return false;
    seen.add(tool);
    const opens = g.opens;
    if (!Array.isArray(opens) || opens.length !== 1 || !isObject(opens[0]) || !onlyKeys(opens[0], ["class"]) || opens[0].class !== "irreversible") return false;
    if (a.quantity !== "count" || a.window !== "calendar_day" || typeof a.limit !== "number" || !Number.isInteger(a.limit) || a.limit < 0) return false;
    if (tool === "door_send") return g.resources === undefined && a.limit === 0;
    const r = g.resources;
    if (!isObject(r) || !onlyKeys(r, ["parameter", "values"]) || r.parameter !== "to" || !Array.isArray(r.values)) return false;
    const values = r.values.map((v) => (typeof v === "string" ? v : "")).sort();
    return values.length >= 1 && values.length <= 100 && values.length === want.length && values.every((v, i) => v === want[i]);
  });
}

/** Sets each JSON pointer (RFC 6901) on a copy; null removes the key, or the array element. */
function withSet(doc: Json, set: Record<string, Json>): Json {
  const out = JSON.parse(JSON.stringify(doc)) as Json;
  for (const [pointer, value] of Object.entries(set)) {
    const parts = pointer.split("/").slice(1).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
    let at = out as Json;
    for (const p of parts.slice(0, -1)) at = Array.isArray(at) ? at[Number(p)]! : (at as { [k: string]: Json })[p]!;
    const last = parts[parts.length - 1]!;
    if (Array.isArray(at)) {
      if (value === null) at.splice(Number(last), 1); else at[Number(last)] = value;
    } else if (value === null) delete (at as { [k: string]: Json })[last];
    else (at as { [k: string]: Json })[last] = value;
  }
  return out;
}

describe("a door's tools and their Cards, the shared vector (vectors/door-send-connect.json)", () => {
  const taf = { id: vector.taf.id, name: vector.taf.name, kiffAgent: vector.taf.kiff_agent };

  it("is exactly what tafs cloud offers: the connect batch, then the Cards' draft", () => {
    expect(doorSendConnect(taf, `${vector.base}/v1/doors/mcp`, [], vector.paired)!.connect!.body).toEqual(vector.connect);
    expect(doorCardsDraft(taf, vector.paired, ["door_answer", "door_send"])).toEqual(vector.card);
  });

  for (const c of vector.cases) {
    it(`${c.name}: ${c.ok ? "signed" : "refused"}`, () => {
      const body = withSet(c.on === "connect" ? vector.connect : vector.card, c.set);
      expect(c.on === "connect" ? connectOK(body, vector.base, vector.taf.id) : cardOK(body, vector.taf.id, vector.paired)).toBe(c.ok);
    });
  }
});
