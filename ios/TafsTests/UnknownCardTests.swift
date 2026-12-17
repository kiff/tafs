import XCTest
@testable import Tafs

/// A card of a kind this app can't draw is kept, so the chat says where to answer it, never nothing (as Android's
/// `UnknownCard`, tafs#3607); its `expires` is read for its answer-by time, and one that doesn't read is none.
@MainActor
final class UnknownCardTests: XCTestCase {
    private func component(_ json: String) throws -> SetupComponent {
        try JSONDecoder().decode(SetupComponent.self, from: Data(json.utf8))
    }

    func testAKindThisAppDoesntKnowIsKeptWithItsTime() throws {
        let c = try component(#"{"type":"taf_newer_thing","id":"c9","expires":"2026-12-17T08:30:00Z"}"#)
        XCTAssertEqual(c.type, .other)
        XCTAssertEqual(c.id, "c9")
        XCTAssertEqual(c.expires, ISO8601DateFormatter().date(from: "2026-12-17T08:30:00Z"))
        let fractional = try component(#"{"type":"x","id":"c8","expires":"2026-12-17T08:30:00.250Z"}"#)
        XCTAssertNotNil(fractional.expires)
    }

    func testATimeThatDoesntReadIsNoneAndTheCardStays() throws {
        let c = try component(#"{"type":"taf_newer_thing","id":"c9","expires":"soon"}"#)
        XCTAssertEqual(c.type, .other)
        XCTAssertNil(c.expires)
        XCTAssertNil(try component(#"{"type":"taf_newer_thing","id":"c9","expires":7}"#).expires)
        XCTAssertNil(try component(#"{"type":"taf_newer_thing","id":"c9"}"#).expires)
    }

    func testKnownKindsReadAsBeforeAndTheMarkerIsNeverServed() throws {
        XCTAssertEqual(try component(#"{"type":"knob","id":"k1"}"#).type, .knob)
        XCTAssertEqual(try component(#"{"type":"sign_in","id":"s1"}"#).type, .signIn)
        XCTAssertEqual(try component(#"{"type":"app_event","id":"a1"}"#).type, .appEvent)
        XCTAssertEqual(try component(#"{"type":"_other","id":"o1"}"#).type, .other)
        XCTAssertThrowsError(try component(#"{"type":7,"id":"n1"}"#), "a type that isn't text doesn't read")
    }

    /// The chat draws it while unanswered only, and it never waits in Needs you (the app can't answer it).
    func testTheChatDrawsItWhileUnansweredAndNeedsYouLeavesItOut() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let view = try String(contentsOf: root.appendingPathComponent("Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("case .other: if model.setupThread.answer(to: c.id) == nil { OtherDeviceCard(component: c) }"))
        let model = try String(contentsOf: root.appendingPathComponent("Tafs/Model/SetupComponent.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("private static let needsOwner: Set<SetupComponent.Kind> = [.confirm, .questions, .approval, .signIn, .drive]"))
    }
}
