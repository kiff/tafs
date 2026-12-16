import XCTest

/// The right-to-left languages the app ships (ar, he, ur, app/strings/languages.json) lay the app out mirrored, compared with
/// English on the same screen: the bar's first item, Account (`TafsBar.items`), is on the leading side, which is the left in
/// English and the right in each of them. Found by its selected trait, never its words, so it reads the same in every
/// language. Each language's screen is kept with the run (an attachment), for the eye.
final class RightToLeftUITests: TafsUITestCase {
    /// Where the selected bar item sits across the window, from 0 (left) to 1 (right), in `language`.
    @MainActor
    private func selectedBarItemPlace(_ language: String, locale: String) -> CGFloat {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "account", "-AppleLanguages", "(\(language))", "-AppleLocale", locale]
        launch(app)
        let selected = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@ AND selected == true", "bar.")).firstMatch
        XCTAssertTrue(selected.waitForExistence(timeout: 30), "the bar's selected item, in \(language)")
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "rtl-compare-\(language)"
        shot.lifetime = .keepAlways
        add(shot)
        let width = app.windows.firstMatch.frame.width
        let place = width > 0 ? selected.frame.midX / width : 0.5
        app.terminate()
        return place
    }

    @MainActor
    func testArabicHebrewAndUrduMirrorTheBarAgainstEnglish() {
        let english = selectedBarItemPlace("en", locale: "en_US")
        XCTAssertLessThan(english, 0.5, "English: Account is on the left")
        for (language, locale) in [("ar", "ar_SA"), ("he", "he_IL"), ("ur", "ur_PK")] {
            let place = selectedBarItemPlace(language, locale: locale)
            XCTAssertGreaterThan(place, 0.5, "\(language): Account is on the right, mirrored")
        }
    }
}
