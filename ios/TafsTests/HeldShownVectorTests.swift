import XCTest
@testable import Tafs

/// The shared held-shown table (vectors/held-shown.json, table B of E1's link): a hold is approved only as it's shown, on
/// every app. Each row is one hold as KIFF serves it; the iPhone and iPad draw it through `KIFFMapping.held` and must
/// answer as the row says. A row answered otherwise is this app's bug.
@MainActor
final class HeldShownVectorTests: XCTestCase {
    func testEveryRowOfTheHeldShownTableDrawsAsItSays() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let table = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/held-shown.json"))) as? [String: Any])
        let rows = try XCTUnwrap(table["rows"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(rows.count, 13, "the table holds every row")
        for row in rows {
            let id = row["id"] as? String ?? ""
            // The row's hold as KIFF's list serves it: KIFF always sends what it's on (`entity_id`) and its state (`status`),
            // which this app reads as required, so a row that leaves them out gets them; nothing the row says changes.
            var served = try XCTUnwrap(row["hold"] as? [String: Any], id)
            if served["entity_id"] == nil { served["entity_id"] = "call_1" }
            if served["status"] == nil { served["status"] = "held" }
            let hold = try JSONSerialization.data(withJSONObject: served)
            let e = try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: hold)
            let call = KIFFMapping.held(e, tafID: UUID())
            let expect = try XCTUnwrap(row["expect"] as? [String: Any], id)
            if let reason = expect["reason"] as? String {
                // KIFF's words on one line, as lists draw them; the card keeps their line breaks, and only then.
                XCTAssertEqual(call.reason, reason, "\(id): one line")
                XCTAssertEqual(call.reasonLines, expect["reason_lines"] as? String, "\(id): the card's lines")
            }
            if let outcome = expect["outcome"] as? String {
                // No words of KIFF's to draw: the outcome's shared words, "Outside the Card" for none.
                XCTAssertNil(e.kiffReason, "\(id): no reason of KIFF's read")
                XCTAssertEqual(call.reason, KIFFMapping.outcomeText(outcome.isEmpty ? nil : outcome), "\(id): the outcome's words")
                XCTAssertNil(call.reasonLines, "\(id): no lines of KIFF's")
            }
            XCTAssertEqual(call.approvableOnce, expect["approve_once"] as? Bool ?? false, "\(id): approve once")
        }
    }

