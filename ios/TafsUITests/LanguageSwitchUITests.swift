import XCTest

/// A language picked in the app draws the screens the way a fresh launch in it would, both ways, with no relaunch: launched in
/// Arabic (the device and the app, as the owner's iPad was), a switch to Spanish draws left to right, never mirrored, and a
/// switch back to Arabic draws right to left again. Checked on Settings' Change language row: its words sit at the row's
/// leading side, the left in Spanish and the right in Arabic. A mirrored screen puts them on the wrong side.
final class LanguageSwitchUITests: TafsUITestCase {
    private var iPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    @MainActor
    func testArabicToSpanishAndBackDrawsTheRightWayRound() throws {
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
        pick("es", in: app)
        XCTAssertFalse(wordsSitAtTheRight(of: changeLanguageRow(app)), "Spanish after Arabic: left to right, not mirrored")
        if iPad {
            // The sidebar, drawn before the switch, follows it too: on the left in Spanish.
            let sidebar = app.collectionViews.firstMatch
            XCTAssertTrue(sidebar.exists, "the sidebar")
            XCTAssertLessThan(sidebar.frame.midX, app.windows.firstMatch.frame.midX, "the sidebar on the left in Spanish")
        }
        pick("ar", in: app)
        XCTAssertTrue(wordsSitAtTheRight(of: changeLanguageRow(app)), "and back to Arabic: right to left")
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

    /// Whether the row's words sit nearer its right edge than its left: right to left. The row spans the list's width, and its
    /// words take only part of it, so the side they sit on is the side the screen reads from.
    @MainActor
    private func wordsSitAtTheRight(of row: XCUIElement) -> Bool {
        let words = row.staticTexts.firstMatch
        XCTAssertTrue(words.waitForExistence(timeout: 10), "the row's words")
        let toLeft = words.frame.minX - row.frame.minX
        let toRight = row.frame.maxX - words.frame.maxX
        return toRight < toLeft
    }
}
