import XCTest
@testable import Tafs

/// The taf's job on the card with Approve (design/the-job-on-the-card.md): KIFF puts it, quoted, in its own title
/// (`card_title`), and the job is part of what's signed. So the card draws KIFF's title, never one made here from the
/// label, and where a job is signed and that title can't be drawn, there's no Approve.
@MainActor
final class JobOnTheCardTests: XCTestCase {
    private func draft(_ fields: String) throws -> KIFFClient.AgentDraft {
        try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self,
            from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v1","label":"Deliveries"\#(fields)}"#.utf8))
    }

    func testTheCardIsHeadedByKIFFsTitleAndNoJobIsSignedUnread() throws {
        let titled = #"Card for Deliveries: "follow up on late parcels""#
        let shown = try draft(#","job":"follow up on late parcels","card_title":"\#(titled.replacingOccurrences(of: "\"", with: "\\\""))""#)
        XCTAssertEqual(shown.job, "follow up on late parcels")
        XCTAssertEqual(shown.shownTitle, titled, "KIFF's title, with the job in it, heads the card")
        XCTAssertFalse(shown.jobUnshown, "the job is drawn: Approve stands")

        let untitled = try draft(#","job":"follow up on late parcels""#)
        XCTAssertTrue(untitled.jobUnshown, "a job signed with no title of KIFF's to carry it: no Approve")
        XCTAssertEqual(untitled.shownTitle, untitled.cardTitle, "the name alone is drawn, so the job would go unread")

        let unseen = try draft(",\"job\":\"follow up\",\"card_title\":\"\\u200b\"")
        XCTAssertTrue(unseen.jobUnshown, "a title of KIFF's that draws nothing is no title")

        let before = try draft("")
        XCTAssertFalse(before.jobUnshown, "a draft from before the job, or with none, signs as it did")
        XCTAssertEqual(before.shownTitle, before.cardTitle, "and is headed by the Card's name")
        XCTAssertFalse(try draft(#","job":"  ""#).jobUnshown, "blank is no job")
    }

    func testEveryCardWithApproveDrawsIt() throws {
        let setup = try source("Tafs/Views/SetupChatView.swift")
        XCTAssertFalse(setup.contains("Eyebrow(text: draft.cardTitle)"), "no card with Approve makes its own title")
        XCTAssertTrue(setup.contains("Eyebrow(text: draft.shownTitle)"), "it draws KIFF's")
        XCTAssertTrue(setup.contains("                                  || (draft?.jobUnshown ?? false))"),
                      "Approve waits where a job can't be drawn")
        XCTAssertTrue(setup.contains("if draft?.jobUnshown ?? false {") && setup.contains("} else if kiffDraft?.jobUnshown ?? false {"),
                      "and says why, on a card with an app and on one with none")
        XCTAssertTrue(try source("Tafs/Model/SetupComponent.swift").contains("              !draft.jobUnshown else { return nil }"),
                      "a taf with no app offers no Approve over a job it can't draw either")
        XCTAssertTrue(setup.contains("if let draft = kiffDraft, draft.id == component.draft, draft.job != nil, let title = draft.kiffTitleShown {"),
                      "and draws KIFF's title, with the job, above its lines")
        let ask = try source("Tafs/Views/ComputerAskCard.swift")
        XCTAssertTrue(ask.contains("if draft.jobUnshown { return nil }"), "a computer's ask the same: no heading, no Approve")
    }

    private func source(_ path: String) throws -> String {
        try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent(path), encoding: .utf8)
    }
}
