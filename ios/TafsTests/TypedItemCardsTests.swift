import XCTest
@testable import Tafs

/// A taf's item as a card that leads with what it holds (design/typed-items-mockup, frames 2 and 3): the layout follows
/// the fields an item fills, never its kind. Built from tafs cloud's fixtures (contracts/items-fixtures.json), each test
/// plants a card with a field missing or marked, and checks what the card and the opened item draw.
final class TypedItemCardsTests: XCTestCase {
    typealias Item = TafsCloud.TafItem
    typealias Card = TafsCloud.TafItemCard

    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    /// The trip scenario as tafs cloud served it: a headline, three facts and three steps.
    private func trip() throws -> [String: Any] {
        let f = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: Self.repo.appendingPathComponent("contracts/items-fixtures.json"))) as? [String: Any])
        let scenarios = try XCTUnwrap(f["scenarios"] as? [[String: Any]])
        return try XCTUnwrap(scenarios.first { $0["name"] as? String == "trip" }?["served"] as? [String: Any])
    }

    private func card(_ served: [String: Any]) throws -> Card {
        Card(try JSONDecoder().decode(Item.self, from: JSONSerialization.data(withJSONObject: served)))
    }

    private func source(_ path: String) throws -> String {
        try String(contentsOf: Self.repo.appendingPathComponent(path), encoding: .utf8)
    }

    /// Six facts, the first four marked `card` as tafs cloud marks them.
    private func sixFacts(marked: Bool) throws -> [String: Any] {
        var served = try trip()
        let one = try XCTUnwrap((served["facts"] as? [[String: Any]])?.first)
        served["facts"] = (0..<6).map { n -> [String: Any] in
            var fact = one
            fact["display"] = "value \(n)"
            // The served fixture marks its own facts (tafs#3189): start each copy unmarked, then mark as this test means.
            fact.removeValue(forKey: "card")
            if marked && n < 4 { fact["card"] = true }
            return fact
        }
        return served
    }

    func testTheCardShowsTheFactsTafsCloudMarksAndTheOpenedItemShowsThemAll() throws {
        let marked = try card(try sixFacts(marked: true))
        XCTAssertEqual(marked.cardFacts.map(\.display), ["value 0", "value 1", "value 2", "value 3"])
        XCTAssertEqual(marked.facts.count, 6, "the opened item has every fact")
    }

    /// Until tafs cloud marks facts, a card shows every fact, as before the mark: the app never cuts on its own.
    func testWithNoMarkTheCardShowsEveryFact() throws {
        let unmarked = try card(try sixFacts(marked: false))
        XCTAssertEqual(unmarked.cardFacts.count, 6)
    }

    func testTheStepUnderWayIsTheOneTafsCloudMarksAndNeverOneTheAppPicks() throws {
        var served = try trip()
        XCTAssertNil(try card(served).currentStep, "no mark, no step under way")
        var steps = try XCTUnwrap(served["steps"] as? [[String: Any]])
        steps[1]["current"] = true
        served["steps"] = steps
        let marked = try card(served)
        XCTAssertEqual(marked.currentStep?.text, steps[1]["text"] as? String)
        XCTAssertEqual(marked.steps.filter(\.current).count, 1)
    }

    func testAnItemWaitingOnThePersonIsOutlinedAndNoOtherIs() throws {
        var served = try trip()
        XCTAssertFalse(try card(served).waiting)
        var state = try XCTUnwrap(served["state"] as? [String: Any])
        state["tone"] = "waiting_on_you"
        served["state"] = state
        XCTAssertTrue(try card(served).waiting)
        state["tone"] = "something_newer"
        served["state"] = state
        XCTAssertFalse(try card(served).waiting, "an unknown tone is neutral, never waiting")
    }

    /// Each part draws only when the item fills it: take each away and the card still reads, without that part.
    func testEachPartTakenAwayLeavesTheRestOfTheCard() throws {
        let full = try trip()
        for key in ["headline", "facts", "steps", "steps_line", "preview", "links"] {
            var served = full
            served.removeValue(forKey: key)
            let c = try card(served)
            switch key {
            case "headline": XCTAssertNil(c.headline, key)
            case "facts": XCTAssertTrue(c.cardFacts.isEmpty, key)
            case "steps": XCTAssertTrue(c.steps.isEmpty, key); XCTAssertNil(c.currentStep, key)
            case "steps_line": XCTAssertNil(c.stepsLine, key)
            case "preview": XCTAssertNil(c.preview, key)
            default: XCTAssertTrue(c.links.isEmpty, key)
            }
            XCTAssertFalse(c.title.text.isEmpty, "\(key): the title stays")
        }
        // An item that fills only a title and a state is today's card.
        var bare = full
        for key in ["headline", "facts", "steps", "steps_line", "preview", "links"] { bare.removeValue(forKey: key) }
        let c = try card(bare)
        XCTAssertTrue(c.headline == nil && c.cardFacts.isEmpty && c.steps.isEmpty && c.preview == nil && c.links.isEmpty)
    }

    /// The card draws the marked facts, folds the steps and has no links; a tap opens the whole item, which draws every
    /// fact, every step and the links. Nothing chooses a drawing by an item's kind or look.
    func testTheCardAndTheOpenedItemDrawWhatTheFramesShow() throws {
        let views = try source("ios/Tafs/Views/TafItemViews.swift")
        func body(_ name: String) throws -> String {
            let start = try XCTUnwrap(views.range(of: "struct \(name): View {"))
            let rest = views[start.upperBound...]
            return String(rest[..<(rest.range(of: "\n}\n")?.lowerBound ?? rest.endIndex)])
        }
        let card = try body("TafItemCardView")
        XCTAssertTrue(card.contains("TafItemParts.facts(card.cardFacts)"), "the card draws the marked facts")
        XCTAssertTrue(card.contains("TafItemParts.stepsBar(card)"), "the card folds the steps")
        XCTAssertFalse(card.contains("card.links"), "the card has no links; the opened item has them")
        XCTAssertTrue(card.contains("TafItemOpenedView(card: card)"), "a tap opens the whole item")
        XCTAssertTrue(card.contains("card.waiting"), "an item waiting on the person is outlined")
        let opened = try body("TafItemOpenedView")
        XCTAssertTrue(opened.contains("TafItemParts.facts(card.facts)"), "the opened item draws every fact")
        XCTAssertTrue(opened.contains("TafItemParts.everyStep(card)"), "the opened item draws every step")
        XCTAssertTrue(opened.contains("card.links"), "the opened item draws the links")
        XCTAssertFalse(card.contains("actions") || opened.contains("actions"), "no action button until tafs cloud serves one")
    }
}
