import XCTest
@testable import Tafs

/// A draft's lines as KIFF serves them (`lines`, design/card-lines.md, cloud#733), read leniently and grouped in the
/// approval's order (design/card-lines-apple-mockup).
@MainActor
final class CardLinesTests: XCTestCase {
    private func draft(_ lines: String) throws -> KIFFClient.AgentDraft {
        let json = #"{"id":"d1","agent_id":"a1","status":"draft","version":"v1","lines":\#(lines)}"#
        return try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
    }

    func testTheLinesAreReadInTheApprovalsOrderAndABrokenLineIsLeftOutNeverTheDraft() throws {
        let d = try draft(#"""
        [{"group":"cant","category":"money","words":"Pay or place an order"},
         {"group":"goes_ahead","category":"read","words":"Read product pages"},
         {"group":"goes_ahead","category":"search","words":"Search a shop's box"},
         {"group":"hands_to_you","category":"identity","words":"Signing in to a shop"},
         {"group":"later","category":"read","words":"x"},
         {"group":"asks_first","category":"","words":"y"},
         {"group":"asks_first","category":"unclear"},
         42]
        """#)
        let groups = try XCTUnwrap(d.mayDo).groups
        XCTAssertEqual(groups.map(\.0), [.goesAhead, .handsToYou, .cant], "only groups with a line, in order")
        XCTAssertEqual(groups[0].1.map(\.words), ["Read product pages", "Search a shop's box"])
        XCTAssertEqual(groups[0].1.map(\.category), ["read", "search"])
    }

    func testADraftWithNoLinesOrLinesOfAnotherShapeIsDrawnFromItsCards() throws {
        let none = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v1"}"#.utf8))
        XCTAssertNil(none.mayDo)
        XCTAssertEqual(try draft(#""not a list""#).mayDo?.isEmpty, true)
        XCTAssertEqual(try draft("[]").mayDo?.isEmpty, true)
    }

    func testADraftDrawnByItsLinesAloneCountsAsDrawnAtItsVersionAndNoneDrawnNever() throws {
        var d = try draft(#"[{"group":"goes_ahead","category":"read","words":"Read product pages"}]"#)
        XCTAssertTrue(d.lines.isEmpty, "no Cards: only KIFF's lines are drawn")
        XCTAssertTrue(AppModel.cardDrawn(d, shownDraft: "v1"))
        XCTAssertFalse(AppModel.cardDrawn(d, shownDraft: "v2"), "another version than the one shown")
        d.mayDo = KIFFClient.AgentDraft.MayDoLines([])
        XCTAssertFalse(AppModel.cardDrawn(d, shownDraft: "v1"), "nothing drawn")
    }
}
