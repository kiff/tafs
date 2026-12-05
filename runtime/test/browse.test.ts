import { describe, expect, it } from "vitest";
import { browseOf, browsingOf, reasonWords, wayFields, wayOf, waysView } from "../src/cloud/browse.js";
import type { GrantView } from "../src/cloud/taf-setup.js";

const cloud: GrantView = { id: "g_cloud", status: "connected", provider: "browser", request: { agent: "files", browser: { sites: ["supplier-portal.example"] } } };
const chrome: GrantView = { id: "g_chrome", status: "connected", provider: "browser",
  request: { agent: "files", browser: { sites: ["books.example"], driver: "extension", chrome_name: "Ana's MacBook" } } };
const mail: GrantView = { id: "g_mail", status: "connected", provider: "composio", request: { agent: "files" } };

// Browser batch 2: the way is the grant's, as the owner approved it, named by what the owner gets.
describe("the two ways a taf browses", () => {
  it("reads the way from the grant alone: the hosted browser is cloud, the owner's paired Chrome is chrome, any other connection none", () => {
    expect(wayOf(cloud)).toBe("cloud");
    expect(wayOf(chrome)).toBe("chrome");
    expect(wayOf(mail)).toBeUndefined();
    expect(wayOf({ ...cloud, request: { agent: "files", browser: { driver: "something" } } })).toBe("cloud");
  });

  it("gives a browser connection its way, words, paired Chrome and sites, and nothing to any other", () => {
    expect(wayFields(cloud)).toEqual({ way: "cloud", way_words: { title: "Cloud browser", line: "Works while your computer is off." }, sites: [{ site: "supplier-portal.example" }] });
    expect(wayFields(chrome)).toMatchObject({ way: "chrome", chrome_name: "Ana's MacBook", way_words: { line: "Works in your Chrome, where you're signed in." } });
    expect(wayFields(mail)).toEqual({});
  });

  it("lists both ways for Connect apps even with no browser connection, with Chrome's pairing once there is one", () => {
    const none = waysView(undefined);
    expect(none.map((w) => w.way)).toEqual(["cloud", "chrome"]);
    expect(none[0]!.words.facts).toEqual(["A fresh browser for each run, only on the sites you allow.", "You sign in once, in a live view. Your password is never kept."]);
    expect(none[1]!.words.facts[0]).toBe("Uses the sign-ins already in your Chrome. Your passwords stay there.");
    expect(none[1]!.words.status).toBeUndefined();
    expect(waysView([cloud, chrome])[1]!.words.status).toBe("Paired with Ana's MacBook");
    // Chrome says whether it's paired, for the apps' link to Account › Chrome; the cloud way says nothing it didn't read.
    // Unread grants (undefined) say nothing; read with none paired, `paired: false`.
    expect(none.map((w) => w.paired)).toEqual([undefined, undefined]);
    expect(waysView([cloud])[1]!.paired).toBe(false);
    expect(waysView([cloud, chrome])[1]!.paired).toBe(true);
    expect(none[0]).not.toHaveProperty("available");
    // Offered or not, as planque's catalog listed the hosted browser: not offered says why, in the person's language.
    expect(waysView(undefined, "en", true)[0]).toMatchObject({ available: true });
    expect(waysView(undefined, "en", true)[0]!.words).not.toHaveProperty("reason");
    expect(waysView(undefined, "en", false)[0]).toMatchObject({ available: false, words: { reason: "Not offered on this account" } });
    expect(waysView(undefined, "fr", false)[0]!.words.reason).toBe("Non proposé sur ce compte");
    // "Nothing is kept at tafs" is never said: a step's screenshot is kept for the Record.
    expect(JSON.stringify(waysView([chrome]))).not.toMatch(/nothing is kept/i);
  });

  it("gives a browsing taf the other way's button as an ask for Coach, in tafs cloud's words", () => {
    expect(browsingOf({ name: "File invoices" }, [mail, cloud])).toEqual({ sites: ["supplier-portal.example"], way: "cloud",
      way_words: { title: "Cloud browser", line: "Works while your computer is off." },
      switch: { words: { button: "Use your Chrome instead" }, ask: "Change File invoices to use my Chrome for supplier-portal.example." } });
    expect(browsingOf({ name: "Month end" }, [chrome])?.switch).toEqual({ words: { button: "Use the cloud browser instead" },
      ask: "Change Month end to use the cloud browser for books.example." });
    expect(browsingOf({ name: "Mail" }, [mail])).toBeUndefined();
  });

  // A taf that pays at checkouts runs in the hosted browser on purpose: in the owner's Chrome it would buy with their own
  // card, outside its Card's purchase rule. It's never offered the switch to their Chrome; a taf in the cloud for another
  // reason still is, and a refusal still says so.
  it("never offers a taf that pays the switch to the owner's Chrome", () => {
    const pays = browsingOf({ name: "Pens", browse: { way: "cloud", reason: "pays" } }, [cloud])!;
    expect(pays.switch).toBeUndefined();
    expect(pays.refused).toBeUndefined();
    expect(pays.reason).toBe("pays");
    expect(browsingOf({ name: "File invoices", browse: { way: "cloud", reason: "schedule", time: "08:00" } }, [cloud])!.switch!.words.button).toBe("Use your Chrome instead");
    const refusedToo = browsingOf({ name: "Pens", browse: { way: "cloud", reason: "pays" } }, [{ ...cloud, browser_refused: [{ site: "supplier-portal.example" }] }])!;
    expect(refusedToo).toMatchObject({ refused: { sites: ["supplier-portal.example"] } });
    expect(refusedToo.switch).toBeUndefined();
  });

  // A site that refused the hosted browser (a captcha, a bot check, an access-denied or empty page) stopped that route.
  // Moving the taf to the owner's Chrome would get past the site's answer: there's no switch, and the page says the site
  // refused, in the person's language, in the switch's place. One rule, in tafs cloud; the apps draw what comes.
  it("offers no switch to the owner's Chrome on a route a site refused, and says so in its place", () => {
    const two: GrantView = { ...cloud, request: { agent: "files", browser: { sites: ["supplier-portal.example", "rail.example"] } } };
    const refusedOne = { ...two, browser_refused: [{ site: "Rail.example", at: "2026-11-30T14:00:00Z", why: "captcha" }, { site: "rail.example", why: "empty" }] };
    const b = browsingOf({ name: "File invoices" }, [refusedOne])!;
    expect(b.switch).toBeUndefined();
    expect(b.refused).toEqual({ words: "This site refused automated browsing.", sites: ["rail.example"] });
    expect(browsingOf({ name: "File invoices" }, [refusedOne], "fr")!.refused!.words).toBe("Ce site a refusé la navigation automatisée.");
    // Any report stops the switch, whatever its shape, and names a site: a host the grant lists by another name, or an
    // entry with no readable site (then the grant's own sites). Only no report at all leaves the switch.
    const refusedAs = (report: unknown) => browsingOf({ name: "File invoices" }, [{ ...two, browser_refused: report as GrantView["browser_refused"] }])!;
    expect(refusedAs([{ site: "www.rail.example" }])).toMatchObject({ refused: { sites: ["www.rail.example"] } });
    expect(refusedAs([{ site: 7 }, null])).toMatchObject({ refused: { sites: ["supplier-portal.example", "rail.example"] } });
    expect(refusedAs({ site: "rail.example" })).toMatchObject({ refused: { sites: ["rail.example"] } });
    expect(refusedAs([{ site: "checkout.rail.example" }, { site: "RAIL.example" }]).refused!.sites).toEqual(["rail.example", "checkout.rail.example"]);
    for (const report of [[{ site: "www.rail.example" }], [{ site: 7 }, null], { site: "rail.example" }]) expect(refusedAs(report).switch).toBeUndefined();
    for (const g of [two, { ...two, browser_refused: [] }]) {
      const back = browsingOf({ name: "File invoices" }, [g])!;
      expect(back.refused).toBeUndefined();
      expect(back.switch!.words.button).toBe("Use your Chrome instead");
    }
    // A route already in the owner's Chrome keeps its way back to the cloud browser: the rule is about getting past a refusal.
    expect(browsingOf({ name: "Month end" }, [{ ...chrome, browser_refused: [{ site: "books.example" }] }])!.switch!.words.button).toBe("Use the cloud browser instead");
  });
});

