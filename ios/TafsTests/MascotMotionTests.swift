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
    @MainActor
    func testHomesLookIsReadWithoutEverFailingHome() throws {
        func home(_ look: String) throws -> TafsCloud.Home {
            try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(#"{"tafs":[],"others":[],"removing":[]\#(look)}"#.utf8))
        }
        XCTAssertNil(try home("").look)
        XCTAssertEqual(try home(#","look":{"mascot_motion":"still"}"#).look?.mascotMotion, .still)
        XCTAssertEqual(try home(#","look":{"mascot_motion":42}"#).look?.mascotMotion, .simple)
        XCTAssertEqual(try home(#","look":"rich""#).look?.mascotMotion, .simple)
    }

    /// `simple`'s sizes by the drawn face, as the shared timing gives them at the button's 46 and the call's 200.
    func testTheTimingScalesWithTheMascotsSize() {
        // By the drawn face: 46 in the 56-point button, 200 in the 220-point call.
        XCTAssertEqual(MascotTiming.floatPoints(MascotTiming.buttonFace), 3, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.floatPoints(MascotTiming.callFace), 8, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.floatPoints(112), 5.143, accuracy: 0.01, "a drawn 112 floats by its face")
        XCTAssertEqual(MascotTiming.floatPoints(23), 1.5, accuracy: 0.001, "below 46, in proportion to 3 at 46")
        XCTAssertEqual(MascotTiming.floatPoints(300), 12, accuracy: 0.001, "above 200, in proportion to 8 at 200")
        XCTAssertEqual(MascotTiming.bouncePoints(MascotTiming.callFace), 14, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.dotPoints(MascotTiming.callFace), 6, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.idleSettleLoops, 3)
        // The drawn shapes the vector pins: the ring's stroke by the drawn width, the glow 1.1 × d solid to 0.55, and the
        // bounce's two beziers.
        XCTAssertEqual(MascotTiming.ringStroke(MascotTiming.buttonFace), 1, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.ringStroke(MascotTiming.callFace), 200.0 / 60, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.glowDiameter, 1.1, accuracy: 0.001)
        XCTAssertEqual(MascotTiming.glowSolidTo, 0.55, accuracy: 0.001)
        let up = MascotTiming.bounceUpCurve, down = MascotTiming.bounceDownCurve
        XCTAssertEqual([up.0, up.1, up.2, up.3], [0.3, 1.6, 0.5, 1])
        XCTAssertEqual([down.0, down.1, down.2, down.3], [0.42, 0, 1, 1])
        XCTAssertEqual(MascotState.allCases.map(\.rawValue), ["idle", "calling", "working", "needs-you", "success"])
    }
}
