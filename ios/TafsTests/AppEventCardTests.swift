import XCTest
@testable import Tafs

/// Coach's app event card (`AppEventCard`, docs/coach.md): read from tafs cloud's `{type: "app_event", taf_id, version,
/// trigger}`, drawn only from the live dial's stop it names, and answered only `approved` or `declined`.
final class AppEventCardTests: XCTestCase {
    private func card(version: Int? = 2, trigger: String? = "trg_event_1") throws -> SetupComponent {
        var json = #"{"type":"app_event","id":"cmp_1","taf_id":"taf_cloud_1""#
        if let version { json += #","version":\#(version)"# }
        if let trigger { json += #","trigger":"\#(trigger)""# }
        return try JSONDecoder().decode(SetupComponent.self, from: Data((json + "}").utf8))
    }

    private let event = TafsCloud.Knob.Item(id: "trg_event_1", kind: "app_event", label: "New email", words: "Outlook tells tafs when a new email arrives.")

    func testTheCardIsReadWithItsTafVersionAndStop() throws {
        let c = try card()
        XCTAssertEqual(c.type, .appEvent)
        XCTAssertEqual(c.tafID, "taf_cloud_1")
        XCTAssertEqual(c.version, 2)
        XCTAssertEqual(c.trigger, "trg_event_1")
    }

    func testItsStopIsTheLiveDialsOnly() throws {
        let live = TafsCloud.Knob(version: 2, wakes: [event])
        XCTAssertEqual(AppEventCard.stop(of: try card(), on: live), event)
        XCTAssertNil(AppEventCard.stop(of: try card(), on: TafsCloud.Knob(version: 3, wakes: [event])), "a newer dial replaced it")
        XCTAssertNil(AppEventCard.stop(of: try card(version: nil), on: live), "no version to check it against")
        XCTAssertNil(AppEventCard.stop(of: try card(trigger: "trg_event_9"), on: live), "no such stop on the dial")
        XCTAssertNil(AppEventCard.stop(of: try card(trigger: nil), on: live))
        let schedule = TafsCloud.Knob.Item(id: "trg_event_1", kind: "schedule", label: "Every day", words: "At 9")
        XCTAssertNil(AppEventCard.stop(of: try card(), on: TafsCloud.Knob(version: 2, wakes: [schedule])), "only an app event")
    }

    func testItIsAnsweredOnlyApprovedOrDeclined() {
        XCTAssertEqual(AppModel.answerValue(.appEvent, "approved"), .text("approved"))
        XCTAssertEqual(AppModel.answerValue(.appEvent, "declined"), .text("declined"))
        XCTAssertNil(AppModel.answerValue(.appEvent, "yes"))
        XCTAssertNil(AppModel.answerValue(.appEvent, ""))
    }
}
