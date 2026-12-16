import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { phoneCardDraft, phoneCardID, phoneLineConnect } from "../src/cloud/doors/phone-connect.js";

/*
 * The shared vector for a taf's phone line steps (vectors/phone-connect.json): the shape a phone checks before it signs
 * `phone_connect.connect.body` or submits `phone_connect.card.body`. The apps run its cases; this reference check runs
 * them here too, and tafs cloud's own step must be the vector's offered bodies, so a case that says the wrong thing, or a
 * step that drifts from it, fails here first.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const root = new URL("../../", import.meta.url);
const vector = JSON.parse(readFileSync(new URL("vectors/phone-connect.json", root), "utf8")) as {
  base: string; taf: { id: string; name: string; kiff_agent: string }; line: { number: string; country: string; type: string; credits: number };
  connect: Json; card: Json; cases: Array<{ name: string; on: "connect" | "card"; set: Record<string, Json>; ok: boolean }>;
};

const isObject = (v: Json | undefined): v is { [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (o: { [k: string]: Json }, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const same = (a: Json | undefined, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const TOOLS = ["phone_number_claim", "phone_number_release"] as const;

/** The reference check of a connect batch: `base` is the app's own, never the body's. */
function connectOK(body: Json, base: string): boolean {
  const url = `${base}/v1/doors/phone/mcp`;
  if (!isObject(body) || !onlyKeys(body, ["connections"]) || !Array.isArray(body.connections) || !body.connections.length) return false;
  const seen = new Set<string>();
  return body.connections.every((c) => {
    if (!isObject(c)) return false;
    const tool = TOOLS.find((t) => t === c.tool);
    if (!tool || seen.has(tool)) return false;
    seen.add(tool);
    const claim = tool === "phone_number_claim";
    const keys = ["name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "resource_argument", ...(claim ? ["amount_argument", "amount_unit"] : [])];
    if (!onlyKeys(c, keys)) return false;
    return c.name === tool && c.url === url && c.audience === url && c.mode === "verify" && c.control === true &&
      c.idempotency_argument === "op" && c.resource_argument === "number" &&
      (!claim || (c.amount_argument === "credits" && c.amount_unit === "credits"));
  });
}

/** The reference check of the Card's draft against the step's line: exactly what it promises, nothing looser. */
function cardOK(body: Json, tafID: string, agent: string, line: { number: string; credits: number }): boolean {
  if (!isObject(body) || !Array.isArray(body.cards) || body.cards.length !== 1 || body.agent_id !== agent) return false;
  const c = body.cards[0];
  if (!isObject(c) || !onlyKeys(c, ["id", "subject", "domain", "on_exceed", "hold_expiry", "grants", "aggregates"])) return false;
  if (c.id !== phoneCardID(tafID) || c.subject !== agent || c.domain !== "gateway" || c.on_exceed !== "owner") return false;
  if (!same(c.aggregates, [{ quantity: "count", limit: 0, window: "calendar_day" }])) return false;
  const on = { parameter: "number", values: [line.number] };
  return same(c.grants, [
    { action: "phone_number_claim", opens: [{ class: "money" }], resources: on, per_action_max: [{ quantity: "sum(credits)", max: line.credits }] },
    { action: "phone_number_release", opens: [{ class: "money" }], resources: on },
  ]);
}

/** The offered body with a case's changes: each pointer set, or removed with null (an array's item spliced out). */
function changed(body: Json, set: Record<string, Json>): Json {
  const copy = JSON.parse(JSON.stringify(body)) as Json;
  for (const [pointer, value] of Object.entries(set)) {
    const path = pointer.split("/").slice(1);
    let at: Json = copy;
    for (const p of path.slice(0, -1)) at = (at as Record<string, Json>)[p];
    const last = path.at(-1)!;
    if (Array.isArray(at)) {
      if (value === null) at.splice(Number(last), 1);
      else at[Number(last)] = value;
    } else if (isObject(at)) {
      if (value === null) delete at[last];
      else at[last] = value;
    }
  }
  return copy;
}

describe("vectors/phone-connect.json", () => {
  const taf = { id: vector.taf.id, name: vector.taf.name, kiffAgent: vector.taf.kiff_agent };
  const p = { ...vector.line, until: "2026-12-16T10:30:00.000Z", notice_confirmed: "2026-12-16T10:01:00.000Z" };

  it("offers exactly what tafs cloud's step offers", () => {
    expect(phoneLineConnect(taf, `${vector.base}/v1/doors/phone/mcp`, [], p).connect?.body).toEqual(vector.connect);
    expect(phoneCardDraft(taf, p)).toEqual(vector.card);
  });

  for (const c of vector.cases) {
    it(`${c.name}: ${c.ok ? "passes" : "is refused"}`, () => {
      const body = changed(c.on === "connect" ? vector.connect : vector.card, c.set);
      const ok = c.on === "connect" ? connectOK(body, vector.base) : cardOK(body, vector.taf.id, vector.taf.kiff_agent, vector.line);
      expect(ok).toBe(c.ok);
    });
  }
});
