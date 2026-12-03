import XCTest
@testable import Tafs

/// App 1.2's plan cards: the per-1,000 figure the app works out from the App Store's own price (KIFF sends none on the
/// App Store's channel), and the purchase page drawing KIFF's offering as cards when it lists plans.
@MainActor
final class PlanCardsTests: XCTestCase {
    private func item(credits: Int) -> Offering.Item {
        Offering.Item(id: "solo_plus", kind: .plan, name: "Solo Plus", line: "3,000 credits a month", credits: credits)
    }

    private func product(_ price: Decimal?, _ currency: String?) -> StoreProduct {
        StoreProduct(id: "p", displayName: "Solo Plus", displayPrice: "x", subscription: .init(period: "month"), price: price, currencyCode: currency)
    }

    /// The App Store's price per 1,000 credits, in its currency and the person's locale, rounded half up to the
    /// currency's minor unit, with 1,000 in the locale's own grouping.
    func testThePerThousandFigureIsTheStoresPriceRoundedHalfUpInItsCurrency() {
        let us = Locale(identifier: "en_US")
        XCTAssertEqual(item(credits: 3000).perThousand(product(49, "EUR"), locale: us), "€16.33 per 1,000 credits")
        XCTAssertEqual(item(credits: 500).perThousand(product(Decimal(string: "12.49"), "EUR"), locale: us), "€24.98 per 1,000 credits")
        // Half up, never to the even cent: 10.005 is 10.01.
        XCTAssertEqual(item(credits: 1000).perThousand(product(Decimal(string: "10.005"), "USD"), locale: us), "$10.01 per 1,000 credits")
        // A currency with no minor unit keeps none.
        XCTAssertEqual(item(credits: 3000).perThousand(product(7800, "JPY"), locale: us), "¥2,600 per 1,000 credits")
        XCTAssertEqual(Offering.thousand(Locale(identifier: "de_DE")), "1.000")
    }

    /// The free trial is drawn beside Choose where the App Store gives this person one, and nothing where it doesn't; every
    /// offer's terms follow its button, naming the plan, as the earlier page's did.
    func testATrialIsShownBesideChooseOnlyWhenTheStoreGivesOneAndTermsFollowTheButton() throws {
        let trial = StoreProduct(id: "p.plus", displayName: "Solo Plus", displayPrice: "€49", subscription: .init(period: "month", freeTrial: "1 week"))
        let none = StoreProduct(id: "p.plus", displayName: "Solo Plus", displayPrice: "€49", subscription: .init(period: "month"))
        XCTAssertEqual(PlanCards.trialLine(trial), Words.Billing.startsFree(trial: "1 week"))
        XCTAssertNil(PlanCards.trialLine(none))
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let view = try String(contentsOf: views.appendingPathComponent("PlanCards.swift"), encoding: .utf8)
        let line = try XCTUnwrap(view.range(of: "if let trial = Self.trialLine(product) {"))
        let choose = try XCTUnwrap(view.range(of: "Button(title) { choose(plan) }.buttonStyle(PrimaryButtonStyle())"))
        let terms = try XCTUnwrap(view.range(of: "Text(SoloView.terms(product, plan: plan.name))"))
        XCTAssertTrue(line.lowerBound < choose.lowerBound && choose.lowerBound < terms.lowerBound, "the trial, Choose, then the terms")
    }

    /// Without the App Store's price and currency, or without credits, no figure: never one the app made up.
    func testNoPriceOrCurrencyMeansNoFigure() {
        XCTAssertNil(item(credits: 3000).perThousand(nil))
        XCTAssertNil(item(credits: 3000).perThousand(product(nil, "EUR")))
        XCTAssertNil(item(credits: 3000).perThousand(product(49, nil)))
    }

    /// The purchase page draws KIFF's offering as cards when it lists plans, before the earlier pages; the cards' button
    /// buys through `subscribe(_ item:)`, which buys only what KIFF marks `buy`.
    func testThePageDrawsTheOfferingAsCardsAndBuysOnlyWhatKIFFSells() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let page = try String(contentsOf: views.appendingPathComponent("Views/PlanViews.swift"), encoding: .utf8)
        let cards = try XCTUnwrap(page.range(of: "if let offering = model.offering, !offering.plans.isEmpty {"))
        let older = try XCTUnwrap(page.range(of: "} else if let store = model.usage?.store, !model.plansOffered.isEmpty {"))
        XCTAssertTrue(cards.lowerBound < older.lowerBound)
        let model = try String(contentsOf: views.appendingPathComponent("App/AppModel.swift"), encoding: .utf8)
        // Done only when KIFF's offering, read again, marks that very plan current: a tier change from Solo reads Solo
        // before it's bought, so "the plan is Solo" proves nothing.
        XCTAssertTrue(model.contains("guard offering?.plans.first(where: \\.current)?.id == item.id else {"))
        let view = try String(contentsOf: views.appendingPathComponent("Views/PlanCards.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("} else if plan.buy, let product {"), "a Choose only where KIFF says it can be bought")
        // Another store bills the plan: no Choose whatever `buy` says, decided from `billed_by`; KIFF's line only shown.
        let elsewhere = try XCTUnwrap(view.range(of: "} else if offering.billedByAnother {"))
        let buy = try XCTUnwrap(view.range(of: "} else if plan.buy, let product {"))
        XCTAssertTrue(elsewhere.lowerBound < buy.lowerBound, "billed elsewhere is checked before Choose")
        XCTAssertTrue(model.contains("guard item.kind == .plan, item.buy, let product = item.product, offering?.billedByAnother == false,"))
    }
}
