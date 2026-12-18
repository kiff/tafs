import XCTest
@testable import Tafs

/// A draft's lines as KIFF serves them (`lines`, design/card-lines.md, cloud#733), read whole or not at all and grouped
/// in the approval's order (design/card-lines-apple-mockup).
@MainActor
final class CardLinesTests: XCTestCase {
    private func draft(_ lines: String, key: String = "category_lines") throws -> KIFFClient.AgentDraft {
        let json = #"{"id":"d1","agent_id":"a1","status":"draft","version":"v1",""# + key + #"":\#(lines)}"#
        return try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
    }

    /// KIFF serves the lines as `category_lines`; an older KIFF's `lines` is read only when the new key is absent.
    func testTheLinesAreReadFromCategoryLinesAndAnOlderKIFFsLinesOnlyWithout() throws {
        let line = #"[{"group":"goes_ahead","category":"read","words":"Read product pages"}]"#
        XCTAssertEqual(try draft(line).mayDo?.lines.map(\.words), ["Read product pages"], "category_lines")
        XCTAssertEqual(try draft(line, key: "lines").mayDo?.lines.map(\.words), ["Read product pages"], "an older KIFF's lines")
        let both = #"{"id":"d1","agent_id":"a1","status":"draft","version":"v1","category_lines":[{"group":"cant","category":"money","words":"Pay"}],"lines":[{"group":"goes_ahead","category":"read","words":"Read"}]}"#
        let d = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(both.utf8))
        XCTAssertEqual(d.mayDo?.lines.map(\.words), ["Pay"], "the new key wins")
        // A category_lines that doesn't read keeps none, and never falls back to an older lines beside it.
        let bad = #"{"id":"d1","agent_id":"a1","status":"draft","version":"v1","category_lines":[{"group":"later","category":"read","words":"x"}],"lines":[{"group":"goes_ahead","category":"read","words":"Read"}]}"#
        XCTAssertEqual(try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(bad.utf8)).mayDo?.isEmpty, true, "no fallback")
    }

    func testTheLinesAreReadInTheApprovalsOrder() throws {
        let d = try draft(#"""
        [{"group":"cant","category":"money","words":"Pay or place an order"},
         {"group":"goes_ahead","category":"read","words":"Read product pages"},
         {"group":"goes_ahead","category":"search","words":"Search a shop's box"},
         {"group":"hands_to_you","category":"identity","words":"Signing in to a shop"}]
        """#)
        let groups = try XCTUnwrap(d.mayDo).groups
        XCTAssertEqual(groups.map(\.0), [.goesAhead, .handsToYou, .cant], "only groups with a line, in order")
        XCTAssertEqual(groups[0].1.map(\.words), ["Read product pages", "Search a shop's box"])
        XCTAssertEqual(groups[0].1.map(\.category), ["read", "search"])
    }

    /// One line that doesn't read (a group KIFF doesn't name, no category, no words, not an object) and none are kept: the
    /// approval draws the Cards' lines, never a list with a permission missing. The draft still reads.
    func testOneLineThatDoesntReadKeepsNoneAndTheDraftStillReads() throws {
        let good = #"{"group":"goes_ahead","category":"read","words":"Read product pages"}"#
        for bad in [#"{"group":"later","category":"read","words":"x"}"#, #"{"group":"asks_first","category":"","words":"y"}"#,
                    #"{"group":"asks_first","category":"unclear"}"#, "42"] {
            let d = try draft("[\(good),\(bad)]")
            XCTAssertEqual(d.mayDo?.isEmpty, true, bad)
            XCTAssertEqual(d.id, "d1", "the draft still reads")
        }
        XCTAssertEqual(try draft("[\(good)]").mayDo?.lines.count, 1)
    }

    /// With picks, the preview is what's signed: the approval draws only its lines, never the un-picked draft's groups.
    func testTheApprovalDrawsOnlyWhatsSignedsLines() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(src.contains("if let mayDo = shown.mayDo, !mayDo.isEmpty {"))
        XCTAssertFalse(src.contains("shown.mayDo ?? draft.mayDo"))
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
