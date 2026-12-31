import XCTest

/// A version's sheet on the sample (`-sampleVersionSheet`, `AppModel.loadSampleVersionSheet`): Install opens the sheet that draws
/// what its yes signs in KIFF's lines, and a version that takes a Card away with none of them says it can't be read. The rule is
/// unit-tested (`VersionSheetLinesTests`); this holds the screen, on the app's sample and never on a server's answer.
final class VersionSheetUITests: TafsUITestCase {
    @MainActor
    func testAVersionsSheetDrawsKIFFsLinesAndRefusesOneWithNone() {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "taf", "-sampleVersionSheet", "YES"]
        launch(app)

        let installs = app.buttons.matching(NSPredicate(format: "label == %@", "Install this version"))
        let listed = installs.firstMatch.waitForExistence(timeout: 30)
        if !listed { print("VERSIONS SCREEN:\n" + app.debugDescription) }
        XCTAssertTrue(listed, "the sample taf's versions, with an Install on each that isn't live")
        shot("the versions, 1 live, 2 and 3 to install", app)

        // Newest first: version 3 (a Card taken away, none of KIFF's lines), then version 2 (KIFF's lines).
        XCTAssertGreaterThanOrEqual(installs.count, 2, "versions 2 and 3")
        installs.element(boundBy: 1).tap()
        let lines = app.descendants(matching: .any)["version.kiff-lines"]
        let drawn = lines.waitForExistence(timeout: 20)
        if !drawn { print("VERSION SHEET 2:\n" + app.debugDescription) }
        XCTAssertTrue(drawn, "version 2's sheet draws KIFF's lines by category")
        XCTAssertFalse(app.descendants(matching: .any)["version.not-installable"].exists, "and takes its yes")
        shot("version 2's sheet, in KIFF's lines", app)
        // The sheet closes only by its own Cancel: it can't be swiped away (`interactiveDismissDisabled`), so nothing is
        // signed by a stray gesture.
        let cancel = app.buttons["Cancel"].firstMatch
        XCTAssertTrue(cancel.waitForExistence(timeout: 10), "the sheet's Cancel")
        cancel.tap()

        // The first sheet gone before the next tap.
        let closed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: lines)
        XCTAssertEqual(XCTWaiter().wait(for: [closed], timeout: 20), .completed, "version 2's sheet closed")
        XCTAssertTrue(installs.firstMatch.waitForExistence(timeout: 20), "back on the versions")
        let refused = app.descendants(matching: .any)["version.not-installable"]
        installs.element(boundBy: 0).tap()
        let said = refused.waitForExistence(timeout: 20)
        if !said { print("VERSION SHEET 3:\n" + app.debugDescription) }
        XCTAssertTrue(said, "version 3, which takes a Card away with none of KIFF's lines, says it can't be read")
        XCTAssertFalse(app.descendants(matching: .any)["version.kiff-lines"].exists, "with no lines of KIFF's drawn")
        shot("version 3's sheet, refused", app)
    }

    @MainActor
    private func shot(_ name: String, _ app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
