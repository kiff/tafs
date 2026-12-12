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

    /// Leaving the chat with the call made small ends the call, as on Android: no call goes on out of sight. Back on the
    /// chat, Talk is drawn again and there's no bar. (The bar's tap, which covers the chat with the call screen, never ends
    /// it: the test above.) On the iPad the chat is left by opening another taf; on the iPhone, by going back.
    @MainActor
    func testLeavingTheChatEndsASmallCall() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-voice", "YES", "-call", "YES", "-small", "YES"]
        launch(app)

        let bar = app.descendants(matching: .any)["voice-call.bar"]
        XCTAssertTrue(bar.waitForExistence(timeout: 30), "the call, made small, over its chat")
        let page = app.staticTexts["taf-page-name"]
        XCTAssertTrue(page.waitForExistence(timeout: 10), "the taf's page")
        let name = page.label
        let rows = (iPad ? app.collectionViews.firstMatch.descendants(matching: .any) : app.descendants(matching: .any))
            .matching(identifier: "taf-row")
        let same = rows.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        if iPad {
            // The page stays, with the other taf's name.
            let other = rows.matching(NSPredicate(format: "NOT (label BEGINSWITH %@)", name)).firstMatch
            XCTAssertTrue(other.waitForExistence(timeout: 10), "another taf to open")
            other.tap()
            let moved = expectation(for: NSPredicate(format: "label != %@", name), evaluatedWith: page)
            wait(for: [moved], timeout: 10)
        } else {
            // Back at the list: its row can be tapped again. (The chat left may linger, off screen, in the tree.)
            app.navigationBars.buttons.element(boundBy: 0).tap()
            let back = expectation(for: NSPredicate(format: "isHittable == true"), evaluatedWith: same)
            wait(for: [back], timeout: 10)
        }
        // Past the chat's own moment (`TafChatView.leftAfter`), the call is over.
        sleep(2)

        XCTAssertTrue(same.waitForExistence(timeout: 10), "the taf, to open again")
        same.tap()
        XCTAssertTrue(app.descendants(matching: .any)["voice-talk"].waitForExistence(timeout: 15), "back on the chat, Talk is drawn")
        XCTAssertFalse(app.descendants(matching: .any)["voice-call.bar"].exists, "and the call is over: no bar")
    }

    private var iPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
}
