import XCTest

/// A link in an answer opens only through `PageLinks.ask` (docs/chat.md, "The confirm"): after a long-press, tafs stays in front
/// and nothing opens, and a system opener it offers (Open Link, Call…) either isn't there or still asks first. A tap on a link
/// that won't open asks with Cancel alone; a tap on a clean https link in a taf's answer asks with Open and Cancel. The sample
/// taf's seeded answer carries a `tel:` and an https link (`-sampleReplyLinks YES`), so this runs with no server. The https
/// link's words are its own address, so the answer shows it readable, host first (`ChatLinks.shown`).
final class LinkLongPressUITests: TafsUITestCase {
    @MainActor
    func testALinkInAnAnswerOpensOnlyThroughTheQuestion() throws {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-tab", "tafs", "-screen", "chat", "-sampleReplyLinks", "YES"]
        launch(app)

        // The sample chat opens on the Support taf's seeded answer, which `-sampleReplyLinks` ends with the two links. Nothing is
        // sent: a new answer would carry them again.
        let telLabel = "tel:+15551234", webLabel = "shop.example/orders/5098"
        let tels = app.links.matching(NSPredicate(format: "label == %@", telLabel))
        let webs = app.links.matching(NSPredicate(format: "label == %@", webLabel))
        XCTAssertTrue(tels.firstMatch.waitForExistence(timeout: 30), "the tel: link in the answer")
        XCTAssertTrue(webs.firstMatch.exists, "the https link in the answer")

        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        /// tafs is still in front, and nothing else opened: not Safari, not a call.
        func stillHere(_ what: String) {
            XCTAssertEqual(app.state, .runningForeground, "\(what): tafs left the front")
            XCTAssertNotEqual(safari.state, .runningForeground, "\(what): Safari opened")
        }
        /// Away from any message: near the top, under the navigation bar, so it can't land on a link or a row. A long-press
        /// on the answer shows the app's own menu (Report this answer) over a dimmed screen; on iOS 26 a tap that high can land
        /// in the status bar and leave it up, and the next link has no point to press. So the menu must be gone: if it isn't,
        /// the dimmed screen is tapped lower, over the thread, which only dismisses it while it's shown.
        func menuShown() -> Bool { app.buttons["Report this answer"].exists || app.menuItems["Report this answer"].exists }
        /// Whether the answer's menu has gone, within 3 s.
        func menuGone() -> Bool {
            let end = Date().addingTimeInterval(3)
            while menuShown() && Date() < end { RunLoop.current.run(until: Date().addingTimeInterval(0.25)) }
            return !menuShown()
        }
        func dismiss() {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)).tap()
            if !menuGone() { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15)).tap() }
            XCTAssertTrue(menuGone(), "the answer's menu closed")
        }

        // Every element the tree has for a link is pressed: if iOS exposes one link twice, each copy must still go through
        // the question.
        for (links, what, question) in [(tels, "long-press on tel:", "This link won't open"), (webs, "long-press on https", "Open this link?")] {
            for (index, link) in links.allElementsBoundByIndex.enumerated() {
                let step = "\(what) (\(index + 1) of \(links.count))"
                if !link.isHittable { attach(app, "\(step): not hittable") }
                XCTAssertTrue(link.isHittable, "\(step): the link has a point to press")
                link.press(forDuration: 1.2)
                attach(app, step)
                stillHere(step)
                // A system opener the long-press offers must go through the question, never around it: one that isn't
                // offered at all is the expected case. Matched in English, as the runner's simulators are en_US: in another
                // language a pass here proves nothing.
                for name in ["Open Link", "Open", "Open in Safari", "Call", "Send Message", "FaceTime"] {
                    let item = app.buttons[name].exists ? app.buttons[name] : app.menuItems[name]
                    guard item.exists else { continue }
                    // Every link in a taf's answer asks, a clean https one too: its opener must go through the question.
                    item.tap()
                    stillHere("\(step), \(name)")
                    XCTAssertTrue(app.alerts[question].waitForExistence(timeout: 5), "\(step), \(name): opened without the question")
                    app.alerts[question].buttons["Cancel"].tap()
                    break
                }
                // Whatever else the long-press showed (a selection's Copy, or nothing), it goes before the next step.
                dismiss()
            }
        }

        // A tap on a link that won't open asks, with Cancel alone. Only once no menu is left: a tap while the long-press menu's
        // dismissal is still settling is that dismissal's own and reaches no link, so it's tapped again once, and only if no
        // alert at all came up. Either way the question below is required as before.
        func noMenu() -> Bool {
            let end = Date().addingTimeInterval(5)
            func any() -> Bool { menuShown() || app.menus.count > 0 || app.menuItems.count > 0 }
            while any() && Date() < end { RunLoop.current.run(until: Date().addingTimeInterval(0.25)) }
            return !any()
        }
        XCTAssertTrue(noMenu(), "no menu left before the tap on tel:")
        let blocked = app.alerts["This link won't open"]
        tels.firstMatch.tap()
        if !blocked.waitForExistence(timeout: 5) && app.alerts.count == 0 {
            attach(app, "tap on tel: answered by no alert, tapped again once")
            XCTAssertTrue(noMenu(), "no menu left before the second tap on tel:")
            tels.firstMatch.tap()
        }
        XCTAssertTrue(blocked.waitForExistence(timeout: 5), "the question for a link that won't open")
        XCTAssertFalse(blocked.buttons["Open"].exists, "no Open for a link that won't open")
        attach(app, "tap on tel:")
        blocked.buttons["Cancel"].tap()
        XCTAssertFalse(blocked.exists)

        // A tap on a clean https link in a taf's answer asks too, with Open and Cancel, and Cancel opens nothing.
        webs.firstMatch.tap()
        let confirm = app.alerts["Open this link?"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5), "the question for a taf's link")
        XCTAssertTrue(confirm.buttons["Open"].exists, "Open for a clean https link")
        XCTAssertTrue(confirm.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "shop.example")).count > 0,
                      "the real site named")
        attach(app, "tap on https")
        confirm.buttons["Cancel"].tap()
        XCTAssertFalse(confirm.exists)
        stillHere("Cancel on https")
    }

    private func attach(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
