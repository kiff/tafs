import XCTest
@testable import Tafs

/// Browser batch 2's reads (docs/api.md, "How a taf uses websites: the two ways, and sign-in health"): what tafs cloud sends
/// is drawn in its words, and anything it doesn't send whole is left out, never worded here. The same left-outs as the Mac
/// and Android.
final class BrowserWaysTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(type, from: Data(json.utf8))
    }

    /// The ways' state (tafs#2821): the cloud browser not offered on this account says tafs cloud's reason; no Chrome paired
    /// leads to pairing one. Unsaid, said true, or with no reason: as before.
    func testTheWaysSayWhenTheCloudBrowserIsntOfferedAndNoChromeIsPaired() throws {
        func way(_ json: String) throws -> BrowserWays.Way { try decode(BrowserWays.Way.self, json) }
        let off = try way(#"{"way":"cloud","available":false,"words":{"title":"Cloud browser","line":"Works while your computer is off.","reason":"Not offered on this account yet"}}"#)
        XCTAssertEqual(off.notOffered, "Not offered on this account yet")
        XCTAssertNil(try way(#"{"way":"cloud","available":true,"words":{"title":"Cloud browser","line":"L","reason":"Not offered on this account yet"}}"#).notOffered)
        XCTAssertNil(try way(#"{"way":"cloud","words":{"title":"Cloud browser","line":"L","reason":"Not offered on this account yet"}}"#).notOffered)
        XCTAssertNil(try way(#"{"way":"cloud","available":false,"words":{"title":"Cloud browser","line":"L","reason":"  "}}"#).notOffered)
        XCTAssertNil(try way(#"{"way":"cloud","available":"no","words":{"title":"Cloud browser","line":"L","reason":"R"}}"#).notOffered, "a flag of another shape is unsaid, and the way still reads")
        XCTAssertTrue(try way(#"{"way":"chrome","paired":false,"words":{"title":"Your Chrome","line":"L"}}"#).unpairedChrome)
        XCTAssertFalse(try way(#"{"way":"chrome","paired":true,"words":{"title":"Your Chrome","line":"L","status":"Paired with Office Mac"}}"#).unpairedChrome)
        XCTAssertFalse(try way(#"{"way":"chrome","words":{"title":"Your Chrome","line":"L"}}"#).unpairedChrome)
        XCTAssertFalse(try way(#"{"way":"cloud","paired":false,"words":{"title":"Cloud browser","line":"L"}}"#).unpairedChrome)
        // The Chrome row's own button (`design/ipad-connect-apps-mockup`): Pair a Chrome under the confirm mark, as on
        // Android, only where planque lists Chromes and none is paired; Manage once one is; both open Account › Chrome.
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/BrowserWaysViews.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("Button(Words.Chrome.pair, action: act).buttonStyle(PrimaryButtonStyle()).fixedSize()\n                    .confirming()"))
        // Manage needs no list read first (its screen reads it); Pair a Chrome does.
        XCTAssertTrue(view.contains("guard way.way == \"chrome\" else { return nil }\n        if way.paired == true { return .manage }\n        if way.unpairedChrome, model.chromes != nil { return .pair }"))
        // The iPad gets Pair a Chrome as the iPhone does: no device decides the row, and the Chromes are read on any device
        // planque lists the account to (`planqueReads`), not only the one that enrolled.
        for gate in ["ThisDevice", "isPhone", "userInterfaceIdiom"] { XCTAssertFalse(view.contains(gate), gate) }
        let model = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("func refreshChromes() async {\n        guard mode == .kiff, planqueReads, sessionHasKey, let tenant = kiffTenant else { chromes = nil; return }"))
        XCTAssertTrue(model.contains("if !wasReading, chromes == nil { await refreshChromes() }"))
        let screen = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/ConnectAppsView.swift"), encoding: .utf8)
        XCTAssertTrue(screen.contains("BrowserWaysSections(apps: apps, managing: $managingChrome)"))
        XCTAssertTrue(screen.contains(".navigationDestination(isPresented: $managingChrome) { ChromesView() }"))
        // One titled Browsers, first; the sites set in under the cloud browser, the first 6, then "and {count} more".
        XCTAssertTrue(view.contains("if way.way == \"cloud\" { sites }"))
        XCTAssertTrue(view.contains("static let sitesShown = 6"))
        XCTAssertTrue(view.contains("Words.Connect.V2.moreSites(count: apps.savedSignIns.count - Self.sitesShown)"))
        // "and {count} more" is a button that opens the rest in place (connections v2), never plain text.
        XCTAssertTrue(view.contains("Button { allSites = true } label: {"))
        // Manage is a quiet pill sized to its word, with room inside its outline (the mockup's 12), never touching it.
        XCTAssertTrue(view.contains("Button(Words.Connect.Apps.manage, action: act).buttonStyle(OutlineButtonStyle(inset: 12)).fixedSize()"))
        let eight = Array(1...8)
        XCTAssertEqual(BrowserWaysSections.shown(eight, all: false), [1, 2, 3, 4, 5, 6])
        XCTAssertEqual(BrowserWaysSections.shown(eight, all: true), eight, "every site, once opened")
        XCTAssertEqual(BrowserWaysSections.shown([1, 2], all: false), [1, 2])
    }

    /// Connect apps' ways and saved sign-ins: each read on its own, a way this app doesn't know left out, and health that
    /// doesn't read is none while the site stays listed.
    func testConnectAppsReadsTheWaysAndTheSavedSignInsOneByOne() throws {
        let page = try decode(TafsCloud.ConnectApps.self, #"""
        {"apps":[],
         "ways":[{"way":"cloud","words":{"title":"Cloud browser","line":"Works while your computer is off.","facts":["A fresh browser for each run.","You sign in once, in a live view."],"status":"2 sign-ins saved"}},
                 {"way":"chrome","words":{"title":"Your Chrome","line":"Works in your Chrome."}},
                 {"way":"tablet","words":{"title":"A tablet","line":"Not a way this app knows."}},
                 {"way":"cloud","words":{"line":"No title."}}],
         "saved_sign_ins":[{"grant":"grt_1","site":"supplier-portal.example","used_by":["Month end"],"used_by_words":"used by Month end","health":{"state":"needs_you_soon","words":{"line":"Needs you by Tue 2 Dec","why":"The site set your saved sign-in to end on 2 Dec."}},"sign_in":{"title":"Sign in again"}},
                           {"grant":"grt_1","site":"books.example","health":{"state":"mystery","words":{"line":"Not known yet"}}},
                           {"grant":"grt_2","site":"shop.example","health":{"state":"stopped"}},
                           {"site":"no-grant.example"}]}
        """#)
        XCTAssertEqual(page.ways.map(\.way), ["cloud", "chrome"])
        XCTAssertEqual(page.ways[0].words.facts.count, 2)
        XCTAssertEqual(page.ways[0].words.status, "2 sign-ins saved")
        XCTAssertNil(page.ways[1].words.status)

        XCTAssertEqual(page.savedSignIns.map(\.site), ["supplier-portal.example", "books.example", "shop.example"])
        let soon = page.savedSignIns[0]
        XCTAssertEqual(soon.usedByWords, "used by Month end")
        XCTAssertEqual(soon.signIn, "Sign in again")
        XCTAssertEqual(soon.health?.tone, .soon)
        XCTAssertEqual(soon.health?.asksToSignIn, true)
        XCTAssertEqual(soon.initials, "SP")
        // A state this app doesn't know reads as unknown, which warns of nothing.
        XCTAssertEqual(page.savedSignIns[1].health?.state, "unknown")
        XCTAssertEqual(page.savedSignIns[1].health?.tone, .plain)
        XCTAssertEqual(page.savedSignIns[1].initials, "BO")
        // Health with no words is none: the site stays, with nothing said about its sign-in.
        XCTAssertNil(page.savedSignIns[2].health)
        XCTAssertNil(page.savedSignIns[2].signIn)
    }

    /// A tafs cloud from before browser batch 2 sends none of it: Connect apps reads as before.
    func testConnectAppsWithoutTheWaysReadsAsBefore() throws {
        let page = try decode(TafsCloud.ConnectApps.self, #"{"apps":[]}"#)
        XCTAssertTrue(page.ways.isEmpty)
        XCTAssertTrue(page.savedSignIns.isEmpty)
    }

    /// Needs you's sign-in items: Later for soon, Skip this run for stopped; an item without every word it needs, without its
    /// taf, or of a kind this app doesn't draw is left out, never the list. Why?'s label comes only with a why.
    func testHomeReadsEachSignInItemOnItsOwn() throws {
        let home = try decode(SignInNeeds.self, #"""
        [{"kind":"sign_in_soon","grant":"grt_1","site":"portal.example","needs_you_by":"2026-12-02T09:00:00Z","taf":{"id":"taf_1","name":"Month end"},
          "words":{"eyebrow":"Sign-in · needs you soon","title":"Your sign-in at portal.example","line":"Needs you by Tue 2 Dec","sign_in":"Sign in again","later":"Later","why":"The site set your saved sign-in to end on 2 Dec.","why_title":"Why?"}},
         {"kind":"sign_in_stopped","grant":"grt_2","site":"shop.example","taf":{"id":"taf_2","name":"Payroll"},
          "words":{"title":"Your sign-in at shop.example","line":"Payroll's 06:00 run waits for you.","sign_in":"Sign in again","skip":"Skip this run","why_title":"Why?"}},
         {"kind":"sign_in_stopped","grant":"grt_3","site":"a.example","taf":{"id":"taf_3","name":"No skip"},
          "words":{"title":"t","line":"l","sign_in":"Sign in again","later":"Later"}},
         {"kind":"sign_in_soon","grant":"grt_4","site":"b.example","taf":{"id":"","name":"No taf"},
          "words":{"title":"t","line":"l","sign_in":"Sign in again","later":"Later"}},
         {"kind":"urgent","grant":"grt_5","site":"c.example","taf":{"id":"taf_5","name":"n"},"words":{"title":"t","line":"l","sign_in":"s","later":"l"}}]
        """#)
        XCTAssertEqual(home.items.map(\.grant), ["grt_1", "grt_2"])
        let soon = home.items[0]
        XCTAssertFalse(soon.stopped)
        XCTAssertEqual(soon.words.eyebrow, "Sign-in · needs you soon")
        XCTAssertEqual(soon.words.other, "Later")
        XCTAssertEqual(soon.words.whyTitle, "Why?")
        let stopped = home.items[1]
        XCTAssertTrue(stopped.stopped)
        XCTAssertEqual(stopped.words.other, "Skip this run")
        // An older tafs cloud sends no eyebrow; a why_title with no why is dropped.
        XCTAssertNil(stopped.words.eyebrow)
        XCTAssertNil(stopped.words.why)
        XCTAssertNil(stopped.words.whyTitle)
        // Two tafs held on one site are two items, each with its own id.
        XCTAssertNotEqual(soon.id, stopped.id)
    }

    /// A list that isn't a list is none, never Home with it.
    func testSignInItemsThatDontReadAreNone() throws {
        XCTAssertTrue(try decode(SignInNeeds.self, #"{"not":"a list"}"#).items.isEmpty)
    }

    /// The taf's setup: its browsing (way, Coach's reason, the other way's button), each connection's way and sites, the
    /// offer to disconnect one no version uses, and Sign in again. Each is all or nothing.
    func testTheSetupReadsBrowsingAndEachConnectionsSites() throws {
        let setup = try decode(TafsCloud.SetupView.self, #"""
        {"connections":[
          {"id":"grt_1","name":"Browser","status":"connected","status_words":"Connected","reconnect":false,"action_count":1,"action_words":"1 action",
           "actions":[],"steps":[],"workflow_steps":[],"running":false,
           "stats":{"calls":0,"done":0,"held":0,"words":"No calls yet","complete":true,"activity_query":""},
           "way":"cloud","way_words":{"title":"Cloud browser","line":"Works while your computer is off."},
           "sites":[{"site":"portal.example","health":{"state":"stopped","words":{"line":"Stopped working at 07:55","why":"The site asked to sign in again."}}},{"health":{"state":"signed_in","words":{"line":"x"}}}],
           "unused":{"words":"No version of Month end uses this connection.","remove":"Disconnect","confirm":{"title":"Disconnect it?","body":"Its sign-in ends here."}},
           "site_sign_in":{"title":"Sign in again","words":"Sign in to the site yourself."}},
          {"id":"grt_2","name":"Old","status":"connected","status_words":"Connected","reconnect":false,"action_count":0,"action_words":"",
           "actions":[],"steps":[],"workflow_steps":[],"running":false,
           "stats":{"calls":0,"done":0,"held":0,"words":"","complete":true,"activity_query":""},
           "way":"tablet","way_words":{"title":"t","line":"l"},
           "unused":{"words":"No version uses it.","remove":"Disconnect"}}],
         "workflow":{"title":"Workflow","summary":"","steps":[],"running_step":null},
         "memory":{"count":0,"title":"Memory","latest":null},
         "versions":{"title":"Versions","summary":"","live":1,"earlier":0},
         "connections_error":null,
         "browsing":{"sites":["portal.example"],"way":"cloud","way_words":{"title":"Cloud browser","line":"Works while your computer is off."},
           "reason":"schedule","why":"Coach chose the cloud browser because Month end runs at 07:00, when you may be away.",
           "chosen_by":"coach","switch":{"words":{"button":"Use your Chrome instead"},"ask":"Change Month end to use my Chrome for portal.example."}}}
        """#)
        let browser = setup.connections[0]
        XCTAssertEqual(browser.wayWords?.title, "Cloud browser")
        XCTAssertEqual(browser.siteHealth.map(\.site), ["portal.example"])
        XCTAssertEqual(browser.siteHealth[0].health?.tone, .stopped)
        XCTAssertEqual(browser.unusedOffer?.remove, "Disconnect")
        XCTAssertEqual(browser.unusedOffer?.confirmTitle, "Disconnect it?")
        XCTAssertEqual(browser.unusedOffer?.confirmBody, "Its sign-in ends here.")
        XCTAssertEqual(browser.siteSignIn?.title, "Sign in again")
        // A way this app doesn't know shows no way, and an unused offer without its confirmation is none: the row reads as before.
        let old = setup.connections[1]
        XCTAssertNil(old.wayWords)
        XCTAssertNil(old.unusedOffer)
        XCTAssertNil(old.siteSignIn)

        let browsing = try XCTUnwrap(setup.browsing?.value)
        XCTAssertEqual(browsing.way, "cloud")
        XCTAssertEqual(browsing.why, "Coach chose the cloud browser because Month end runs at 07:00, when you may be away.")
        XCTAssertEqual(browsing.switchTo?.button, "Use your Chrome instead")
        XCTAssertEqual(browsing.switchTo?.ask, "Change Month end to use my Chrome for portal.example.")
    }

    /// A route a site refused (tafs cloud's `browsing.refused`) draws tafs cloud's line and its sites in the switch's place,
    /// with no switch, even one sent beside it: moving the taf to the owner's Chrome would get past the site's answer. A
    /// refusal in any shape means no switch, even one with no words to draw; only a null refusal is none.
    func testARouteASiteRefusedOffersNoSwitch() throws {
        func browsing(_ extra: String) throws -> BrowserWays.Browsing {
            try decode(BrowserWays.Browsing.self, #"{"sites":["portal.example"],"way":"cloud","way_words":{"title":"Cloud browser","line":"l"}"# + extra + "}")
        }
        let sw = #","switch":{"words":{"button":"Use your Chrome instead"},"ask":"Change Month end to use my Chrome for portal.example."}"#
        let refused = #","refused":{"words":"This site refused automated browsing.","sites":["portal.example"]}"#
        let plain = try browsing(sw)
        XCTAssertEqual(plain.switchTo?.button, "Use your Chrome instead")
        XCTAssertNil(plain.refused)
        let stopped = try browsing(refused)
        XCTAssertEqual(stopped.refused?.words, "This site refused automated browsing.")
        XCTAssertEqual(stopped.refused?.sites, ["portal.example"])
        XCTAssertNil(stopped.switchTo)
        let both = try browsing(sw + refused)
        XCTAssertNil(both.switchTo, "a refused route never offers the switch, even one sent with it")
        XCTAssertEqual(both.refused?.words, "This site refused automated browsing.")
        for shape in [#"{"sites":["portal.example"]}"#, #"{"words":""}"#, #"true"#, #"[]"#, #""yes""#] {
            let odd = try browsing(sw + #","refused":"# + shape)
            XCTAssertNil(odd.refused, "nothing to draw: \(shape)")
            XCTAssertNil(odd.switchTo, "a refusal in any shape means no switch: \(shape)")
        }
        let none = try browsing(sw + #","refused":null"#)
        XCTAssertNil(none.refused)
        XCTAssertEqual(none.switchTo?.button, "Use your Chrome instead", "a null refusal is none")
    }

    /// planque's live sign-in view opens only on planque's own https origin: the same scheme, host and port, never a suffix.
    func testTheSignInViewOpensOnlyOnPlanquesOrigin() throws {
        let planque = URL(string: "https://planque.kiff.dev")!
        let view = try decode(SiteSignInView.self, #"{"view":"https://planque.kiff.dev/browser/view/tok_1","expires":"2026-11-28T21:00:00Z","words":"Sign in to portal.example yourself."}"#)
        XCTAssertTrue(view.opens(on: planque))
        XCTAssertEqual(view.words, "Sign in to portal.example yourself.")
        for elsewhere in ["http://planque.kiff.dev/browser/view/t", "https://planque.kiff.dev.evil.example/v", "https://evil.example/planque.kiff.dev",
                          "https://planque.kiff.dev:8443/v", "https://other.kiff.dev/v"] {
            let other = try decode(SiteSignInView.self, #"{"view":"\#(elsewhere)"}"#)
            XCTAssertFalse(other.opens(on: planque), elsewhere)
        }
        XCTAssertTrue(SiteSignInView.sameHTTPSOrigin(URL(string: "https://planque.kiff.dev:443/x")!, planque))
    }

    /// The characters that set a text's direction are taken out of tafs cloud's words, and blank words are none.
    func testDirectionMarksAreTakenOutAndBlankIsNone() {
        XCTAssertEqual(BrowserWays.shown("used by \u{202E}dne htnoM"), "used by dne htnoM")
        XCTAssertNil(BrowserWays.shown(" \u{2066}\u{2069} "))
    }
}

/// The check at the tap on a connection tafs cloud offered as unused: it disconnects nothing itself. Still unused answers
/// `.unused`; a 409 `in_use` answers `.inUse` with tafs cloud's words, so the app disconnects nothing and says why.
@MainActor
final class DisconnectCheckTests: XCTestCase {
    private func cloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    func testStillUnusedAnswersUnused() async throws {
        let cloud = cloud()
        StubProtocol.responses["POST /v1/tafs/taf_1/connections/grt_old/disconnect-check"] = (200, #"{"unused":true,"grant":"grt_old"}"#)
        let check = try await cloud.disconnectCheck(taf: "taf_1", grant: "grt_old", proof: "t=1,v1=sig,d=dev_1")
        XCTAssertEqual(check, .unused)
    }

    func testInUseAnswersInUseWithTafsCloudsWords() async throws {
        let cloud = cloud()
        StubProtocol.responses["POST /v1/tafs/taf_1/connections/grt_old/disconnect-check"] =
            (409, #"{"code":"in_use","words":"Version 2 of Month end uses this connection now.","error":"in use"}"#)
        let check = try await cloud.disconnectCheck(taf: "taf_1", grant: "grt_old", proof: nil)
        XCTAssertEqual(check, .inUse("Version 2 of Month end uses this connection now."))
    }

    func testAnyOtherRefusalThrowsAndDisconnectsNothing() async {
        let cloud = cloud()
        StubProtocol.responses["POST /v1/tafs/taf_1/connections/grt_old/disconnect-check"] = (403, #"{"error":"forbidden"}"#)
        do {
            _ = try await cloud.disconnectCheck(taf: "taf_1", grant: "grt_old", proof: nil)
            XCTFail("a 403 isn't an answer the app may disconnect on")
        } catch {}
    }
}
