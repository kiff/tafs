import XCTest

/// `typeInto` types only into a field that has the keyboard. Springboard isn't queried any more (each query took up to
/// 31 s on a fresh CI simulator), so this pins what still guards the typing: an element that never takes the keyboard
/// fails `typeInto` with its own check, before any text is typed.
final class TypeIntoUITests: TafsUITestCase {
    @MainActor
    func testAnElementThatNeverTakesTheKeyboardFailsBeforeTyping() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat"]
        launch(app)
        // The chat's thread: on screen, and never a text field.
        let thread = app.descendants(matching: .any)["chat-thread"]
        XCTAssertTrue(thread.waitForExistence(timeout: 30), "the chat's thread")
        let options = XCTExpectedFailure.Options()
        // Only `typeInto`'s own check: typing anyway would fail with XCTest's "keyboard focus" instead, which isn't
        // matched, so that plant fails this test.
        options.issueMatcher = { issue in issue.compactDescription.contains("the field has the keyboard") }
        XCTExpectFailure("an element that never takes the keyboard", options: options) {
            typeInto(thread, text: "x")
        }
    }
}
