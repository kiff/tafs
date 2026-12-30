import XCTest
@testable import Tafs

/// A version's sheet draws what its yes signs in KIFF's words (as the Mac's since v0.1-32, Android's and Windows'): KIFF's
/// lines by category when the draft carries them, what goes away and what stays as before said there; each Card's own lines
/// only where it carries none. A version that takes a Card away with none of KIFF's lines, or that would draw nothing, takes
/// no yes.
@MainActor
final class VersionSheetLinesTests: XCTestCase {
    private func draft(_ fields: String) throws -> KIFFClient.AgentDraft {
        try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self,
            from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v2","label":"Deliveries"\#(fields)}"#.utf8))
    }

    private let card = #"{"id":"c1","grants":[{"action":"stripe_refund","title":"Refund a payment"}],"lines":["Refund a payment"]}"#
    private let kiffLines = #""category_lines":[{"group":"goes_ahead","category":"money","words":"Refund a payment: up to 50 each"}]"#

    func testKIFFsLinesAreDrawnWhereTheDraftCarriesThem() throws {
        let worded = try draft(",\(kiffLines),\"cards\":[\(card)]")
        XCTAssertTrue(worded.versionSheetUsesKIFFLines, "KIFF's lines by category, as the approval card draws them")
        XCTAssertTrue(worded.versionInstallable)

        let cardsOnly = try draft(",\"cards\":[\(card)]")
        XCTAssertFalse(cardsOnly.versionSheetUsesKIFFLines, "no lines of KIFF's: each Card's own lines")
        XCTAssertTrue(cardsOnly.versionInstallable)
    }

    func testAVersionThatTakesACardAwayIsSaidInKIFFsLinesOrTakesNoYes() throws {
        let retires = #""retires":[{"id":"c9","current":{"id":"c9","grants":[{"action":"stripe_refund","title":"Refund a payment"}]}}]"#
        let said = try draft(",\(kiffLines),\"cards\":[\(card)],\(retires)")
        XCTAssertTrue(said.versionInstallable, "what goes is said in KIFF's lines: the yes stands")

        let unsaid = try draft(",\"cards\":[\(card)],\(retires)")
        XCTAssertFalse(unsaid.versionInstallable, "a Card taken away with none of KIFF's lines would show nothing of what goes")
    }

    func testASheetThatWouldDrawNothingTakesNoYes() throws {
        XCTAssertFalse(try draft(",\"cards\":[]").versionInstallable, "nothing drawn, no yes")
        XCTAssertFalse(try draft("").versionInstallable, "no Cards read at all")
        XCTAssertFalse(try draft(#","category_lines":[],"cards":[]"#).versionInstallable)
    }
}
