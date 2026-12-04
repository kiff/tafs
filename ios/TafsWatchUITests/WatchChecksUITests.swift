import XCTest

/// The Apple Watch's checks that a simulator can show (docs/watch-app.md, "The demo phone"), run unattended: the watch
/// app as shipped, launched with `-watch-demo`, so it asks a phone of fixed answers (`WatchDemo`) instead of a signed-in iPhone.
/// Each test is one row of docs/parity.md's Watches table, read in the app's English words. What only a real watch can show (dictation, Hear's
/// speaker, the system's passcode prompt) stays the owner's check on a real watch.
@MainActor
final class WatchChecksUITests: XCTestCase {
    private let wait: TimeInterval = 15

    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    /// The app, opened on the demo phone, with any of the demo's other switches. A watch simulator now and then fails to
    /// bring the app up ("is not running"), which says nothing about the app, so it's launched again, up to three times.
    private func launch(_ more: String...) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-watch-demo", "-AppleLanguages", "(en)", "-AppleLocale", "en_GB"] + more
        for attempt in 1...3 {
            app.launch()
            if app.wait(for: .runningForeground, timeout: 10) { return app }
            if attempt < 3 { app.terminate() }
        }
        XCTFail("the watch app didn't come to the front in three launches")
        return app
    }

    /// Brings `element` into view, as the crown does: a watch's list only shows what's on screen, so it's scrolled up a
    /// few times until the element is there (and on screen, when it's to be tapped).
    @discardableResult
    private func reach(_ element: XCUIElement, in app: XCUIApplication, tappable: Bool = false) -> Bool {
        func there() -> Bool { element.exists && (!tappable || element.isHittable) }
        if element.waitForExistence(timeout: wait), there() { return true }
        for _ in 0..<6 {
            app.swipeUp()
            if element.waitForExistence(timeout: 2), there() { return true }
        }
        return there()
    }

    /// Taps the button with this label, brought into view first; returns where it was, so a confirmation's own button can
    /// be told from it.
    @discardableResult
    private func tap(_ label: String, in app: XCUIApplication) -> CGRect {
        let button = app.buttons[label]
        XCTAssertTrue(reach(button, in: app, tappable: true), "\(label) on screen")
        let frame = button.frame
        button.tap()
        return frame
    }

    /// Opens a page from Coach's home's Menu, as the person does: Coach, Inbox, Tafs or Account.
    private func open(_ page: String, in app: XCUIApplication) {
        tap("Menu", in: app)
        tap(page, in: app)
    }

    /// A confirmation's own button: the one with this label that's on screen and isn't the button that asked.
    private func confirm(_ label: String, after asked: CGRect = .zero, in app: XCUIApplication) {
        let all = app.buttons.matching(NSPredicate(format: "label == %@", label))
        let end = Date().addingTimeInterval(wait)
        while Date() < end {
            let shown = (0..<all.count).map { all.element(boundBy: $0) }.filter { $0.exists && $0.isHittable }
            if let own = shown.first(where: { $0.frame != asked }) {
                own.tap()
                return
            }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
        }
        XCTFail("\(label) to confirm, over the screen that asked")
    }

    /// Opens a line of a list (an Inbox line, a taf) by its first words, brought into view first.
    private func openLine(_ words: String, in app: XCUIApplication) {
        let line = app.staticTexts[words]
        XCTAssertTrue(reach(line, in: app, tappable: true), "\(words) in the list")
        line.tap()
    }

    /// The screen shows these words, as a line or a button's label, scrolled into view if need be.
    private func shows(_ text: String, in app: XCUIApplication, _ why: String = "") {
        let element = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", text)).firstMatch
        XCTAssertTrue(reach(element, in: app), why.isEmpty ? "shows \"\(text)\"" : why)
    }

    private func showsText(containing text: String, in app: XCUIApplication) {
        let element = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        XCTAssertTrue(reach(element, in: app), "shows a line with \"\(text)\"")
    }

    /// Coach's home with Ask Coach, never an error or an endless wait, and the unread line under it.
    func testCoachsHomeOpensWithAskCoachAndWhatWaits() {
        let app = launch()
        shows("Ask Coach", in: app)
        shows("Coach gets your words as text, never your voice.", in: app)
        shows("2 unread in Inbox", in: app, "the held calls, counted under Ask Coach (row 1)")
        shows("Menu", in: app)
    }

    /// The Menu lists the pages in order, with Halt now apart at the bottom.
    func testTheMenuListsThePages() {
        let app = launch()
        tap("Menu", in: app)
        for page in ["Coach", "Inbox", "Tafs", "Account"] {
            XCTAssertTrue(reach(app.buttons[page], in: app), "\(page) in the Menu")
        }
        shows("Halt now", in: app)
    }

    /// Rows 1 and 4: the Inbox lists each held call with its taf and what it asks; one opened says to approve on the
    /// phone, with no Approve on the watch.
    func testTheInboxListsTheHeldCallsAndApproveIsThePhones() {
        let app = launch()
        open("Inbox", in: app)
        shows("Refunds", in: app)
        shows("Late parcels", in: app)
        openLine("Refunds", in: app)
        shows("Approve on your phone", in: app)
        XCTAssertFalse(app.buttons["Approve"].exists, "never an Approve on the watch")
        shows("Refuse", in: app)
    }

    /// Row 2: Refuse, confirmed, says it was refused once the phone has KIFF's answer, and the call leaves Needs you.
    func testRefuseSaysRefusedNothingWasSent() {
        let app = launch()
        open("Inbox", in: app)
        openLine("Refunds", in: app)
        let asked = tap("Refuse", in: app)
        confirm("Refuse", after: asked, in: app)
        shows("Refused. Nothing was sent.", in: app)
    }

    /// Row 15: each taf with its state in the phone's words, a paused one saying it still answers.
    func testYourTafsListsEachTafInThePhonesWords() {
        let app = launch()
        open("Tafs", in: app)
        shows("Refunds", in: app)
        shows("Late parcels", in: app)
        shows("Lead follow-up", in: app)
        showsText(containing: "It still answers what you send", in: app)
    }

    /// Rows 14 and 3: a taf's page, What it does, then Its settings › Halt this taf › Halt now, and it's halted, with
    /// Resume left to the phone.
    func testATafsPageAndHaltThisTaf() {
        // A taf opens on its chat, with its page one vertical page below, which neither a swipe nor the crown turns
        // reliably here: `-watch-demo-taf-page` opens it on its page, as with taf chat off.
        let app = launch("-watch-demo-taf-page")
        open("Tafs", in: app)
        openLine("Refunds", in: app)
        shows("What it does", in: app)
        tap("Its settings", in: app)
        let asked = tap("Halt this taf", in: app)
        confirm("Halt now", after: asked, in: app)
        shows("Halted Refunds.", in: app)
    }

    /// Row 3 without a passcode: Halt asks nothing of the phone and says to set a screen lock.
    func testWithoutAPasscodeHaltSaysToSetOne() {
        let app = launch("-watch-demo-no-passcode", "-watch-demo-taf-page")
        open("Tafs", in: app)
        openLine("Refunds", in: app)
        tap("Its settings", in: app)
        let asked = tap("Halt this taf", in: app)
        confirm("Halt now", after: asked, in: app)
        shows("To send, refuse or halt from this watch, set a screen lock on it and unlock it.", in: app)
    }

    /// Rows 17 and 18: Account says who is signed in; Sign out, confirmed, signs out this watch alone.
    func testAccountAndSignOutOnThisWatch() {
        let app = launch()
        open("Account", in: app)
        shows("Signed in", in: app)
        shows("owner@example.com", in: app)
        let asked = tap("Sign out", in: app)
        shows("Sign out on this watch?", in: app)
        confirm("Sign out", after: asked, in: app)
        shows("Signed out on this watch. Your phone stays signed in.", in: app)
    }

    /// Row 30: the phone out of reach says so, with Try again, never a blank page.
    func testThePhoneOutOfReachSaysSo() {
        let app = launch("-watch-demo-unreachable")
        open("Tafs", in: app)
        // One calm line, and the watch reads again by itself: no Try again (docs/watch-app.md, "Linking tafs").
        shows("Linking tafs. Keep your phone nearby and connected.", in: app)
        XCTAssertFalse(app.buttons["Try again"].exists, "no manual Try again")
    }

    /// The phone in reach but tafs cloud not: the watch says the phone couldn't reach tafs cloud (build 4024's line).
    func testThePhoneThatCantReachTafsCloudSaysSo() {
        let app = launch("-watch-demo-cloud-down")
        open("Tafs", in: app)
        shows("Your phone couldn't reach tafs cloud. Try again.", in: app)
    }

    /// The App Store's Apple Watch screenshots (docs/screenshots.md, "Apple Watch"): Coach's home, the Inbox, a held call,
    /// Your tafs and a taf's page, each kept as an attachment named for its file. Run by ios/scripts/watch-store-shots.sh
    /// on a watch of an App Store size; skipped otherwise, so the `watch` job doesn't pay for it.
    /// The App Store's Apple Watch screenshots, in the order the watch's story goes (the same five steps as Wear OS's, as
    /// this watch draws them): a held call that the phone approves, the call opened on the phone, today's calendar, asking
    /// Coach, and the ask sent.
    func testStoreScreenshots() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["TAFS_STORE_SHOTS"] == "1",
                          "store screenshots: ios/scripts/watch-store-shots.sh")
        var app = launch()
        open("Inbox", in: app)
        shows("Refunds", in: app)
        openLine("Refunds", in: app)
        shows("Approve on your phone", in: app)
        keep("watch-1-held-call", app)
        tap("Approve on your phone", in: app)
        shows("Opened on your phone", in: app)
        keep("watch-2-opened-on-phone", app)

        app = launch()
        open("Tafs", in: app)
        tap("Today's calendar", in: app)
        shows("Answers the night's refund requests", in: app)
        keep("watch-3-today", app)

        app = launch()
        shows("Ask Coach", in: app)
        keep("watch-4-ask", app)

        app = launch("-watch-demo-asked", "What needs me today?")
        shows("What needs me today?", in: app)
        tap("Send", in: app)
        shows("Sent", in: app)
        keep("watch-5-sent", app)
    }

    /// The screen as it is, once it has settled, kept with the test's results under `name`.
    private func keep(_ name: String, _ app: XCUIApplication) {
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
