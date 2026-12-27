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

    /// A computer's request for a version: titled with its taf and version, the Cards that stay drawn under "Unchanged", and
    /// Approve and Decline. Its twin that this phone can't read says so, with Decline alone. Found by what's drawn: the requests'
    /// list and each card carry an identifier of their own, which stands in for the ones inside on the elements it holds.
    @MainActor
    func testAComputersRequestForAVersionShowsWhatStaysOrDeclineAlone() {
        let app = needsYou()
        let title = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Use version 2 of ")).firstMatch
        let titled = title.waitForExistence(timeout: 30)
        if !titled { print("SAMPLE-ASKS SCREEN:\n" + app.debugDescription) } // what was drawn, in the log, where no film is opened
        XCTAssertTrue(titled, "the request, titled with its taf and version")
        XCTAssertTrue(app.staticTexts["Unchanged"].exists, "what stays, drawn under Unchanged")
        let approves = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Approve with "))
        XCTAssertEqual(approves.count, 1, "Approve on the request drawn whole, and on no other")
        shot("a version's request, with what stays", app)

        let cant = app.staticTexts["This request can't be approved here. You can decline it."]
        XCTAssertTrue(reach(cant, in: app), "the request this phone can't read says so")
        XCTAssertGreaterThanOrEqual(app.buttons.matching(NSPredicate(format: "label == %@", "Decline")).count, 2, "a Decline on each request")
        XCTAssertEqual(approves.count, 1, "still the one Approve: none on the request that can't be read")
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
