import XCTest
@testable import Tafs

/// What's on sale in a channel (`GET /v1/offering`, contracts/kiff-offering-*.json), read as the 1.2 plan screens draw it:
/// KIFF's order, its featured plan, its lines; what can be bought; the plans' buttons replaced where another channel bills
/// the plan; and anything that doesn't read left out, never the list.
@MainActor
final class OfferingTests: XCTestCase {
    private func contract(_ name: String) throws -> Offering {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/kiff-offering-\(name).json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        let answer = try XCTUnwrap(root?["answer"])
        return try KIFFClient.decoder.decode(Offering.self, from: JSONSerialization.data(withJSONObject: answer))
    }

    private func offering(_ json: String) throws -> Offering {
        try KIFFClient.decoder.decode(Offering.self, from: Data(json.utf8))
    }

    /// No plan, on the App Store: the three plans in KIFF's order, each buyable, opening on the featured one, with KIFF's
    /// who-line, badge, bar share and what's included; the App Store's products to ask StoreKit for.
    func testTheAppStoresOfferingFromNoPlan() throws {
        let o = try contract("apple")
        XCTAssertEqual(o.channel, "apple")
        XCTAssertEqual(o.plans.map(\.id), ["solo", "solo_plus", "solo_max"])
        XCTAssertEqual(o.packs, [], "no pack without a plan")
        XCTAssertEqual(o.opening?.id, "solo_plus")
        XCTAssertTrue(o.plans.allSatisfy(\.buy))
        XCTAssertEqual(o.plans.map(\.barPercent), [4, 25, 100])
        let plus = try XCTUnwrap(o.plans.first { $0.id == "solo_plus" })
        XCTAssertEqual(plus.name, "Solo Plus")
        XCTAssertEqual(plus.who, "For one person whose tafs run every day.")
        XCTAssertEqual(plus.badge, "New")
        XCTAssertEqual(plus.credits, 3000)
        XCTAssertEqual(plus.included.count, 4)
        XCTAssertNil(o.plans.first?.badge, "a plan with no badge has none")
        XCTAssertEqual(o.products, ["bot.tafs.solo.monthly", "bot.tafs.soloplus.monthly", "bot.tafs.solomax.monthly"])
        XCTAssertNil(o.billedElsewhere)
        XCTAssertNotNil(o.words.renews)
    }

    /// Google Play bills the plan: the plans are listed with the current one marked, none can be bought or changed here,
    /// and KIFF's line takes their buttons' place; the packs stay on sale.
    func testAPlanAnotherChannelBillsShowsItsLineInPlaceOfTheButtons() throws {
        let o = try contract("apple-billed-elsewhere")
        XCTAssertEqual(o.billedBy, "google")
        XCTAssertEqual(o.billedElsewhere, "Your plan is billed by Google Play. Change it in the tafs app on Android.")
        XCTAssertEqual(o.plans.first { $0.current }?.id, "solo")
        XCTAssertTrue(o.plans.allSatisfy { !$0.buy && $0.change == nil })
        XCTAssertEqual(o.packs.map(\.id), ["credits-500", "credits-1500"])
        XCTAssertTrue(o.packs.allSatisfy(\.buy))
        XCTAssertNil(o.manageURL)
    }

    /// The channel that bills the plan: its upgrades with KIFF's change and its subscriptions page. KIFF doesn't sell the
    /// First month pack on Google Play (its google switch is off), so its packs are the 500 and the 1,500, none bought once.
    func testTheBillingChannelsUpgradesManagePageAndPacks() throws {
        let o = try contract("google")
        XCTAssertEqual(o.manageURL?.absoluteString, "https://play.google.com/store/account/subscriptions")
        XCTAssertEqual(o.plans.filter { $0.change == "upgrade" }.map(\.id), ["solo_plus", "solo_max"])
        XCTAssertEqual(o.packs.map(\.id), ["credits-500", "credits-1500"])
        XCTAssertFalse(o.packs.contains(where: \.once))
    }

