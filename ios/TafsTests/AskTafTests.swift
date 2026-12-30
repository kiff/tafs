import XCTest
@testable import Tafs

/// Coach's `ask_taf {taf_id, text}`: its words go into the taf's own chat box, once, and the chat opens; nothing is sent.
final class AskTafTests: XCTestCase {
    func testAnAskTafCardReadsItsTafAndItsWords() throws {
        let c = try JSONDecoder().decode(SetupComponent.self, from: Data(#"{"type":"ask_taf","id":"c7","taf_id":"taf-refunds","text":"Refund order 4410"}"#.utf8))
        XCTAssertEqual(c.type, .askTaf)
        XCTAssertEqual(c.tafID, "taf-refunds")
        XCTAssertEqual(c.text, "Refund order 4410")
    }

    @MainActor
    func testItsButtonPutsTheWordsAheadOfWhatsTypedOnceAndOpensTheChat() {
        let model = AppModel()
        let taf = UUID()
        model.setTafDraft("typed already", for: taf)
        model.openTafChat(taf, with: "Refund order 4410", card: "c7")
        XCTAssertEqual(model.tafDraft(taf), "Refund order 4410\ntyped already")
        XCTAssertEqual(model.requestedTaf, taf)
        model.requestedTaf = nil
        // A second tap on the same card opens the chat again and puts nothing twice.
        model.openTafChat(taf, with: "Refund order 4410", card: "c7")
        XCTAssertEqual(model.tafDraft(taf), "Refund order 4410\ntyped already")
        XCTAssertEqual(model.requestedTaf, taf)
    }

    func testTheCardDrawsItsTafsNameAButtonOnlyWhereItsChatOpensAndSaysItsGoneOnceReadAndMissing() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let card = try String(contentsOf: root.appendingPathComponent("Views/AskTafCard.swift"), encoding: .utf8)
        XCTAssertTrue(card.contains("if let tafID, let name = model.taf(tafID)?.name {"), "the name from the list, never Coach's")
        XCTAssertTrue(card.contains("if let tafID, model.canChat(tafID), model.uses(tafID) {"), "a button only where its chat opens, for someone who may use it")
        // tafs cloud's one answer on Home (`may_ask`), and no rule of the app's own.
        let model = try String(contentsOf: root.appendingPathComponent("App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("cloudTaf(for: tafID)?.mayAsk == true"), "the button goes by Home's may_ask")
        XCTAssertFalse(model.contains("flatMap({ access[$0] })?.use == true"), "no rule of the app's own")
        XCTAssertFalse(model.contains("return a.use || a.manage"), "manage alone hands into a chat that refuses its send")
        XCTAssertTrue(card.contains("} else if tafID == nil, component.tafID == nil || model.homeRead == .read {\n                Text(Words.Taf.gone)"), "gone once the list is read, or at once with no taf named")
        let chat = try String(contentsOf: root.appendingPathComponent("Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("case .askTaf: AskTafCard(component: c)"))
    }
}
