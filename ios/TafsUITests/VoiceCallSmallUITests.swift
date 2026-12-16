import XCTest

/// The call made small (`design/call-stays-alive-mockup`), tapped as the person would: the chevron makes the call a bar at
/// the top of the app, the call goes on, Talk is hidden, Mute turns to Unmute and the status reads Muted, and a tap on the
/// bar opens the call screen again, still muted, its Mute button now Unmute. The sample's call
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
        XCTAssertTrue(bar.waitForExistence(timeout: 10), "made small: the bar at the top of the app")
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
        XCTAssertTrue(app.buttons["voice-call.unmute"].exists, "still muted: its Mute button is Unmute")
        app.buttons["voice-call.unmute"].tap()
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.buttons["voice-call.unmute"])
        wait(for: [gone], timeout: 5)
    }

    /// Leaving the chat with the call made small keeps the call: its bar stays at the top of
    /// the app, over the list on the iPhone and over another taf's page on the iPad, and back on the chat Talk stays hidden
    /// while the call goes on. On the iPad the chat is left by opening another taf; on the iPhone, by going back.
    @MainActor
    func testLeavingTheChatKeepsASmallCall() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-voice", "YES", "-call", "YES", "-small", "YES"]
        launch(app)

        let bar = app.descendants(matching: .any)["voice-call.bar"]
        XCTAssertTrue(bar.waitForExistence(timeout: 30), "the call, made small, at the top of the app")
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
            // A hosted iPad runner can take longer than 10 s to draw the other taf's page with a call open (run 49686215864's
            // `ipad`, attempt 1): the same 30 s as the bar's first wait, so a slow runner isn't read as a broken call.
            wait(for: [moved], timeout: 30)
        } else {
            // Back at the list: its row can be tapped again. (The chat left may linger, off screen, in the tree.)
            app.navigationBars.buttons.element(boundBy: 0).tap()
            let back = expectation(for: NSPredicate(format: "isHittable == true"), evaluatedWith: same)
            wait(for: [back], timeout: 10)
        }
        sleep(2)
        XCTAssertTrue(bar.exists, "away from the chat, the call goes on, its bar at the top")

        XCTAssertTrue(same.waitForExistence(timeout: 10), "the taf, to open again")
        same.tap()
        XCTAssertTrue(app.descendants(matching: .any)["voice-call.bar"].waitForExistence(timeout: 15), "back on the chat, the bar")
        XCTAssertFalse(app.descendants(matching: .any)["voice-talk"].exists, "and Talk hidden: the call is still on")
    }

    private var iPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
}
