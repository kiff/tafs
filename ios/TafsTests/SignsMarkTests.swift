import XCTest
@testable import Tafs

/// tafs cloud's mark of what an approval's fingerprint covers (`signs`, docs/secure-connection.md):
/// a Card approved next is drawn under its words and dimmed, never as if signed now.
@MainActor
final class SignsMarkTests: XCTestCase {
    func testTheMarkReadsAsSent() throws {
        let now = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":true}}"#)
        XCTAssertEqual(now.signs?.card, true)
        XCTAssertFalse(now.signs?.cardNext ?? true)
        let next = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":false,"words":"Its Card: you approve it next"}}"#)
        XCTAssertTrue(next.signs?.cardNext ?? false)
        XCTAssertEqual(next.signs?.words, "Its Card: you approve it next")
        XCTAssertNil(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1"}"#).signs, "a tafs cloud before it: as before")
        // Another shape is read as nothing said, never the card unread.
        let odd = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":"no","words":" "}}"#)
        XCTAssertNil(odd.signs?.card)
        XCTAssertNil(odd.signs?.words)
        XCTAssertFalse(odd.signs?.cardNext ?? false)
    }

    /// Setup's thread is read with this phone's signed read of its connections and the steps it signs, so tafs
    /// cloud can mark its cards; without the proof, it's read as before.
    func testTheThreadIsReadWithTheProofAndWhatThePhoneSigns() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/tafs/setup_1/conversation?can=tools_and_cards,key_and_cards,signs,no_app_cards"] = (200, """
        {"messages":[],"components":[{"at":"2026-11-13T23:00:00.000Z","session":"s1","run":"r1","seq":1,"key":"k1","component":{"type":"approval","id":"a1","grant":"g_1","draft":"dr_1","signs":{"card":false,"words":"Its Card: you approve it next"}}}]}
        """)
        let thread = try await cloud.setupThread("setup_1", proof: "t=T,v1=sig,d=dev", can: AppModel.stepsSignedHere)
        let sent = try XCTUnwrap(StubProtocol.sent.last)
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Planque-Device-Signature"), "t=T,v1=sig,d=dev")
        XCTAssertEqual(sent.url?.query, "can=tools_and_cards,key_and_cards,signs,no_app_cards")
        XCTAssertEqual(thread.components.first?.component.signs?.cardNext, true)

        StubProtocol.responses["GET /v1/tafs/setup_1/conversation"] = (200, #"{"messages":[]}"#)
        _ = try await cloud.setupThread("setup_1", can: AppModel.stepsSignedHere)
        let plain = try XCTUnwrap(StubProtocol.sent.last)
        XCTAssertNil(plain.url?.query, "no proof, no steps: read as before")
        XCTAssertNil(plain.value(forHTTPHeaderField: "Planque-Device-Signature"))
    }

    /// The step asked at Approve must sign the Card as the card showed it, both ways; with no mark, any step.
    func testTheStepMustMatchWhatTheCardShowed() throws {
        let signed = SetupComponent.Signs(card: true), next = SetupComponent.Signs(card: false, words: "Its Card: you approve it next")
        for step in ["cards", "key_and_cards", "tools_and_cards"] {
            XCTAssertTrue(AppModel.stepMatchesMark(signed, step: step), step)
            XCTAssertFalse(AppModel.stepMatchesMark(next, step: step), "shown as next, signed now: \(step)")
        }
        XCTAssertFalse(AppModel.stepMatchesMark(signed, step: "connect"), "shown as signed, only the connection asked")
        XCTAssertTrue(AppModel.stepMatchesMark(next, step: "connect"))
        for step in ["connect", "cards", "tools_and_cards"] {
            XCTAssertTrue(AppModel.stepMatchesMark(nil, step: step), "no mark: as today")
            XCTAssertTrue(AppModel.stepMatchesMark(SetupComponent.Signs(card: nil), step: step), "a mark that says nothing: as today")
        }
        // A step signed only where this tap said it can (`can`); connect and cards always.
        for step in ["tools_and_cards", "key_and_cards"] {
            XCTAssertTrue(AppModel.stepWasOffered(step, can: ["tools_and_cards", "key_and_cards", "signs"]), step)
            XCTAssertFalse(AppModel.stepWasOffered(step, can: nil), "not offered: \(step)")
            XCTAssertFalse(AppModel.stepWasOffered(step, can: ["signs"]), "not offered: \(step)")
        }
        XCTAssertTrue(AppModel.stepWasOffered("cards", can: nil))
        XCTAssertTrue(AppModel.stepWasOffered("connect", can: nil))

        // In `approve`, before anything is signed, whichever step.
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        let file = try String(contentsOf: app, encoding: .utf8)
        let start = try XCTUnwrap(file.range(of: "func approve(_ component: SetupComponent, shown: String?, shownDraft: String?) async {"))
        let end = try XCTUnwrap(file.range(of: "nonisolated static let signInNotConfirmed", range: start.upperBound..<file.endIndex))
        let flow = String(file[start.upperBound..<end.lowerBound])
        let guardAt = try XCTUnwrap(flow.range(of: "guard Self.stepMatchesMark(component.signs, step: ask.step) else {")).lowerBound
        for signing in ["approveToolsAndCard(ask", "signer.sign(Data(ask.message.utf8)"] {
            XCTAssertTrue(guardAt < (try XCTUnwrap(flow.range(of: signing), signing)).lowerBound, signing)
        }
        XCTAssertTrue(flow.contains("cardNotes[component.id] = Words.Version.outOfDateCard\n                    await refreshConnections()\n                    await loadSetupThread()"))
    }

    /// Next: its words and dimmed lines, never the Card's own title as if signed. Next with no words: not drawn.
    func testTheCardIsDrawnByTheMark() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("if let draft, draft.cards != nil, !(component.signs?.cardNext == true && component.signs?.words == nil) {"))
        XCTAssertTrue(chat.contains("if next, let words = component.signs?.words {"))
        XCTAssertTrue(chat.contains(".foregroundColor(next ? Theme.dim : Theme.ink)"))
    }

    /// An app's first sign-in has no draft yet, and tafs cloud still says its Card comes next: its
    /// words are drawn, as on Android.
    func testAFirstSignInWithNoDraftStillSaysItsCardComesNext() throws {
        let first = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":false,"words":"Its Card: you approve it next"}}"#)
        XCTAssertNil(first.draft)
        XCTAssertEqual(SetupApproval.cardNextWords(first), "Its Card: you approve it next")
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("} else if grant != nil, let words = Self.cardNextWords(component) {"))
    }

    /// tafs cloud's words on an approval whose Card is signed now (the taf's hand-off, say) are drawn above the Card, before
    /// its title, so the owner reads them before Approve; none served, or none that draws anything, and nothing is drawn.
    func testWordsServedForTheCardSignedNowAreDrawnAboveIt() throws {
        let now = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":true,"words":"Hands its result to Billing"}}"#)
        XCTAssertEqual(SetupApproval.cardNowWords(now), "Hands its result to Billing")
        let unmarked = try SetupTests.component(#"{"type":"approval","id":"c","draft":"dr_1","signs":{"words":"Hands its result to Billing"}}"#)
        XCTAssertEqual(SetupApproval.cardNowWords(unmarked), "Hands its result to Billing", "no card mark: signed now")
        XCTAssertNil(SetupApproval.cardNowWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":true}}"#)), "none served: none drawn")
        XCTAssertNil(SetupApproval.cardNowWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1"}"#)), "no signs: none drawn")
        XCTAssertNil(SetupApproval.cardNowWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":true,"words":"\u200B "}}"#)), "words that draw nothing: none")
        XCTAssertNil(SetupApproval.cardNowWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":false,"words":"Its Card: you approve it next"}}"#)), "marked next: its words head it instead")
        XCTAssertNil(SetupApproval.cardNowWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true,"words":"Hands its result to Billing"}}"#)), "no draft: no Card to head")
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        // Above the Card and outside its box, never styled as one of KIFF's lines: drawn just before the Card's block opens.
        let words = try XCTUnwrap(chat.range(of: "if let said = Self.cardNowWords(component) {"))
        let after = chat[words.upperBound...]
        let card = try XCTUnwrap(after.range(of: "if let draft, draft.cards != nil,"))
        let between = after[..<card.lowerBound]
        XCTAssertTrue(between.contains("Text(verbatim: said)"), "plain text, drawn verbatim")
        XCTAssertTrue(between.contains(".accessibilityIdentifier(\"approval.card-words\")"))
        XCTAssertFalse(between.contains("VStack"), "outside the Card's box")
        // Cut at the cap, never wrapped into the Card; dressed as a Card line, it's still only tafs cloud's words above it.
        let long = String(repeating: "x", count: SetupApproval.cardNowWordsCap + 40)
        let capped = try SetupTests.component(#"{"type":"approval","id":"c","draft":"dr_1","signs":{"card":true,"words":"\#(long)"}}"#)
        XCTAssertEqual(SetupApproval.cardNowWords(capped)?.count, SetupApproval.cardNowWordsCap)
        // Nothing signed reads them: the app's signing code never touches signs.words.
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        XCTAssertFalse(try String(contentsOf: app, encoding: .utf8).contains("signs?.words"), "signing never reads the words")
    }

    /// Without tafs cloud's words for a Card next, a first sign-in draws no line.
    func testNoMarkOnAFirstSignInDrawsNoLine() throws {
        XCTAssertNil(SetupApproval.cardNextWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1"}"#)), "no signs: no line")
        XCTAssertNil(SetupApproval.cardNextWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":false}}"#)), "no words: no line")
        XCTAssertNil(SetupApproval.cardNextWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true,"words":"Its Card: you approve it next"}}"#)), "signed now: not next")
        XCTAssertNil(SetupApproval.cardNextWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","draft":"dr_1","signs":{"card":false,"words":"Its Card: you approve it next"}}"#)), "with a draft: drawn over the Card instead")
        XCTAssertNil(SetupApproval.cardNextWords(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","connection":{"done":true,"words":"Connected"},"signs":{"card":false,"words":"Its Card: you approve it next"}}"#)), "already connected: its one line")
    }

    /// Whether Approve is a tap is tafs cloud's mark too (`signs.takes`, docs/chat.md): read as sent,
    /// and anything else is nothing said.
    func testTakesReadsAsSent() throws {
        let tap = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":false,"takes":"tap"}}"#)
        XCTAssertEqual(tap.signs?.takes, "tap")
        XCTAssertTrue(tap.signs?.tap ?? false)
        let fingerprint = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true,"takes":"fingerprint"}}"#)
        XCTAssertEqual(fingerprint.signs?.takes, "fingerprint")
        XCTAssertFalse(fingerprint.signs?.tap ?? true)
        let odd = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true,"takes":1}}"#)
        XCTAssertNil(odd.signs?.takes, "another shape: nothing said, never the card unread")
        XCTAssertEqual(odd.signs?.card, true)
    }

    /// "No fingerprint for the next 4 minutes" goes only on a card tafs cloud marks a tap: never on one
    /// whose Approve takes the fingerprint (tools or a key signed with their Card), nor one with no mark
    /// (as Android 1.27.9's `windowWordsFor`).
    func testTheWindowsWordsShowOnlyOnACardMarkedATap() throws {
        let words = "No fingerprint for the next 4 minutes"
        let tap = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":false,"takes":"tap"}}"#)
        XCTAssertEqual(tap.windowWords(words), words)
        XCTAssertNil(tap.windowWords(nil), "no window held, no words")
        let fingerprint = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true,"takes":"fingerprint"}}"#)
        XCTAssertNil(fingerprint.windowWords(words))
        XCTAssertNil(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true}}"#).windowWords(words),
                     "a Card whose key tafs cloud couldn't read: no tap promised")
        XCTAssertNil(try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1"}"#).windowWords(words), "no mark: no tap promised")
    }
}
