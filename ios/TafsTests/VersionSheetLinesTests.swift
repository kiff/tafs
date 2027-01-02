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

    /// A version whose one yes connects an app or a site says each connection in KIFF's own line for it, on top: with none,
    /// or none that reads, the sheet would fall back to each Card's lines, which don't say what's connected, so it takes no
    /// yes. A draft that connects nothing is as before. Plant: drop `connectionsNamed` from `versionInstallable` and the
    /// first two go red.
    func testAVersionThatConnectsSaysEachConnectionInKIFFsLinesOrTakesNoYes() throws {
        let connects = #""connections":[{"grant":"g_post","app":"laposte.fr"}]"#
        let connectionLine = #"{"group":"goes_ahead","category":"connection","words":"Opens laposte.fr, for this taf"}"#
        let unsaid = try draft(",\(kiffLines),\(connects),\"cards\":[\(card)]")
        XCTAssertFalse(unsaid.versionInstallable, "a connection with no line of KIFF's would be signed unseen")
        let cardsOnly = try draft(",\(connects),\"cards\":[\(card)]")
        XCTAssertFalse(cardsOnly.versionInstallable, "each Card's own lines don't say what's connected")
        let said = try draft(#","category_lines":[\#(connectionLine),{"group":"goes_ahead","category":"money","words":"Refund a payment: up to 50 each"}],"# + connects + ",\"cards\":[\(card)]")
        XCTAssertTrue(said.connectionsNamed)
        XCTAssertTrue(said.versionInstallable, "the connection said in KIFF's line: the yes stands")
        XCTAssertTrue(try draft(",\(kiffLines),\"cards\":[\(card)]").versionInstallable, "connecting nothing needs no such line")
    }

    func testASheetThatWouldDrawNothingTakesNoYes() throws {
        XCTAssertFalse(try draft(",\"cards\":[]").versionInstallable, "nothing drawn, no yes")
        XCTAssertFalse(try draft("").versionInstallable, "no Cards read at all")
        XCTAssertFalse(try draft(#","category_lines":[],"cards":[]"#).versionInstallable)
    }
}
