import XCTest

/// A language picked in the app switches the words at once and its direction at the next open, never drawing mirrored:
/// launched in Arabic (the device and the app, as the owner's iPad was), a switch to Spanish shows the Spanish words in the
/// launch's right-to-left layout, with the line under Change language saying the layout changes at the next open. Opened
/// again, Spanish is left to right and the line is gone. Checked on Settings' Change language row: its words sit at the
/// row's leading side. The Theme picker's titles follow the pick at once too.
final class LanguageSwitchUITests: TafsUITestCase {
    private var iPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    @MainActor
    func testArabicToSpanishSwitchesTheWordsNowAndTheDirectionAtTheNextOpen() throws {
        let app = XCUIApplication()
        // Arabic from the device's languages, not as the app's pick: a launch argument would hold the pick fixed for this run
        // (the argument domain wins over what the app saves), so picking Spanish would never reach the screens.
        app.launchArguments = ["-screenshots", "YES", "-signedIn", "YES", "-tab", "account", "-AppleLanguages", "(ar)"]
        if iPad { XCUIDevice.shared.orientation = .landscapeLeft }
        // A pick in the app is kept for the next launch, so the test always gives the device's language back, even when it
        // fails: the UI tests after it launch in English and find their buttons by their English words.
        addTeardownBlock { @MainActor in
            let after = XCUIApplication()
            after.launchArguments = ["-screenshots", "YES", "-signedIn", "YES", "-tab", "account", "-reduceMotion", "YES"]
            after.launch()
            self.openSettings(after)
            self.pick("device", in: after)
            after.terminate()
        }
        launch(app)
        openSettings(app)
        XCTAssertTrue(wordsSitAtTheRight(of: changeLanguageRow(app)), "launched in Arabic: right to left")
        XCTAssertFalse(app.descendants(matching: .any)["settings.language-direction-next-open"].exists, "no line: nothing waits")

        pick("es", in: app)
        // The words now, the layout as launched: never mirrored, and the line says the layout changes at the next open.
        XCTAssertTrue(wordsSitAtTheRight(of: changeLanguageRow(app)), "Spanish keeps the launch's layout until the next open")
        XCTAssertTrue(app.descendants(matching: .any)["settings.language-direction-next-open"].waitForExistence(timeout: 10),
                      "the line under Change language")
        XCTAssertFalse(arabic(app.descendants(matching: .any)["settings.theme"].firstMatch.label), "the Theme picker's titles in Spanish")

        // Opened again, without the launch's Arabic: Spanish, left to right, nothing waits.
        app.terminate()
        let again = XCUIApplication()
        again.launchArguments = ["-screenshots", "YES", "-signedIn", "YES", "-tab", "account", "-reduceMotion", "YES"]
        again.launch()
        openSettings(again)
        XCTAssertFalse(wordsSitAtTheRight(of: changeLanguageRow(again)), "opened again in Spanish: left to right")
        XCTAssertFalse(again.descendants(matching: .any)["settings.language-direction-next-open"].exists, "the line is gone")
    }

    // MARK: Helpers

    @MainActor
    private func openSettings(_ app: XCUIApplication) {
        // The iPad opens Settings from the bar's Account button, beside the sidebar; the iPhone's Account tab is Settings.
        if iPad {
            let account = app.descendants(matching: .any)["bar.Account"]
            XCTAssertTrue(account.waitForExistence(timeout: 60), "the bar's Account")
            account.tap()
        }
    }

    /// Settings' Change language row, scrolled to: Settings is a lazy list, and the Language section is below the fold.
    @MainActor
    private func changeLanguageRow(_ app: XCUIApplication) -> XCUIElement {
        let row = app.buttons["settings.change-language"]
        var tries = 0
        while !row.isHittable, tries < 12 {
            app.swipeUp()
            tries += 1
        }
        XCTAssertTrue(row.waitForExistence(timeout: 30), "Settings' Change language")
        return row
    }

    /// Picks a language in the app's own list, which closes on the pick.
    @MainActor
    private func pick(_ code: String, in app: XCUIApplication) {
        changeLanguageRow(app).tap()
        let choice = app.buttons["language.\(code)"]
        var tries = 0
        while !choice.isHittable, tries < 15 {
            app.swipeUp()
            tries += 1
        }
        XCTAssertTrue(choice.waitForExistence(timeout: 30), "the language \(code)")
        choice.tap()
    }

    /// Whether the row's words sit nearer its right edge than its left: right to left.
    @MainActor
    private func wordsSitAtTheRight(of row: XCUIElement) -> Bool {
        let words = row.staticTexts.firstMatch
        XCTAssertTrue(words.waitForExistence(timeout: 10), "the row's words")
        let toLeft = words.frame.minX - row.frame.minX
        let toRight = row.frame.maxX - words.frame.maxX
        return toRight < toLeft
    }

    /// Whether a label holds Arabic letters.
    private func arabic(_ text: String) -> Bool {
        text.unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) }
    }
}
