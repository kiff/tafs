import XCTest

/// What a phone meets from a computer, and a hold it can't name, on the sample (`-sampleAsks`, `AppModel.loadSampleAsks`):
/// a request for a version drawn with what stays and its Approve, one this phone can't read with Decline alone, and a held call
/// of a taf this device doesn't name with Refuse alone. Their rules are unit-tested (`AsksTests`, `KIFFAnswerTests`); these hold
/// the screens, and the film workflow records them (`ios-film.yml`).
final class SampleAsksUITests: TafsUITestCase {
    @MainActor
    private func needsYou() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-sampleAsks", "YES", "-tab", "needs-you"]
        launch(app)
        return app
    }

    /// Scrolls Needs you until `element` is on screen, or gives up after a few swipes.
    @MainActor
    private func reach(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
        for _ in 0..<8 {
            if element.exists && element.isHittable { return true }
            app.swipeUp()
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

    /// A computer's request for a version: the Cards that stay are drawn under "Unchanged", and it has Approve and Decline.
    /// Its twin that this phone can't read has no frame, and Decline alone.
    @MainActor
    func testAComputersRequestForAVersionShowsWhatStaysOrDeclineAlone() {
        let app = needsYou()
        let stays = app.descendants(matching: .any)["ask.kept.sample-ask-version"]
        XCTAssertTrue(stays.waitForExistence(timeout: 30), "the request drawn with what stays")
        XCTAssertTrue(app.buttons["ask.approve.sample-ask-version"].exists, "Approve, where all it signs is drawn")
        XCTAssertTrue(app.buttons["ask.decline.sample-ask-version"].exists)
        shot("a version's request, with what stays", app)

        let unreadNo = app.buttons["ask.decline.sample-ask-unread"]
        XCTAssertTrue(reach(unreadNo, in: app), "the request this phone can't read")
        XCTAssertFalse(app.buttons["ask.approve.sample-ask-unread"].exists, "no Approve where nothing is drawn")
        XCTAssertFalse(app.descendants(matching: .any)["ask.frame.sample-ask-unread"].exists)
        shot("a request that can't be read, Decline alone", app)
    }

    /// A held call whose taf this device doesn't name says so, and offers Refuse alone: one Refuse more than there are Approves.
    @MainActor
    func testAHeldCallWhoseTafIsntNamedHasRefuseAlone() {
        let app = needsYou()
        let unnamed = app.descendants(matching: .any)["held.unnamed"]
        XCTAssertTrue(reach(unnamed, in: app), "the held call of a taf that isn't named here")
        let refuses = app.buttons.matching(identifier: "held.refuse").count
        let approves = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Approve once")).count
        XCTAssertEqual(approves, refuses - 1, "every held call has Refuse, and the one whose taf isn't named has no Approve")
        shot("a held call whose taf isn't named, Refuse alone", app)
    }
}
