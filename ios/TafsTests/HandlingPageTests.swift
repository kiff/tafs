import XCTest
@testable import Tafs

/// The running list's full page and the chat's one line, as tafs cloud serves them (docs/chat.md › The full page): its
/// groups and titles as sent, each row's `open`, paging by `next`, and `handling_count`. As the Mac's `HandlingPageTests`.
final class HandlingPageTests: XCTestCase {
    private typealias Page = TafsCloud.HandlingPage

    /// tafs cloud's first page, as its contract writes it (`taf-handling.json`).
    private let needYou = #"""
    {"groups": [{"group": "need_you", "title": "Needs you", "items": [{"item": "c-1", "kind": "case", "state": "waiting_on_you",
      "line": "Needs you", "since": "2026-10-24T09:00:00.000Z", "door": "Email",
      "open": {"screen": "case", "taf": "taf-a", "case": "c-1"}}]}]}
    """#

    func testThePageReadsEachGroupAndRowAsServedAndWhatEachRowOpens() throws {
        let page = try XCTUnwrap(Page.read(Data(needYou.utf8)))
        XCTAssertEqual(page.sections.map(\.group), [.needYou])
        XCTAssertEqual(page.sections.first?.title, "Needs you")
        let row = try XCTUnwrap(page.sections.first?.rows.first)
        XCTAssertEqual(row.item, "c-1")
        XCTAssertEqual(row.state, .waitingOnYou)
        XCTAssertEqual(row.line, "Needs you")
        XCTAssertEqual(row.door, "Email")
        XCTAssertEqual(row.open, .caseItem(taf: "taf-a", id: "c-1"))
        XCTAssertNil(page.next, "the last page")
    }

    func testAClosedCaseIsDrawnByItsServedLineInItsGroup() throws {
        let closed = #"{"groups":[{"group":"today","title":"Heute","items":[{"item":"c-1","kind":"case","state":"closed","line":"Geschlossen","door":"E-Mail","open":{"screen":"case","taf":"taf-a","case":"c-1"}}]}]}"#
        let page = try XCTUnwrap(Page.read(Data(closed.utf8)))
        XCTAssertEqual(page.sections.map(\.title), ["Heute"])
        XCTAssertEqual(page.sections.first?.rows.first?.state, .other)
        XCTAssertEqual(page.sections.first?.rows.first?.line, "Geschlossen")
    }

    func testARunOpensItsActivityAndAnOpenThisAppCantFollowIsNone() throws {
        let body = #"""
        {"groups":[{"group":"this_week","title":"This week","items":[
          {"item":"r-1","kind":"run","state":"working","line":"Working","open":{"screen":"activity","taf":"taf-a","run":"r-1"}},
          {"item":"r-2","kind":"run","state":"working","line":"Working","open":{"screen":"somewhere","taf":"taf-a","run":"r-2"}},
          {"item":"r-3","kind":"run","state":"working","line":"Working","open":{"screen":"activity","run":"r-3"}}]}],"next":"cur 1"}
        """#
        let page = try XCTUnwrap(Page.read(Data(body.utf8)))
        XCTAssertEqual(page.sections.first?.rows.map(\.open), [.run(taf: "taf-a", id: "r-1"), nil, nil])
        XCTAssertEqual(page.next, "cur 1")
    }

    func testAGroupWithNoTitleOrNoDrawableRowIsNotDrawnAndABodyThatIsntAPageIsNone() throws {
        let body = #"{"groups":[{"group":"today","items":[{"item":"c-1","kind":"case","line":"x"}]},{"group":"earlier","title":"Earlier","items":[{"kind":"case"}]}]}"#
        XCTAssertEqual(Page.read(Data(body.utf8))?.sections, [])
        XCTAssertNil(Page.read(Data("[]".utf8)))
        XCTAssertNil(Page.read(Data("not json".utf8)))
    }

    func testTheRouteEscapesTheTafAndCursorAndKeepsTheLimitInRange() {
        // Every list pages at 20: tafs cloud serves 1–20, and 20 when none is asked.
        XCTAssertEqual(Page.path(taf: "taf a", cursor: nil), "/v1/tafs/taf%20a/handling?limit=20")
        XCTAssertEqual(Page.path(taf: "t/1", cursor: "a&b=c", limit: 99), "/v1/tafs/t%2F1/handling?cursor=a%26b%3Dc&limit=20")
        XCTAssertEqual(Page.path(taf: "t", cursor: nil, limit: 0), "/v1/tafs/t/handling?limit=1")
    }

    func testALaterPageContinuesItsGroupAndDrawsNoItemTwice() throws {
        let first = try XCTUnwrap(Page.read(Data(#"{"groups":[{"group":"today","title":"Today","items":[{"item":"a","kind":"case","line":"x"}]}],"next":"n"}"#.utf8)))
        let later = try XCTUnwrap(Page.read(Data(#"{"groups":[{"group":"today","title":"Today","items":[{"item":"a","kind":"case","line":"x"},{"item":"b","kind":"case","line":"y"}]},{"group":"earlier","title":"Earlier","items":[{"item":"c","kind":"run","line":"z"}]}]}"#.utf8)))
        let both = first.appending(later)
        XCTAssertEqual(both.sections.map(\.title), ["Today", "Earlier"])
        XCTAssertEqual(both.sections.first?.rows.map(\.item), ["a", "b"])
        XCTAssertNil(both.next)
    }

    func testTheChatsLineIsTafsCloudsCountWrittenWhole() {
        let body = #"{"handling_count":{"open":11,"need_you":2,"line":"Handling 11 · 2 need you"}}"#
        XCTAssertEqual(TafsCloud.HandlingCount.read(Data(body.utf8)), TafsCloud.HandlingCount(open: 11, needYou: 2, line: "Handling 11 · 2 need you"))
        XCTAssertNil(TafsCloud.HandlingCount.read(Data(#"{"handling_count":{"open":1,"need_you":2}}"#.utf8)), "more need you than open")
        XCTAssertNil(TafsCloud.HandlingCount.read(Data(#"{"handling_count":{"open":-1,"need_you":0}}"#.utf8)))
        // A true is never a count of one, nor false zero, nor a fraction a count.
        XCTAssertNil(TafsCloud.HandlingCount.read(Data(#"{"handling_count":{"open":true,"need_you":0}}"#.utf8)), "true isn't 1")
        XCTAssertNil(TafsCloud.HandlingCount.read(Data(#"{"handling_count":{"open":3,"need_you":false}}"#.utf8)), "false isn't 0")
        XCTAssertNil(TafsCloud.HandlingCount.read(Data(#"{"handling_count":{"open":2.5,"need_you":0}}"#.utf8)), "not whole")
        XCTAssertEqual(TafsCloud.HandlingCount.read(Data(#"{"handling_count":{"open":3,"need_you":1,"line":7}}"#.utf8)),
                       TafsCloud.HandlingCount(open: 3, needYou: 1, line: nil), "a line that isn't words is none; the count stands")
        XCTAssertNil(TafsCloud.HandlingCount.read(Data("{}".utf8)))
    }
}
