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

    /// With no `reason_text`, the reason line is never one worked out from the parameters, `moves` sent or not: the
    /// €9,999.00 they carry is never drawn, read or unread. The app words no breach itself.
    func testTheReasonLineBuildsNoFigure() throws {
        for moves in [#"{"read":false}"#, #"{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}"#, #""oops""#, nil] {
            let call = KIFFMapping.held(try held(moves: moves), tafID: UUID())
            XCTAssertFalse(call.reason.contains("999"), "\(moves ?? "no moves"): \(call.reason)")
        }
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

    /// Book page 3: the action leads. With no money, the summary is drawn at an action's size; nothing is shortened;
    /// KIFF's ask sits in its own band right above the answers (and isn't read twice); the choices stack at large text.
    func testTheHeldCardLetsTheActionLead() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/Views/NeedsYouView.swift"), encoding: .utf8)
        // leadsWithMoney follows the amount's own branches, in the same order.
        let lead = try XCTUnwrap(src.range(of: "private var leadsWithMoney: Bool {"))
        let leadBody = String(src[lead.upperBound...].prefix(260))
        XCTAssertTrue(leadBody.contains("if let moves = call.moves, moves.read, moves.text != nil { return true }"))
        XCTAssertTrue(leadBody.contains("if call.moves?.read == false { return true }"))
        XCTAssertTrue(leadBody.contains("return call.proposed.amount != nil"))
        XCTAssertTrue(src.contains(".scaledFont(leadsWithMoney ? 16 : 22, weight: leadsWithMoney ? .semibold : .bold, relativeTo: leadsWithMoney ? .body : .title2)"))
        // The ask is no longer up with the amount: its band comes after the details and before the answers.
        let details = try XCTUnwrap(src.range(of: "if call.purchase == nil, let details = call.details, !details.isEmpty {"))
        let band = try XCTUnwrap(src.range(of: "if call.purchase == nil, call.purchaseUnreadable != true {\n                Text(Words.shown(call.mail != nil ? call.reason : (call.reasonLines ?? call.reason), direction))"))
        let answers = try XCTUnwrap(src.range(of: "// Expired, or KIFF says this person may not answer it"))
        XCTAssertTrue(details.lowerBound < band.lowerBound && band.lowerBound < answers.lowerBound)
        XCTAssertEqual(src.components(separatedBy: "Text(Words.shown(call.mail != nil ? call.reason : (call.reasonLines ?? call.reason), direction))").count, 2, "the ask is drawn once")
        XCTAssertTrue(String(src[band.upperBound...].prefix(600)).contains(".accessibilityHidden(true)"), "the card's sentence already says it")
        // The choices stack at the accessibility sizes, so Refuse stays in the card.
        XCTAssertTrue(src.contains("(dynamicTypeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))) {"))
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
