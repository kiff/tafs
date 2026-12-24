import XCTest
@testable import Tafs

/// A taf with no app whose draft holds Cards (a phone line's), against the no-app rows of the table every app reads
/// (vectors/cards-for-the-phone.json, N1 to N7): a phone offers Approve exactly where a computer hands the card to it
/// (`asks` is `card`), over KIFF's own lines for those Cards, drawn whole. A group the phone doesn't draw, a Card unread or
/// read two ways, a Card for another agent, tafs cloud's text beside Cards, or a draft at another version: no Approve. Fails when Cards are approved with no lines drawn (plant: the
/// `lines_not_drawn` check in `cardsRefusal` taken out), or when a card with lines and no text is refused (plant: `text`
/// required again in `noAppWords`).
@MainActor
final class NoAppCardsTests: XCTestCase {
    private var root: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    }

    private func rows() throws -> [[String: Any]] {
        let url = root.appendingPathComponent("vectors/cards-for-the-phone.json")
        let table = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let cards = try XCTUnwrap(table["cards"] as? [[String: Any]])
        return cards.filter { ($0["name"] as? String)?.hasPrefix("N") == true }
    }

    /// KIFF's draft as `KIFFClient.draft(path:)` reads it: decoded, refused where KIFF sent terms without its lines, and its
    /// Cards kept as sent.
    private func read(_ draft: Any?) throws -> KIFFClient.AgentDraft? {
        guard let draft = draft as? [String: Any] else { return nil }
        let data = try JSONSerialization.data(withJSONObject: draft)
        var read = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: data)
        if read.refusedUnworded { return nil }
        struct Cards: Decodable { let cards: [JSONValue]? }
        read.rawCards = (try? KIFFClient.decoder.decode(Cards.self, from: data))?.cards
        return read
    }

    private func card(_ row: [String: Any]) throws -> SetupComponent {
        let id = try XCTUnwrap(row["card"] as? String)
        let thread = try XCTUnwrap(row["thread"] as? [[String: Any]])
        let shown = try XCTUnwrap(thread.first { (($0["component"] as? [String: Any])?["id"] as? String) == id })
        return try JSONDecoder().decode(SetupComponent.self, from: JSONSerialization.data(withJSONObject: try XCTUnwrap(shown["component"])))
    }

    func testEachNoAppRowIsApprovedOnThePhoneExactlyWhereAComputerHandsItOver() throws {
        let rows = try rows()
        XCTAssertGreaterThanOrEqual(rows.count, 7, "N1 to N7")
        var approved: [String] = []
        for row in rows {
            let name = try XCTUnwrap(row["name"] as? String)
            let want = (row["asks"] as? String) == "card"
            let got = try card(row).noAppApprovable(draft: try read(row["draft"])) != nil
            XCTAssertEqual(got, want, name)
            if got { approved.append(String(name.prefix(2))) }
        }
        XCTAssertEqual(approved.sorted(), ["N1", "N5", "N7"], "no Card, and Cards with KIFF's lines in English and in German")
    }

    /// The phone line's draft (N5): its lines are what the card draws, and each check that refuses one says which.
    func testAPhoneLinesCardIsApprovedOverKIFFsLinesAloneAndEachRefusalIsNamed() throws {
        let row = try XCTUnwrap(try rows().first { ($0["name"] as? String)?.hasPrefix("N5") == true })
        let card = try card(row)
        let draft = try XCTUnwrap(try read(row["draft"]))
        XCTAssertNil(card.noAppWords?.text, "the card comes with no text of tafs cloud's")
        XCTAssertEqual(SetupComponent.lines(draft)?.lines.isEmpty, false, "KIFF's lines, read whole")
        XCTAssertNotNil(card.noAppApprovable(draft: draft))
        XCTAssertTrue(SetupApproval.offersApprove(card, kiffDraft: draft))

        var noLines = draft
        noLines.mayDo = nil
        XCTAssertEqual(SetupComponent.cardsRefusal(noLines), "lines_not_drawn")
        XCTAssertNil(card.noAppApprovable(draft: noLines), "Cards with no lines drawn are never approved")
        XCTAssertTrue(card.notDrawnWhy(listed: [], draft: noLines).hasSuffix("lines_not_drawn"))

        var fewer = draft
        fewer.cards = Array((fewer.cards ?? []).prefix(1))
        XCTAssertEqual(SetupComponent.cardsRefusal(fewer), "cards_read_differently")
        XCTAssertNil(card.noAppApprovable(draft: fewer))

        // A Card for another agent: KIFF's lines don't say whose it is, so it's refused, by its subject or by one of its subjects.
        func subjected(_ key: String, _ value: JSONValue) -> KIFFClient.AgentDraft {
            var other = draft
            other.rawCards = (other.rawCards ?? []).map { card in
                guard case .object(var fields) = card else { return card }
                fields[key] = value
                return .object(fields)
            }
            return other
        }
        XCTAssertEqual(SetupComponent.cardsRefusal(subjected("subject", .string("agt_other"))), "subject")
        XCTAssertNil(card.noAppApprovable(draft: subjected("subject", .string("agt_other"))), "another agent's Card is never approved")
        XCTAssertEqual(SetupComponent.cardsRefusal(subjected("subjects", .array([.string(draft.agentID), .string("agt_other")]))), "subject")
        XCTAssertNil(SetupComponent.cardsRefusal(subjected("subjects", .array([.string(draft.agentID)]))), "its own agent alone is no refusal")
        XCTAssertEqual(SetupComponent.cardsRefusal(subjected("subjects", .string(draft.agentID))), "subject", "subjects that isn't a list can't be read")
        var fields = try XCTUnwrap(row["draft"] as? [String: Any])
        fields["agent_id"] = ""
        XCTAssertEqual(SetupComponent.cardsRefusal(try XCTUnwrap(try read(fields))), "no_agent", "Cards with no agent named")

        // tafs cloud's text beside Cards: said of a draft with no Card, so not so here; no Approve.
        let row9 = try XCTUnwrap(try rows().first { ($0["name"] as? String)?.hasPrefix("N5") == true })
        var thread = try XCTUnwrap(row9["thread"] as? [[String: Any]])
        let index = try XCTUnwrap(thread.firstIndex { (($0["component"] as? [String: Any])?["id"] as? String) == (row9["card"] as? String) })
        var component = try XCTUnwrap(thread[index]["component"] as? [String: Any])
        component["text"] = "Starts the phone line."
        thread[index]["component"] = component
        var withText = row9
        withText["thread"] = thread
        let texted = try self.card(withText)
        XCTAssertNotNil(texted.noAppWords?.text, "the card now comes with tafs cloud's text")
        XCTAssertNil(texted.noAppApprovable(draft: draft), "text beside Cards: no Approve")
        var cardless = draft
        cardless.cards = []
        cardless.rawCards = []
        XCTAssertNotNil(texted.noAppApprovable(draft: cardless), "the same text over a draft with no Card is approved, as N1")

        var unread = draft
        unread.cards = nil
        XCTAssertEqual(SetupComponent.cardsRefusal(unread), "no_cards", "unread is never none")
        XCTAssertNil(card.noAppApprovable(draft: unread))

        // No Card, no text, and KIFF's lines: the lines sign nothing, so nothing says what's approved. Refused, as Android.
        var noCard = draft
        noCard.cards = []
        noCard.rawCards = []
        XCTAssertNil(SetupComponent.cardsRefusal(noCard), "no Card is a shape a no-app card may have")
        XCTAssertFalse(SetupComponent.cardsInLines(noCard))
        XCTAssertNil(card.noAppApprovable(draft: noCard), "no Card, no text: no Approve, whatever lines came")
    }

    /// The chat is read saying the phone draws these, so tafs cloud marks such a card signable on it.
    func testTheChatReadSaysThePhoneDrawsNoAppCards() {
        XCTAssertTrue(AppModel.stepsSignedHere.contains(RequestsTogether.noAppCards))
        XCTAssertEqual(RequestsTogether.noAppCards, "no_app_cards")
    }
}
