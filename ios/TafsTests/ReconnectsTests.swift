import XCTest
@testable import Tafs

/// Needs you's reconnects (`reconnects` on `GET /v1/home?can=reconnect`): an app a taf uses whose sign-in ended, in tafs
/// cloud's words, each read whole or left out, never the list with it.
@MainActor
final class ReconnectsTests: XCTestCase {
    private let one = #"{"kind":"reconnect","id":"connection:taf_1:Outlook","taf":{"id":"taf_1","name":"Rae"},"vendor":"Outlook","entry":"microsoft-outlook","words":{"title":"Outlook needs you to sign in again","line":"Rae can't reach Outlook until then.","sign_in":"Sign in again"}}"#

    private func list(_ items: String) throws -> [Reconnect] {
        try JSONDecoder().decode(Reconnects.self, from: Data("[\(items)]".utf8)).items
    }

    func testAReconnectReadsWholeWithTafsCloudsWords() throws {
        let r = try XCTUnwrap(try list(one).first)
        XCTAssertEqual(r.id, "connection:taf_1:Outlook")
        XCTAssertEqual(r.taf.id, "taf_1")
        XCTAssertEqual(r.vendor, "Outlook")
        XCTAssertEqual(r.entry, "microsoft-outlook")
        XCTAssertEqual(r.words.title, "Outlook needs you to sign in again")
        XCTAssertEqual(r.words.signIn, "Sign in again")
    }

    func testOneThatDoesntReadWholeIsLeftOutAndTheRestStay() throws {
        let noWords = #"{"kind":"reconnect","id":"c2","taf":{"id":"taf_2","name":"Ben"},"vendor":"Gmail"}"#
        let blankTitle = one.replacingOccurrences(of: #""title":"Outlook needs you to sign in again""#, with: #""title":" ""#)
        let otherKind = one.replacingOccurrences(of: #""kind":"reconnect""#, with: #""kind":"sign_in_soon""#)
        let noTaf = one.replacingOccurrences(of: #""taf":{"id":"taf_1","name":"Rae"},"#, with: "")
        XCTAssertEqual(try list([noWords, blankTitle, otherKind, noTaf, one, "7"].joined(separator: ",")).map(\.id), ["connection:taf_1:Outlook"])
        let noEntry = one.replacingOccurrences(of: #""entry":"microsoft-outlook","#, with: "")
        XCTAssertNil(try list(noEntry).first?.entry, "no entry: Connect apps opens instead")
        XCTAssertNil(try list(one.replacingOccurrences(of: #""microsoft-outlook""#, with: #"" ""#)).first?.entry)
    }

    func testHomeAsksForThemAndANeedsYouRowDrawsThem() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let cloud = try String(contentsOf: root.appendingPathComponent("Tafs/KIFF/TafsCloud.swift"), encoding: .utf8)
        XCTAssertTrue(cloud.contains(#"try await send("GET", "/v1/home?can=reconnect,ran_out")"#), "this app says it draws them")
        let view = try String(contentsOf: root.appendingPathComponent("Tafs/Views/NeedsYouView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("case .reconnect(let r): ReconnectCard(reconnect: r).id(\"reconnect|\" + r.id)") && view.contains("model.reconnects.map(Part.reconnect)"))
        XCTAssertTrue(view.contains("model.reconnects.isEmpty"), "never \"Nothing is waiting\" while one does")
    }

    /// Sign in again starts the sign-in only while the app's Connect apps row needs it, and only for the grant tafs cloud
    /// names for this taf: a stale row (connected by now), one that needs setup, one naming another grant or none, or no
    /// grant named at all, opens Connect apps instead, as on Android.
    func testSignInAgainStartsOnlyWhileTheRowNeedsIt() throws {
        func app(_ state: String, connected: Bool = false, grant: String? = "gr_inbox") throws -> TafsCloud.ConnectApps.App {
            var a = try JSONDecoder().decode(TafsCloud.ConnectApps.App.self, from: Data(#"{"entry":"microsoft-outlook"}"#.utf8))
            a.state = state
            a.connectedFlag = connected
            a.grant = grant
            return a
        }
        XCTAssertTrue(AppModel.startsReconnect(try app("needs_reconnect"), grant: "gr_inbox"))
        XCTAssertFalse(AppModel.startsReconnect(try app("connected"), grant: "gr_inbox"), "signed in again elsewhere: a stale row")
        XCTAssertFalse(AppModel.startsReconnect(try app("needs_reconnect", connected: true), grant: "gr_inbox"))
        XCTAssertFalse(AppModel.startsReconnect(try app("needs_setup"), grant: "gr_inbox"))
        XCTAssertFalse(AppModel.startsReconnect(try app("available"), grant: "gr_inbox"))
        XCTAssertFalse(AppModel.startsReconnect(try app("needs_reconnect"), grant: "gr_replies"), "another taf's grant: Connect apps opens instead")
        XCTAssertFalse(AppModel.startsReconnect(try app("needs_reconnect", grant: nil), grant: "gr_inbox"), "a row naming no grant")
        XCTAssertFalse(AppModel.startsReconnect(try app("needs_reconnect"), grant: nil), "no grant named: Connect apps opens, never a guess")
        XCTAssertFalse(AppModel.startsReconnect(try app("needs_reconnect"), grant: ""), "a blank grant is none")
    }

    func testAReconnectReadsTheTafsOwnGrantAndABlankOneIsNone() throws {
        XCTAssertNil(try list(one).first?.grant)
        let named = one.replacingOccurrences(of: #""entry":"microsoft-outlook","#, with: #""entry":"microsoft-outlook","grant":"gr_inbox","#)
        XCTAssertEqual(try list(named).first?.grant, "gr_inbox")
        let blank = one.replacingOccurrences(of: #""entry":"microsoft-outlook","#, with: #""entry":"microsoft-outlook","grant":" ","#)
        XCTAssertNil(try list(blank).first?.grant)
    }

    func testOneConnectionIsOneRow() throws {
        XCTAssertEqual(try list([one, one].joined(separator: ",")).count, 1)
    }

    /// The check reads Connect apps afresh on every tap, never a list kept from earlier in the session.
    func testSignInAgainReadsConnectAppsAfreshEveryTap() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        let start = try XCTUnwrap(src.range(of: "func reconnect(_ r: Reconnect) async {"))
        let body = String(src[start.upperBound...].prefix(600))
        XCTAssertTrue(body.contains("let app = await freshConnectApp(entry), Self.startsReconnect(app, grant: r.grant)"))
        XCTAssertFalse(body.contains("connectApps?.apps"), "never the kept list")
        XCTAssertTrue(src.contains("guard let page = try? await cloud.connectApps(\"\", proof: proof), gen == accountGeneration else { return nil }"))
    }
}

