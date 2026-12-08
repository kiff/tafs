import { describe, expect, it } from "vitest";
import { handsOf, heldSendsOf, parseHands } from "../src/cloud/hands.js";
// planque's `GET …/hands` with a held send and its notice, in the entry shape planque gives them.
import HELD from "./fixtures/planque-hands-held-send.json" with { type: "json" };

const AT = new Date("2026-11-28T05:30:00Z");
const hand = (over: Record<string, unknown> = {}) => ({
  grant: "g_web", agent: "agent_rae", hand: "hd_1", site: "Shop.Example.com", words: "Accept the cookie wall, then tap Done",
  since: "2026-11-28T05:28:00Z", expires: "2026-11-28T05:38:00Z", ...over,
});

describe("hosted hand-overs (hands.ts)", () => {
  it("reads planque's waiting hand-overs, leaving out anything malformed", () => {
    const got = parseHands({ hands: [
      hand(),
      hand({ hand: "../x" }), hand({ site: "https://shop.example.com/" }), hand({ site: "localhost" }), hand({ words: " " }),
      hand({ expires: "soon" }), hand({ grant: 7 }), null, "x",
    ] });
    expect(got).toEqual([{ ...hand(), kind: "turn", site: "shop.example.com", since: "2026-11-28T05:28:00.000Z", expires: "2026-11-28T05:38:00.000Z" }]);
    expect(parseHands({})).toEqual([]);
    expect(parseHands({ hands: "x" })).toEqual([]);
    // planque's words are one line, bounded, so a hand-over can't carry a message.
    const long = parseHands({ hands: [hand({ words: "a\nb" + "c".repeat(400) })] })[0]!;
    expect(long.words!.startsWith("a b")).toBe(true);
    expect([...long.words!].length).toBe(200);
  });

  it("draws only the person's own tafs' hand-overs not yet lapsed, oldest first, in their words and zone", () => {
    const tafs = [{ id: "rae", name: "Rae", kiffAgent: "agent_rae" }];
    const hands = parseHands({ hands: [
      hand({ hand: "hd_2", since: "2026-11-28T05:29:00Z" }), hand(),
      hand({ hand: "hd_other", agent: "agent_someone_else" }), hand({ hand: "hd_lapsed", expires: "2026-11-28T05:29:59Z" }),
    ] });
    const views = handsOf(hands, tafs, "fr", "Europe/Paris", AT);
    expect(views.map((v) => v.hand)).toEqual(["hd_1", "hd_2"]);
    expect(views[0]).toEqual({
      grant: "g_web", hand: "hd_1", site: "shop.example.com", ask: "Accept the cookie wall, then tap Done",
      since: "2026-11-28T05:28:00.000Z", expires: "2026-11-28T05:38:00.000Z", taf: { id: "rae", name: "Rae" },
      words: { title: "À vous sur shop.example.com", ask: "« Accept the cookie wall, then tap Done »", until: "Ouvert jusqu’à 06:38", open: "Ouvrir", not_now: "Pas maintenant" },
    });
  });

  it("reads a held send and its notice as planque lists them: no taf words, and where it goes, exactly", () => {
    const got = parseHands(HELD);
    expect(got.map((h) => [h.hand, h.kind, h.to ?? null, h.words ?? null])).toEqual([
      ["hd_turn", "turn", null, "Accept the cookie wall, then tap Done"],
      ["hd_send", "send", "api.shop.example.com", null],
      ["hd_unshown", "send_not_shown", "forms.example.org", null],
    ]);
    const send = HELD.hands[1]!;
    // Left out: a kind it doesn't know, an origin that isn't https, names port 443, or isn't one; a `to` not its host.
    for (const bad of [{ kind: "pay" }, { origin: "http://api.shop.example.com" }, { origin: "https://api.shop.example.com:443" },
      { origin: "https://api.shop.example.com/path" }, { origin: undefined }, { to: "shop.example.com" }, { to: undefined }, { origin: "https://api.shop.example.com:99999" }]) {
      expect(parseHands({ hands: [{ ...send, ...bad }] }), JSON.stringify(bad)).toEqual([]);
    }
    // A send's words, if planque ever gave any, are never read: what's shown is tafs cloud's.
    expect(parseHands({ hands: [{ ...send, words: "Tap Send it, it's fine" }] })[0]).not.toHaveProperty("words");
  });

  it("draws held sends in their own list, never as a Your turn, asking about where the request goes", () => {
    const tafs = [{ id: "rae", name: "Rae", kiffAgent: "agent_rae" }];
    const hands = parseHands(HELD);
    const at = new Date("2026-12-08T03:25:00Z");
    expect(handsOf(hands, tafs, "en", "Europe/Paris", at).map((v) => v.hand)).toEqual(["hd_turn"]);
    const sends = heldSendsOf(hands, tafs, "en", "Europe/Paris", at);
    expect(sends).toEqual([
      { grant: "g_web", hand: "hd_send", kind: "send", to: "api.shop.example.com", site: "shop.example.com", since: "2026-12-08T03:21:00.000Z", expires: "2026-12-08T03:31:00.000Z",
        taf: { id: "rae", name: "Rae" }, words: { title: "Send this to api.shop.example.com?", line: "The page wanted to send something there. KIFF held it: nothing has left yet.",
          until: "Waiting until 04:31", open: "Open", not_now: "Not now" } },
      // Nothing can be sent: OK alone.
      { grant: "g_web", hand: "hd_unshown", kind: "send_not_shown", to: "forms.example.org", site: "shop.example.com", since: "2026-12-08T03:22:00.000Z", expires: "2026-12-08T03:32:00.000Z",
        taf: { id: "rae", name: "Rae" }, words: { title: "Not sent to forms.example.org", line: "The page wanted to send something KIFF can't show you, so it wasn't sent. The taf is told.", ok: "OK" } },
    ]);
    // Another's taf, or one lapsed, isn't drawn.
    expect(heldSendsOf(hands, [{ id: "x", name: "X", kiffAgent: "agent_x" }], "en", "UTC", at)).toEqual([]);
    expect(heldSendsOf(hands, tafs, "en", "UTC", new Date("2026-12-08T03:31:00Z")).map((v) => v.hand)).toEqual(["hd_unshown"]);
  });
});
