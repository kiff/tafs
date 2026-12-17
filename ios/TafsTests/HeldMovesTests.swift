import XCTest
@testable import Tafs

/// A held money call's amount is KIFF's own (`moves`, cloud#736), as Android's HeldMovesTest: drawn in KIFF's words when KIFF
/// read it in a currency, "couldn't read" when it couldn't, and as before when there's no `moves` or it doesn't read.
@MainActor
final class HeldMovesTests: XCTestCase {
    private func held(moves: String?, parameters: String = #"{"amount":999900}"#) throws -> KIFFClient.CardException {
        let movesKey = moves.map { #","moves":\#($0)"# } ?? ""
        let json = """
        {"id":"ce_7","proposal_id":"p7","subject":"refunds","action":"stripe.refund","entity_id":"call_7","title":"Refund a payment",
          "status":"held","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"amount","limit":4000,"unit":"EUR","scale":2}],
          "parameters":\(parameters),"parameter_units":{"amount":{"unit":"EUR","scale":2}},
          "created_at":"2026-12-16T18:00:00Z","expires_at":"2099-12-16T18:10:00Z","accounting_version":1\(movesKey)}
        """
        return try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: Data(json.utf8))
    }

    func testAMoneyCallKIFFReadCarriesKIFFsOwnTextAndNeverOneWorkedOutHere() throws {
        let e = try held(moves: #"{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}"#)
        XCTAssertEqual(e.movesField?.value, HeldMoves(read: true, text: "€20.00"))
        let call = KIFFMapping.held(e, tafID: UUID())
        XCTAssertEqual(call.moves?.text, "€20.00", "KIFF's text, not the €9,999.00 in its parameters")
        XCTAssertEqual(Words.NeedsYou.moves(amount: "€20.00"), "Amount: €20.00")
    }

    func testAMoneyCallKIFFCouldntReadSaysSoAndShowsNoFigure() throws {
        let call = KIFFMapping.held(try held(moves: #"{"read":false}"#), tafID: UUID())
        XCTAssertEqual(call.moves, HeldMoves(read: false, text: nil))
        XCTAssertEqual(Words.NeedsYou.movesUnread, "KIFF couldn't read the amount.")
    }

    /// With KIFF's `moves` sent and no `reason_text`, the reason line is never one worked out from the parameters: the
    /// €9,999.00 they carry is never drawn, read or unread. Without `moves`, the old line stays, as before.
    func testTheReasonLineBuildsNoFigureOnceKIFFSendsItsMoves() throws {
        for moves in [#"{"read":false}"#, #"{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}"#, #""oops""#] {
            let call = KIFFMapping.held(try held(moves: moves), tafID: UUID())
            XCTAssertFalse(call.reason.contains("999"), "\(moves): \(call.reason)")
        }
        let before = KIFFMapping.held(try held(moves: nil), tafID: UUID())
        let old = try XCTUnwrap(KIFFMapping.moneyReason(try held(moves: nil)), "the fixture's breach builds the old line")
        XCTAssertTrue(old.contains("999"), old)
        XCTAssertEqual(before.reason, old, "no moves: the old line")
    }

    func testMovesOfAnotherShapeIsCouldntReadNeverAWorkedOutFigureAndTheHoldStillReads() throws {
        for bad in [#""€20""#, #"{"read":"true","minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}"#,
                    #"{"read":true,"minor":2000,"currency":"eur","scale":2,"text":"€20.00"}"#,
                    #"{"read":true,"minor":-5,"currency":"EUR","scale":2,"text":"€20.00"}"#,
                    #"{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"  "}"#,
                    #"{"read":true,"minor":2000,"currency":"EUR","text":"€20.00"}"#] {
            let e = try held(moves: bad)
            XCTAssertEqual(e.movesField?.value, HeldMoves(read: false, text: nil), bad)
            XCTAssertEqual(KIFFMapping.held(e, tafID: UUID()).moves, HeldMoves(read: false, text: nil), "fails closed: \(bad)")
        }
        XCTAssertNil(KIFFMapping.held(try held(moves: nil), tafID: UUID()).moves, "an older KIFF: as before")
        XCTAssertNil(KIFFMapping.held(try held(moves: "null"), tafID: UUID()).moves, "JSON null is no moves")
    }

    func testKIFFsTextLosesDirectionCharactersBeforeItsDrawn() throws {
        let e = try held(moves: #"{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"\u202e€20.00"}"#)
        XCTAssertEqual(e.movesField?.value?.text, "€20.00")
    }

    func testTheCardDrawsKIFFsAmountFirstThenCouldntReadThenTheOldFigure() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/Views/NeedsYouView.swift"), encoding: .utf8)
        let kiff = try XCTUnwrap(src.range(of: "if let moves = call.moves, moves.read, let text = moves.text {"))
        let unread = try XCTUnwrap(src.range(of: "} else if call.moves?.read == false {"))
        let old = try XCTUnwrap(src.range(of: "} else if let amount = call.proposed.amount {"))
        XCTAssertTrue(kiff.lowerBound < unread.lowerBound && unread.lowerBound < old.lowerBound)
    }

    func testABriefDecisionCarriesItsMovesAndAnyOtherDecisionNone() throws {
        let read = try JSONDecoder().decode(TafsCloud.Brief.Decision.self, from: Data(#"{"id":"d1","question":"Refund €20?","answers":[{"id":"yes","words":"Refund"}],"moves":{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}}"#.utf8))
        XCTAssertEqual(read.moves, HeldMoves(read: true, text: "€20.00"))
        let none = try JSONDecoder().decode(TafsCloud.Brief.Decision.self, from: Data(#"{"id":"d2","question":"Pause it?","answers":[{"id":"yes","words":"Pause"}],"moves":"€20"}"#.utf8))
        XCTAssertEqual(none.moves, HeldMoves(read: false, text: nil), "a moves sent that doesn't read is couldn't read")
        XCTAssertEqual(none.question, "Pause it?", "a moves that doesn't read never fails the decision")
        let absent = try JSONDecoder().decode(TafsCloud.Brief.Decision.self, from: Data(#"{"id":"d3","question":"Pause it?","answers":[{"id":"yes","words":"Pause"}]}"#.utf8))
        XCTAssertNil(absent.moves, "no moves: as before")
    }

    func testVoiceOverSaysTheAmountTheCardDraws() throws {
        let read = KIFFMapping.held(try held(moves: #"{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}"#), tafID: UUID())
        XCTAssertEqual(HeldCallCard.spokenAmount(read), "Amount: €20.00")
        let worked = try XCTUnwrap(read.proposed.amount?.formatted, "the parameters still read as a figure")
        XCTAssertFalse(HeldCallCard.sentence(read, taf: "Refunds").contains(worked), "never the figure worked out from the parameters")
        XCTAssertTrue(HeldCallCard.sentence(read, taf: "Refunds").contains("Amount: €20.00"))
        let unread = KIFFMapping.held(try held(moves: #"{"read":false}"#), tafID: UUID())
        XCTAssertEqual(HeldCallCard.spokenAmount(unread), "KIFF couldn't read the amount.")
        let older = KIFFMapping.held(try held(moves: nil), tafID: UUID())
        XCTAssertEqual(HeldCallCard.spokenAmount(older), older.proposed.amount?.formatted, "no moves: as before")
    }
}
