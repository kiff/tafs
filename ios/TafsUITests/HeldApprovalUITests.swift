import XCTest

/// The approval states on screen (their unit tests are `ApprovalKeyTests`): an Approve that the device's lock doesn't confirm
/// leaves the call held, and clearing the sample signs out. An approval sheet's Cancel is `SetupUITests`'s event approval
/// (`testStartsWhenShowsAnEventsFiltersBeforeItsApproval`); a held call's Change, which has a sheet, is KIFF's mail send only.
/// The sample's start holds two calls for the owner (`AppModel.loadSample`), so this runs with no server. A hold that ran out
/// is resolved by the app's clock (`answer`'s `expiresAt`), which a UI test can't move; `ApprovalKeyTests` holds it.
final class HeldApprovalUITests: TafsUITestCase {
    /// Each held call's card has Refuse, so its count is the count of calls still held.
    @MainActor
    private func held(_ app: XCUIApplication) -> XCUIElementQuery { app.buttons.matching(identifier: "held.refuse") }

    @MainActor
    private func needsYou() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "needs-you"]
        launch(app)
        XCTAssertTrue(held(app).firstMatch.waitForExistence(timeout: 30), "the sample's held calls")
        return app
    }

    /// Approve signs behind Face ID, Touch ID or the passcode. A simulator with none set up refuses the prompt, and one with
    /// it set up leaves it waiting: either way the call is still held, never approved by a tap alone.
    @MainActor
    func testApproveWithoutTheDevicesLockLeavesTheCallHeld() {
        let app = needsYou()
        let count = held(app).count
        let approve = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Approve once")).firstMatch
        XCTAssertTrue(approve.waitForExistence(timeout: 10), "Approve once, with the device's lock named")
        approve.tap()
        RunLoop.current.run(until: Date().addingTimeInterval(3))
        XCTAssertEqual(held(app).count, count, "still held: nothing approved without the lock")
    }

    @MainActor
    func testClearingTheSampleSignsOut() {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "account"]
        launch(app)
        XCTAssertTrue(app.navigationBars["Account"].waitForExistence(timeout: 30))
        let clear = app.buttons["Clear the sample"]
        for _ in 0..<6 where !clear.isHittable { app.swipeUp() }
        XCTAssertTrue(clear.waitForExistence(timeout: 10), "Clear the sample, at the end of Account")
        clear.tap()
        // Signed out: the welcome's terms and Continue, or the sign-in's Continue.
        let signedOut = app.descendants(matching: .any).matching(NSPredicate(format: "identifier IN %@",
                                                                             ["onboarding.tick", "onboarding.continue", "signIn.continue"])).firstMatch
        XCTAssertTrue(signedOut.waitForExistence(timeout: 20), "the signed-out screen")
        XCTAssertFalse(app.navigationBars["Account"].exists, "Account is gone with the sample")
    }
}
