import XCTest
@testable import Tafs

/// A connection's sheet in Connect apps (gap 13), and a sign-in that never came back: the same
/// cases as Android's ConnectionSheetTest.
@MainActor
final class ConnectionSheetTests: XCTestCase {
    private func grant(_ id: String, agent: String, status: String = "connected", kind: String? = nil,
                       tools: String = #"[{"tool":"list_inboxes","name":"list_inboxes_k3f9"}]"#) throws -> PlanqueClient.Grant {
        let k = kind.map { #","kind":"\#($0)""# } ?? ""
        let json = #"{"id":"\#(id)","status":"\#(status)","text":"","digest":"d","vendor":"Google Calendar","request":{"server":"https://mcp.example.com","agent":"\#(agent)","tools":\#(tools)\#(k)},"events":[]}"#
        return try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
    }

    private func call(_ id: String, actor: String, action: String, at: String, status: String, message: String = "") -> String {
        #"{"proposal_id":"\#(id)","action_name":"\#(action)","title":"List inboxes","actor_id":"\#(actor)","outcome":"allowed","held":false,"created_at":"\#(at)","tool_outcome":{"status":"\#(status)","message":"\#(message)"}}"#
    }

    private func g(_ id: String, _ request: String, entry: String? = nil, status: String = "connected") throws -> PlanqueClient.Grant {
        let e = entry.map { #","entry":"\#($0)""# } ?? ""
        let json = #"{"id":"\#(id)","status":"\#(status)","text":"","digest":"d","vendor":"Stripe"\#(e),"request":\#(request),"events":[]}"#
        return try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
    }

    private func app(_ entry: String) throws -> TafsCloud.ConnectApps.App {
        try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"\#(entry)","vendor":"Stripe","title":"Stripe","how":"oauth","state":"connected"}"#.utf8))
    }

    /// Connect apps lists every connection to an app (Android 36's phone round), as Android's
    /// ConnectionSheetTest: by the app planque names for it, its `entry`, which planque gives every
    /// grant now, a vendor's own sign-in included. Values as planque lists them.
    func testEveryConnectionToAnAppIsListedUnderItWhateverStartedIt() throws {
        let stripe = "connector:composio:stripe"
        let grants = [
            try g("g1", #"{"server":"https://mcp.stripe.com","agent":"refunds-1","tools":[]}"#, entry: stripe),
            try g("g2", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"refunds-0","connector":{"provider":"composio","toolkit":"stripe"},"tools":[]}"#, entry: stripe),
            try g("g3", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"x-2","connector":{"provider":"composio","toolkit":"gmail"},"tools":[]}"#, entry: "connector:composio:gmail"),
            try g("g4", #"{"server":"https://mcp.stripe.com","agent":"refunds-9","tools":[]}"#, entry: stripe, status: "disconnected"),
            try g("g5", #"{"server":"https://mcp.stripe.com","agent":"refunds-2","tools":[]}"#, entry: stripe, status: "approved"),
            // planque left it unnamed (its app unclear): the phone never guesses one from its server.
            try g("g6", #"{"server":"https://mcp.stripe.com","agent":"x-3","tools":[]}"#),
        ]
        XCTAssertEqual(AppModel.connections(of: try app(stripe), in: grants).map(\.id), ["g1", "g2", "g5"])
    }

    /// One row per app (tafs#2821): a connection made through either route, our own registered app or the managed sign-in,
    /// is listed under the app's one row, by the route's entry or the grant tafs cloud names on it, so it can be disconnected.
    func testAConnectionThroughEitherRouteIsListedUnderTheAppsOneRow() throws {
        let row = try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"""
        {"entry":"notion@1","app":"notion","vendor":"Notion","title":"Notion","name":"Notion","how":"oauth","state":"connected","grant":"g_own",
         "routes":[{"entry":"notion@1","kind":"own","state":"connected","grant":"g_own"},
                   {"entry":"connector:composio:notion","kind":"managed","state":"connected","grant":"g_managed"},
                   {"kind":"managed"}]}
        """#.utf8))
        XCTAssertEqual(row.app, "notion")
        XCTAssertEqual(row.routes.map(\.entry), ["notion@1", "connector:composio:notion"], "a route that doesn't read is left out, not the row")
        XCTAssertEqual(row.grants, ["g_own", "g_managed"])
        let grants = [
            try g("g_own", #"{"server":"https://mcp.notion.com","agent":"notes-1","tools":[]}"#, entry: "notion@1"),
            try g("g_managed", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"notes-2","tools":[]}"#, entry: "connector:composio:notion"),
            try g("g_other", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"notes-3","tools":[]}"#, entry: "connector:composio:notion"),
            try g("g_gmail", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"x","tools":[]}"#, entry: "connector:composio:gmail"),
        ]
        XCTAssertEqual(AppModel.connections(of: row, in: grants).map(\.id), ["g_own", "g_managed", "g_other"])
        // A tafs cloud before it: the row is its entry's alone, as before.
        let before = try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"notion@1","vendor":"Notion","title":"Notion","how":"oauth","state":"connected","grant":"g_own"}"#.utf8))
        XCTAssertNil(before.app)
        XCTAssertEqual(before.rowKey, "notion@1")
        XCTAssertEqual(AppModel.connections(of: before, in: grants).map(\.id), ["g_own"])
    }

    /// A sign-in whose card was declined leaves a `listed` grant: signed in, not approved, no taf access.
    /// tafs cloud doesn't count it as connected, and that meaning stays. Its app's row still opens its
    /// connections, where the grant says Disconnect, as on Android (tafs#1219). An app this device holds no
    /// connection to doesn't open.
    func testADeclinedSignInsAppOpensToItsDisconnect() throws {
        let sheets = "connector:composio:googlesheets"
        let declined = try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"\#(sheets)","vendor":"Google Sheets","title":"Google Sheets","how":"oauth","state":"available"}"#.utf8))
        let listed = try g("g1", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"row-counter","tools":[]}"#, entry: sheets, status: "listed")
        XCTAssertFalse(declined.connected, "a listed grant gives no access: the app isn't connected")
        XCTAssertFalse(listed.connected)
        XCTAssertEqual(AppModel.connections(of: declined, in: [listed]).map(\.id), ["g1"])
        XCTAssertTrue(AppModel.opensConnections(declined, in: [listed]), "its row opens, so Disconnect is in reach")
        XCTAssertEqual(ConnectionFixWords.endWord(listed), Words.Connect.disconnectButton)
        XCTAssertFalse(AppModel.opensConnections(declined, in: []), "no connection held: a compact Connect only")
        let ended = try g("g1", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"row-counter","tools":[]}"#, entry: sheets, status: "disconnected")
        XCTAssertFalse(AppModel.opensConnections(declined, in: [ended]), "a disconnected grant is gone")
        XCTAssertTrue(AppModel.opensConnections(try app(sheets), in: []), "a connected app always opens")
    }

    /// An app's connections grouped by taf (the owner's Connect apps ask): a taf with one
    /// needing attention first, the rest by name, each taf's connections together in planque's
    /// order; those with no taf the app can name apart, to show last as "Other connections".
    func testAnAppsConnectionsAreGroupedByTafOthersLast() throws {
        let req = { (agent: String) in #"{"server":"https://mcp.stripe.com","agent":"\#(agent)","tools":[]}"# }
        let grants = [
            try g("g1", req("save-1")),
            try g("g2", req("gone-1")),
            try g("g3", req("refunds-1")),
            try g("g4", req("charge-1")),
            try g("g5", req("save-1")),
            try g("g6", req("gone-2"), status: "approved"),
            try g("g7", req("refunds-1"), status: "needs_reconnect"),
        ]
        let names = ["save-1": "Save Cancels", "refunds-1": "Refunds", "charge-1": "chargebacks"]
        let split = AppModel.connectionGroups(grants, taf: { names[$0.request.agent] }, attention: { $0.waitingSignIn || $0.needsReconnect })
        XCTAssertEqual(split.tafs.map(\.taf), ["Refunds", "chargebacks", "Save Cancels"], "the one needing attention first, then by name, in any case")
        XCTAssertEqual(split.tafs.map { $0.grants.map(\.id) }, [["g3", "g7"], ["g4"], ["g1", "g5"]], "a taf's two connections together")
        XCTAssertEqual(split.others.map(\.id), ["g2", "g6"], "those with no taf it can name, a waiting one too, apart")

        let none = AppModel.connectionGroups(grants, taf: { names[$0.request.agent] }, attention: { _ in false })
        XCTAssertEqual(none.tafs.map(\.taf), ["chargebacks", "Refunds", "Save Cancels"], "by name alone when none needs attention")
        XCTAssertTrue(AppModel.connectionGroups([], taf: { _ in nil }, attention: { _ in false }).tafs.isEmpty)

        // Two grants planque sent with no agent are never pooled under "": each is its own group.
        let agentless = [try g("g8", #"{"server":"https://mcp.stripe.com","tools":null}"#), try g("g9", #"{"server":"https://mcp.stripe.com"}"#)]
        let apart = AppModel.connectionGroups(agentless, taf: { ["g8": "Refunds", "g9": "Payouts"][$0.id] }, attention: { _ in false })
        XCTAssertEqual(apart.tafs.map { $0.grants.map(\.id) }, [["g9"], ["g8"]], "two groups, by name")
    }

    /// Where tafs cloud places a connection (`connections`), its taf's name heads the section. One it doesn't place (a request
    /// nobody answered yet, or a kept sign-in: not live to it) stays under the taf this device names, so a taf is never split,
    /// and needs-you still comes first.
    func testTafsCloudsPlacedTafsNameTheSectionsAndAWaitingSignInStaysUnderItsTaf() throws {
        let json = #"{"entry":"stripe@1","connections":[{"grant":"g1","taf":{"id":"t-save","name":"Save Cancels"},"route":{"entry":"stripe@1"}},{"grant":"g4","taf":{"id":"t-pay","name":"Payouts"},"route":{"entry":"stripe@1"}}]}"#
        let app = try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(json.utf8))
        let placed = AppModel.placedTafs(app)
        XCTAssertEqual(placed, ["g1": "Save Cancels", "g4": "Payouts"])
        let req = { (agent: String) in #"{"server":"https://mcp.stripe.com","agent":"\#(agent)","tools":[]}"# }
        let grants = [try g("g1", req("save-1")), try g("g5", req("save-1"), status: "pending"), try g("g4", req("pay-1")), try g("g9", req("gone-1"))]
        let phone = ["save-1": "Save Cancels (old)"]
        let split = AppModel.connectionGroups(grants, taf: { placed[$0.id] ?? phone[$0.request.agent] }, attention: { $0.pendingRequest })
        XCTAssertEqual(split.tafs.map { $0.grants.map(\.id) }, [["g1", "g5"], ["g4"]], "the unanswered request stays with its taf, which comes first")
        XCTAssertEqual(split.tafs.map(\.taf), ["Save Cancels", "Payouts"], "tafs cloud's name for the taf, where it placed one")
        XCTAssertEqual(split.others.map(\.id), ["g9"], "only what neither names is apart")
        XCTAssertTrue(AppModel.placedTafs(try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"stripe@1"}"#.utf8))).isEmpty)
    }

    /// A connection tafs cloud doesn't place goes under its taf's name from tafs cloud, whichever comes first, and even when this
    /// device can't name that taf.
    func testAnUnplacedConnectionTakesItsTafsNameFromTafsCloudWhateverTheOrder() throws {
        let json = #"{"entry":"stripe@1","connections":[{"grant":"g1","taf":{"id":"t-save","name":"Save Cancels"},"route":{"entry":"stripe@1"}},{"grant":"g4","taf":{"id":"t-pay","name":"Payouts"},"route":{"entry":"stripe@1"}}]}"#
        let app = try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(json.utf8))
        let req = { (agent: String) in #"{"server":"https://mcp.stripe.com","agent":"\#(agent)","tools":[]}"# }
        let phone = ["save-1": "Save Cancels (old)"]
        func groups(_ grants: [PlanqueClient.Grant]) -> (tafs: [AppModel.ConnectionGroup], removed: [PlanqueClient.Grant], others: [PlanqueClient.Grant]) {
            AppModel.connectionGroups(grants, taf: AppModel.tafNames(app, grants, device: { phone[$0.request.agent] }), attention: { $0.pendingRequest })
        }
        let first = groups([try g("g5", req("save-1"), status: "pending"), try g("g1", req("save-1")), try g("g4", req("pay-1"))])
        XCTAssertEqual(first.tafs.map(\.taf), ["Save Cancels", "Payouts"], "the unplaced one listed first doesn't name the section")
        XCTAssertEqual(first.tafs.map { $0.grants.map(\.id) }, [["g5", "g1"], ["g4"]])
        let unnamed = groups([try g("g4", req("pay-1")), try g("g6", req("pay-1"), status: "pending")])
        XCTAssertEqual(unnamed.tafs.map { $0.grants.map(\.id) }, [["g4", "g6"]], "this device can't name pay-1, but tafs cloud placed its other")
        XCTAssertTrue(unnamed.others.isEmpty)
    }

    /// The sheet's note on removing access speaks of "that taf": it shows only when a connection
    /// here is a taf's, never on an account with no taf, and only to whoever manages Cards.
    func testTheRemoveAccessNoteNeedsATaf() throws {
        let req = { (agent: String) in #"{"server":"https://mcp.stripe.com","agent":"\#(agent)","tools":[]}"# }
        let grants = [try g("g1", req("refunds-1")), try g("g2", req("gone-1"))]
        let named = AppModel.connectionGroups(grants, taf: { $0.request.agent == "refunds-1" ? "Refunds" : nil }, attention: { _ in false })
        let noTaf = AppModel.connectionGroups(grants, taf: { _ in nil }, attention: { _ in false })
        XCTAssertTrue(DisconnectWords.showsFooter(manages: true, tafs: named.tafs))
        XCTAssertFalse(DisconnectWords.showsFooter(manages: true, tafs: noTaf.tafs), "no taf: the note applies to nothing")
        XCTAssertFalse(DisconnectWords.showsFooter(manages: false, tafs: named.tafs), "nothing to remove for someone who can't")
    }

    /// The last group's name, the same on Android: never "removed", which the app can't tell
    /// from a taf it doesn't see.
    func testTheLastGroupClaimsNothing() {
        XCTAssertEqual(ConnectionGroupWords.others, "Other connections")
        XCTAssertFalse(ConnectionGroupWords.others.lowercased().contains("removed"))
    }

    /// A managed provider's connected grant isn't signed in again in place: planque refuses it.
    func testAProvidersConnectionSaysToDisconnectAndConnectAgain() throws {
        let managed = try g("g9", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"refunds-1","connector":{"provider":"composio","toolkit":"stripe"},"tools":[]}"#)
        XCTAssertTrue(managed.signsInThroughProvider)
        XCTAssertFalse(try g("g9", #"{"server":"https://backend.composio.dev/api/v3.1","agent":"refunds-1","connector":{"provider":"composio","toolkit":"stripe"},"tools":[]}"#, status: "needs_reconnect").signsInThroughProvider)
        XCTAssertFalse(try g("g1", #"{"server":"https://mcp.stripe.com","agent":"refunds-1","tools":[]}"#).signsInThroughProvider)
        XCTAssertEqual(ConnectionFixWords.throughProvider("Stripe"),
                       "Stripe signs in through its connection provider. To sign in again, remove access and connect it again.")
    }

    func testAKeyConnectionIsFixedWithANewKeyAndASignInOneBySigningInAgain() throws {
        XCTAssertTrue(try grant("g1", agent: "chase-1", kind: "api_key").takesKey)
        XCTAssertFalse(try grant("g2", agent: "chase-1").takesKey)
    }

    func testItsLastFailedCallIsTheNewestThroughItsToolsItsTafsOwnFirst() throws {
        let json = "[" + [
            call("p1", actor: "chase-1", action: "list_inboxes_k3f9", at: "2026-11-06T10:00:00Z", status: "refused_by_tool", message: "Agent Mail refused it (it answered 403): Forbidden."),
            call("p2", actor: "chase-1", action: "list_inboxes_k3f9", at: "2026-11-06T11:00:00Z", status: "done"),
            call("p3", actor: "other-9", action: "list_inboxes_k3f9", at: "2026-11-06T12:00:00Z", status: "refused_by_tool", message: "Agent Mail refused it (it answered 401): Unauthorized."),
            call("p4", actor: "chase-1", action: "send_email_x1", at: "2026-11-06T13:00:00Z", status: "refused_by_tool", message: "Not this connection's tool."),
        ].joined(separator: ",") + "]"
        let calls = try KIFFClient.decoder.decode([KIFFClient.ActivityCall].self, from: Data(json.utf8))
        let chase = UUID(), other = UUID()
        let record = KIFFMapping.record(calls, ids: ["chase-1": chase, "other-9": other])
        XCTAssertTrue(record.contains { $0.action == "list_inboxes_k3f9" }, "a record keeps its tool as KIFF names it")
        let own = try XCTUnwrap(record.filter { $0.tafID == chase && $0.kind == .notDone && $0.action == "list_inboxes_k3f9" }.first)
        let line = try XCTUnwrap(AppModel.lastFailure(try grant("g1", agent: "chase-1"), record: record, ownTaf: chase))
        XCTAssertTrue(line.hasPrefix("Last failed: List inboxes · "), line)
        XCTAssertTrue(line.contains(own.detail), "its own taf's, though another taf's is newer: \(line)")
        let theirs = try XCTUnwrap(record.filter { $0.tafID == other && $0.kind == .notDone }.first)
        XCTAssertTrue(try XCTUnwrap(AppModel.lastFailure(try grant("g9", agent: "other-9"), record: record, ownTaf: other)).contains(theirs.detail))
        XCTAssertNil(AppModel.lastFailure(try grant("g5", agent: "chase-1", tools: #"[{"tool":"get_contact"}]"#), record: record, ownTaf: chase))
    }

    /// KIFF's `tool_outcome.message` carries the app's own body: the Record line, and "Last failed" with it,
    /// quote it only when it's a short plain sentence. JSON, a long body, several lines or an email address is
    /// never shown, to anyone the taf is shared with included; the line then says who refused it.
    func testAnAppsRawAnswerIsNeverQuoted() throws {
        let gmail = #"Gmail refused it (it answered 400): { "error": { "code": 400, "message": "Precondition check failed.", "status": "FAILED_PRECONDITION" } }"#
        for raw in [gmail, #"{"error":"invalid_grant"}"#, String(repeating: "word ", count: 40),
                    "Line one\nline two", "Mailbox owner@example.com is not enabled for Gmail."] {
            XCTAssertNil(KIFFMapping.quotable(raw), raw)
            let (_, line) = KIFFMapping.executed(.init(status: "refused_by_tool", message: raw), approved: false, vendor: "Gmail")
            XCTAssertFalse(line.contains("error") || line.contains("@") || line.contains("word word"), line)
            XCTAssertEqual(line, Words.Record.toolRefusedCountsWhy(who: "Gmail", why: ""))
        }
        XCTAssertEqual(KIFFMapping.quotable(" Agent Mail refused it (it answered 403): Forbidden. "), "Agent Mail refused it (it answered 403): Forbidden.")
        let (_, plain) = KIFFMapping.executed(.init(status: "refused_by_tool", message: "Forbidden."), approved: false, vendor: "Agent Mail")
        XCTAssertEqual(plain, Words.Record.toolRefusedCountsWhy(who: "Agent Mail", why: ": Forbidden."), "a short plain reason still shows")
    }

    func testASignInThatNeverCameBackIsWaitingAndCanBeCancelled() throws {
        XCTAssertTrue(try grant("g7", agent: "cal-1", status: "approved").waitingSignIn)
        XCTAssertFalse(try grant("g8", agent: "cal-1", status: "connected").waitingSignIn)
        // Marked connected by this phone: not waiting, as on Android.
        XCTAssertFalse(try grant("g7", agent: "cal-1", status: "approved").marked(connected: true).waitingSignIn)
        XCTAssertEqual(ConnectionFixWords.waiting("Google Calendar"), "Waiting for the sign-in at Google Calendar")
        let waiting = try grant("g7", agent: "cal-1", status: "approved")
        XCTAssertEqual(ConnectionFixWords.cancelTitle(waiting), "Cancel the sign-in to Google Calendar?")
        XCTAssertEqual(ConnectionFixWords.cancelWord(waiting), "Cancel the sign-in")
        XCTAssertEqual(ConnectionFixWords.endWord(waiting), "Cancel")
    }

    /// A request nobody answered is cancelled, in its own words: nothing was connected, so it
    /// isn't "Remove access". A connected one is removed; a pending one this phone just
    /// connected isn't a request any more.
    func testARequestNobodyAnsweredIsCancelledNotRemoved() throws {
        let asked = try grant("g10", agent: "cal-1", status: "pending")
        XCTAssertTrue(asked.pendingRequest)
        XCTAssertTrue(asked.cancellable)
        XCTAssertFalse(asked.waitingSignIn)
        XCTAssertEqual(ConnectionFixWords.endWord(asked), "Cancel the request")
        XCTAssertEqual(ConnectionFixWords.cancelTitle(asked), "Cancel the request for Google Calendar?")
        XCTAssertEqual(ConnectionFixWords.cancelWord(asked), "Cancel the request")
        let connected = try grant("g8", agent: "cal-1", status: "connected")
        XCTAssertFalse(connected.pendingRequest)
        XCTAssertFalse(connected.cancellable)
        XCTAssertEqual(ConnectionFixWords.endWord(connected), "Remove access")
        XCTAssertFalse(asked.marked(connected: true).pendingRequest, "connected by this phone since")
        for status in ["approved", "failed", "disconnected", "listed"] {
            XCTAssertFalse(try grant("g11", agent: "cal-1", status: status).pendingRequest, status)
        }
        // Both screens end a connection by the same rule.
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        for file in ["ConnectAppsView.swift", "TafDetailView.swift"] {
            let source = try String(contentsOf: views.appendingPathComponent(file), encoding: .utf8)
            XCTAssertTrue(source.contains(".cancellable { cancelling = g"), file)
            XCTAssertFalse(source.contains("waitingSignIn { cancelling"), file)
        }
    }

    // MARK: From removed tafs (tafs cloud's `removed_tafs`, as Android's ConnectAppsByTafTest)

    private func page(_ removed: String) throws -> TafsCloud.ConnectApps {
        try KIFFClient.decoder.decode(TafsCloud.ConnectApps.self, from: Data(#"{"apps":[],"removed_tafs":\#(removed)}"#.utf8))
    }

    /// tafs cloud names the removed tafs, and with the signed read each one's live connections
    /// with the tafs whose Cards still use them. No `grants` key means it couldn't say.
    func testRemovedTafsAreReadAsTafsCloudListsThem() throws {
        let read = try page(#"[{"agent":"gone-1","removed_at":"2026-11-08T10:00:00Z","grants":[{"grant":"g2","used_by":[]},{"grant":"g6","used_by":[{"taf":"taf_9","name":"Chargebacks"}]}]},{"agent":"gone-2"}]"#)
        XCTAssertEqual(read.removedTafs.map(\.agent), ["gone-1", "gone-2"])
        XCTAssertEqual(read.removedTafs[0].grants?.map(\.grant), ["g2", "g6"])
        XCTAssertEqual(read.removedTafs[0].grants?[1].usedBy, [.init(taf: "taf_9", name: "Chargebacks")])
        XCTAssertNil(read.removedTafs[1].grants, "not listed: never an empty list")
        let old = try KIFFClient.decoder.decode(TafsCloud.ConnectApps.self, from: Data(#"{"apps":[]}"#.utf8))
        XCTAssertTrue(old.removedTafs.isEmpty, "a tafs cloud without it")
        let listed = AppModel.removedListed(read.removedTafs)
        XCTAssertEqual(Set(listed.keys), ["g2", "g6"])
    }

    /// A connection's words from tafs cloud and planque are read through `visible`, as every other line drawn from a server:
    /// no direction character reaches Connect apps' rows, a "used by" name, a health line or an action's button.
    func testConnectionWordsCarryNoDirectionCharacter() throws {
        let apps = try KIFFClient.decoder.decode(TafsCloud.ConnectApps.self, from: Data(#"""
        {"apps":[{"entry":"stripe","name":"Str\u202eipe","subtitle":"Refunds \u2066x\u2069","line":"Sign in \u202e· Connected","whose":"Yours\u200f",
                  "used_by":[{"taf":"taf_1","name":"Ref\u202eunds"}]}],
         "removed_tafs":[{"agent":"gone-1","grants":[{"grant":"g6","used_by":[{"taf":"taf_9","name":"Charge\u202ebacks"}]}]}]}
        """#.utf8))
        let app = try XCTUnwrap(apps.apps.first)
        let shown = [app.name, app.subtitle, app.line, app.whose].compactMap { $0 } + (app.usedBy ?? [])
            + (apps.removedTafs.first?.grants?.first?.usedBy.map(\.name) ?? [])
        XCTAssertEqual(shown, ["Stripe", "Refunds x", "Sign in · Connected", "Yours", "Refunds", "Chargebacks"])
        let health = try KIFFClient.decoder.decode(PlanqueClient.Grant.Health.self, from: Data(#"{"state":"working","ok":true,"words":"Works \u202esince 09:00"}"#.utf8))
        XCTAssertEqual(health.words, "Works since 09:00")
        let action = try KIFFClient.decoder.decode(PlanqueClient.Grant.Action.self, from: Data(#"{"id":"remove","words":"Re\u202emove","how":"delete","stops":"\u202eRefunds stop"}"#.utf8))
        XCTAssertEqual([action.id, action.words, action.how, action.stops], ["remove", "Remove", "delete", "Refunds stop"])

        // A grant's status words and agent name, and a browser grant's Chrome, as their rows draw them; the values stay as sent.
        let request = #"{"server":"https://mcp.stripe.com","agent":"refunds-1","tools":[],"browser":{"driver":"extension","chrome":"c1","chrome_name":"Office \u202eChrome"}}"#
        let json = #"{"id":"g1","status":"connected","status_words":"Signed \u202eout","agent_name":"Ref\u2066unds\u2069","text":"","digest":"d","vendor":"Stripe","request":\#(request),"events":[]}"#
        let grant = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
        XCTAssertEqual(grant.shownStatusWords, "Signed out")
        XCTAssertEqual(grant.shownAgentName, "Refunds")
        XCTAssertEqual(grant.signedOutWords, "Signed out")
        XCTAssertEqual(grant.request.browser?.shownChromeName, "Office Chrome")
        XCTAssertNil(PlanqueClient.Grant.shown("\u{202E}"), "only a direction mark: none")
        // A paired Chrome's name is drawn clean on "move to", and kept as paired, since a re-pairing's signature names it.
        let chrome = try KIFFClient.decoder.decode(PlanqueClient.Chrome.self, from: Data(#"{"chrome_id":"c2","name":"Home \u202eMac"}"#.utf8))
        XCTAssertEqual(chrome.shownName, "Home Mac")
        XCTAssertEqual(chrome.name.unicodeScalars.filter { $0.value == 0x202E }.count, 1)
    }

    /// Only the server's word puts a connection under removed: a taf merely missing from this
    /// person's list stays under Other connections.
    func testOnlyTafsCloudsFlagPutsAConnectionUnderRemoved() throws {
        let req = { (agent: String) in #"{"server":"https://mcp.stripe.com","agent":"\#(agent)","tools":[]}"# }
        let grants = [try g("g1", req("refunds-1")), try g("g2", req("gone-1")), try g("g3", req("unseen-1")), try g("g4", req("gone-1"))]
        let names = ["refunds-1": "Refunds"]
        let split = AppModel.connectionGroups(grants, taf: { names[$0.request.agent] }, removed: ["gone-1"], attention: { _ in false })
        XCTAssertEqual(split.tafs.map(\.taf), ["Refunds"])
        XCTAssertEqual(split.removed.map(\.id), ["g2", "g4"])
        XCTAssertEqual(split.others.map(\.id), ["g3"], "missing, but not named as removed")
        // Without the flag, nothing is under removed.
        let unflagged = AppModel.connectionGroups(grants, taf: { names[$0.request.agent] }, attention: { _ in false })
        XCTAssertTrue(unflagged.removed.isEmpty)
        XCTAssertEqual(unflagged.others.map(\.id), ["g2", "g3", "g4"])
        // A live taf is never under removed, whatever the list says: ids aren't reused.
        let live = AppModel.connectionGroups(grants, taf: { names[$0.request.agent] }, removed: ["refunds-1"], attention: { _ in false })
        XCTAssertTrue(live.removed.isEmpty)
    }

    /// Clear ends only the connections tafs cloud lists with nobody using them. One a live
    /// taf's Card uses is kept for that taf, and one it doesn't list is never touched.
    func testClearEndsOnlyListedConnectionsNobodyUses() throws {
        let req = { (agent: String) in #"{"server":"https://mcp.stripe.com","agent":"\#(agent)","tools":[]}"# }
        let grants = [try g("g2", req("gone-1")), try g("g6", req("gone-1")), try g("g8", req("gone-2")), try g("g3", req("unseen-1"))]
        let listed = AppModel.removedListed(try page(#"[{"agent":"gone-1","grants":[{"grant":"g2","used_by":[]},{"grant":"g6","used_by":[{"taf":"taf_9","name":"Chargebacks"}]}]},{"agent":"gone-2"}]"#).removedTafs)
        let plan = AppModel.clearPlan(["g2", "g6", "g8", "g3"], grants: grants, listed: listed)
        XCTAssertEqual(plan.ending.map(\.id), ["g2"])
        XCTAssertEqual(plan.keptFor.map { $0.map(\.name) }, [["Chargebacks"]])
        // Asked for less, it ends less.
        XCTAssertTrue(AppModel.clearPlan(["g6"], grants: grants, listed: listed).ending.isEmpty)
        // With no list at all (no signed read, or tafs cloud's reads failed), nothing is cleared.
        let none = AppModel.clearPlan(["g2", "g6"], grants: grants, listed: [:])
        XCTAssertTrue(none.ending.isEmpty)
        XCTAssertTrue(none.keptFor.isEmpty)
    }

    /// The words of the section, the same as Android's.
    func testTheRemovedSectionsWords() {
        XCTAssertEqual(ConnectionGroupWords.fromRemoved, "From removed tafs")
        XCTAssertEqual(ConnectionGroupWords.clearRemoved, "Clear these connections")
        XCTAssertEqual(ConnectionGroupWords.clearTitle(1), "Clear 1 connection from removed tafs?")
        XCTAssertEqual(ConnectionGroupWords.clearTitle(2), "Clear 2 connections from removed tafs?")
        XCTAssertEqual(ConnectionGroupWords.clearBody, "Each is signed out at its vendor. One another taf's Card uses is kept.")
        XCTAssertEqual(ConnectionGroupWords.cleared(done: 1, kept: 1, keptFor: ["Chargebacks"], left: 0), "Cleared 1. Kept 1 for Chargebacks, whose Card uses it.")
        XCTAssertEqual(ConnectionGroupWords.cleared(done: 2, kept: 0, keptFor: [], left: 1), "Cleared 2. 1 couldn't be cleared. Try again.")
        XCTAssertEqual(ConnectionGroupWords.cleared(done: 0, kept: 2, keptFor: ["Refunds", "Bills", "Refunds", " "], left: 0), "Kept 2 for Refunds and Bills, whose Cards use them.")
        XCTAssertEqual(ConnectionGroupWords.keptLine(1, []), "Kept 1 for another taf, whose Card uses it.")
        XCTAssertEqual(ConnectionGroupWords.usedBy(["Chargebacks"]), "Kept: Chargebacks' Card uses it", "the possessive by the language's rule")
        XCTAssertEqual(ConnectionGroupWords.usedBy(["Refunds", "Bills", "Save"]), "Kept: the Cards of Refunds, Bills, and Save use it", "joined as the language joins a list")
        XCTAssertNil(ConnectionGroupWords.usedBy([]))
        XCTAssertNil(ConnectionGroupWords.usedBy([""]))
    }

    /// A count's line picks the plural form its number takes, from the shared words
    /// (app/strings): English has one and other.
    func testACountPicksItsPluralForm() {
        XCTAssertEqual(Words.pluralForm(1), "one")
        XCTAssertEqual([0, 2, 5, 22].map(Words.pluralForm), ["other", "other", "other", "other"])
        XCTAssertEqual(Words.Work.requestsNeedYou(count: 1), "1 request needs you")
        XCTAssertEqual(Words.Work.requestsNeedYou(count: 3), "3 requests need you")
        XCTAssertEqual(Words.NeedsYou.approveOnce, "Approve once")
    }

    /// planque keeps the name of the taf a connection was made for: what a removed taf's row is called.
    func testAGrantKeepsItsTafsName() throws {
        let json = #"{"id":"g2","status":"connected","text":"","digest":"d","vendor":"Stripe","agent_name":"Old refunds","request":{"server":"https://mcp.stripe.com","agent":"gone-1","tools":[]},"events":[]}"#
        XCTAssertEqual(try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8)).agentName, "Old refunds")
        XCTAssertNil(try g("g1", #"{"server":"https://mcp.stripe.com","agent":"refunds-1","tools":[]}"#).agentName)
    }
}
