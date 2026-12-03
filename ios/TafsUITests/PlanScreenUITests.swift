import XCTest

/// One plan screen (the owner on TestFlight 1.1, 3 Dec): Plan & usage is the account's plan and usage, with one row that opens
/// the plan cards on their own screen, and every way in reaches that same screen: the iPad's sidebar, Settings' plan card,
/// and the iPhone's Plan & usage. The sample sells KIFF's three plans (`-samplePlans YES`). On the cards, a price stays on
/// one line, and a tap anywhere on a card selects it, at the iPad's width and at the largest Dynamic Type.
final class PlanScreenUITests: TafsUITestCase {
    private var iPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
    private let plans = ["solo", "solo_plus", "solo_max"]

    /// From Plan & usage (the iPad's sidebar, or the iPhone's Account tab), its one row opens the plan cards.
    @MainActor
    func testPlanAndUsageOpensThePlanCardsScreen() throws {
        let app = launchPlans()
        openPlanAndUsage(app)
        assertNoCardsHere(app)
        openCardsFromRow(app)
        assertTheCards(app)
    }

    /// From Settings' plan card: Plan & usage, then the same row, then the same cards.
    @MainActor
    func testSettingsOpensTheSamePlanCardsScreen() throws {
        let app = launchPlans(["-tab", "account"])
        let card = app.descendants(matching: .any)["plan-card"]
        XCTAssertTrue(card.waitForExistence(timeout: 60), "Settings' plan card")
        card.tap()
        assertNoCardsHere(app)
        openCardsFromRow(app)
        assertTheCards(app)
    }

    /// At the largest Dynamic Type, each price is still one line and every card is still there.
    @MainActor
    func testAtTheLargestTextEachPriceStaysOnOneLine() throws {
        let app = launchPlans(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        openPlanAndUsage(app)
        openCardsFromRow(app)
        assertTheCards(app)
    }

    /// iPad: the cards side by side, and a tap on a card's body (not its button) selects it; only one is selected.
    @MainActor
    func testATapAnywhereOnACardSelectsIt() throws {
        guard iPad else { throw XCTSkip("the cards side by side are the iPad's; the iPhone switches them by name") }
        let app = launchPlans()
        openPlanAndUsage(app)
        openCardsFromRow(app)
        for id in plans {
            let card = app.descendants(matching: .any)["plans.card.\(id)"]
            XCTAssertTrue(card.waitForExistence(timeout: 10), "\(id)'s card")
            // The card's top, by its name: never its button.
            card.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)).tap()
            XCTAssertTrue(within(5) { card.isSelected }, "a tap on \(id)'s card selects it")
            for other in plans where other != id {
                XCTAssertFalse(app.descendants(matching: .any)["plans.card.\(other)"].isSelected, "\(other) isn't selected too")
            }
        }
    }

    // MARK: Helpers

    @MainActor
    private func launchPlans(_ more: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-screenshots", "YES", "-signedIn", "YES", "-samplePlans", "YES"] + (more.contains("-tab") ? [] : ["-tab", "tafs"]) + more
        if iPad { XCUIDevice.shared.orientation = .landscapeLeft }
        launch(app)
        return app
    }

    @MainActor
    private func openPlanAndUsage(_ app: XCUIApplication) {
        if iPad {
            let item = app.collectionViews.firstMatch.descendants(matching: .any)["sidebar.Plan & usage"]
            XCTAssertTrue(item.waitForExistence(timeout: 60), "Plan & usage in the sidebar")
            item.tap()
        } else {
            app.tabBars.buttons.element(boundBy: app.tabBars.buttons.count - 1).tap()
            let card = app.descendants(matching: .any)["plan-card"]
            XCTAssertTrue(card.waitForExistence(timeout: 60), "Settings' plan card")
            card.tap()
        }
    }

    /// Plan & usage draws no card: its one row is the way to them.
    @MainActor
    private func assertNoCardsHere(_ app: XCUIApplication) {
        let row = app.descendants(matching: .any)["usage.plans"]
        XCTAssertTrue(row.waitForExistence(timeout: 30), "Plan & usage's row to the plans")
        for id in plans {
            XCTAssertFalse(app.descendants(matching: .any)["plans.card.\(id)"].exists, "no \(id) card on Plan & usage itself")
        }
    }

    @MainActor
    private func openCardsFromRow(_ app: XCUIApplication) {
        let row = app.descendants(matching: .any)["usage.plans"]
        XCTAssertTrue(row.waitForExistence(timeout: 30), "Plan & usage's row to the plans")
        row.tap()
    }

    /// The cards screen: KIFF's three plans, each price on one line, its button and its own price by it, the compare line and
    /// the terms once under them; never the 1.0 page's "Subscribe for".
    @MainActor
    private func assertTheCards(_ app: XCUIApplication) {
        let names = ["solo": "Solo", "solo_plus": "Solo Plus", "solo_max": "Solo Max"]
        for id in plans {
            if !iPad {
                // The iPhone shows one card at a time, switched by the plans' names at the top.
                let picker = app.descendants(matching: .any)["plans.switch"]
                XCTAssertTrue(picker.waitForExistence(timeout: 30), "the plans' names to switch the card")
                picker.buttons[names[id] ?? id].tap()
            }
            let card = app.descendants(matching: .any)["plans.card.\(id)"]
            XCTAssertTrue(card.waitForExistence(timeout: 30), "\(id)'s card on the plans screen")
            let price = app.descendants(matching: .any)["plans.price.\(id)"]
            XCTAssertTrue(price.exists, "\(id)'s price")
            // One line, scaled to fit rather than broken: two lines of a 26 pt price at the largest text pass 120 pt.
            XCTAssertLessThan(price.frame.height, 120, "\(id)'s price is one line, not broken across two")
        }
        XCTAssertTrue(app.descendants(matching: .any)["plans.terms"].exists, "the subscription terms, once under the cards")
        XCTAssertFalse(app.buttons.containing(NSPredicate(format: "label BEGINSWITH %@", "Subscribe for")).firstMatch.exists,
                       "never the 1.0 page's Subscribe for")
    }

    @MainActor
    private func within(_ seconds: TimeInterval, every: TimeInterval = 0.1, _ condition: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        repeat {
            if condition() { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(every))
        } while Date() < end
        return condition()
    }
}
