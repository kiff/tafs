import XCTest
@testable import Tafs

/// Solo Plus and Solo Max bought first-hand on iPhone and iPad, from no plan, through the App Store product KIFF names for
/// each (contracts/kiff-usage-plans.json): offered only while KIFF sells more than Solo and marks no plan as the account's,
/// each with its own terms naming the plan as KIFF names it. An account already on a plan changes it on Apple's own page.
@MainActor
final class TierPurchaseTests: XCTestCase {
    private func contractStore() throws -> KIFFClient.Usage.Store {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/kiff-usage-plans.json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        let answer = try XCTUnwrap(root?["answer"])
        return try KIFFClient.decoder.decode(KIFFClient.Usage.Store.self, from: JSONSerialization.data(withJSONObject: answer))
    }

    private func store(_ json: String) throws -> KIFFClient.Usage.Store {
        try KIFFClient.decoder.decode(KIFFClient.Usage.Store.self, from: Data(json.utf8))
    }

    /// Each plan's App Store product is KIFF's, and the App Store is asked for each once, beside Solo's and the packs'.
    func testEachPlansProductIsKIFFsAndAskedForOnce() throws {
        let s = try contractStore()
        XCTAssertEqual(s.plans.map(\.appleProduct), ["bot.tafs.solo.monthly", "bot.tafs.soloplus.monthly", "bot.tafs.solomax.monthly"])
        XCTAssertEqual(s.products, ["bot.tafs.solo.monthly", "bot.tafs.soloplus.monthly", "bot.tafs.solomax.monthly"])
        let blank = try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"a","apple_product":" "}]}"#)
        XCTAssertNil(blank.plans.first?.appleProduct, "a blank product is none")
        XCTAssertEqual(blank.products, ["s"])
    }

    /// The plans are offered first-hand only from no plan, while KIFF sells more than Solo, each once, each with a product.
    func testPlansAreOfferedFirstHandOnlyFromNoPlan() throws {
        // The contract's account is on Solo (KIFF marks it): it changes plan on Apple's page, so nothing is offered here.
        XCTAssertEqual(try contractStore().offered, [])
        let none = #"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","apple_product":"p.solo"},{"id":"plus","name":"Solo Plus","line":"3,000","apple_product":"p.plus"},{"id":"max","name":"Solo Max","line":"12,000","apple_product":"p.max"}]}"#
        XCTAssertEqual(try store(none).offered.map(\.id), ["solo", "plus", "max"])
        XCTAssertEqual(try store(none).offered.map(\.appleProduct), ["p.solo", "p.plus", "p.max"])
        // The tiers off: Solo alone, offered as before.
        XCTAssertEqual(try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","apple_product":"p.solo"}]}"#).offered, [])
        // A plan with no App Store product, or an id twice: none offered, never a plan with nothing to buy.
        XCTAssertEqual(try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","apple_product":"p.solo"},{"id":"plus","name":"Solo Plus","line":"3,000"}]}"#).offered, [])
        XCTAssertEqual(try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","apple_product":"p.solo"},{"id":"solo","name":"Solo","line":"500","apple_product":"p.solo2"}]}"#).offered, [])
    }

    /// The plans are offered only while tafs cloud's balance offers the tiers (`buy.tiers`, KIFF's `can_buy.tiers`), and only
    /// on its own `true`: anything else, or a tafs cloud from before that sends none, keeps the page Solo's alone. As Android.
    func testPlansAreOfferedOnlyWhileTheBalanceOffersTheTiers() throws {
        let none = try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","apple_product":"p.solo"},{"id":"plus","name":"Solo Plus","line":"3,000","apple_product":"p.plus"},{"id":"max","name":"Solo Max","line":"12,000","apple_product":"p.max"}]}"#)
        let buy = { (json: String) in try JSONDecoder().decode(TafsCloud.Balance.Buy.self, from: Data(json.utf8)) }
        XCTAssertEqual(AppModel.plansOffered(none, buy: try buy(#"{"solo":true,"packs":false,"tiers":true}"#)).map(\.id), ["solo", "plus", "max"])
        for json in [#"{"solo":true,"packs":false}"#, #"{"solo":true,"tiers":false}"#, #"{"solo":true,"tiers":"true"}"#,
                     #"{"solo":true,"tiers":1}"#, #"{"solo":true,"tiers":null}"#, #"{"solo":true,"tiers":["p.plus"]}"#] {
            XCTAssertEqual(AppModel.plansOffered(none, buy: try buy(json)), [], json)
        }
        XCTAssertEqual(AppModel.plansOffered(none, buy: nil), [], "no balance read")
        XCTAssertEqual(AppModel.plansOffered(nil, buy: try buy(#"{"tiers":true}"#)), [], "no store")
        // Offered by the balance, still never from a plan: the store's own rule stands.
        XCTAssertEqual(AppModel.plansOffered(try contractStore(), buy: try buy(#"{"tiers":true}"#)), [])
    }

    /// Once KIFF sells more than Solo, Plan & usage shows one row per offered plan, each in KIFF's name and line ("3,000
    /// credits a month"), never one row called Solo with Plus and Max behind it; the page they open is "Choose a plan".
    /// Solo alone keeps its row and its page as before.
    func testEachOfferedPlanHasItsOwnRowAndThePageIsChooseAPlan() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let usage = try String(contentsOf: views.appendingPathComponent("UsageView.swift"), encoding: .utf8)
        let rows = try XCTUnwrap(usage.range(of: "let plans = model.plansOffered"))
        let each = try XCTUnwrap(usage.range(of: "ForEach(plans) { plan in", range: rows.upperBound..<usage.endIndex))
        let name = try XCTUnwrap(usage.range(of: "Text(verbatim: plan.name)", range: each.upperBound..<usage.endIndex))
        XCTAssertNotNil(usage.range(of: "Text(verbatim: plan.line)", range: name.upperBound..<usage.endIndex), "each row says its credits")
        let solo = try XCTUnwrap(usage.range(of: "if plans.isEmpty {"))
        XCTAssertNotNil(usage.range(of: "Text(Words.Usage.solo)", range: solo.upperBound..<usage.endIndex), "Solo alone: its row as before")
        XCTAssertTrue(each.lowerBound < solo.lowerBound)
        let page = try String(contentsOf: views.appendingPathComponent("PlanViews.swift"), encoding: .utf8)
        // "Choose a plan" once KIFF sells more than Solo, by its store plans or its offering's (app 1.2's cards).
        XCTAssertTrue(page.contains(".navigationTitle(model.plansOffered.isEmpty && (model.offering?.plans.isEmpty ?? true) ? Words.Usage.solo : Words.Usage.choosePlan)"))
        XCTAssertEqual(Words.Usage.choosePlan, "Choose a plan")
    }

    /// A plan's terms name the plan as KIFF names it, at the App Store's price and period, with the free trial when this
    /// person can have it, and how to cancel: never Solo's own sentence over another plan.
    func testAPlansTermsNameThePlan() {
        let plus = StoreProduct(id: "p.plus", displayName: "Solo Plus", displayPrice: "€49.99", subscription: .init(period: "month"))
        let terms = SoloView.terms(plus, plan: "Solo Plus")
        XCTAssertTrue(terms.hasPrefix("Solo Plus is a subscription of one month at €49.99"), terms)
        XCTAssertTrue(terms.contains(Words.Billing.cancelAnyTimeLeastDay))
        XCTAssertFalse(terms.contains("Solo is a subscription"))
        let trial = StoreProduct(id: "p.max", displayName: "Solo Max", displayPrice: "€149.99", subscription: .init(period: "month", freeTrial: "1 week"))
        XCTAssertTrue(SoloView.terms(trial, plan: "Solo Max").hasPrefix(Words.Billing.Solo.freeThen(trial: "1 week", price: "€149.99", period: "month")))
    }
}
