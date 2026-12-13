import XCTest
@testable import TafsWatch

/// Talk first on the watch (`design/watch-talk-mockup`, frames 0, 0b and 0d; the owner's (b), 13 Dec): pins and the tafs
/// talked to lately, kept on the watch as ids only.
final class WatchPinsTests: XCTestCase {
    private let a = WatchTaf(id: "t_a", name: "Front desk", line: nil, halted: false)
    private let b = WatchTaf(id: "t_b", name: "Inbox", line: nil, halted: false)
    private let c = WatchTaf(id: "t_c", name: "Invoices", line: nil, halted: false)
    private let stopped = WatchTaf(id: "t_h", name: "Halted", line: nil, halted: true)

    func testPinAndUnpinKeepFourInTheirOrder() {
        XCTAssertEqual(WatchPins.toggled("t_a", in: []), ["t_a"])
        XCTAssertEqual(WatchPins.toggled("t_a", in: ["t_a", "t_b"]), ["t_b"], "pinned again is unpinned")
        XCTAssertEqual(WatchPins.toggled("t_e", in: ["t_a", "t_b", "t_c", "t_d"]), ["t_b", "t_c", "t_d", "t_e"], "the oldest pin goes past four")
        XCTAssertEqual(WatchPins.toggled("", in: ["t_a"]), ["t_a"])
    }

    func testTalkedToLatelyIsNewestFirstEachOnce() {
        XCTAssertEqual(WatchPins.talked("t_b", in: ["t_a", "t_b"]), ["t_b", "t_a"])
        XCTAssertEqual(WatchPins.talked("t_e", in: ["t_a", "t_b", "t_c", "t_d"]), ["t_e", "t_a", "t_b", "t_c"])
    }

    /// Frame 0: the pinned tafs, in their order; frame 0b: with none, up to two talked to lately; a halted or gone taf is left out.
    func testCoachsHomeListsThePinnedTafsElseTwoTalkedToLately() {
        let pinned = WatchPins.first(tafs: [a, b, c, stopped], pins: ["t_c", "t_h", "t_gone", "t_a"], lately: ["t_b"])
        XCTAssertEqual(pinned.tafs.map(\.id), ["t_c", "t_a"])
        XCTAssertTrue(pinned.pinned)
        let lately = WatchPins.first(tafs: [a, b, c], pins: [], lately: ["t_b", "t_gone", "t_c", "t_a"])
        XCTAssertEqual(lately.tafs.map(\.id), ["t_b", "t_c"])
        XCTAssertFalse(lately.pinned)
        XCTAssertTrue(WatchPins.first(tafs: [a], pins: [], lately: []).tafs.isEmpty, "neither: Coach's home as before")
    }

    func testTheListsAreIdsOnlyAndGoAtSignOut() {
        let defaults = UserDefaults(suiteName: "WatchPinsTests")!
        defaults.removePersistentDomain(forName: "WatchPinsTests")
        WatchPins.noteTalked("t_a", defaults: defaults)
        WatchPins.noteTalked("t_b", defaults: defaults)
        XCTAssertEqual(defaults.string(forKey: WatchPins.latelyKey), "t_b,t_a")
        defaults.set("t_a", forKey: WatchPins.pinsKey)
        WatchPins.forget(defaults: defaults)
        XCTAssertNil(defaults.string(forKey: WatchPins.pinsKey))
        XCTAssertNil(defaults.string(forKey: WatchPins.latelyKey))
    }
}
