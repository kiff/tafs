// Not on the Mac: Live Activities are unavailable to a Mac Catalyst build.
#if !targetEnvironment(macCatalyst)
import XCTest
@testable import Tafs

/// Needs you on CarPlay's dashboard (design/carplay-redesign-mockup, frame 5): the held Live Activity's small family, from
/// the same fail-closed state as the lock screen (tafs#3416). The car isn't a private screen, so nothing comes back into the
/// activity: no taf, no kind, no app, and no second activity for the car.
final class CarDashboardTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()
    private func read(_ path: String) throws -> String {
        try String(contentsOf: Self.repo.appendingPathComponent(path), encoding: .utf8)
    }

    /// The small family draws only the state's title and its countdown.
    func testTheDashboardDrawsOnlyTheFailClosedState() throws {
        let shared = try read("ios/Shared/HeldActivity.swift")
        let start = try XCTUnwrap(shared.range(of: "    var small: some View {"))
        let end = try XCTUnwrap(shared.range(of: "\n    }\n", range: start.upperBound..<shared.endIndex))
        let small = String(shared[start.lowerBound..<end.upperBound])
        XCTAssertTrue(small.contains("Text(state.title)"))
        XCTAssertTrue(small.contains("state.expiresAt"))
        // The only state it reads: a taf's name, a kind's words, the app's or any other line put in the car family fails here.
        let reads = Set(small.components(separatedBy: "state.").dropFirst().map { String($0.prefix { $0.isLetter }) })
        XCTAssertEqual(reads, ["title", "expiresAt"])
        for word in ["Words.", "CarLines", "kind", "taf", "vendor", "app"] {
            XCTAssertFalse(small.contains(word), word)
        }
        // The family picks `small` or the lock screen's `full`, nothing else.
        XCTAssertTrue(shared.contains("if family == .small { view.small } else { view.full }"))
    }

    /// The car's dashboard takes the same activity, with the small family added; the car starts none of its own.
    func testTheCarStartsNoActivityOfItsOwn() throws {
        let widget = try read("ios/TafsWidgets/TafsWidgets.swift")
        XCTAssertTrue(widget.contains("        if #available(iOS 18.0, *) {\n            return supplementalActivityFamilies([.small])\n        } else {\n            return self\n        }"))
        // On the held activity's own configuration, once: the call's activity gets no car family.
        XCTAssertEqual(widget.components(separatedBy: ".onCarDashboard()").count - 1, 1)
        let held = try XCTUnwrap(widget.range(of: "struct HeldActivityWidget: Widget {"))
        let call = try XCTUnwrap(widget.range(of: "struct CallActivityWidget: Widget {"))
        let mark = try XCTUnwrap(widget.range(of: ".onCarDashboard()"))
        XCTAssertTrue(held.upperBound < mark.lowerBound && mark.upperBound < call.lowerBound, "on the held activity")
        let car = try read("ios/Tafs/CarPlay/CarScene.swift")
        XCTAssertFalse(car.contains("Activity"), "no Live Activity is started or updated from the car")
        // One activity type for a hold, started in one place: a second one (a car-only activity) would show on the lock
        // screen too.
        let attributes = try read("ios/Shared/HeldActivity.swift").components(separatedBy: ": ActivityAttributes").count - 1
        XCTAssertEqual(attributes, 1)
    }
}
#endif
