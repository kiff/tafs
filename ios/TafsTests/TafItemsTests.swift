import XCTest
@testable import Tafs

/// A taf's items on the iPhone, against tafs cloud's own contract (contracts/taf-item.json) and its one fixture set
/// (contracts/items-fixtures.json, written by tafs cloud from a fixed seed): every served item reads and makes a generic
/// card; the same item with its kind and look renamed makes the same card; a newer tafs cloud's item falls back; and no
/// source reads an item's kind or look to choose a drawing. The same checks as Windows' and Linux's.
final class TafItemsTests: XCTestCase {
    typealias Item = TafsCloud.TafItem
    typealias Card = TafsCloud.TafItemCard

    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    private func json(_ file: String) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: Self.repo.appendingPathComponent("contracts/\(file)"))) as? [String: Any])
    }

    /// Every item tafs cloud served in the fixtures, with its name and what it expects: the scenarios, the generated and
    /// hostile calls that were kept, the newer tafs cloud's items, and the right-to-left viewer's.
    private func fixtures() throws -> [(name: String, served: [String: Any], expect: String)] {
        let f = try json("items-fixtures.json")
        var all: [(name: String, served: [String: Any], expect: String)] = []
        for group in ["scenarios", "generated", "hostile", "served_only"] {
            for x in f[group] as? [[String: Any]] ?? [] {
                if let s = x["served"] as? [String: Any] { all.append((name: "\(group): \(x["name"] ?? "")", served: s, expect: x["expect"] as? String ?? "served")) }
            }
        }
        for viewer in f["right_to_left"] as? [[String: Any]] ?? [] {
            for x in viewer["items"] as? [[String: Any]] ?? [] {
                if let s = x["served"] as? [String: Any] { all.append((name: "right_to_left: \(x["name"] ?? "")", served: s, expect: "served")) }
            }
        }
        return all
    }

    private func item(_ served: Any) throws -> Item {
        try JSONDecoder().decode(Item.self, from: JSONSerialization.data(withJSONObject: served))
    }

    private func page(_ answer: Any) throws -> TafsCloud.TafItemPage {
        try JSONDecoder().decode(TafsCloud.TafItemPage.self, from: JSONSerialization.data(withJSONObject: answer))
    }

    private func displays(_ served: [String: Any]) -> [String] {
        (served["facts"] as? [[String: Any]] ?? []).compactMap { $0["display"] as? String }
    }

    func testEveryServedFixtureReadsAndMakesACardWithAnIconAndAToneTheContractNames() throws {
        let all = try fixtures()
        XCTAssertGreaterThanOrEqual(all.count, 15, "the fixture set")
        for (name, served, _) in all {
            let card = Card(try item(served))
            XCTAssertTrue(Item.icons.contains(card.icon), "\(name): icon \(card.icon)")
            XCTAssertTrue(Item.tones.contains(card.tone), "\(name): tone \(card.tone)")
            XCTAssertFalse(card.title.text.isEmpty || card.source.isEmpty, "\(name): a title and a source line")
        }
    }

    func testEachScenarioDrawsEveryPartItServes() throws {
        for (name, served, _) in try fixtures() where name.hasPrefix("scenarios") {
            let card = Card(try item(served))
            XCTAssertEqual(served["headline"] == nil, card.headline == nil, name)
            XCTAssertEqual((served["facts"] as? [Any])?.count ?? 0, card.facts.count, name)
            XCTAssertEqual((served["steps"] as? [Any])?.count ?? 0, card.steps.count, name)
            XCTAssertEqual((served["links"] as? [Any])?.count ?? 0, card.links.count, name)
            XCTAssertEqual(served["preview"] == nil, card.preview == nil, "\(name): preview")
            // Every display is the one tafs cloud served, character for character.
            XCTAssertEqual(displays(served), card.facts.map(\.display), name)
        }
    }

    func testTheSameItemWithItsKindAndLookRenamedMakesTheSameCard() throws {
        for (i, (name, served, _)) in try fixtures().enumerated() {
            var renamed = served
            renamed["kind"] = "k\(i)x7q2"
            if served["look"] != nil { renamed["look"] = "l\(i)x7q2" }
            XCTAssertEqual(Card(try item(renamed)), Card(try item(served)), name)
            // A look set on every item, of any length, or taken off every one, changes nothing: a read keyed on whether a
            // look is there would show here, not only in the source scan.
            let card = Card(try item(served))
            for look in ["x", "look-" + String(repeating: "z", count: 40)] {
                var with = served
                with["look"] = look
                XCTAssertEqual(Card(try item(with)), card, "\(name): with a look")
            }
            var without = served
            without.removeValue(forKey: "look")
            XCTAssertEqual(Card(try item(without)), card, "\(name): with no look")
        }
    }

    func testANewerTafsCloudsItemDrawsAsTheGenericCardsFallback() throws {
        let newer = try fixtures().filter { $0.expect == "generic" }
        XCTAssertFalse(newer.isEmpty)
        for (name, served, _) in newer {
            let it = try item(served), card = Card(it)
            if !Item.icons.contains(it.icon) { XCTAssertEqual(card.icon, "item", name) }
            if !Item.tones.contains(it.state.tone) { XCTAssertEqual(card.tone, "neutral", name) }
        }
    }

    func testTheIconsAndTonesTheIPhoneKnowsAreExactlyTheContractsLists() throws {
        let c = try json("taf-item.json")
        XCTAssertEqual(Set(c["icons"] as? [String] ?? []), Item.icons)
        XCTAssertEqual(Set(c["tones"] as? [String] ?? []), Item.tones)
    }

    func testAnActionIdThisAppDoesntKnowDrawsNoButton() throws {
        for (name, served, _) in try fixtures() {
            XCTAssertTrue(Card(try item(served)).actions.allSatisfy { Item.knownActions.contains($0.id) }, name)
        }
        var with = try XCTUnwrap(try fixtures().first).served
        with["actions"] = [["id": "refund_everything", "label": "Refund everything"]]
        XCTAssertEqual(try item(with).actions.count, 1)
        XCTAssertTrue(Card(try item(with)).actions.isEmpty)
    }

    func testAValueTheTafQuotedStaysMarkedAsQuoted() throws {
        let quoted = try fixtures().flatMap { try item($0.served).facts }.filter { $0.by == "them" }
        XCTAssertFalse(quoted.isEmpty)
        XCTAssertTrue(quoted.allSatisfy(\.quoted))
    }

    /// Someone else's words the taf quoted stay marked wherever the card draws them: the title, the note, a step and a
    /// text preview, as served.
    func testWordsTheTafQuotedStayMarkedInEveryPartTheCardDraws() throws {
        func them(_ v: Any?) -> Bool { (v as? [String: Any])?["by"] as? String == "them" }
        var titles = 0
        for (name, served, _) in try fixtures() {
            let card = Card(try item(served))
            XCTAssertEqual(card.title.quoted, them(served["title"]), "\(name): title")
            if card.title.quoted { titles += 1 }
            if let note = card.note { XCTAssertEqual(note.quoted, them((served["state"] as? [String: Any])?["note"]), "\(name): note") }
            for (s, step) in zip(served["steps"] as? [Any] ?? [], card.steps) { XCTAssertEqual(step.by == "them", them(s), "\(name): step") }
            if case .text(let line)? = card.preview { XCTAssertEqual(line.quoted, them(served["preview"]), "\(name): preview") }
        }
        XCTAssertGreaterThan(titles, 0, "a scenario whose title the taf quoted")
    }

    func testARightToLeftViewersDisplaysKeepTheirMarksAsServed() throws {
        var checked = 0
        for viewer in try json("items-fixtures.json")["right_to_left"] as? [[String: Any]] ?? [] {
            for x in viewer["items"] as? [[String: Any]] ?? [] {
                let served = try XCTUnwrap(x["served"] as? [String: Any])
                let it = try item(served)
                XCTAssertEqual(displays(served), it.facts.map(\.display))
                if let h = (served["headline"] as? [String: Any])?["display"] as? String { XCTAssertEqual(h, it.headline?.display) }
                checked += displays(served).count
            }
        }
        XCTAssertGreaterThan(checked, 0, "the right-to-left fixtures' displays")
    }

    func testAPreviewOfATypeThisAppDoesntKnowIsDrawnAsNothingAndTheItemStillReads() throws {
        var served = try XCTUnwrap(try fixtures().first).served
        served["preview"] = ["type": "hologram", "src": "x"]
        let it = try item(served)
        XCTAssertEqual(it.preview, .unknown)
        XCTAssertNil(Card(it).preview)
    }

    func testALinkOpensOnlyOverHttpsToTheHostTheItemNames() throws {
        func link(_ url: String) -> Item.Link { Item.Link(text: "Open", host: "admin.shopify.com", url: url) }
        XCTAssertTrue(Item.opens(link("https://admin.shopify.com/store/x/orders/1")))
        // The host is compared as a host, whatever its case on either side.
        XCTAssertTrue(Item.opens(Item.Link(text: "Open", host: "Booking.example.com", url: "https://booking.example.com/x")))
        XCTAssertTrue(Item.opens(link("https://ADMIN.Shopify.com/x")))
        for refused in ["http://admin.shopify.com/store", "https://evil.example/admin.shopify.com", "https://user@admin.shopify.com/",
                        "https://admin.shopify.com:8443/", "not a url"] {
            XCTAssertFalse(Item.opens(link(refused)), refused)
        }
        for (name, served, _) in try fixtures() {
            for l in try item(served).links { XCTAssertTrue(Item.opens(l), "\(name): \(l.url)") }
        }
        // What opens is the address as it was checked: a served string another reader could take for another host
        // either doesn't open or opens as admin.shopify.com's own address.
        for odd in ["https://admin.shopify.com\\@evil.example/", "https://admin.shopify.com\\evil.example/", "https:admin.shopify.com/x",
                    " https://admin.shopify.com/x", "https://admin.shopify.com\t/x"] {
            if let url = Item.opened(link(odd)) {
                XCTAssertEqual(url.host, "admin.shopify.com", odd)
                XCTAssertTrue(url.absoluteString.hasPrefix("https://admin.shopify.com/"), "\(odd) opens \(url.absoluteString)")
            }
        }
    }

    func testItemsAreReadByTheTafsIdAPageAtATime() throws {
        XCTAssertEqual(TafsCloud.itemsPath("taf 1"), "/v1/tafs/taf%201/items")
        XCTAssertEqual(TafsCloud.itemsPath("taf_2", after: "trip:x"), "/v1/tafs/taf_2/items?cursor=trip%3Ax")
        let first = try XCTUnwrap(try fixtures().first).served
        let one = try page(["items": [first], "next": "trip:x"] as [String: Any])
        XCTAssertEqual(one.items.count, 1)
        XCTAssertEqual(one.next, "trip:x")
        XCTAssertEqual(try page([String: Any]()), TafsCloud.TafItemPage(), "no items is an empty page")
    }

    /// More adds the next page under what's drawn; an item that changed between the reads and comes back on it is drawn
    /// once, where it already was.
    func testMoreLeavesOutAnItemAlreadyDrawn() throws {
        let all = try fixtures().filter { $0.name.hasPrefix("scenarios") }.prefix(3).map { try item($0.served) }
        XCTAssertEqual(all.count, 3)
        let first = TafsCloud.TafItemPage(items: [all[0], all[1]], next: "c")
        let second = TafsCloud.TafItemPage(items: [all[1], all[2]])
        let drawn = second.after(first.items)
        XCTAssertEqual(drawn.map(\.id), [all[0].id, all[1].id, all[2].id])
        XCTAssertEqual(Set(drawn.map(\.id)).count, drawn.count, "no id twice")
    }

    func testAnItemMissingWhatEveryCardNeedsIsLeftOutNeverThePage() throws {
        let good = try XCTUnwrap(try fixtures().first).served
        var noTitle = good
        noTitle.removeValue(forKey: "title")
        let read = try page(["items": [good, noTitle, "not an item"] as [Any]] as [String: Any])
        XCTAssertEqual(read.items.count, 1)
        XCTAssertNil(read.next)
    }

    /// No source reads an item's kind or look: the card is drawn from what was served, the same for every kind. Only the
    /// items' own files are read; a door's or a run's kind elsewhere is another thing. Comments, and the reader's own
    /// `forKey: .kind`, are not a read.
    func testNoSourceReadsAnItemsKindOrLook() throws {
        var found: [String] = []
        for file in ["ios/Tafs/KIFF/TafsCloud+Items.swift", "ios/Tafs/Views/TafItemViews.swift"] {
            let source = try String(contentsOf: Self.repo.appendingPathComponent(file), encoding: .utf8)
            for (n, line) in source.components(separatedBy: "\n").enumerated() {
                let code = line.components(separatedBy: "//").first ?? ""
                for word in [".kind", ".look"] {
                    var rest = Substring(code)
                    while let r = rest.range(of: word) {
                        let after = rest[r.upperBound...].first
                        // The reader's own key (`forKey: .kind`) is how it's read, not a read of it to draw.
                        let ownKey = rest[..<r.lowerBound].hasSuffix("forKey: ")
                        if !ownKey, !(after.map { $0.isLetter || $0.isNumber || $0 == "_" } ?? false) { found.append("\(file):\(n + 1)") }
                        rest = rest[r.upperBound...]
                    }
                }
            }
        }
        XCTAssertEqual(found, [])
    }
}
