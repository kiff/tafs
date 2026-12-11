import XCTest

/// A call the server ends (the relay's end, a line that went) closes its screen by itself and puts the person back in
/// the taf's chat, with Talk to tap again: never a dead call showing "The call ended." over End call. The sample's call
/// stands in for a taf's, and with `-callEnds YES` the test has the server end it (`voice-call.server-ends`) once it has
/// seen the call open, through the same path as the relay's end: never on a clock. Nothing is read or sent.
final class VoiceCallEndUITests: TafsUITestCase {
    @MainActor
    func testACallTheServerEndsClosesItsScreenAndTalkCanStartAgain() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-voice", "YES", "-call", "YES", "-callEnds", "YES"]
        launch(app)

        let end = app.buttons["voice-call.end"]
        XCTAssertTrue(end.waitForExistence(timeout: 30), "the call's screen, listening")
        let serverEnds = app.buttons["voice-call.server-ends"]
        XCTAssertTrue(serverEnds.waitForExistence(timeout: 5), "the test's way to have the server end the call")
        serverEnds.tap()
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: end)
        wait(for: [gone], timeout: 15)

        let talk = app.descendants(matching: .any)["voice-talk"]
        XCTAssertTrue(talk.waitForExistence(timeout: 10), "back in the taf's chat, Talk drawn")
        XCTAssertTrue(talk.isEnabled, "Talk can be tapped again")
        XCTAssertTrue(app.descendants(matching: .any)["chat-field"].exists, "the chat's box")
    }
}
