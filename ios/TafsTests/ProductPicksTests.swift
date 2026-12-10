import XCTest
@testable import Tafs

/// A product search's picks (`type: "products"`, contracts/items-products.json): drawn as served, the ranked ones by rank
/// then the late finds, each with its title, the shop's price, the shop, and the earlier price only where the shop states
/// one in the price's own currency. A pick the contract doesn't allow is left out, and no pick has a buy button.
final class ProductPicksTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    private func served() throws -> [String: Any] {
        let f = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: Self.repo.appendingPathComponent("contracts/items-products.json"))) as? [String: Any])
        return try XCTUnwrap(f["served"] as? [String: Any])
    }

    private func item(_ served: Any) throws -> TafsCloud.TafItem {
        try JSONDecoder().decode(TafsCloud.TafItem.self, from: JSONSerialization.data(withJSONObject: served))
    }

    private func picks(_ items: [[String: Any]], how: Any? = ["text": "Picked by price, from the shops that answered.", "by": "tafs"]) throws -> [TafsCloud.TafItem.Pick]? {
        var s = try served()
        var preview: [String: Any] = ["type": "products", "by": "tafs", "items": items]
        if let how { preview["how"] = how }
        s["preview"] = preview
        if case .products(let picks, _) = try item(s).preview { return picks }
        return nil
    }

    private func pick(_ product: String, rank: Int? = nil, late: Bool? = nil, price: String = "€10", currency: String = "EUR",
                      was: (String, String)? = nil, shop: String = "shop.example") -> [String: Any] {
        var p: [String: Any] = ["product": product, "title": ["text": "T \(product)", "by": "them"],
                                "price": ["value": ["type": "money", "amount_minor": 1000, "currency": currency], "display": price],
                                "shop_domain": shop]
        if let rank { p["rank"] = rank }
        if let late { p["late"] = late }
        if let was { p["was"] = ["value": ["type": "money", "amount_minor": 1200, "currency": was.1], "display": was.0, "by": "them"] }
        return p
    }

    func testTheFixturesPicksReadAsServed() throws {
        guard case .products(let picks, let how) = try item(served()).preview else { return XCTFail("products preview") }
        XCTAssertEqual(picks.map(\.rank), [1, 2, 3])
        XCTAssertEqual(picks.map(\.price), ["€379", "€429", "€449.99"])
        XCTAssertEqual(picks.map(\.from), [false, true, false])
        XCTAssertEqual(picks.map(\.shop), ["tv-shop-a.example", "boutique-b.example", "tv-shop-a.example"])
        XCTAssertEqual(picks[0].was, "€399", "the shop's own earlier price")
        XCTAssertNil(picks[1].was)
        XCTAssertEqual(picks[0].title.text, "55\" 4K LED TV, model A", "the shop's own title, as served")
        XCTAssertEqual(how?.text, "From the shops that answered, by price with delivery, delivery time and returns.")
    }

    /// A pick keeps its picture only where tafs cloud serves it at its own `/v1/thumbs/`: a shop's address, a path out of
    /// the route, or a picture with no words is none, so the phone never asks a shop for anything.
    func testAPicksPictureIsTafsCloudsThumbOnly() throws {
        guard case .products(let fixture, _) = try item(served()).preview else { return XCTFail("products preview") }
        XCTAssertEqual(fixture.map(\.pictureAlt), ["55\" 4K LED TV, model A", "55\" 4K QLED TV, model B", "55\" 4K QLED TV, model C"])
        func picture(_ src: String, alt: String? = "A TV") throws -> String? {
            var p = pick("p1", rank: 1)
            var thumb: [String: Any] = ["src": src]
            if let alt { thumb["alt"] = alt }
            p["thumb"] = thumb
            return try XCTUnwrap(picks([p])).first?.pictureAlt
        }
        XCTAssertEqual(try picture("/v1/thumbs/th_ok-1"), "A TV")
        XCTAssertNil(try picture("https://www.tv-shop-a.example/img.jpg"), "a shop's address")
        XCTAssertNil(try picture("//tv-shop-a.example/img.jpg"), "a shop's address without a scheme")
        XCTAssertNil(try picture("/v1/thumbs/../x"), "out of the route")
        XCTAssertNil(try picture("/v1/thumbs/th_ok?u=https://shop.example"), "more than a ref")
        XCTAssertNil(try picture("/v1/thumbs/th_ok", alt: nil), "no words for it")
        XCTAssertNil(try XCTUnwrap(picks([pick("p2", rank: 1)])).first?.pictureAlt, "none served, none drawn")
    }

    /// Ranked by rank, then the late finds as served.
    func testRankedFirstThenLate() throws {
        let got = try XCTUnwrap(try picks([pick("late1", late: true), pick("r2", rank: 2), pick("r1", rank: 1), pick("late2", late: true)]))
        XCTAssertEqual(got.map(\.product), ["r1", "r2", "late1", "late2"])
    }

    /// Left out: no product, title, price, currency or shop; a rank outside 1 to 8; both a rank and late, or neither.
    func testAPickTheContractDoesntAllowIsLeftOut() throws {
        var noTitle = pick("x", rank: 1); noTitle["title"] = ["text": "", "by": "them"]
        var noShop = pick("x", rank: 1); noShop.removeValue(forKey: "shop_domain")
        let bad: [[String: Any]] = [pick("", rank: 1), noTitle, pick("x", rank: 1, price: ""), pick("x", rank: 1, currency: ""),
                                    noShop, pick("x", rank: 0), pick("x", rank: 9), pick("x", rank: 1, late: true), pick("x")]
        for p in bad { XCTAssertNil(try picks([p]), "\(p)") }
        // One good beside the bad: the good one alone.
        XCTAssertEqual(try picks(bad + [pick("ok", rank: 3)])?.map(\.product), ["ok"])
    }

    /// The earlier price shows only where the shop states one in the price's own currency.
    func testTheEarlierPriceOnlyInThePricesOwnCurrency() throws {
        XCTAssertEqual(try picks([pick("a", rank: 1, was: ("€12", "EUR"))])?.first?.was, "€12")
        XCTAssertNil(try picks([pick("a", rank: 1, was: ("$12", "USD"))])?.first?.was)
    }

    /// A list with none left is drawn as nothing.
    func testNoPickLeftIsNothing() throws {
        var s = try served()
        s["preview"] = ["type": "products", "by": "tafs", "items": [pick("x", rank: 99)]]
        XCTAssertEqual(try item(s).preview, .unknown)
    }

    /// The card draws the picks with the shop's earlier price in the shared words, and no buy button.
    /// Both prices are the shop's words: a direction character in them can't reorder how the amount looks (€399 as
    /// €993), as KIFF's lines are drawn (`KIFFMapping.visible`).
    func testAPricesDirectionCharactersAreNeverDrawn() throws {
        let got = try XCTUnwrap(picks([pick("a", rank: 1, price: "€\u{202E}399", was: ("€\u{202E}4\u{2066}50", "EUR"))]))
        XCTAssertEqual(got.first?.price, "€399")
        XCTAssertEqual(got.first?.was, "€450")
        // A price that is nothing but direction characters is no price: the pick is left out.
        XCTAssertNil(try picks([pick("b", rank: 1, price: "\u{202E}\u{200F}")]))
    }

    /// At most 12 picks are drawn, as Android draws them: the ranked first, then the late finds.
    /// The line on how the picks were made is always served; without it, or empty, nothing is drawn, as on Android.
    func testNoHowLineDrawsNothing() throws {
        XCTAssertNil(try picks([pick("a", rank: 1)], how: nil))
        XCTAssertNil(try picks([pick("a", rank: 1)], how: ["text": "", "by": "tafs"]))
        XCTAssertNotNil(try picks([pick("a", rank: 1)]))
    }

    /// Each rank is drawn once: the first pick served with it, as on Android.
    func testARankIsDrawnOnce() throws {
        let got = try XCTUnwrap(picks([pick("first", rank: 1), pick("second", rank: 1), pick("third", rank: 2)]))
        XCTAssertEqual(got.map(\.product), ["first", "third"])
    }

    func testAtMostTwelvePicks() throws {
        let ranked = (1...8).map { pick("r\($0)", rank: $0) }
        let late = (1...7).map { pick("l\($0)", late: true) }
        let got = try XCTUnwrap(picks(ranked + late))
        XCTAssertEqual(got.count, 12)
        XCTAssertEqual(got.prefix(8).map(\.rank), (1...8).map { Optional($0) })
        XCTAssertEqual(got.last?.product, "l4")
    }

    func testTheCardDrawsThePicksWithNoBuyButton() throws {
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/TafItemViews.swift"), encoding: .utf8)
        let start = try XCTUnwrap(views.range(of: "case .products(let picks, let how):"))
        let end = try XCTUnwrap(views.range(of: "case .unknown:", range: start.upperBound..<views.endIndex))
        let branch = String(views[start.lowerBound..<end.lowerBound])
        XCTAssertTrue(branch.contains("Words.Commerce.priceWas(price: was)"))
        XCTAssertTrue(branch.contains("Words.Commerce.priceFrom(price: pick.price)"))
        XCTAssertFalse(branch.contains("Button"), "no pick buys")
        XCTAssertTrue(branch.contains("Words.Commerce.rank(rank: String(rank))"), "the place, as each language writes it")
        XCTAssertFalse(branch.contains("quotation("), "the title as frame 2 draws it: plain bold, no bar")
        XCTAssertTrue(branch.contains("RoundedRectangle(cornerRadius: 12).fill(Theme.panel)"), "each pick its own card, as frame 2: panel")
        XCTAssertTrue(branch.contains("RoundedRectangle(cornerRadius: 12).stroke(Theme.line)"), "with frame 2's border")
    }
}
