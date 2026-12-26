import XCTest
@testable import Tafs

/// The plan cards: KIFF's offering drawn as a single list on the plans' own screen, at the App Store's prices.
@MainActor
final class PlanCardsTests: XCTestCase {
    private func item(credits: Int) -> Offering.Item {
        Offering.Item(id: "solo_plus", kind: .plan, name: "Solo Plus", line: "3,000 credits a month", credits: credits)
    }

    private func product(_ price: Decimal?, _ currency: String?) -> StoreProduct {
        StoreProduct(id: "p", displayName: "Solo Plus", displayPrice: "x", subscription: .init(period: "month"), price: price, currencyCode: currency)
    }

    /// The single list: one column of full-width cards, each with its price and KIFF's period line above
    /// one filled button the same on every card, "Cancel anytime" under it, and what it adds to the plan before it; the
    /// terms once under the cards; no bar, badge, per-1,000 price, selection or columns. The free trial is drawn above
    /// Choose where the App Store gives this person one.
    func testATrialIsShownBesideChooseOnlyWhenTheStoreGivesOneAndTermsFollowTheButton() throws {
        let trial = StoreProduct(id: "p.plus", displayName: "Solo Plus", displayPrice: "€49", subscription: .init(period: "month", freeTrial: "1 week"))
        let none = StoreProduct(id: "p.plus", displayName: "Solo Plus", displayPrice: "€49", subscription: .init(period: "month"))
        XCTAssertEqual(PlanCards.trialLine(trial), Words.Billing.startsFree(trial: "1 week"))
        XCTAssertNil(PlanCards.trialLine(none))
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let view = try String(contentsOf: views.appendingPathComponent("PlanCards.swift"), encoding: .utf8)
        let line = try XCTUnwrap(view.range(of: "let trial = Self.trialLine(product) {"))
        let price = try XCTUnwrap(view.range(of: "Text(verbatim: product.displayPrice)"))
        let choose = try XCTUnwrap(view.range(of: "Button { choose(plan) } label: {"))
        XCTAssertTrue(price.lowerBound < choose.lowerBound, "the price above its button")
        XCTAssertTrue(line.lowerBound < choose.lowerBound, "the trial, then Choose")
        // How to cancel is said once, in the terms under the cards, with its condition: never a short line per card.
        XCTAssertFalse(view.contains("cancelAnytime"))
        // One filled style for every card's button: no outlined one that reads as disabled.
        XCTAssertTrue(view.contains(".buttonStyle(PrimaryButtonStyle())"))
        XCTAssertFalse(view.contains("OutlineButtonStyle"))
        let card = try XCTUnwrap(view.range(of: "@ViewBuilder private func card("))
        let terms = try XCTUnwrap(view.range(of: "if let terms = SoloView.terms(plans.filter { offering.draw($0) == .choose }"))
        XCTAssertTrue(terms.lowerBound < card.lowerBound, "the terms are drawn once in the cards' body, never in each card")
        XCTAssertNil(view.range(of: "SoloView.terms(product, plan:"), "no card carries the paragraph itself")
        XCTAssertTrue(view.contains(".lineLimit(1).minimumScaleFactor(0.5)"), "the price on one line")
        for gone in ["perThousand(", "Meter(", "plan.badge", "HStack(alignment: .top", "TabView", "Picker(", "onTapGesture"] {
            XCTAssertNil(view[view.range(of: "struct PlanCards")!.lowerBound...].range(of: gone), "no \(gone) on the cards")
        }
    }

