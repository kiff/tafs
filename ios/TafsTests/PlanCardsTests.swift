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

    private static let token = "6f1c2b9e-3a4d-4c1f-9e2a-1b2c3d4e5f60"
    /// On Solo with the App Store, Solo Plus offered as an upgrade; or, with no plan, the plans offered first-hand.
    private static let onSolo = #"{"channel":"apple","store":"apple","billed_by":"apple","items":[{"id":"solo","kind":"plan","name":"Solo","line":"500 credits a month","credits":500,"product":"bot.tafs.solo.monthly","current":true},{"id":"solo_plus","kind":"plan","name":"Solo Plus","line":"3,000 credits a month","credits":3000,"product":"bot.tafs.soloplus.monthly","buy":true,"change":"upgrade"}]}"#
    private static let noPlan = #"{"channel":"apple","store":"apple","items":[{"id":"solo_plus","kind":"plan","name":"Solo Plus","line":"3,000 credits a month","credits":3000,"product":"bot.tafs.soloplus.monthly","buy":true}]}"#

    /// A signed-in model whose KIFF answers `offering`, with the App Store driven by a fake.
    private func model(_ offering: String) async throws -> (AppModel, FakeStore) {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let store = FakeStore(log: StoreLog())
        let model = AppModel(signer: StubSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session),
                             purchases: Purchases(front: store))
        model.storefrontCountry = { nil }
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me"] = (200, #"{"tenant_id":"t1","tenant_slug":"acme"}"#)
        StubProtocol.responses["GET /v1/me/usage"] = (200, PurchasesTests.read)
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (200, offering)
        await model.useSession("kiff_dev_x", tenant: "t1")
        await model.refreshUsage()
        XCTAssertNotNil(model.offering, "the offering read")
        return (model, store)
    }

    /// A plan change asks StoreKit first whether this Apple Account holds the current plan for this account: with no
    /// entitlement, or one bought for another account, nothing is bought and the page says the App Store couldn't confirm.
    func testAPlanChangeNeedsThisAppleAccountToHoldTheCurrentPlan() async throws {
        let (model, store) = try await model(Self.onSolo)
        let plus = try XCTUnwrap(model.offering?.plans.first { $0.id == "solo_plus" })
        let bought = await model.subscribe(plus)
        XCTAssertFalse(bought)
        XCTAssertEqual(store.tokens, [], "no entitlement here: nothing bought")
        XCTAssertEqual(model.planMessage, Words.Billing.appStoreCouldNotConfirm)

        store.holding = ["bot.tafs.solo.monthly|\(UUID())"]
        _ = await model.subscribe(plus)
        XCTAssertEqual(store.tokens, [], "held for another account: nothing bought")

        store.holding = ["bot.tafs.solo.monthly|\(Self.token.uppercased())"]
        _ = await model.subscribe(plus)
        XCTAssertEqual(store.tokens.map(\.uuidString), [Self.token.uppercased()], "held for this account: the change is bought")
    }

    /// A plan billed by the App Store with no current row listed (and no `change`) still counts as a change: with nothing
    /// to check it against, nothing is bought, never a fresh second subscription.
    func testABilledPlanWithNoCurrentRowFailsClosed() async throws {
        let billedNoCurrent = #"{"channel":"apple","store":"apple","billed_by":"apple","items":[{"id":"solo_plus","kind":"plan","name":"Solo Plus","line":"3,000 credits a month","credits":3000,"product":"bot.tafs.soloplus.monthly","buy":true}]}"#
        let (model, store) = try await model(billedNoCurrent)
        store.holding = ["bot.tafs.solo.monthly|\(Self.token.uppercased())"]
        let plus = try XCTUnwrap(model.offering?.plans.first)
        XCTAssertEqual(model.offering?.draw(plus), Offering.Draw.none, "no current plan to replace: no Choose drawn")
        let bought = await model.subscribe(plus)
        XCTAssertFalse(bought)
        XCTAssertEqual(store.tokens, [], "no current plan to check: nothing bought")
    }

    /// A card drawn from an earlier read buys by the offering read now: once KIFF switches the plan off (`buy` gone), the
    /// card's old item buys nothing, never on the answer it was drawn from.
    func testAnOldCardBuysByTheOfferingReadNow() async throws {
        let (model, store) = try await model(Self.noPlan)
        let old = try XCTUnwrap(model.offering?.plans.first)
        XCTAssertTrue(old.buy)
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (200, Self.noPlan.replacingOccurrences(of: #","buy":true"#, with: ""))
        await model.refreshUsage()
        XCTAssertEqual(model.offering?.plans.first?.buy, false, "read again, switched off")
        let bought = await model.subscribe(old)
        XCTAssertFalse(bought)
        XCTAssertEqual(store.tokens, [], "nothing bought on the old answer")
    }

    /// From no plan there's nothing to replace: a first purchase asks nothing of StoreKit first.
    func testAFirstPlanFromNoPlanIsBoughtWithoutTheCheck() async throws {
        let (model, store) = try await model(Self.noPlan)
        let plus = try XCTUnwrap(model.offering?.plans.first)
        _ = await model.subscribe(plus)
        XCTAssertEqual(store.tokens.count, 1)
    }

    /// With KIFF's offering, Plan & usage draws the plan cards themselves, before the earlier rows: no row per plan that
    /// opens a page of every plan again (the owner on TestFlight 1.1, 3 Dec), what a purchase that didn't finish says,
    /// and the terms' links under them.
    func testPlanAndUsageDrawsTheCardsWithNoRowsInBetween() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let usage = try String(contentsOf: views.appendingPathComponent("UsageView.swift"), encoding: .utf8)
        let cards = try XCTUnwrap(usage.range(of: "if buy.solo, model.usage?.store != nil, let offering = model.offering, !offering.plans.isEmpty {"))
        // Drawn unpaged: inside Plan & usage's own scroll, one card at its full height, so only the page scrolls.
        let drawn = try XCTUnwrap(usage.range(of: "PlanCards(purchases: model.purchases, offering: offering, bought: { Task { await model.refreshUsage() } }, paged: false)", range: cards.upperBound..<usage.endIndex))
        // What a purchase that didn't finish says, as the purchase page does under its cards, then the terms' links.
        let note = try XCTUnwrap(usage.range(of: "PlanPurchaseNote(purchases: model.purchases)", range: drawn.upperBound..<usage.endIndex))
        let links = try XCTUnwrap(usage.range(of: "PlanLegalLinks()", range: note.upperBound..<usage.endIndex))
        let page = try String(contentsOf: views.appendingPathComponent("PlanViews.swift"), encoding: .utf8)
        XCTAssertTrue(page.contains("PlanPurchaseNote(purchases: purchases)"), "the purchase page says the same")
        let note2 = try XCTUnwrap(page.range(of: "struct PlanPurchaseNote: View {"))
        XCTAssertNotNil(page.range(of: "ConfirmingPurchaseLine()", range: note2.upperBound..<page.endIndex))
        XCTAssertNotNil(page.range(of: "model.planMessage", range: note2.upperBound..<page.endIndex))
        let cardsView = try String(contentsOf: views.appendingPathComponent("PlanCards.swift"), encoding: .utf8)
        XCTAssertTrue(cardsView.contains("if !paged, let shown ="), "unpaged: one card, no TabView of ScrollViews")
        let rows = try XCTUnwrap(usage.range(of: "} else if buy.solo, model.usage?.store != nil {"))
        XCTAssertTrue(links.lowerBound < rows.lowerBound, "the cards, then their terms, before the earlier rows")
        XCTAssertNil(usage[cards.upperBound..<rows.lowerBound].range(of: "NavigationLink"), "no row to open between the page and the cards")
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
        // The card draws and the tap buys by the rules the buy vector pins (`OfferingBuyVectorTests`), never its own.
        let view = try String(contentsOf: views.appendingPathComponent("Views/PlanCards.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("let drawn = offering.draw(plan)"))
        XCTAssertTrue(model.contains("switch shown.tap(item, owns: owns) {"))
    }
}
