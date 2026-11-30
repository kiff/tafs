import XCTest
@testable import Tafs

/// KIFF's Card contract (vectors/kiff-cards.json, a byte copy of kiff/cloud's contract/testdata/cards.json): each Card
/// KIFF accepts is decoded with the app's own draft decoder (`KIFFClient.DraftCard`) and meets the app's own rule
/// (`opensUnworded`), and does what vectors/kiff-cards-apps.json says every app does with it: drawn in the app's
/// words, or refused by a named rule (only KIFF's own words may show it). A Card term KIFF adds reaches the iPhone as a
/// red test here, never as a Card the owner can't read.
final class KIFFCardVectorTests: XCTestCase {
    private func repoFile(_ path: String) throws -> Data {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        return try Data(contentsOf: root.appendingPathComponent(path))
    }

    /// The grant and total terms `KIFFClient.DraftCard` reads (its `CodingKeys`).
    static let grantTerms: Set<String> = ["action", "title", "per_action_max", "resources", "entity_states", "next_steps", "opens"]
    static let totalTerms: Set<String> = ["quantity", "limit", "window", "unit", "scale", "measure", "per"]

    func testEachOfKIFFsCardsIsDrawnOrRefusedAsTheVectorSays() throws {
        let cards = try XCTUnwrap(JSONSerialization.jsonObject(with: repoFile("vectors/kiff-cards.json")) as? [String: Any])
        let apps = try XCTUnwrap(JSONSerialization.jsonObject(with: repoFile("vectors/kiff-cards-apps.json")) as? [String: Any])
        let cases = try XCTUnwrap(cards["cases"] as? [[String: Any]])
        let expected = try XCTUnwrap(apps["cases"] as? [String: [String: Any]])
        XCTAssertEqual(Set(cases.compactMap { $0["id"] as? String }), Set(expected.keys), "every KIFF case has the apps' outcome, and no other")
        var ran = 0
        for c in cases {
            let id = try XCTUnwrap(c["id"] as? String)
            let want = try XCTUnwrap(expected[id]?["apps"] as? String, id)
            if want == "kiff_refuses" {
                XCTAssertNotEqual((c["want"] as? [String: Any])?["status"] as? Int, 201, "\(id): marked refused by KIFF, but KIFF accepts it")
                continue
            }
            XCTAssertEqual((c["want"] as? [String: Any])?["status"] as? Int, 201, "\(id): KIFF refuses it, so no app sees it")
            let raw = try JSONSerialization.data(withJSONObject: try XCTUnwrap(c["card"]))
            let card = try KIFFClient.decoder.decode(KIFFClient.DraftCard.self, from: raw)
            switch want {
            case "draws":
                // unknown_card_term: a Card the app words itself carries only terms it reads (`DraftCard`'s keys), so a
                // term KIFF adds to one fails here, never draws without it.
                let terms = try XCTUnwrap(c["card"] as? [String: Any])
                for g in terms["grants"] as? [[String: Any]] ?? [] {
                    XCTAssertTrue(Set(g.keys).isSubset(of: Self.grantTerms), "\(id): a grant term the iPhone doesn't read: \(Set(g.keys).subtracting(Self.grantTerms))")
                }
                for a in terms["aggregates"] as? [[String: Any]] ?? [] {
                    XCTAssertTrue(Set(a.keys).isSubset(of: Self.totalTerms), "\(id): a total term the iPhone doesn't read: \(Set(a.keys).subtracting(Self.totalTerms))")
                }
                XCTAssertFalse(card.opensUnworded, "\(id): the app refuses a Card the vector says it draws")
                XCTAssertFalse(card.lines(alike: []).isEmpty, "\(id): drawn with no line")
            case "refused":
                XCTAssertEqual(expected[id]?["rule"] as? String, "card_words_missing", "\(id): a rule the iPhone doesn't have")
                XCTAssertTrue(card.opensUnworded, "\(id): the app would word a Card only KIFF's words may show")
                // With KIFF's own lines, the same Card draws in them.
                var worded = card
                worded.kiffLines = ["\(id), in KIFF's words"]
                XCTAssertFalse(worded.opensUnworded, "\(id): refused even with KIFF's lines")
            default:
                XCTFail("\(id): an outcome no app knows: \(want)")
            }
            ran += 1
        }
        XCTAssertGreaterThan(ran, 0)
    }
}
