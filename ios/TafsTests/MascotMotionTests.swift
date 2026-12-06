import XCTest
@testable import Tafs

/// The mascot's motion (`mascot_motion`, served on Home's `look`): read leniently, `simple` by default, `still` under the
/// device's Reduce Motion whatever is served, and `simple`'s timing at the shared sizes.
final class MascotMotionTests: XCTestCase {
    func testTheServedValueIsReadLenientlyAndSimpleByDefault() {
        XCTAssertEqual(MascotMotion(served: nil), .simple)
        XCTAssertEqual(MascotMotion(served: ""), .simple)
        XCTAssertEqual(MascotMotion(served: "fancy"), .simple, "an unknown value is simple")
        XCTAssertEqual(MascotMotion(served: " STILL "), .still)
        XCTAssertEqual(MascotMotion(served: "rich"), .rich)
    }

    func testReduceMotionIsAlwaysStillAndRichMovesAsSimpleUntilBuilt() {
        for served in [MascotMotion.simple, .rich, .still] { XCTAssertEqual(served.shown(reduceMotion: true), .still, "\(served)") }
        XCTAssertEqual(MascotMotion.simple.shown(reduceMotion: false), .simple)
        XCTAssertEqual(MascotMotion.rich.shown(reduceMotion: false), .simple, "rich isn't built here: its floor, simple")
        XCTAssertEqual(MascotMotion.still.shown(reduceMotion: false), .still)
    }

    /// Home's look: absent is no look (the app moves it simple); one of another shape is no look either, never a failed Home.
    func testHomesLookIsReadWithoutEverFailingHome() throws {
        func home(_ look: String) throws -> TafsCloud.Home {
            try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(#"{"tafs":[],"others":[],"removing":[]\#(look)}"#.utf8))
        }
        XCTAssertNil(try home("").look)
        XCTAssertEqual(try home(#","look":{"mascot_motion":"still"}"#).look?.mascotMotion, .still)
        XCTAssertEqual(try home(#","look":{"mascot_motion":42}"#).look?.mascotMotion, .simple)
        XCTAssertEqual(try home(#","look":"rich""#).look?.mascotMotion, .simple)
    }

    /// `simple`'s sizes in proportion to the mascot, as the shared timing gives them at 56 and 220 points.
    func testTheTimingScalesWithTheMascotsSize() {
        XCTAssertEqual(MascotTiming.floatPoints(56), 3, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.floatPoints(220), 8, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.bouncePoints(220), 14, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.dotPoints(220), 6, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.idleSettleLoops, 3)
        XCTAssertEqual(MascotState.allCases.map(\.rawValue), ["idle", "calling", "working", "needs-you", "success"])
    }
}
