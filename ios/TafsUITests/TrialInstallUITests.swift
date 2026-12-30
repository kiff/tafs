import XCTest

/// Install after a try, on the sample (`-sampleTrialInstall`, `AppModel.loadSampleTrial`): a version tried under a Card of its
/// own asks on a sheet that draws that Card before its yes, never on a question with no Card in it. The rule is unit-tested
/// (`TrialTests`); this holds the screen, and the film workflow records it (`ios-film.yml`).
final class TrialInstallUITests: TafsUITestCase {
    @MainActor
    func testInstallAfterATryDrawsTheCardItsYesSigns() {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "taf", "-sampleTrialInstall", "YES"]
        launch(app)

        let trying = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Trying v2")).firstMatch
        let open = trying.waitForExistence(timeout: 30)
        if !open { print("TRIAL-INSTALL SCREEN:\n" + app.debugDescription) } // what was drawn, in the log, where no film is opened
        XCTAssertTrue(open, "the taf's page says its version 2 is being tried")
        trying.tap()

        let install = app.buttons["Install"]
        XCTAssertTrue(install.waitForExistence(timeout: 20), "the try's Install")
        shot("a try, with its Install", app)
        install.tap()

        // The Card's heading is an eyebrow, drawn in capitals: matched whatever its case.
        let card = app.staticTexts.matching(NSPredicate(format: "label ==[c] %@", "A new Card")).firstMatch
        let drawn = card.waitForExistence(timeout: 20)
        if !drawn { print("TRIAL-INSTALL SHEET:\n" + app.debugDescription) }
        XCTAssertTrue(drawn, "Install asks on a sheet that draws the Card its yes signs")
        XCTAssertFalse(app.descendants(matching: .any)["trial.install.not-read"].exists, "the try's Card was read, not said unread")
        shot("Install's sheet, with the try's Card", app)
    }

    @MainActor
    private func shot(_ name: String, _ app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
