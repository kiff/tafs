import { describe, expect, it } from "vitest";
import { draftInfo, dropped, issued } from "../src/cloud/kiff.js";

// The owner, item 11 (20 Dec): a built set replaces Coach's waiting draft, and KIFF moves that draft's claim to it. tafs
// cloud reads a replaced draft as the one that replaced it, one hop, so the report, the hand-over's wait and the chat's
// read all see that draft's status in its place.
describe("a draft a built set replaced (kiff.ts draftInfo)", () => {
  const kiff = (drafts: Record<string, Record<string, unknown>>) => {
    const read: string[] = [];
    const fetch = (async (url: string) => {
      const id = decodeURIComponent(String(url).split("/").pop()!);
      read.push(id);
      const d = drafts[id];
      return d ? new Response(JSON.stringify({ id, ...d }), { status: 200 }) : new Response("{}", { status: 404 });
    }) as unknown as typeof globalThis.fetch;
    return { fetch, read };
  };
  const at = new Date("2026-12-20T12:00:00Z");

  it("reads a replaced draft as its replacement, one hop and no further", async () => {
    const k = kiff({
      drf_coach: { status: "replaced", agent_id: "refunds-x", version: "v3", replaced_by: "drf_built" },
      drf_built: { status: "confirmed", agent_id: "refunds-x", version: "v1", cards: [], replaces: { draft: "drf_coach", version: "v3" } },
    });
    const d = await draftInfo("t", "drf_coach", k.fetch, "https://kiff.test", at);
    expect(d).toMatchObject({ status: "confirmed", agent: "refunds-x", replacedBy: "drf_built", replaces: { draft: "drf_coach", version: "v3" } });
    expect(issued(d?.status)).toBe(true);
    expect(k.read).toEqual(["drf_coach", "drf_built"]);
  });

  it("serves what a draft replaces only when KIFF names both its draft and version", async () => {
    const k = kiff({
      a: { status: "confirmed", agent_id: "x", replaces: { draft: "drf_coach", version: "v3" } },
      b: { status: "confirmed", agent_id: "x", replaces: { draft: "drf_coach" } },
      c: { status: "confirmed", agent_id: "x" },
    });
    expect((await draftInfo("t", "a", k.fetch, "https://kiff.test", at))?.replaces).toEqual({ draft: "drf_coach", version: "v3" });
    expect((await draftInfo("t", "b", k.fetch, "https://kiff.test", at))?.replaces).toBeUndefined();
    expect((await draftInfo("t", "c", k.fetch, "https://kiff.test", at))?.replaces).toBeUndefined();
  });

  it("a replacement replaced in turn is read as KIFF serves it, never followed again", async () => {
    const k = kiff({
      drf_a: { status: "replaced", agent_id: "x", replaced_by: "drf_b" },
      drf_b: { status: "replaced", agent_id: "x", replaced_by: "drf_c" },
      drf_c: { status: "confirmed", agent_id: "x" },
    });
    const d = await draftInfo("t", "drf_a", k.fetch, "https://kiff.test", at);
    expect(d).toMatchObject({ status: "replaced", replacedBy: "drf_b" });
    expect(k.read).toEqual(["drf_a", "drf_b"]);
  });

  it("one whose replacement KIFF doesn't have reads replaced, which never confirms", async () => {
    const k = kiff({ drf_coach: { status: "replaced", agent_id: "refunds-x", replaced_by: "drf_gone" } });
    const d = await draftInfo("t", "drf_coach", k.fetch, "https://kiff.test", at);
    expect(d).toMatchObject({ status: "replaced", replacedBy: "drf_gone" });
    expect(dropped(d?.status)).toBe(true);
    expect(issued(d?.status)).toBe(false);
  });
});
