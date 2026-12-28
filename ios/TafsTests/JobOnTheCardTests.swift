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
        XCTAssertFalse(untitled.jobUnshown, "no title of KIFF's: the job itself is drawn, so Approve stands (as Android)")
        XCTAssertEqual(untitled.shownTitle, "\u{201C}follow up on late parcels\u{201D}", "the job alone, quoted, heads the card")

        let unseen = try draft(",\"job\":\"follow up\",\"card_title\":\"\\u200b\"")
        XCTAssertEqual(unseen.shownTitle, "\u{201C}follow up\u{201D}", "a title of KIFF's that draws nothing is no title: the job is drawn")
        XCTAssertFalse(unseen.jobUnshown)

        let older = try draft(#","job":"follow up on late parcels","card_title":"Card for Deliveries""#)
        XCTAssertEqual(older.shownTitle, "\u{201C}follow up on late parcels\u{201D}",
                       "a title of KIFF's that leaves the job out heads nothing over it: the job is drawn")
        XCTAssertFalse(older.jobUnshown)
        XCTAssertEqual(try draft(#","card_title":"Card for Deliveries""#).shownTitle, "Card for Deliveries", "with no job, KIFF's title as it is")

        // A soft hyphen draws nothing and isn't white space: a zero-width space is, to Foundation, so it reads as no job at all.
        let nothing = try draft(",\"job\":\"\\u00ad\"")
        XCTAssertTrue(nothing.jobUnshown, "neither KIFF's title nor the job draws: no Approve")

        let before = try draft("")
        XCTAssertFalse(before.jobUnshown, "a draft from before the job, or with none, signs as it did")
        XCTAssertEqual(before.shownTitle, before.cardTitle, "and is headed by the Card's name")
        XCTAssertFalse(try draft(#","job":"  ""#).jobUnshown, "blank is no job")
    }

    /// What a screen that heads a draft its own way draws for the job: the heading that carries it, or nothing to sign.
    func testTheJobsHeadingForAScreenWithItsOwnTitle() throws {
        XCTAssertNil(try draft("").jobHeading, "no job: nothing more is drawn")
        XCTAssertEqual(try draft(#","job":"follow up","card_title":"Card for Deliveries: \"follow up\"""#).jobHeading,
                       #"Card for Deliveries: "follow up""#, "KIFF's title, where it holds the job")
        XCTAssertEqual(try draft(#","job":"follow up","card_title":"Its Card""#).jobHeading, "\u{201C}follow up\u{201D}",
                       "a title that leaves it out: the job alone")
        let unseen = try draft(",\"job\":\"\\u00ad\"")
        XCTAssertNil(unseen.jobHeading)
        XCTAssertTrue(unseen.jobUnshown, "nothing to draw: DraftJobLine says it can't be approved here")
    }

    /// A computer's ask for a taf with no app, whose draft signs a job that can't be drawn: no heading, so no Approve. It was
    /// headed as a taf with no app before the job was asked.
    func testAComputersAskWithNoAppHoldsAJobItCantDraw() throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        let noApp = try draft(#","cards":[]"#)
        XCTAssertEqual(ComputerAskCard.heading(.draft(noApp), act: nil, model: model), Words.Approval.NoApp.title)
        let held = try draft(",\"cards\":[],\"job\":\"\\u00ad\"")
        XCTAssertNil(ComputerAskCard.heading(.draft(held), act: nil, model: model), "a job it can't draw: no Approve")
        let said = try draft(#","cards":[],"job":"follow up""#)
        XCTAssertEqual(ComputerAskCard.heading(.draft(said), act: nil, model: model), Words.Approval.NoApp.title,
                       "a job that draws: Approve stands, and the frame draws the job above its words")
    }

    /// Every screen that signs a draft goes through the one line and the one gate (`DraftJobLine`, `jobUnshown`).
    func testEveryScreenThatSignsADraftDrawsTheJob() throws {
        for path in ["Tafs/Views/ComputerAskCard.swift", "Tafs/Views/ConnectAppsView.swift", "Tafs/Views/TafDetailView.swift",
                     "Tafs/Views/AllowSheetView.swift"] {
            XCTAssertTrue(try source(path).contains("DraftJobLine(draft: draft)"), path + " draws the job")
        }
        XCTAssertTrue(try source("Tafs/Views/ConnectAppsView.swift").contains("            && !(cardDraft?.jobUnshown ?? false)"),
                      "the connect sheet's Connect")
        XCTAssertTrue(try source("Tafs/Views/TafDetailView.swift").contains("model.approvalBlocked || (draft?.jobUnshown ?? false))"),
                      "a version's install")
        XCTAssertTrue(try source("Tafs/Views/AllowSheetView.swift").contains(".disabled(open.busy || (open.draft?.jobUnshown ?? false))"),
                      "Allow")
        let app = try source("Tafs/App/AppModel.swift")
        XCTAssertTrue(app.contains("        guard !draft.jobUnshown else { return false }"), "confirmAllow signs nothing unread")
        XCTAssertTrue(app.contains(#"draft.status != "claimed", draft.jobUnshown {"#), "useVersion signs nothing unread")
        XCTAssertTrue(app.contains("trialErrors[tafID] = Words.Approval.askCantApproveHere"), "installTrial says why")
        let ask = try source("Tafs/Views/ComputerAskCard.swift")
        // The card draws no heading, so no Approve, where the model never sends (AppModel.askSignable), a version's job among it.
        XCTAssertTrue(ask.contains("if !AppModel.askSignable(frame) { return nil }"), "a computer's ask for a version")
        XCTAssertTrue(app.contains("case .version(_, let draft?): return !draft.jobUnshown"), "a computer's ask for a version, as the model has it")
    }

    func testEveryCardWithApproveDrawsIt() throws {
        let setup = try source("Tafs/Views/SetupChatView.swift")
        XCTAssertFalse(setup.contains("Eyebrow(text: draft.cardTitle)"), "no card with Approve makes its own title")
        XCTAssertTrue(setup.contains("CardHeadline(text: draft.shownTitle)"), "it draws KIFF's, never in capitals as an eyebrow is")
        XCTAssertFalse(setup.contains("Eyebrow(text: draft.shownTitle)"), "the job is its person's words, as written")
        XCTAssertTrue(setup.contains("                                  || (draft?.jobUnshown ?? false))"),
                      "Approve waits where a job can't be drawn")
        XCTAssertTrue(setup.contains("if draft?.jobUnshown ?? false {") && setup.contains("} else if kiffDraft?.jobUnshown ?? false {"),
                      "and says why, on a card with an app and on one with none")
        XCTAssertTrue(try source("Tafs/Model/SetupComponent.swift").contains("              !draft.jobUnshown else { return nil }"),
                      "a taf with no app offers no Approve over a job it can't draw either")
        XCTAssertTrue(setup.contains("if let draft = kiffDraft, draft.id == component.draft, draft.job != nil, !draft.jobUnshown {"),
                      "and draws KIFF's title, with the job, above its lines")
        let ask = try source("Tafs/Views/ComputerAskCard.swift")
        XCTAssertTrue(ask.contains("if !AppModel.askSignable(frame) { return nil }"), "a computer's ask the same: no heading, no Approve")
        XCTAssertTrue(try source("Tafs/App/AppModel.swift").contains("case .draft(let draft): return !draft.jobUnshown && !draft.namesNoTaf"),
                      "as the model has it, which sends none either")
    }

    private func source(_ path: String) throws -> String {
        try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent(path), encoding: .utf8)
    }
}
