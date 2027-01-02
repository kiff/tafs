import XCTest
@testable import Tafs

/// A question card answered in words, or taken back by Coach, is drawn folded with nothing to tap (as the Mac, Windows,
/// Linux and Android draw it): `wrote` with "You answered in your own words.", and `no_answer` with `taken_back` with tafs
/// cloud's own words for it, or that Coach changed the request where it sends none, never as answered.
final class QuestionCardFoldTests: XCTestCase {
    private func answer(_ json: String) throws -> TafsCloud.CardAnswer {
        try JSONDecoder().decode(TafsCloud.CardAnswer.self, from: Data(json.utf8))
    }

    func testAWrittenPastOrTakenBackCardReadsSo() throws {
        let wrote = try answer(#"{"state":"wrote","words":"Up to €5 each, €50 a day"}"#)
        XCTAssertEqual(wrote.state, "wrote")
        XCTAssertFalse(wrote.takenBack)
        let said = try answer(#"{"state":"no_answer","words":"Taken back by Coach","taken_back":true}"#)
        XCTAssertTrue(said.takenBack, "taken back, with tafs cloud's words")
        XCTAssertEqual(said.words, "Taken back by Coach")
        let bare = try answer(#"{"state":"no_answer","words":"","taken_back":true}"#)
        XCTAssertTrue(bare.takenBack, "taken back, with none of its words")
        let stopped = try answer(#"{"state":"no_answer","words":""}"#)
        XCTAssertFalse(stopped.takenBack, "a card that only stopped waiting isn't taken back")
        XCTAssertEqual(stopped.state, "no_answer")
    }

    func testTheCardFoldsBeforeItAsks() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let card = try String(contentsOf: views.appendingPathComponent("QuestionsCard.swift"), encoding: .utf8)
        guard let back = card.range(of: "} else if let recorded = model.setupThread.recorded(component.id), recorded.takenBack {"),
              let wrote = card.range(of: "} else if model.setupThread.recorded(component.id)?.state == \"wrote\" {"),
              let live = card.range(of: "} else if chatting {") else { return XCTFail("the question card's ways") }
        XCTAssertLessThan(back.lowerBound, live.lowerBound, "taken back folds before the card asks")
        XCTAssertLessThan(wrote.lowerBound, live.lowerBound, "written past folds before the card asks")
        XCTAssertTrue(card.contains("said.isEmpty ? Words.Coach.setupChangedRequestSeeBelow : said"), "taken back never reads as answered")
        XCTAssertTrue(card.contains("OutcomeLine(text: Words.Coach.Answer.wrote, tone: Theme.ok)"), "written past says so")
        guard let stopped = card.range(of: "} else if model.setupThread.recorded(component.id)?.state == \"no_answer\" {") else {
            return XCTFail("the stopped card's way")
        }
        XCTAssertLessThan(back.lowerBound, stopped.lowerBound, "taken back is read before the state it comes with")
        XCTAssertLessThan(stopped.lowerBound, live.lowerBound, "one that only stopped waiting folds before the card asks")
        XCTAssertTrue(card.contains("OutcomeLine(text: Words.Coach.Answer.noAnswer, tone: Theme.dim, mark: \"clock\")"), "one that stopped waiting says so")
    }

    /// An approval card Coach took back, or the person wrote past, folds to that line too, before the live card: it was
    /// drawn live, Approve and all, since its state reads as waiting with no answer of `answered`.
    func testAnApprovalCardTakenBackOrWrittenPastFoldsBeforeTheLiveCard() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let view = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        guard let approval = view.range(of: "struct SetupApproval: View {"),
              let back = view.range(of: "} else if let recorded = model.setupThread.recorded(component.id), recorded.takenBack, !open {", range: approval.upperBound..<view.endIndex),
              let wrote = view.range(of: "} else if model.setupThread.recorded(component.id)?.state == \"wrote\", !open {", range: approval.upperBound..<view.endIndex),
              let live = view.range(of: "card(state, grant)", range: approval.upperBound..<view.endIndex) else { return XCTFail("the approval card's ways") }
        XCTAssertLessThan(back.lowerBound, live.lowerBound, "taken back folds before the live card")
        XCTAssertLessThan(wrote.lowerBound, live.lowerBound, "written past folds before the live card")
        // A card Coach asked again with a new one folds to tafs cloud's words too, before the live card, never as a
        // failed Approve.
        guard let again = view.range(of: "} else if state == .askedAgain, !open {", range: approval.upperBound..<view.endIndex) else {
            return XCTFail("the approval card's asked-again way")
        }
        XCTAssertLessThan(again.lowerBound, live.lowerBound, "asked again folds before the live card")
    }

    /// Your brief's next move offers Start only to somebody who may use Coach, or the sample: Start opens Coach with its
    /// words, and for anybody else it only dismissed the card. Dismiss is always there.
    func testTheBriefsStartIsOfferedOnlyWhereCoachCanBeUsed() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let brief = try String(contentsOf: views.appendingPathComponent("BriefView.swift"), encoding: .utf8)
        guard let gate = brief.range(of: "if model.mayUseCoach || model.mode == .sample {\n                        Button(move.start)"),
              let dismiss = brief.range(of: "Button(move.dismiss)") else { return XCTFail("the next move's buttons") }
        XCTAssertLessThan(gate.lowerBound, dismiss.lowerBound, "Start sits under the check; Dismiss after it, outside")
    }
}