    /// Each card lists what it adds to the plan above it, from KIFF's own lines; the first lists all it includes.
    func testEachCardListsWhatItAddsToThePlanBefore() {
        func item(_ id: String, _ included: [String], line: String = "x") -> Offering.Item {
            let json = #"{"id":"\#(id)","kind":"plan","name":"\#(id)","line":"\#(line)","credits":1,"included":\#(String(decoding: try! JSONEncoder().encode(included), as: UTF8.self))}"#
            return try! JSONDecoder().decode(Offering.Item.self, from: Data(json.utf8))
        }
        let solo = item("solo", ["500 credits a month for your tafs' runs", "Coach", "Packs on top"], line: "500 credits a month")
        let plus = item("plus", ["3,000 credits a month for your tafs' runs", "Coach", "Packs on top"], line: "3,000 credits a month")
        XCTAssertEqual(PlanCards.adds(solo, to: nil), ["500 credits a month for your tafs' runs", "Coach", "Packs on top"])
        XCTAssertEqual(PlanCards.adds(plus, to: solo), ["3,000 credits a month for your tafs' runs"])
        XCTAssertEqual(PlanCards.adds(solo, to: solo), [])
        // "Everything in Solo, plus:" only where the plan has all Solo's lines but the one it replaces (its credits).
        XCTAssertTrue(PlanCards.builds(plus, on: solo))
        XCTAssertFalse(PlanCards.builds(item("other", ["Something else", "And more"]), on: solo), "not built on it: all its lines, no heading")
        // The one line allowed missing is the plan below's credits line, never another.
        XCTAssertFalse(PlanCards.builds(item("nocoach", ["500 credits a month for your tafs' runs", "Packs on top"]), on: solo),
                       "a plan missing Coach doesn't build on Solo")
        XCTAssertTrue(PlanCards.builds(item("same", solo.included), on: solo))
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let usage = try! String(contentsOf: views.appendingPathComponent("UsageView.swift"), encoding: .utf8)
        XCTAssertTrue(usage.contains("if buy.solo || buy.tiers, model.usage?.store != nil {"), "Change plan on a plan: KIFF's tiers offer, not only Solo's")
        let page = try! String(contentsOf: views.appendingPathComponent("PlanViews.swift"), encoding: .utf8)
        XCTAssertNotNil(page.range(of: "plans.readFailed"), "a failed refresh says so above the plans it keeps")
        // A plan KIFF sells that the App Store hasn't priced says so in its button's place.
        let cards = try! String(contentsOf: views.appendingPathComponent("PlanCards.swift"), encoding: .utf8)
        XCTAssertTrue(cards.contains("Text(Words.Plans.notAvailableAppStore(plan: plan.name))"))
        // A plan KIFF lists without a buy and without its own line: the app's line, never a blank card.
        XCTAssertTrue(cards.contains("Text(Words.Plans.notAvailable)"))
        // A price only with its period: without one, the plan is as unpriced.
        XCTAssertTrue(cards.contains("offering.words.perMonth != nil || $0.subscription?.period != nil ? $0 : nil"))
        XCTAssertEqual(cards.components(separatedBy: "offering.words.perMonth != nil ||").count - 1, 1, "one check, for the cards and the terms alike")
        // An empty KIFF line never makes every line its credits line.
        // (KIFF's offering never decodes an item without a line, so it's made here directly.)
        var noLine = Offering.Item(id: "solo", kind: .plan, name: "Solo", line: "", credits: 1)
        noLine.included = ["a", "b"]
        XCTAssertFalse(PlanCards.builds(item("plus", ["b"]), on: noLine))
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

    private static let noPlanCurrent = noPlan.replacingOccurrences(of: #","buy":true"#, with: #","buy":true,"current":true"#)

    /// A first plan bought, recorded by KIFF.
    private func buying(_ offering: String, then after: String) async throws -> (AppModel, Offering.Item) {
        let (model, store) = try await model(offering)
        store.bought = store.purchaseNamed(1, product: "bot.tafs.soloplus.monthly")
        StubProtocol.responses["POST /v1/me/billing/apple/transactions"] = (200, "{}")
        StubProtocol.thenRespond["POST /v1/me/billing/apple/transactions"] = ["GET /v1/offering?channel=apple": (200, after)]
        model.confirmWaits = [0, 0]
        return (model, try XCTUnwrap(model.offering?.plans.first))
    }

    /// Bought, and KIFF's offering read after it marks that plan the account's: Choose a plan gives its place to frame 2,
    /// "You're on Solo Plus", and Done closes it with nothing else opened.
    func testAPlanBoughtAndAddedIsConfirmedByName() async throws {
        let (model, plus) = try await buying(Self.noPlan, then: Self.noPlanCurrent)
        let bought = await model.subscribe(plus)
        XCTAssertTrue(bought)
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: false), "frame 2")
        XCTAssertNil(model.planMessage, "no note on the list beside it")
        XCTAssertFalse(Words.Billing.confirmedTitle(plan: "Solo Plus").isEmpty)
        model.dismissPurchaseConfirm()
        XCTAssertNil(model.purchaseConfirm)
    }