    /// Nothing on sale: no item, and KIFF's line drawn instead of any Buy.
    func testNothingOnSaleSaysSo() throws {
        let o = try contract("none")
        XCTAssertEqual(o.items, [])
        XCTAssertNil(o.opening)
        XCTAssertEqual(o.words.none, "Nothing can be bought here right now. Your plan and credits keep working.")
    }

    /// Every contract file reads, each item with an id, a kind, a name, a line and its credits.
    func testEveryContractFileReads() throws {
        for name in ["apple", "apple-billed-elsewhere", "google", "none", "web", "web-billed-elsewhere", "web-no-plan"] {
            let o = try contract(name)
            XCTAssertFalse(o.channel.isEmpty, name)
            XCTAssertTrue(o.items.allSatisfy { !$0.name.isEmpty && !$0.line.isEmpty && $0.credits > 0 }, name)
        }
    }

    /// "Billed elsewhere" is decided from `billed_by` against the channel's own biller alone, never from KIFF's line: the
    /// App Store's plan bills on `apple`, Google Play's on `google`, Stripe's on `web`. Every contract file reads as it says.
    func testBilledElsewhereIsDecidedFromBilledByAlone() throws {
        let expected = ["apple": false, "apple-billed-elsewhere": true, "google": false, "none": false,
                        "web": false, "web-billed-elsewhere": true, "web-no-plan": false]
        for (name, elsewhere) in expected {
            XCTAssertEqual(try contract(name).billedByAnother, elsewhere, name)
        }
        // Billed by Google Play, read on the App Store, with `buy` and `change` left on and no words line: still elsewhere.
        let o = try offering(#"{"channel":"apple","store":"apple","billed_by":"google","items":[{"id":"solo_plus","kind":"plan","name":"Solo Plus","line":"3,000 credits a month","credits":3000,"buy":true,"change":"upgrade","product":"p.plus"}]}"#)
        XCTAssertTrue(o.billedByAnother)
        XCTAssertNil(o.billedElsewhere, "no line, and it's elsewhere all the same")
        XCTAssertTrue(try offering(#"{"channel":"apple","billed_by":"stripe","items":[]}"#).billedByAnother, "no store: the channel's own biller")
        XCTAssertFalse(try offering(#"{"channel":"apple","billed_by":"apple","items":[]}"#).billedByAnother)
    }

    /// The plans the cards' terms name are those that draw Choose (`PlanCards`' own filter): the current plan listed alone
    /// (everything else switched off) offers nothing to choose; with one plan on sale beside it, it does.
    func testOnlyAChoosablePlanMakesItChooseAPlan() throws {
        func choosable(_ o: Offering) -> [String] { o.plans.filter { o.draw($0) == .choose }.map(\.id) }
        let currentOnly = try offering(#"{"channel":"apple","store":"apple","billed_by":"apple","items":[{"id":"solo","kind":"plan","name":"Solo","line":"500 credits a month","credits":500,"product":"bot.tafs.solo.monthly","current":true}]}"#)
        XCTAssertEqual(choosable(currentOnly), [])
        XCTAssertFalse(choosable(try contract("apple")).isEmpty)
        XCTAssertEqual(choosable(try contract("apple-billed-elsewhere")), [], "billed elsewhere: no plan can be chosen here")
    }

    /// With no plan featured (Solo Plus not listed), the screen opens on the first plan.
    func testWithNoFeaturedPlanItOpensOnTheFirst() throws {
        let o = try offering(#"{"channel":"apple","items":[{"id":"solo","kind":"plan","name":"Solo","line":"500 credits a month","credits":500},{"id":"solo_max","kind":"plan","name":"Solo Max","line":"12,000 credits a month","credits":12000}]}"#)
        XCTAssertEqual(o.opening?.id, "solo")
    }

    /// An item that doesn't read is left out, never the list: an unknown kind, no name, no line (a pack with a blank one
    /// too), no credits, an id that isn't KIFF's shape, or one already listed. A plan whose line is blank is kept, its line
    /// "" (vectors/plan-cards.json): it just can't be built on. A field that doesn't read is as if absent; a flag is only
    /// `true`.
    func testAnItemThatDoesntReadIsLeftOutAndOddFieldsAreAbsent() throws {
        let o = try offering(#"""
        {"channel":"apple","billed_by":null,"manage_url":"http://play.google.com/x","items":[
          {"id":"solo","kind":"plan","name":"Solo","line":"500 credits a month","credits":500,"badge":null,"bar_pct":140,"featured":"yes","buy":1,"included":["a",null,"  ","b"]},
          {"id":"gift","kind":"gift","name":"Gift","line":"x","credits":5},
          {"id":"nameless","kind":"plan","line":"x","credits":5},
          {"id":"blank","kind":"plan","name":"Blank","line":"  ","credits":5},
          {"id":"lineless","kind":"plan","name":"Lineless","credits":5},
          {"id":"numberline","kind":"plan","name":"Number","line":5,"credits":5},
          {"id":"blankpack","kind":"pack","name":"Blank pack","line":"  ","credits":5},
          {"id":"free","kind":"pack","name":"Free","line":"x","credits":0},
          {"id":"Bad Id","kind":"pack","name":"Bad","line":"x","credits":5},
          {"id":"solo","kind":"plan","name":"Solo again","line":"x","credits":5},
          "not an item"
        ],"words":{"renews":null,"none":"\u202eNothing"}}
        """#)
        XCTAssertEqual(o.items.map(\.id), ["solo", "blank"])
        XCTAssertEqual(o.items.last?.line, "", "a plan's blank line is kept as none")
        let solo = try XCTUnwrap(o.items.first)
        XCTAssertNil(solo.badge)
        XCTAssertEqual(solo.barPercent, 100, "clamped to 100")
        XCTAssertFalse(solo.featured, "only KIFF's own true")
        XCTAssertFalse(solo.buy, "only KIFF's own true")
        XCTAssertEqual(solo.included, ["a", "b"])
        XCTAssertNil(o.billedBy)
        XCTAssertNil(o.manageURL, "only an https page")
        XCTAssertNil(o.words.renews)
        XCTAssertEqual(o.words.none, "Nothing", "no direction character")
    }

    /// The country is the App Store account's: the storefront's alpha-3 mapped to alpha-2, and nothing when the storefront
    /// is unknown or its code doesn't map, so a phone set to France on a US account never reads "VAT included".
    func testTheCountryIsTheStorefrontsInTwoLettersOrNone() {
        XCTAssertEqual(StorefrontCountry.alpha2("FRA"), "FR")
        XCTAssertEqual(StorefrontCountry.alpha2("USA"), "US")
        XCTAssertEqual(StorefrontCountry.alpha2("GBR"), "GB")
        XCTAssertEqual(StorefrontCountry.alpha2("KOR"), "KR")
        XCTAssertEqual(StorefrontCountry.alpha2("DEU"), "DE")
        for odd in [nil, "", "fra", "FR", "FRAN", "XXX", "F R"] as [String?] {
            XCTAssertNil(StorefrontCountry.alpha2(odd), odd ?? "nil")
        }
        XCTAssertEqual(StorefrontCountry.table.count, 249, "every ISO 3166-1 country")
        XCTAssertEqual(Set(StorefrontCountry.table.values).count, 249, "each alpha-2 once")
        let regions = Set(Locale.isoRegionCodes)
        XCTAssertTrue(StorefrontCountry.table.values.allSatisfy { regions.contains($0) }, "every alpha-2 is a region")
    }

    /// The read asks KIFF for the App Store's channel, with the country only when it's two capital letters, nothing else.
    func testTheReadAsksForTheAppStoresChannelAndARegionOnly() async throws {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [StubProtocol.self]
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config))
        kiff.token = "synthetic-session"
        let body = #"{"channel":"apple","items":[]}"#
        StubProtocol.responses["GET /v1/offering?channel=apple&country=FR"] = (200, body)
        StubProtocol.responses["GET /v1/offering?channel=apple"] = (200, body)
        _ = try await kiff.offering(country: "FR")
        _ = try await kiff.offering(country: "fr&x=1")
        _ = try await kiff.offering(country: nil)
        XCTAssertEqual(StubProtocol.sent.map { $0.url?.query ?? "" }, ["channel=apple&country=FR", "channel=apple", "channel=apple"])
    }
}
