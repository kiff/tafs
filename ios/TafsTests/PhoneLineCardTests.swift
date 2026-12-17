import XCTest
@testable import Tafs

/// Coach's proposed phone line (`phone_line`), tafs cloud's own card, as Android draws it: read whole, its taf of another shape
/// never sinking it, and its route one the app opens.
@MainActor
final class PhoneLineCardTests: XCTestCase {
    private static let waiting = #"""
    {"type":"phone_line","id":"phone-line-taf1","taf":{"id":"taf1","name":"Leads"},"last4":"4321","credits":30,
     "expires":"2026-12-18T10:00:00Z","route":"taf/taf1/setup/starts-when",
     "words":{"title":"A phone line for Leads","line":"A local number that answers calls, 30 credits a month.","open":"Set it up"}}
    """#

    /// The served card reads whole: its kind, its words and its route. Its `taf` is `{id, name}`, not a hand-over's, and reads
    /// as none instead of leaving the card out.
    func testTheServedCardReadsWithItsWordsAndRoute() throws {
        let c = try SetupTests.component(Self.waiting)
        XCTAssertEqual(c.type, .phoneLine)
        XCTAssertNil(c.taf, "a taf of another shape is none, never the card unread")
        let line = try XCTUnwrap(c.phoneLine)
        XCTAssertEqual(line.title, "A phone line for Leads")
        XCTAssertEqual(line.line, "A local number that answers calls, 30 credits a month.")
        XCTAssertEqual(line.open, "Set it up")
        XCTAssertEqual(line.route, "taf/taf1/setup/starts-when")
    }

    /// The route tafs cloud names is a screen the app map knows: the button opens the taf's doors step.
    func testItsRouteIsOneTheAppOpens() throws {
        let route = try XCTUnwrap(try SetupTests.component(Self.waiting).phoneLine?.route)
        XCTAssertNotNil(AppRoute.match(route), route)
    }

    /// Answered (claimed or lapsed), tafs cloud sends no route: the card keeps its words and has no button.
    func testAnAnsweredCardHasNoRoute() throws {
        let answered = Self.waiting.replacingOccurrences(of: #""route":"taf/taf1/setup/starts-when","#, with: "")
        let line = try XCTUnwrap(try SetupTests.component(answered).phoneLine)
        XCTAssertNil(line.route)
    }

    /// Words that aren't whole draw no card, never one in the app's own words; the card itself still reads.
    func testACardWithoutItsTitleOrLineDrawsNothing() throws {
        for drop in [#""title":"A phone line for Leads","#, #","line":"A local number that answers calls, 30 credits a month.""#] {
            let c = try SetupTests.component(Self.waiting.replacingOccurrences(of: drop, with: ""))
            XCTAssertEqual(c.type, .phoneLine)
            XCTAssertNil(c.phoneLine, drop)
        }
        let blank = try SetupTests.component(Self.waiting.replacingOccurrences(of: "A phone line for Leads", with: "  "))
        XCTAssertNil(blank.phoneLine, "a blank title is none")
    }

    /// A hand-over's taf still reads as before; only another shape reads as none.
    func testAHandOversTafStillReads() throws {
        let c = try SetupTests.component(#"{"type":"result","id":"r","taf":{"agent":"refunds","name":"Refunds"}}"#)
        XCTAssertEqual(c.taf?.agent, "refunds")
        XCTAssertEqual(c.taf?.name, "Refunds")
        XCTAssertNil(c.phoneLine, "another kind is no phone line")
    }
}
