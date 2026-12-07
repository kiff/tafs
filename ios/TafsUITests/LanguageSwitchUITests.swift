import XCTest

/// A language picked in the app turns the words and the layout at once, with no reopen (the owner's pick B, 6 Dec), and never
/// draws mirrored: launched in Arabic (the device and the app, as the owner's iPad was), a switch to Spanish is left to right
/// at once, on the root (the iPad's sidebar, the iPhone's tab bar) and on a screen deep in (Settings' Change language row,
/// whose words sit at the row's leading side), with Settings still open; and back to Arabic, right to left again. No line
/// says to reopen. The Theme picker's titles follow the pick at once too.
final class LanguageSwitchUITests: TafsUITestCase {
    private var iPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    @MainActor
    func testArabicToSpanishAndBackTurnsTheLayoutAtOnce() throws {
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
        XCTAssertTrue(wordsSitAtTheRight(of: changeLanguageRow(app)), "launched in Arabic: Settings right to left")
        XCTAssertTrue(rootRunsRightToLeft(app), "launched in Arabic: the root right to left")

        pick("es", in: app)
        XCTAssertTrue(settles(app, rightToLeft: false), "Spanish: Settings left to right at once, still open")
        XCTAssertFalse(rootRunsRightToLeft(app), "Spanish: the root left to right at once")
        keepScreenshot(app, "after Spanish")
        if iPad { XCTAssertFalse(sidebarDrawnMirrored(app, rightToLeft: false), "Spanish: the sidebar's rows drawn as written, not mirrored") }
        XCTAssertFalse(app.descendants(matching: .any)["settings.language-direction-next-open"].exists, "no line to reopen")
        XCTAssertFalse(arabic(app.descendants(matching: .any)["settings.theme"].firstMatch.label), "the Theme picker's titles in Spanish")

        pick("ar", in: app)
        XCTAssertTrue(settles(app, rightToLeft: true), "back to Arabic: Settings right to left at once")
        XCTAssertTrue(rootRunsRightToLeft(app), "back to Arabic: the root right to left at once")
        keepScreenshot(app, "back to Arabic")
        if iPad { XCTAssertFalse(sidebarDrawnMirrored(app, rightToLeft: true), "back to Arabic: the sidebar's rows drawn as written, not mirrored") }
        XCTAssertFalse(app.descendants(matching: .any)["settings.language-direction-next-open"].exists, "no line to reopen")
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

    /// Whether Settings' Change language row comes to rest in the direction wanted within a few seconds: the pick closes the
    /// language list, and the row is read again until that slide is over, never mid-way.
    @MainActor
    private func settles(_ app: XCUIApplication, rightToLeft: Bool) -> Bool {
        let until = Date().addingTimeInterval(8)
        repeat {
            if wordsSitAtTheRight(of: changeLanguageRow(app)) == rightToLeft { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        } while Date() < until
        return false
    }

    /// Whether the root runs right to left: on the iPad, the sidebar's Account sits in the window's right half; on the iPhone,
    /// the bar's first item sits to the right of its last.
    @MainActor
    private func rootRunsRightToLeft(_ app: XCUIApplication) -> Bool {
        if iPad {
            let account = app.descendants(matching: .any)["bar.Account"]
            XCTAssertTrue(account.waitForExistence(timeout: 10), "the bar's Account")
            return account.frame.midX > app.windows.firstMatch.frame.midX
        }
        // The app's own bar (`TafsBar`): its items are named by their words, in the language shown, so they're found by
        // the prefix; Account is the first in the bar's own order, Record the last.
        let tabs = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'bar.' AND identifier != 'bar.Coach'"))
        XCTAssertTrue(tabs.firstMatch.waitForExistence(timeout: 10), "the bar")
        XCTAssertGreaterThan(tabs.count, 1, "more than one item in the bar")
        return tabs.element(boundBy: 0).frame.midX > tabs.element(boundBy: tabs.count - 1).frame.midX
    }

    /// Whether the iPad sidebar's first screen row is drawn mirrored for the direction wanted: a row's icon comes before its
    /// words, so it sits to their left when the layout runs left to right and to their right when it runs right to left. A
    /// sidebar drawn mirrored (SwiftUI and UIKit set apart, CI's iPad recording at 386f8db) has them the other way round.
    @MainActor
    private func sidebarDrawnMirrored(_ app: XCUIApplication, rightToLeft: Bool) -> Bool {
        let rows = app.descendants(matching: .any)
            .matching(NSPredicate(format: "identifier BEGINSWITH 'sidebar.' AND identifier != 'sidebar.brand'"))
        let row = rows.firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10), "a sidebar row")
        let icon = row.images.firstMatch, words = row.staticTexts.firstMatch
        guard icon.exists, words.exists else {
            XCTFail("the sidebar row's icon and words: \(row.debugDescription)")
            return true
        }
        let iconFirst = rightToLeft ? icon.frame.midX > words.frame.midX : icon.frame.midX < words.frame.midX
        return !iconFirst
    }

    /// The screen as it is now, kept with the test's result whatever happens: CI's run shows what was drawn.
    @MainActor
    private func keepScreenshot(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// Whether a label holds Arabic letters.
    private func arabic(_ text: String) -> Bool {
        text.unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) }
    }
}
