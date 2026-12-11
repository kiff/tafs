import XCTest

/// The call made small (`design/voice-f-mockup`, "During the call, made small"), tapped as the person would: the chevron
/// makes the call a bar over the taf's chat, the call goes on, Talk is hidden, Mute turns to Unmute and the status reads
/// Muted, and a tap on the bar opens the call screen again, still muted, with Unmute under the status. The sample's call
/// stands in for a taf's. Nothing is read or sent.
final class VoiceCallSmallUITests: TafsUITestCase {
    @MainActor
    func testTheChevronMakesTheCallABarThatMutesAndOpensAgain() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-voice", "YES", "-call", "YES"]
        launch(app)

        let small = app.buttons["voice-call.small"]
        XCTAssertTrue(small.waitForExistence(timeout: 30), "the call screen, with its chevron")
        small.tap()
        let bar = app.descendants(matching: .any)["voice-call.bar"]
        XCTAssertTrue(bar.waitForExistence(timeout: 10), "made small: the bar over the chat")
        XCTAssertFalse(app.buttons["voice-call.small"].exists, "the call screen is closed")
        XCTAssertFalse(app.descendants(matching: .any)["voice-talk"].exists, "Talk hidden while the call is on")
        XCTAssertTrue(app.descendants(matching: .any)["chat-field"].exists, "typing stays on")

        let mute = app.buttons["voice-call.mute"]
        XCTAssertTrue(mute.exists)
        let named = mute.label
        mute.tap()
        let renamed = expectation(for: NSPredicate(format: "label != %@", named), evaluatedWith: mute)
        wait(for: [renamed], timeout: 5)

        bar.tap()
        let state = app.descendants(matching: .any)["voice-call.state"]
        XCTAssertTrue(state.waitForExistence(timeout: 10), "a tap on the bar opens the call screen again")
        XCTAssertTrue(app.buttons["voice-call.unmute"].exists, "still muted, with Unmute under the status")
        app.buttons["voice-call.unmute"].tap()
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.buttons["voice-call.unmute"])
        wait(for: [gone], timeout: 5)
    }
}
