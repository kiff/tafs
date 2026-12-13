import XCTest
@testable import Tafs

/// "What this taf may do", by kind (design/coach-tool-kinds.md §2, §3): KIFF's `kind`, `tool_class` and `kind_floor` on a
/// drafted Card's grants, read leniently, grouped by kind, each known or guessed, with the kinds the person may pick.
@MainActor
final class ToolKindsTests: XCTestCase {
    private func cards(_ grants: String) throws -> [KIFFClient.DraftCard] {
        let json = #"{"id":"c1","grants":["# + grants + #"],"aggregates":[]}"#
        return [try KIFFClient.decoder.decode(KIFFClient.DraftCard.self, from: Data(json.utf8))]
    }

    func testEachToolIsGroupedByKindKnownOrGuessedWithItsChoicesFromTheFloorUp() throws {
        let rows = ToolKinds.rows(try cards("""
        {"action":"gmail.list","title":"Read your inbox","tool_class":"read","kind_floor":"read"},
        {"action":"gmail.label","title":"Add a label","tool_class":"irreversible","kind_floor":"write"},
        {"action":"gmail.draft","title":"Save a draft reply","tool_class":"write","kind_floor":"write"},
        {"action":"shop.refund","title":"Refund an order","tool_class":"money","kind_floor":"money"},
        {"action":"gmail.trash","title":"Delete a draft","tool_class":"delete","kind_floor":"irreversible","kind":"delete"},
        {"action":"old.tool","title":"No class"}
        """))
        XCTAssertEqual(rows.map(\.action), ["gmail.list", "gmail.label", "gmail.draft", "shop.refund", "gmail.trash"], "a grant with no class isn't drawn")
        let label = try XCTUnwrap(rows.first { $0.action == "gmail.label" })
        XCTAssertEqual(label.sureness, .guessed, "its floor is below its class: guessed")
        XCTAssertEqual(label.choices, [.write, .irreversible, .delete], "one step less strict, or stricter; never a read")
        let draft = try XCTUnwrap(rows.first { $0.action == "gmail.draft" })
        XCTAssertEqual(draft.sureness, .unmarked, "a floor at the class alone says nothing was reviewed")
        XCTAssertEqual(draft.choices, [.write, .irreversible, .delete], "only stricter")
        XCTAssertEqual(rows.first { $0.action == "shop.refund" }?.choices, [.money], "money stays money")
        XCTAssertEqual(rows.first { $0.action == "gmail.trash" }?.kind, .delete, "the Card's own kind")
        XCTAssertEqual(ToolKinds.groups(rows).map(\.kind), [.read, .write, .irreversible, .delete, .money])
    }

    /// Known only on KIFF's own word (`kind_known: true`); anything else isn't.
    func testKnownOnlyWhenKIFFSaysReviewCoversTheTool() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a.r","tool_class":"write","kind_floor":"write","kind_known":true},{"action":"a.s","tool_class":"write","kind_floor":"write","kind_known":"yes"},{"action":"a.t","tool_class":"irreversible","kind_floor":"write","kind_known":false}"#))
        XCTAssertEqual(rows.map(\.sureness), [.known, .unmarked, .guessed])
    }

    func testAKindOfAnotherShapeIsNoneNeverTheDraft() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a.b","tool_class":7,"kind_floor":"write"},{"action":"a.c","tool_class":"write","kind":["x"]}"#))
        XCTAssertEqual(rows.map(\.action), ["a.c"], "a class of another shape is none, and the draft is still read")
        XCTAssertEqual(rows.first?.kind, .write, "a kind of another shape falls back to the class")
    }
}