    /// Bought, and KIFF hasn't marked it yet: frame 3, "Almost there", read again until it is; when the reads run out it
    /// says KIFF hasn't added it, with Try again, which starts over and turns into frame 2 once KIFF has it.
    func testAPlanKIFFHasntAddedWaitsThenSaysSoWithTryAgain() async throws {
        let (model, plus) = try await buying(Self.noPlan, then: Self.noPlan)
        _ = await model.subscribe(plus)
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: true), "frame 3, read again")
        XCTAssertTrue(model.purchaseConfirm?.reads == true)
        await model.awaitPurchaseConfirmed()
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: true, notAdded: true),
                       "the reads ran out: said, never a wait with no end")
        model.checkPurchaseAgain()
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: true), "Try again reads from the start")
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (200, Self.noPlanCurrent)
        await model.awaitPurchaseConfirmed()
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: false), "KIFF has it now: frame 2 in place")
    }

    /// Bought, and KIFF marks it as the plan the account moves to at its renewal: KIFF's own line for it, kept as it is and
    /// never read again, never "You're on" a plan that hasn't started.
    func testAPlanThatStartsAtTheRenewalSaysKIFFsLineForIt() async throws {
        let scheduled = Self.noPlan.replacingOccurrences(of: #","buy":true"#, with: #","scheduled":true,"scheduled_line":"You'll move to Solo Plus on 3 Jan.""#)
        let (model, plus) = try await buying(Self.noPlan, then: scheduled)
        _ = await model.subscribe(plus)
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: true, words: "You'll move to Solo Plus on 3 Jan."))
        XCTAssertEqual(model.purchaseConfirm?.reads, false, "in its own words: not read again")
    }

    /// KIFF marks the plan `scheduled` only on a later read, while the confirmation waits: its own line stands, never "not
    /// added" when the reads run out.
    func testAMoveAtTheRenewalKIFFMarksLaterStillSaysItsLine() async throws {
        let scheduled = Self.noPlan.replacingOccurrences(of: #","buy":true"#, with: #","scheduled":true,"scheduled_line":"You'll move to Solo Plus on 3 Jan.""#)
        let (model, plus) = try await buying(Self.noPlan, then: Self.noPlan)
        _ = await model.subscribe(plus)
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: true), "not marked yet: frame 3, read again")
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (200, scheduled)
        await model.awaitPurchaseConfirmed()
        XCTAssertEqual(model.purchaseConfirm, PurchaseConfirm(item: "solo_plus", waiting: true, words: "You'll move to Solo Plus on 3 Jan."))
    }

    /// While KIFF hasn't marked the plan, the confirmation reads KIFF's offering after every one of its waits before it says
    /// "not added": it never gives up after one read.
    func testTheConfirmationReadsAgainAfterEachWaitBeforeSayingNotAdded() async throws {
        let (model, plus) = try await buying(Self.noPlan, then: Self.noPlan)
        model.confirmWaits = [0, 0, 0]
        _ = await model.subscribe(plus)
        let offering = { StubProtocol.sent.filter { $0.url?.path == "/v1/offering" }.count }
        let before = offering()
        await model.awaitPurchaseConfirmed()
        XCTAssertGreaterThanOrEqual(offering() - before, 3, "one read after each of the three waits")
        XCTAssertEqual(model.purchaseConfirm?.notAdded, true)
    }

    /// Cancelled at the App Store: no confirmation, and Choose a plan stays.
    func testACancelledPurchaseConfirmsNothing() async throws {
        let (model, _) = try await model(Self.noPlan)
        let plus = try XCTUnwrap(model.offering?.plans.first)
        let bought = await model.subscribe(plus)
        XCTAssertFalse(bought)
        XCTAssertNil(model.purchaseConfirm)
    }

    /// From no plan there's nothing to replace: a first purchase asks nothing of StoreKit first.
    func testAFirstPlanFromNoPlanIsBoughtWithoutTheCheck() async throws {
        let (model, store) = try await model(Self.noPlan)
        let plus = try XCTUnwrap(model.offering?.plans.first)
        _ = await model.subscribe(plus)
        XCTAssertEqual(store.tokens.count, 1)
    }

    /// One job per screen: Plan & usage draws no plan card and no 1.0 row, only one row to the plans'
    /// own screen (`SoloView`), the only view that draws `PlanCards`; a no-plan prompt opens that screen too.
    func testOnlyThePlansScreenDrawsTheCardsAndPlanAndUsageHasOneRowToIt() throws {
        let tafs = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let usage = try String(contentsOf: tafs.appendingPathComponent("Views/UsageView.swift"), encoding: .utf8)
        XCTAssertNil(usage.range(of: "PlanCards("), "no card on Plan & usage")
        XCTAssertNil(usage.range(of: "plansOffered"), "no 1.0 plan rows")
        let row = try XCTUnwrap(usage.range(of: "NavigationLink(destination: SoloView().environmentObject(model)) {"))
        XCTAssertNotNil(usage.range(of: ".accessibilityIdentifier(\"usage.plans\")", range: row.upperBound..<usage.endIndex))
        XCTAssertEqual(usage.components(separatedBy: "NavigationLink(destination: SoloView()").count - 1, 1, "one row to the plans")
        // Across the app, only the plans' screen draws the cards.
        let views = try FileManager.default.contentsOfDirectory(atPath: tafs.appendingPathComponent("Views").path)
        let drawing = try views.filter { try String(contentsOf: tafs.appendingPathComponent("Views/\($0)"), encoding: .utf8).contains("PlanCards(purchases:") }
        XCTAssertEqual(drawing, ["PlanViews.swift"])
        // A no-plan prompt's Choose a plan opens the plans' screen, in a taf's chat and in Coach's.
        for file in ["Views/TafChatView.swift", "Views/SetupChatView.swift"] {
            let text = try String(contentsOf: tafs.appendingPathComponent(file), encoding: .utf8)
            let prompt = try XCTUnwrap(text.range(of: "PlanPrompt(words: words, choose: {"), file)
            let line = text[prompt.lowerBound...].prefix(while: { $0 != "\n" })
            XCTAssertTrue(line.contains("model.plansRequested = true"), file)
        }
        let app = try String(contentsOf: tafs.appendingPathComponent("App/TafsApp.swift"), encoding: .utf8)
        let sheet = try XCTUnwrap(app.range(of: "model.signedIn && model.plansRequested"))
        XCTAssertNotNil(app.range(of: "SoloView()", range: sheet.upperBound..<app.endIndex))
    }

    /// A refresh whose offering read fails keeps the cards read for this account, and says why: never the 1.0 page.
    func testAFailedOfferingReadKeepsTheCardsAndSaysWhy() async throws {
        let (model, _) = try await model(Self.noPlan)
        let shown = model.offering
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (503, #"{"error":"unavailable"}"#)
        await model.refreshUsage()
        XCTAssertEqual(model.offering, shown, "the cards read before stay")
        XCTAssertNotNil(model.offeringError)
        XCTAssertTrue(model.offeringError?.hasPrefix(Words.Billing.plansCouldNotRead(why: "").trimmingCharacters(in: .whitespaces)) == true)
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (200, Self.noPlan)
        await model.refreshUsage()
        XCTAssertNil(model.offeringError, "a read that works clears why")
    }

    /// The purchase page draws KIFF's offering as cards when it lists plans, before the earlier pages; the cards' button
    /// buys through `subscribe(_ item:)`, which buys only what KIFF marks `buy`.
    func testThePageDrawsTheOfferingAsCardsAndBuysOnlyWhatKIFFSells() throws {
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let page = try String(contentsOf: views.appendingPathComponent("Views/PlanViews.swift"), encoding: .utf8)
        let cards = try XCTUnwrap(page.range(of: "if let offering = model.offering, !offering.plans.isEmpty {"))
        let unread = try XCTUnwrap(page.range(of: "PlansUnread()", range: cards.upperBound..<page.endIndex))
        XCTAssertTrue(cards.lowerBound < unread.lowerBound, "the cards, else why there are none: no 1.0 page between")
        XCTAssertNil(page.range(of: "planOffer("))
        XCTAssertNil(page.range(of: "subscribeSolo"))
        let model = try String(contentsOf: views.appendingPathComponent("App/AppModel.swift"), encoding: .utf8)
        // "You're on …" only when KIFF's offering, read again, marks that very plan current: a tier change from Solo reads
        // Solo before it's bought, so "the plan is Solo" proves nothing; until then the confirmation waits (frame 3).
        XCTAssertTrue(model.contains("if now?.current == true { return PurchaseConfirm(item: item.id, waiting: false) }"))
        // The card draws and the tap buys by the rules the buy vector pins (`OfferingBuyVectorTests`), never its own.
        let view = try String(contentsOf: views.appendingPathComponent("Views/PlanCards.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("switch offering.draw(plan) {"))
        XCTAssertTrue(model.contains("switch shown.tap(item, owns: owns) {"))
    }
}
