import XCTest

/// One plan screen: Plan & usage is the account's plan and usage, with one row that opens
/// the plan cards on their own screen, and every way in reaches that same screen: the iPad's sidebar, Settings' plan card,
/// and the iPhone's Plan & usage. The sample sells KIFF's three plans (`-samplePlans YES`). The cards are one column, each
/// with its own enabled button, and a price stays on one line, at the iPad's width and at the largest Dynamic Type.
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
        if iPad {
            // The iPad opens Settings from the bar's Account button, beside the sidebar.
            let account = app.descendants(matching: .any)["bar.Account"]
            XCTAssertTrue(account.waitForExistence(timeout: 60), "the bar's Account")
            account.tap()
        }
        tapPlanCard(app)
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

    /// One column: the cards stacked, each as wide as the others, every one with its own enabled Choose (none drawn as
    /// if disabled, none to select first).
    @MainActor
    func testTheCardsAreOneColumnEachWithItsOwnButton() throws {
        let app = launchPlans()
        openPlanAndUsage(app)
        openCardsFromRow(app)
        assertTheCards(app)
        var frames: [CGRect] = []
        for id in plans {
            let card = app.descendants(matching: .any)["plans.card.\(id)"]
            frames.append(card.frame)
            let buy = app.buttons["plans.buy.\(id)"]
            XCTAssertTrue(buy.exists, "\(id)'s own Choose")
            XCTAssertTrue(buy.isEnabled, "\(id)'s Choose is enabled")
        }
        for (a, b) in zip(frames, frames.dropFirst()) {
            XCTAssertLessThan(a.minY, b.minY, "each card below the one before")
            XCTAssertEqual(a.width, b.width, accuracy: 1, "every card as wide as the others")
        }
    }

    /// On Solo already: Plan & usage's row says Change plan and opens the same cards, Solo marked as the current plan and
    /// Solo Plus and Solo Max each with its own enabled Choose.
    @MainActor
    func testOnSoloChangePlanOpensTheCards() throws {
        let app = launchPlans(["-samplePlansOn", "solo"])
        openPlanAndUsage(app)
        let row = app.descendants(matching: .any)["usage.plans"]
        XCTAssertTrue(row.waitForExistence(timeout: 30), "Plan & usage's row, on Solo")
        XCTAssertTrue(app.staticTexts["Change plan"].exists, "the row says Change plan on a plan")
        row.tap()
        XCTAssertTrue(app.descendants(matching: .any)["plans.current.solo"].waitForExistence(timeout: 30), "Solo is the current plan")
        for id in ["solo_plus", "solo_max"] {
            XCTAssertTrue(app.buttons["plans.buy.\(id)"].isEnabled, "\(id) can be chosen from Solo")
        }
    }

    /// A plan KIFF sells that the App Store hasn't priced: its card says so in its button's place, with no price and no
    /// Choose, never a blank card.
    @MainActor
    func testAPlanTheStoreHasntPricedSaysWhy() throws {
        let app = launchPlans(["-samplePlanUnpriced", "solo_max"])
        openPlanAndUsage(app)
        openCardsFromRow(app)
        let why = app.descendants(matching: .any)["plans.unavailable.solo_max"]
        XCTAssertTrue(why.waitForExistence(timeout: 30), "Solo Max says it isn't available from the App Store")
        XCTAssertFalse(app.buttons["plans.buy.solo_max"].exists, "no Choose without the App Store's price")
        XCTAssertFalse(app.descendants(matching: .any)["plans.price.solo_max"].exists, "no price from anywhere else")
        XCTAssertTrue(app.buttons["plans.buy.solo_plus"].exists, "the others still sell")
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
            // The tab bar is drawn after launch: counting its buttons before it's there taps index -1.
            let bar = app.tabBars.firstMatch
            XCTAssertTrue(bar.waitForExistence(timeout: 60), "the tab bar")
            bar.buttons.element(boundBy: bar.buttons.count - 1).tap()
            tapPlanCard(app)
        }
    }

    /// Settings' plan card, scrolled to: Settings is a lazy list, and the Plan section, below Your account and People & apps,
    /// isn't in the accessibility tree until it's shown (fewer rows show in the iPad's landscape). The drag is on the list's
    /// side, right of the iPad's sidebar.
    @MainActor
    private func tapPlanCard(_ app: XCUIApplication) {
        let card = app.descendants(matching: .any)["plan-card"]
        _ = card.waitForExistence(timeout: 10)
        for _ in 0..<6 where !(card.exists && card.isHittable) {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.75))
                .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.25)))
            _ = card.waitForExistence(timeout: 3)
        }
        XCTAssertTrue(card.waitForExistence(timeout: 30), "Settings' plan card")
        card.tap()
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
        for id in plans {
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
