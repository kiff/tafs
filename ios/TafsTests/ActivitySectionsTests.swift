import XCTest
import SwiftUI
@testable import Tafs

/// Activity as the record, in tafs cloud's sections (tafs#3572), as Android's ActivitySectionReadTest and RecordPagingTest: a
/// section read by the taf's tafs cloud id with its rows as served, the next page by the section's own cursor, a 404 read as
/// no section (Activity keeps its case list), each row once across pages, and a cursor already read never read again.
@MainActor
final class ActivitySectionsTests: XCTestCase {
    private func cloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    private let cases = #"""
    {"kind":"cases","title":"Cases","next":"c2","entries":[
      {"id":"case_1","kind":"case","title":"#41 Anna","subject":"Refund for order 1200","line":"Waiting on you","time":"14:02",
       "day_title":"Today","at":"2026-12-16T13:02:00Z","open":{"screen":"case","taf":"taf_1","case":"case_1"},
       "link":"Answer in Refunds's chat"},
      {"id":"case_2","kind":"case","title":"#40 \u202eBen","time":"Mon","day_title":"Earlier","at":"2026-12-14T09:00:00Z",
       "open":{"screen":"case","taf":"taf_1","case":"case_2"},"subject":7}
    ]}
    """#

    func testASectionIsReadByTheTafsCloudIdWithItsRowsAsServed() async throws {
        let cloud = cloud()
        StubProtocol.responses["GET /v1/tafs/taf_1/activity/sections/cases"] = (200, cases)
        let read = try await cloud.activitySection("taf_1", kind: "cases")
        let section = try XCTUnwrap(read)
        XCTAssertEqual(section.title, "Cases")
        XCTAssertEqual(section.next, "c2")
        let first = section.entries[0]
        XCTAssertEqual(first.title, "#41 Anna")
        XCTAssertEqual(first.subject, "Refund for order 1200")
        XCTAssertEqual(first.line, "Waiting on you")
        XCTAssertEqual(first.dayTitle, "Today")
        XCTAssertEqual(first.time, "14:02")
        XCTAssertEqual(first.open, .init(screen: "case", taf: "taf_1", case: "case_1", door: nil))
        XCTAssertEqual(first.link, "Answer in Refunds's chat")
        XCTAssertEqual(section.entries[1].title, "#40 Ben", "no direction character")
        XCTAssertNil(section.entries[1].subject, "words that aren't text are left out, never the row")
    }

    func testTheNextPageSendsTheSectionsOwnCursor() async throws {
        let cloud = cloud()
        StubProtocol.responses["GET /v1/tafs/taf_1/activity/sections/unknown?cursor=c%2B2"] = (200, #"{"kind":"unknown","title":"Unknown senders","entries":[]}"#)
        let page = try await cloud.activitySection("taf_1", kind: "unknown", cursor: "c+2")
        XCTAssertEqual(page?.title, "Unknown senders")
        XCTAssertEqual(StubProtocol.sent.last?.url?.query, "cursor=c%2B2")
    }

    func testA404IsNoSectionAndAnyOtherFailureThrows() async throws {
        let cloud = cloud()
        StubProtocol.responses["GET /v1/tafs/taf_1/activity/sections/cases"] = (404, #"{"error":"not_found"}"#)
        let none = try await cloud.activitySection("taf_1", kind: "cases")
        XCTAssertNil(none, "an older tafs cloud: Activity keeps its case list")
        StubProtocol.responses["GET /v1/tafs/taf_1/activity/sections/cases"] = (500, #"{"error":"boom"}"#)
        do {
            _ = try await cloud.activitySection("taf_1", kind: "cases")
            XCTFail("a 500 is a failure, said as such")
        } catch {}
    }

    func testEachRowIsDrawnOnceAsItsNewestReadHasIt() {
        typealias S = TafsCloud.ActivitySection
        let a = S.Entry(id: "a", title: "A old", at: "2026-12-16T10:00:00Z")
        let b = S.Entry(id: "b", title: "B", at: "2026-12-16T09:00:00Z")
        let aMoved = S.Entry(id: "a", title: "A new", at: "2026-12-16T11:00:00Z")
        let c = S.Entry(id: "c", title: "C", at: "2026-12-16T08:00:00Z")
        let joined = S.join([S(kind: "cases", entries: [a, b]), S(kind: "cases", entries: [aMoved, c])])
        XCTAssertEqual(joined.map(\.id), ["b", "a", "c"])
        XCTAssertEqual(joined.first { $0.id == "a" }?.title, "A new")
    }

    func testACursorAlreadyReadEndsTheSectionsPaging() {
        typealias S = TafsCloud.ActivitySection
        XCTAssertEqual(RecordSectionsView<EmptyView>.nextCursor([S(next: "c2")], read: []), "c2")
        XCTAssertNil(RecordSectionsView<EmptyView>.nextCursor([S(next: "c2")], read: ["c2"]), "a next sent back as given")
        XCTAssertNil(RecordSectionsView<EmptyView>.nextCursor([S(next: "")], read: []))
        XCTAssertNil(RecordSectionsView<EmptyView>.nextCursor([], read: []))
    }

    func testActivityDrawsTheRecordAndLeavesTheKnocksToTheDoorsPage() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/Views/TafPresentationViews.swift"), encoding: .utf8)
        let start = try XCTUnwrap(src.range(of: "struct TafKnocksPanel: View {"))
        let end = try XCTUnwrap(src.range(of: "struct RetainedRuns: View {"))
        let panel = String(src[start.upperBound..<end.lowerBound])
        XCTAssertTrue(panel.contains("RecordSectionsView("))
        for gone in ["KnockCard(", "HeldReplyCard(", "UnansweredCard("] {
            XCTAssertFalse(panel.contains(gone), "\(gone) is on the door's page, with its buttons")
        }
        let doors = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/Views/DoorsView.swift"), encoding: .utf8)
        for kept in ["KnockCard(", "HeldReplyCard(", "UnansweredCard("] {
            XCTAssertTrue(doors.contains(kept), "\(kept) stays where the owner acts on it")
        }
    }
}
