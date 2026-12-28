import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { Agents } from "../src/cloud/agents.js";
import type { fakeAgents } from "./fakes.js";

type Start = Parameters<Agents["startRun"]>;

/** Each start that reaches the fake kiff/agents from here on, as the arguments it was called with. */
export function startsOf(agents: ReturnType<typeof fakeAgents>): Start[] {
  const starts: Start[] = [];
  const start = agents.api.startRun.bind(agents.api);
  agents.api.startRun = async (...args: Start) => { starts.push(args); return start(...args); };
  return starts;
}

/**
 * Holds a start to what kiff/agents is sent for it, in fixtures/agents-coach-own-turns.json: the request as tafs cloud's
 * own client writes it, its ids made plain. kiff/agents' tests put the same file to its server with a run grant required,
 * so a turn that one side sends and the other refuses is red on one of them.
 */
export async function sentAs(name: "go_on" | "watch", start: Start): Promise<void> {
  const sent: Array<{ url: URL; body: Record<string, unknown> }> = [];
  const agents = new Agents({
    url: "https://agents.test", region: "eu-west-1", credentials: async () => ({ accessKeyId: "test", secretAccessKey: "test" }),
    fetch: (async (url: URL | string, init?: RequestInit) => { sent.push({ url: new URL(String(url)), body: JSON.parse(String(init?.body)) }); return new Response("{}"); }) as typeof fetch,
  });
  const [, , , at] = start;
  await agents.startRun("t_acme", "coach", "How it went.", { ...at, session: "s-coach", ...(at?.dedupKey ? { dedupKey: at.dedupKey.replace(/:.+$/, ":1") } : {}) }, start[4],
    start[5] && { ...start[5], url: "https://tafs.test/v1/runs/ended", ref: "a-ref-of-the-watchs" });
  // kiff/agents takes a ref of 16 to 128 bytes.
  if (start[5]) expect(start[5].ref).toMatch(/^.{16,128}$/);
  const { url, body } = sent[0]!;
  const held = JSON.parse(readFileSync(new URL("./fixtures/agents-coach-own-turns.json", import.meta.url), "utf8")) as Record<string, unknown>;
  expect({ query: url.search, body }).toEqual(held[name]);
}
