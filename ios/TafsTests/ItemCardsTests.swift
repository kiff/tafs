import XCTest
@testable import Tafs

/// A taf with no app may carry tafs cloud's two item Cards and nothing else (runtime/src/cloud/items-mcp.ts). The phone
/// approves such a draft only on its own read of KIFF's draft, every key, with the terms held in the app: fed KIFF's
/// real draft view (runtime/test/fixtures/kiff-item-draft-view.json), then one refusal per condition, each changing one
/// field of it.
@MainActor
final class ItemCardsTests: XCTestCase {
    private static let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().appendingPathComponent("runtime/test/fixtures/kiff-item-draft-view.json")

    private func view() throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: Self.fixture)) as? [String: Any])
    }

    /// The draft as the phone reads it (`KIFFClient.draft(id:)`): decoded, with its Cards kept whole.
    private func draft(_ view: [String: Any]) throws -> KIFFClient.AgentDraft {
        let data = try JSONSerialization.data(withJSONObject: view)
        var draft = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: data)
        struct Cards: Decodable { let cards: [JSONValue]? }
        draft.rawCards = try KIFFClient.decoder.decode(Cards.self, from: data).cards
        return draft
    }

    private func cards(_ view: [String: Any]) throws -> [JSONValue] { try XCTUnwrap(try draft(view).rawCards) }

    /// One field of one Card of KIFF's view changed.
    private func changed(_ card: Int = 0, _ change: (inout [String: Any]) -> Void) throws -> [String: Any] {
        var v = try view()
        var list = try XCTUnwrap(v["cards"] as? [[String: Any]])
        change(&list[card])
        v["cards"] = list
        return v
    }

    private var agent: String { (try? view()["agent_id"] as? String) ?? "" }

    private func count(_ c: [String: Any]) -> [String: Any] { ((c["aggregates"] as? [[String: Any]]) ?? [])[0] }

    func testKIFFsRealViewOfTheTwoItemCardsIsApprovable() throws {
        let v = try view()
        XCTAssertNil(ItemCards.refusal(try cards(v), agent: agent))
        // End to end: tafs cloud's checked words and the phone's own read agree, so Approve is offered.
        let card = try SetupTests.component(#"{"type":"approval","id":"set-up","draft":"drf_01KETTLE","signs":{"card":true,"takes":"fingerprint"},"draft_version":"v1","title":"Set up Kettle cleaning reminder","text":"What your tafs make and keep up to date for you."}"#)
        XCTAssertTrue(SetupApproval.offersApprove(card, kiffDraft: try draft(v)))
        // A draft with no Card is approvable as before.
        var none = v
        none["cards"] = [Any]()
        XCTAssertTrue(SetupApproval.offersApprove(card, kiffDraft: try draft(none)))
        // tafs cloud's words alone never offer it.
        XCTAssertFalse(SetupApproval.offersApprove(card, kiffDraft: nil))
    }

    func testTheAgentsOwnPrefixIsAnItemCardAndAnotherAgentsIsNot() throws {
        let own = try changed { $0["id"] = "\(self.agent)-items-write" }
        XCTAssertNil(ItemCards.refusal(try cards(own), agent: agent))
        let other = try changed { $0["id"] = "someone-else-items-write" }
        XCTAssertEqual(ItemCards.refusal(try cards(other), agent: agent), "not_an_item_card")
        // A draft that names no agent: never approvable with item Cards, as on Android.
        XCTAssertEqual(ItemCards.refusal(try cards(try view()), agent: ""), "no_agent")
        XCTAssertEqual(ItemCards.refusal(try cards(try view()), agent: "  "), "no_agent")
    }

    /// Each condition of tafs cloud's `itemCardsRefusal`, broken one at a time: never approvable, and the check names why.
    func testEveryBrokenTermIsRefusedAndSaysWhich() throws {
        let cases: [(String, String, [String: Any])] = [
            ("the limit raised by 1", "count", try changed { c in var a = self.count(c); a["limit"] = 501; c["aggregates"] = [a] }),
            ("the window changed", "count", try changed { c in var a = self.count(c); a["window"] = "calendar_month"; c["aggregates"] = [a] }),
            ("on_exceed hold", "on_exceed", try changed { $0["on_exceed"] = "hold" }),
            ("a hold_expiry", "card_key", try changed { $0["hold_expiry"] = "PT1H" }),
            ("a second aggregate", "aggregates", try changed { c in c["aggregates"] = [self.count(c), self.count(c)] }),
            ("the write actions on items-read", "actions", try changed(1) { $0["grants"] = [["action": "tafs_create_item"], ["action": "tafs_update_item"]] }),
            ("one action dropped", "actions", try changed { $0["grants"] = [["action": "tafs_create_item"]] }),
            ("a third action added", "actions", try changed { $0["grants"] = [["action": "tafs_create_item"], ["action": "tafs_update_item"], ["action": "tafs_read_item"]] }),
            ("an opens on a grant", "grant_key", try changed { $0["grants"] = [["action": "tafs_create_item", "opens": [["class": "money"]]], ["action": "tafs_update_item"]] }),
            ("an unknown Card key", "card_key", try changed { $0["resources"] = ["*"] }),
            ("an unknown count key", "count_key", try changed { c in var a = self.count(c); a["per_action"] = 1; c["aggregates"] = [a] }),
            ("revises naming another Card", "revises_other", try changed { $0["revises"] = "items-read" }),
            ("another agent as subject", "subject", try changed { $0["subject"] = "someone-else" }),
            ("another domain", "domain", try changed { $0["domain"] = "payments" }),
            ("the same id twice", "item_card_twice", try changed(1) { $0["id"] = "items-write" }),
            ("one item Card plus one other Card", "not_an_item_card", try changed(1) { $0["id"] = "mail-send"; $0["grants"] = [["action": "send_mail"]] }),
        ]
        let card = try SetupTests.component(#"{"type":"approval","id":"set-up","draft":"drf_01KETTLE","signs":{"card":true,"takes":"fingerprint"},"draft_version":"v1","title":"Set up Kettle cleaning reminder","text":"Words."}"#)
        for (what, why, v) in cases {
            XCTAssertEqual(ItemCards.refusal(try cards(v), agent: agent), why, what)
            XCTAssertFalse(SetupApproval.offersApprove(card, kiffDraft: try draft(v)), what)
        }
    }

    /// KIFF's words (`lines`) change nothing: the terms are the app's own.
    func testKIFFsWordsNeverChangeWhatIsChecked() throws {
        let worded = try changed { $0["lines"] = ["Add an item", "1,000,000 calls a day"] }
        XCTAssertNil(ItemCards.refusal(try cards(worded), agent: agent))
        let wider = try changed { c in c["lines"] = ["500 calls a day"]; var a = self.count(c); a["limit"] = 1_000_000; c["aggregates"] = [a] }
        XCTAssertEqual(ItemCards.refusal(try cards(wider), agent: agent), "count", "a wider count is refused whatever its lines say")
    }

    /// The read every no-app approval is judged on: `KIFFClient.draft(id:)` keeps the draft's Cards whole.
    func testTheDraftReadKeepsKIFFsCardsWholeAndIsApprovable() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x",
                              session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/me/agent-drafts/drf_01KETTLE"] = (200, try String(contentsOf: Self.fixture, encoding: .utf8))
        let read = try await kiff.draft(id: "drf_01KETTLE")
        XCTAssertEqual(read.rawCards?.count, 2)
        XCTAssertEqual(read.cards?.count, 2)
        let card = try SetupTests.component(#"{"type":"approval","id":"set-up","draft":"drf_01KETTLE","signs":{"card":true,"takes":"fingerprint"},"draft_version":"v1","title":"Set up Kettle cleaning reminder","text":"Words."}"#)
        XCTAssertTrue(SetupApproval.offersApprove(card, kiffDraft: read))
    }

    /// Cards read two ways that disagree, or not read whole at all, are never approvable, and the diagnostics say which.
    func testCardsReadDifferentlyOrNotWholeAreRefused() throws {
        let card = try SetupTests.component(#"{"type":"approval","id":"set-up","draft":"drf_01KETTLE","signs":{"card":true,"takes":"fingerprint"},"draft_version":"v1","title":"Set up Kettle cleaning reminder","text":"Words."}"#)
        var fewer = try draft(try view())
        fewer.cards = Array((fewer.cards ?? []).prefix(1))
        XCTAssertEqual(SetupComponent.cardsRefusal(fewer), "cards_read_differently")
        XCTAssertFalse(SetupApproval.offersApprove(card, kiffDraft: fewer))
        XCTAssertTrue(card.notDrawnWhy(listed: [], draft: fewer).hasSuffix("cards_read_differently"))
        var unread = try draft(try view())
        unread.rawCards = nil
        XCTAssertEqual(SetupComponent.cardsRefusal(unread), "no_cards")
        XCTAssertFalse(SetupApproval.offersApprove(card, kiffDraft: unread))
        XCTAssertTrue(card.notDrawnWhy(listed: [], draft: unread).hasSuffix("no_cards"))
    }
}