// Coach's pick is a code from a closed list, worded by tafs cloud, never Coach's own sentence on an owner's row.
describe("Coach's pick of the way", () => {
  it("takes a way with a reason that goes with it, and the time for a schedule", () => {
    expect(browseOf({ way: "cloud", reason: "schedule", time: "08:00" })).toEqual({ way: "cloud", reason: "schedule", time: "08:00" });
    expect(browseOf({ way: "cloud", reason: "door" })).toEqual({ way: "cloud", reason: "door" });
    expect(browseOf({ way: "cloud", reason: "pays" })).toEqual({ way: "cloud", reason: "pays" });
    expect(browseOf({ way: "chrome", reason: "signed_in", time: "08:00" })).toEqual({ way: "chrome", reason: "signed_in" });
    expect(browseOf(undefined)).toBeUndefined();
  });

  it("refuses a way it doesn't know, a reason of Coach's own, a reason for the other way, and a schedule with no time", () => {
    expect(() => browseOf({ way: "hosted", reason: "door" })).toThrow(/way is "cloud"/);
    expect(() => browseOf({ way: "cloud", reason: "Because it runs at night." })).toThrow(/never your own words/);
    expect(() => browseOf({ way: "chrome", reason: "schedule", time: "08:00" })).toThrow(/goes with cloud, not chrome/);
    expect(() => browseOf({ way: "chrome", reason: "pays" })).toThrow(/goes with cloud, not chrome/);
    expect(() => browseOf({ way: "cloud", reason: "schedule" })).toThrow(/HH:MM/);
    expect(() => browseOf({ way: "cloud", reason: "schedule", time: "8am" })).toThrow(/HH:MM/);
  });

  it("words each reason in tafs cloud's words", () => {
    expect(reasonWords({ way: "cloud", reason: "schedule", time: "08:00" }, "File invoices")).toBe("Coach chose the cloud browser because File invoices runs at 08:00, when you may be away.");
    expect(reasonWords({ way: "chrome", reason: "occasional" }, "Month end")).toBe("Coach chose your Chrome because Month end runs only when you ask.");
    expect(reasonWords({ way: "cloud", reason: "pays" }, "Test shop buyer")).toBe("Coach chose the cloud browser because Test shop buyer pays at checkouts for you, after you approve each purchase. In your Chrome, you'd pay yourself.");
  });

  it("shows the reason on the taf's setup only while it's for the way its grant has", () => {
    const picked = browsingOf({ name: "File invoices", browse: { way: "cloud", reason: "schedule", time: "08:00" } }, [cloud]);
    expect(picked).toMatchObject({ way: "cloud", reason: "schedule", chosen_by: "coach", why: "Coach chose the cloud browser because File invoices runs at 08:00, when you may be away." });
    // The owner moved it to their Chrome since: Coach's cloud reason says nothing about it.
    const moved = browsingOf({ name: "File invoices", browse: { way: "cloud", reason: "schedule", time: "08:00" } }, [chrome]);
    expect(moved?.way).toBe("chrome");
    expect(moved).not.toHaveProperty("why");
    expect(moved).not.toHaveProperty("reason");
  });
});
