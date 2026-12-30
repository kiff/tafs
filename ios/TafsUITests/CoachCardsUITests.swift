import XCTest

/// Coach's cards on the sample (`-sampleCoachCards`, `AppModel.loadSampleCoachCards`): the card with Approve headed by KIFF's own
/// title, with the taf's job quoted in it, and a change's card whose version goes live on another device while it's drawn. Their
/// rules are unit-tested (`JobOnTheCardTests`, `ChangeCardYesElsewhereTests`); these hold the screens, and the film workflow
/// records them (`ios-film.yml`).
final class CoachCardsUITests: TafsUITestCase {
    @MainActor
    private func coach() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "coach-chat", "-sampleCoachCards", "YES"]
        launch(app)
        return app
    }

    /// Scrolls Coach's chat until `element` is on screen, or gives up after a few swipes either way.
    @MainActor
    private func reach(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
        for _ in 0..<6 {
            if element.exists && element.isHittable { return true }
            app.swipeUp()
        }
        for _ in 0..<6 {
            if element.exists && element.isHittable { return true }
            app.swipeDown()
        }
        return element.exists
    }

    @MainActor
    private func shot(_ name: String, _ app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// The card with Approve is headed by KIFF's title, which quotes the taf's job: what's signed is what's read.
    @MainActor
    func testTheCardWithApproveIsHeadedByKIFFsTitleWithTheJob() {
        let app = coach()
        let title = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Support replies: ", "\u{201C}")).firstMatch
        let titled = title.waitForExistence(timeout: 30)
        if !titled { print("COACH-CARDS SCREEN:\n" + app.debugDescription) } // what was drawn, in the log, where no film is opened
        XCTAssertTrue(titled, "KIFF's title, with the job quoted, heads the card")
        XCTAssertTrue(reach(title, in: app), "the title on screen")
        shot("the card with Approve, headed by KIFF's title with the job", app)
    }

    /// A change's card drawn while its version waits has its own Decline; once the dial reads that version live, as a yes on
    /// another device makes it, the card says it's on and offers nothing to answer.
    @MainActor
    func testAChangesCardSaidYesToElsewhereSaysItsOnHere() {
        let app = coach()
        let decline = app.buttons["knob.decline"]
        let waiting = decline.waitForExistence(timeout: 30)
        if !waiting { print("COACH-CARDS SCREEN:\n" + app.debugDescription) }
        XCTAssertTrue(waiting, "the change's card waits, with its own Decline")
        XCTAssertTrue(reach(decline, in: app), "the waiting card on screen")
        shot("a change's card, waiting", app)

        // The yes is given on another device; back in the app, the card reads it (the sample does so on the return).
        XCUIDevice.shared.press(.home)
        app.activate()
        let on = app.staticTexts["It's on."]
        XCTAssertTrue(on.waitForExistence(timeout: 45), "the version went live elsewhere: the card says it's on")
        XCTAssertFalse(app.buttons["knob.decline"].exists, "nothing left to answer on it")
        shot("the same card, once the yes came from another device", app)
    }
}
