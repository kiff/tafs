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
        XCTAssertEqual(MascotState.allCases.map(\.rawValue), ["idle", "calling", "working", "needs-you", "success"])
    }

    /// The body's own motion is the shared vector's, sample for sample (`vectors/mascot-motion.json` `body.states.*.samples`,
    /// written by `scripts/mascot_body.py`): each state's pose at each sampled time, its pivot and its loop. A plant on any
    /// value fails here, as it fails on Android's and the desktops' tests.
    func testTheBodyMovesAsTheSharedVectorSays() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: repo.appendingPathComponent("vectors/mascot-motion.json"))) as? [String: Any])
        let body = try XCTUnwrap(root["body"] as? [String: Any])
        let states = try XCTUnwrap(body["states"] as? [String: [String: Any]])
        let names: [String: MascotState] = ["idle": .idle, "calling": .calling, "working": .working, "needs_you": .needsYou, "success": .success]
        XCTAssertEqual(Set(states.keys), Set(names.keys))
        for (name, state) in names {
            let spec = try XCTUnwrap(states[name], name)
            let pivot = try XCTUnwrap(spec["pivot"] as? [Double], name)
            XCTAssertEqual(MascotBody.pivot(state).x, pivot[0], accuracy: 0.000_01, name)
            XCTAssertEqual(MascotBody.pivot(state).y, pivot[1], accuracy: 0.000_01, name)
            let samples = try XCTUnwrap(spec["samples"] as? [[Double]], name)
            XCTAssertFalse(samples.isEmpty, name)
            for sample in samples {
                let pose = MascotBody.pose(state, sample[0] / 1000)
                let at = "\(name) at \(sample[0]) ms"
                XCTAssertEqual(pose.dx, sample[1], accuracy: 0.000_01, at)
                XCTAssertEqual(pose.dy, sample[2], accuracy: 0.000_01, at)
                XCTAssertEqual(pose.sx, sample[3], accuracy: 0.000_01, at)
                XCTAssertEqual(pose.sy, sample[4], accuracy: 0.000_01, at)
                XCTAssertEqual(pose.rot, sample[5], accuracy: 0.000_01, at)
            }
        }
        // Idle's three breaths and Success's one jump end on their still; the others loop.
        XCTAssertTrue(MascotBody.moves(.idle, 9.5)); XCTAssertFalse(MascotBody.moves(.idle, 9.6))
        XCTAssertTrue(MascotBody.moves(.success, 1.9)); XCTAssertFalse(MascotBody.moves(.success, 2.0))
        XCTAssertTrue(MascotBody.moves(.calling, 600))
        XCTAssertEqual(MascotBody.pose(.idle, 9.6).dy, 0, accuracy: 0.000_01, "Idle ends at rest")
    }

    /// The look is the floating, breathing mascot with its rings, dots and glow (as built before the body motion); the body's own
    /// motion is drawn only with tafs cloud's `rich` (`TAFS_MASCOT_MOTION`), never by default, and then in place of the float.
    func testTheBodyMovesOnlyWithRichAndTheFloatStaysTheDefault() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let view = try String(contentsOf: repo.appendingPathComponent("ios/Tafs/Design/MascotView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("motion == .rich && motion.shown(reduceMotion: reduceMotion) == .simple && onScreen && scenePhase == .active"),
                      "the body moves only with rich")
        XCTAssertTrue(view.contains("                picture\n                    .offset(y: offsetY)\n                    .scaleEffect(moving && phase ? MascotTiming.breatheScale : 1)"),
                      "otherwise the float and the breathing, as before")
        XCTAssertTrue(view.contains("if moving, state == .calling { rings }"), "the call's rings")
        XCTAssertEqual(MascotMotion(served: nil), .simple, "unset is simple: the float, never the body")
    }
}