    /// The table's next rows, held here until the vector carries them. B1e, B1f: KIFF's spaces as sent; a CR LF or a lone CR
    /// one break on the card, a space on one line. B1g: U+2028 and U+2029 the same. B2g: words made only of U+200B, U+2060
    /// or U+FEFF are no words (outcome, Refuse only); inside real words they're drawn as sent.
    func testTheTablesNextRowsDrawAsTheySay() throws {
        XCTAssertEqual(KIFFMapping.visible("  Over  the day's 20 calls "), "  Over  the day's 20 calls ")
        XCTAssertEqual(KIFFMapping.visible("Sends to:\r\nshop A\rshop B"), "Sends to:  shop A shop B")
        XCTAssertEqual(KIFFMapping.visibleLines("Sends to:\r\nshop A\rshop B"), "Sends to:\nshop A\nshop B")
        XCTAssertEqual(KIFFMapping.visible("Sends to:\u{2028}shop A\u{2029}shop B"), "Sends to: shop A shop B")
        XCTAssertEqual(KIFFMapping.visibleLines("Sends to:\u{2028}shop A\u{2029}shop B"), "Sends to:\nshop A\nshop B")
        for none in ["\u{200B}", "\u{2060}\u{FEFF}", " \u{200B}\u{200E}\u{0007} ", "\u{00AD}", "\u{180E}\u{200D}", "\u{2064}\u{206A}\u{206F}", "\u{E0001}\u{E007F}"] {
            XCTAssertTrue(KIFFMapping.showsNothing(none), "no words")
        }
        XCTAssertFalse(KIFFMapping.showsNothing("Over\u{200B}the limit"))
        let hold = #"{"id":"e","subject":"a","action":"refund","entity_id":"call_1","status":"held","created_at":"2026-11-14T18:00:00Z","reason_text":"\u200b\ufeff","breaches":[{"outcome":"limit_reached"}],"can_approve_once":true}"#
        let e = try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: Data(hold.utf8))
        XCTAssertNil(e.kiffReason, "B2g: no reason of KIFF's")
        let call = KIFFMapping.held(e, tafID: UUID())
        XCTAssertEqual(call.reason, KIFFMapping.outcomeText("limit_reached"))
        XCTAssertFalse(call.approvableOnce, "B2g: Refuse only")
    }

    /// Beyond the reason: every "no words" check reads words as drawn (`shownText`), so words made only of U+200B, U+2060
    /// or U+FEFF are none there too. A mail's To of only a zero-width space is no To: the mail doesn't read, and the hold
    /// is Refuse only. Inside real words they're kept as sent.
    func testWordsThatShowNothingAreNoneWhereverTheyAreRead() throws {
        XCTAssertEqual(KIFFMapping.shownText("\u{200B}\u{FEFF} \u{2060}"), "")
        XCTAssertEqual(KIFFMapping.shownText(" Ana\u{200B}Lopez "), "Ana\u{200B}Lopez")
        // The readers that keep a value as sent: none when it draws nothing, the value itself when it draws something.
        XCTAssertNil(Offering.visible("\u{200B}\u{2060}"))
        XCTAssertEqual(Offering.visible(" Pro "), " Pro ")
        XCTAssertNil(PlanqueClient.Grant.shown("\u{FEFF}\u{00AD}"))
        XCTAssertEqual(PlanqueClient.Grant.shown("Refunds"), "Refunds")
        // B2i: tafs cloud's other blank characters are no words alone, and stay as sent inside real words.
        for blank in ["\u{3164}", "\u{115F}\u{1160}", " \u{FFA0} ", "\u{2800}", "\u{034F}", "\u{FE0F}", "\u{1D173}\u{1BCA0}"] {
            XCTAssertTrue(KIFFMapping.showsNothing(blank), "B2i: \(blank.unicodeScalars.map { String($0.value, radix: 16) })")
        }
        XCTAssertFalse(KIFFMapping.showsNothing("\u{2764}\u{FE0F}"), "an emoji with its variation selector shows")
        XCTAssertEqual(KIFFMapping.shownText(" \u{2764}\u{FE0F} "), "\u{2764}\u{FE0F}", "drawn as sent, its selector kept")
        // A served word (`Handling.shown`) of only those is none too, so a rules notice's Card line or rule title of
        // only U+3164 is no row and no heading: Agree never stands on it.
        XCTAssertNil(TafsCloud.Handling.shown("\u{3164}"))
        XCTAssertNil(TafsCloud.Handling.shown(" \u{115F}\u{1160} "))
        XCTAssertEqual(TafsCloud.Handling.shown("Hi \u{2764}\u{FE0F}"), "Hi \u{2764}\u{FE0F}")
        let card = try JSONDecoder().decode(SetupComponent.NoticeCard.self, from: Data(#"{"lines":["\u3164","Refunds up to 50 EUR"," \u2800 "]}"#.utf8))
        XCTAssertEqual(card.kiffShown, ["Refunds up to 50 EUR"], "a line of only U+3164 or U+2800 is no row")
        let rules = try JSONDecoder().decode(SetupComponent.RuleCount.self, from: Data(#"[{"title":"\u3164"},{"title":"Refunds"}]"#.utf8))
        XCTAssertEqual(rules.titles, [nil, "Refunds"], "a rule title of only U+3164 is no heading")
        // A moved check and a Setup approval's sign words: words that draw nothing are none.
        XCTAssertNil(try JSONDecoder().decode(TafsCloud.CheckMovedSent.self, from: Data(#"{"tool":"x","grant":"g","words":"\u200b"}"#.utf8)).value)
        XCTAssertEqual(try JSONDecoder().decode(TafsCloud.CheckMovedSent.self, from: Data(#"{"tool":"x","grant":"g","words":"Check: x"}"#.utf8)).value?.words, "Check: x")
        XCTAssertNil(try JSONDecoder().decode(SetupComponent.Signs.self, from: Data(#"{"card":false,"words":"\u2060\ufeff"}"#.utf8)).words)
        XCTAssertEqual(try JSONDecoder().decode(SetupComponent.Signs.self, from: Data(#"{"card":false,"words":"Signed next"}"#.utf8)).words, "Signed next")
    }
}
