import CryptoKit
import XCTest
@testable import Tafs

/// The Record's facts from KIFF's activity (kiff/tafs#167): how much, a read, the owner's
/// answer and the receipt, from the shapes agreed there.
@MainActor
final class RecordFieldsTests: XCTestCase {
    func testAConnectionRefusalKeepsKiffsWordsAndTheOriginalCountingStatus() throws {
        let raw = #"{"proposal_id":"p-example","action_name":"answer_case","actor_id":"agent-example","outcome":"allowed","held":false,"created_at":"2026-11-04T12:00:00Z","tool_outcome":{"status":"refused_by_tool","refused_by":"connection","code":"halt_unknown"},"detail":"The connection could not check the halt. Nothing was sent. It still counts toward today's limits."}"#
        let call = try KIFFClient.decoder.decode(KIFFClient.ActivityCall.self, from: Data(raw.utf8))
        let result = try XCTUnwrap(KIFFMapping.record([call], ids: ["agent-example": UUID()], vendors: ["answer_case": "Example app"]).first)
        XCTAssertEqual(result.detail, call.detail)
        XCTAssertEqual(result.refusedBy, "The connection")
        XCTAssertTrue(result.refusedByTool == true, "KIFF's status and counting interpretation stay intact")
        XCTAssertEqual(call.toolOutcome?.status, "refused_by_tool")
    }
    /// A call its connection stopped part of the way (`stopped_by: "connection"`, never beside `refused_by`) is the connection's
    /// doing, never the app's, and says KIFF's own words for it; a call its app refused still names the app.
    func testACallItsConnectionStoppedPartOfTheWayIsTheConnectionsAndSaysKiffsWords() throws {
        func row(_ outcome: String, detail: String) throws -> RecordEntry {
            let raw = #"{"proposal_id":"p-stop","action_name":"send_order","actor_id":"agent-example","outcome":"allowed","held":false,"created_at":"2026-12-29T20:50:00Z","tool_outcome":"# + outcome + #","detail":"# + detail + "}"
            let call = try KIFFClient.decoder.decode(KIFFClient.ActivityCall.self, from: Data(raw.utf8))
            return try XCTUnwrap(KIFFMapping.record([call], ids: ["agent-example": UUID()], vendors: ["send_order": "Example shop"]).first)
        }
        let stopped = try row(#"{"status":"refused_by_tool","stopped_by":"connection","code":"may_place_an_order"}"#,
                              detail: #""The connection stopped this call part of the way: what came before ran, and nothing after it.""#)
        XCTAssertEqual(stopped.refusedBy, "The connection", "never the app's own refusal")
        XCTAssertEqual(stopped.detail, "The connection stopped this call part of the way: what came before ran, and nothing after it.")
        XCTAssertTrue(stopped.refusedByTool == true)
        let refusedByApp = try row(#"{"status":"refused_by_tool","code":"card_declined"}"#, detail: #""Declined.""#)
        XCTAssertEqual(refusedByApp.refusedBy, "Example shop", "the app's refusal still names the app")
    }

    static let calls = #"""
    {"calls":[
    {"proposal_id":"p_a","action_name":"stripe_create_refund","title":"Refund a payment","actor_id":"agt_r","outcome":"allowed","held":false,
     "tool_outcome":{"status":"done"},"created_at":"2026-10-20T22:38:02Z",
     "amount":{"value":"20.00","unit":"EUR"},"payment":true,"entity_id":"tc-a","on_arg":"payment","on_hash":"HASH_A",
     "receipt":{"trace_id":"t_a","status":"signed"}},
    {"proposal_id":"p_b","action_name":"stripe_create_refund","title":"Refund a payment","actor_id":"agt_r","outcome":"allowed","held":true,
     "tool_outcome":{"status":"done"},"created_at":"2026-10-21T00:40:12Z",
     "amount":{"value":"150.00","unit":"EUR"},"payment":true,
     "answer":{"decision":"approved_once","by":"admin","you":true,"signed":true,"device":"iPhone","at":"2026-10-21T00:41:03Z"},
     "receipt":{"trace_id":"t_b","status":"signed"}},
    {"proposal_id":"p_c","action_name":"stripe_create_refund","title":"Refund a payment","actor_id":"agt_r","outcome":"blocked","held":true,
     "created_at":"2026-10-20T22:40:45Z","amount":{"value":"150.00","unit":"EUR"},"payment":true,
     "answer":{"decision":"refused","by":"admin","you":false,"signed":true,"device":"iPhone","at":"2026-10-20T22:42:26Z"},
     "receipt":{"trace_id":"t_c","status":"signed"}},
    {"proposal_id":"p_d","action_name":"stripe_retrieve_payment_intent","title":"Look up a payment","actor_id":"agt_r","outcome":"allowed","held":false,
     "tool_outcome":{"status":"done"},"created_at":"2026-10-20T22:37:40Z","read_only":true,
     "receipt":{"trace_id":"t_d","status":"pending"}},
    {"proposal_id":"p_gw","action_name":"bxkwf7vi_refund_order","actor_id":"agt_r","outcome":"allowed","held":false,
     "tool_outcome":{"status":"done"},"created_at":"2026-10-20T22:36:00Z","amount":{"value":"150"}},
    {"proposal_id":"p_old","action_name":"stripe_create_refund","actor_id":"agt_r","outcome":"allowed","held":false,"created_at":"2026-10-19T10:00:00Z"}
    ]}
    """#

    static let paymentA = "pi_3USeCjHcvoaKP2f008Vgp"
    static let hashA = "sha256:" + SHA256.hash(data: Data(paymentA.utf8)).map { String(format: "%02x", $0) }.joined()

    func testTheNewFieldsReachTheRecord() throws {
        struct Response: Decodable { let calls: [KIFFClient.ActivityCall] }
        let calls = try KIFFClient.decoder.decode(Response.self, from: Data(Self.calls.replacingOccurrences(of: "HASH_A", with: Self.hashA).utf8)).calls
        let taf = UUID()
        let record = KIFFMapping.record(calls, ids: ["agt_r": taf])
        XCTAssertEqual(record.count, 6)
        let byID = Dictionary(uniqueKeysWithValues: zip(calls.map(\.proposalID), record))

        let a = try XCTUnwrap(byID["p_a"])
        XCTAssertEqual(a.amount, .init(value: "20.00", unit: "EUR"))
        XCTAssertEqual(a.entityID, "tc-a")
        XCTAssertEqual(a.onArg, "payment")
        XCTAssertNil(a.onValue, "tafs' value comes from its call_refs, not from KIFF")
        XCTAssertNil(a.answer, "within its Card: nobody answered")
        XCTAssertEqual(a.receipt, .init(traceID: "t_a", status: "signed"))
        XCTAssertEqual(a.moneyMoved, true, "done, and KIFF says it was a payment")

        let b = try XCTUnwrap(byID["p_b"])
        XCTAssertEqual(b.answer?.decision, "approved_once")
        XCTAssertEqual(b.answer?.signed, true)
        XCTAssertEqual(b.answer?.device, "iPhone")
        XCTAssertEqual(b.ownerApproved, true)
        XCTAssertTrue(b.answeredByOwner, "KIFF says the reader answered it")
        XCTAssertEqual(b.decidedLine, "approved by you")

        XCTAssertEqual(b.moneyMoved, true, "approved and done, a payment")

        let c = try XCTUnwrap(byID["p_c"])
        XCTAssertEqual(c.kind, .refused)
        XCTAssertNil(c.moneyMoved, "refused: nothing moved, whatever KIFF says of its tool")
        XCTAssertEqual(c.answer?.decision, "refused")
        XCTAssertFalse(c.answeredByOwner, "a role can't say it was the reader")
        XCTAssertEqual(c.decidedLine, "refused by an admin")

        // A gateway call's integer amount has no unit: the row still reads, and so does the page.
        let gw = try XCTUnwrap(byID["p_gw"])
        XCTAssertEqual(gw.amount, .init(value: "150", unit: nil))
        XCTAssertEqual(gw.amountText, "150")
        XCTAssertNil(gw.moneyMoved, "an amount with no payment from KIFF moved nothing (an invoice written, a transfer asked)")
        XCTAssertFalse(RecordFilter.moneyMoved.keeps(gw))
        XCTAssertTrue(RecordFilter.moneyMoved.keeps(a))
        // In a currency it reads as the app writes money everywhere (kiff/tafs#236, item 16).
        XCTAssertEqual(b.amountText, Money(minor: 15000, currency: "EUR", scale: 2).formatted)
        var whole = b
        whole.amount = .init(value: "80.00", unit: "USD")
        XCTAssertEqual(whole.amountText, Money(minor: 8000, currency: "USD", scale: 2).formatted, "no ,00 on a whole amount")
        // Money is a code ISO 4217's own table gives digits, never the platform's list: a withdrawn HRK and gold (XAU, no
        // digits) are written as value and unit, and VED, which some platforms leave out, is money.
        whole.amount = .init(value: "7", unit: "HRK")
        XCTAssertNil(whole.money)
        XCTAssertEqual(whole.amountText, "7 HRK")
        whole.amount = .init(value: "1", unit: "XAU")
        XCTAssertNil(whole.money)
        whole.amount = .init(value: "10", unit: "VED")
        XCTAssertEqual(whole.money, Money(minor: 10, currency: "VED", scale: 0))

        let d = try XCTUnwrap(byID["p_d"])
        XCTAssertEqual(d.readOnly, true)
        XCTAssertNil(d.amount)
        XCTAssertEqual(d.receipt?.status, "pending")

        // A call from before these fields reads as it did.
        let old = try XCTUnwrap(byID["p_old"])
        XCTAssertNil(old.amount)
        XCTAssertNil(old.receipt)
        XCTAssertNil(old.readOnly)
    }

    /// The owner's iPad, 21 Oct (kiff/tafs#138): a refusal read only "Not sent", and an
    /// approved card jumped below the taf's message once answered. KIFF now says why, in the
    /// app's words, and when the call was made, which keeps the card's place.
    func testALineSaysWhyAndKeepsWhereItWasMade() throws {
        let json = #"""
        {"calls":[
        {"proposal_id":"p_u","action_name":"refund","actor_id":"agt_r","outcome":"blocked","held":false,
         "created_at":"2026-10-21T14:36:13Z","made_at":"2026-10-21T14:36:13Z","reasons":["amount_unit_unverified"],
         "reason":"KIFF couldn't check its currency."},
        {"proposal_id":"p_h","action_name":"refund","actor_id":"agt_r","outcome":"allowed","held":true,
         "tool_outcome":{"status":"done"},"created_at":"2026-10-21T17:12:20Z","made_at":"2026-10-21T17:11:30Z"},
        {"proposal_id":"p_x","action_name":"refund","actor_id":"agt_r","outcome":"blocked","held":false,
         "created_at":"2026-10-21T14:00:00Z","reasons":["something_kiff_has_no_words_for"]}
        ]}
        """#
        struct Response: Decodable { let calls: [KIFFClient.ActivityCall] }
        let calls = try KIFFClient.decoder.decode(Response.self, from: Data(json.utf8)).calls
        let record = KIFFMapping.record(calls, ids: ["agt_r": UUID()])
        XCTAssertEqual(record[0].detail, "Not sent · KIFF couldn't check its currency.")
        XCTAssertEqual(record[0].reason, "KIFF couldn't check its currency.")
        XCTAssertEqual(record[2].detail, "Not sent", "no words, no code: just that it wasn't sent")
        XCTAssertNil(record[2].reason)
        let made = try XCTUnwrap(calls[1].madeAt)
        XCTAssertEqual(AppModel.ChatItem.outcome(record[1]).at, made, "an answered call stays where it was held")
        XCTAssertEqual(AppModel.ChatItem.outcome(record[2]).at, record[2].at, "without made_at, its own time")
    }

    /// A line names what it acted on from tafs' own call_ref, by KIFF's key, and only when
    /// the value is the one KIFF hashed (kiff/tafs#167).
    func testALineNamesItsPaymentOnlyWhenKIFFsHashMatches() {
        XCTAssertTrue(KIFFMapping.isOn(Self.paymentA, hash: Self.hashA))
        XCTAssertFalse(KIFFMapping.isOn(Self.paymentA.lowercased(), hash: Self.hashA))
        XCTAssertFalse(KIFFMapping.isOn(Self.paymentA + " ", hash: Self.hashA))
        XCTAssertFalse(KIFFMapping.isOn(Self.paymentA, hash: String(Self.hashA.dropFirst(7))), "the prefix is part of it")

        var line = RecordEntry(tafID: UUID(), kind: .done, title: "Refund a payment", detail: "", at: Date())
        line.entityID = "tc-a"
        line.onHash = Self.hashA
        line.onArg = "payment"
        XCTAssertEqual(KIFFMapping.naming([line], refs: ["tc-a": Self.paymentA]).first?.onValue, Self.paymentA)
        XCTAssertEqual(KIFFMapping.naming([line], refs: ["tc-a": Self.paymentA]).first?.onText, "payment …08Vgp")
        XCTAssertNil(KIFFMapping.naming([line], refs: ["tc-a": "pi_other"]).first?.onValue, "a value KIFF didn't hash is never shown")
        XCTAssertNil(KIFFMapping.naming([line], refs: ["tc-b": Self.paymentA]).first?.onValue, "another call's value")
    }

    /// A call the vendor refused still counts (kiff/tafs#206 6.13): the Record and the chat say
    /// so, naming the vendor as connected.
    func testAVendorsRefusalSaysItStillCounts() {
        let refused = KIFFClient.ActivityCall.ToolOutcome(status: "refused_by_tool", message: "charge_already_refunded")
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: "Stripe", counts: .money).1,
                       "Stripe refused it. No money moved, but it still counts against today's total.")
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: "Stripe", counts: .amount).1,
                       "Stripe refused it. Nothing was done, but it still counts against today's total.")
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: nil, counts: .nothing).1,
                       "The app refused it, and it still counts toward today's limits: charge_already_refunded")
    }

    /// A refusal no Card total kept (KIFF's `counted: false`: planque's `effect:none` on a call count that
    /// counts what's carried out) says it doesn't count. The money and amount lines never change, and an
    /// older KIFF that doesn't send `counted` leaves today's line.
    func testARefusalNoTotalKeptSaysItDoesntCount() throws {
        var refused = KIFFClient.ActivityCall.ToolOutcome(status: "refused_by_tool", message: "Precondition check failed")
        refused.counted = false
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: "Gmail", counts: .nothing).1,
                       "Gmail refused it. Nothing was done, and it doesn't count toward today's limits: Precondition check failed")
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: "Stripe", counts: .amount).1,
                       "Stripe refused it. Nothing was done, but it still counts against today's total.", "an amount total keeps it")
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: "Stripe", counts: .money).1,
                       "Stripe refused it. No money moved, but it still counts against today's total.", "money is never given back")
        refused.counted = true
        XCTAssertEqual(KIFFMapping.executed(refused, approved: false, vendor: "Gmail", counts: .nothing).1,
                       "Gmail refused it, and it still counts toward today's limits: Precondition check failed")

        let decoded = try JSONDecoder().decode(KIFFClient.ActivityCall.ToolOutcome.self,
                                               from: Data(#"{"status":"refused_by_tool","counted":false}"#.utf8))
        XCTAssertEqual(decoded.counted, false)
        XCTAssertEqual(KIFFMapping.executed(decoded, approved: false, vendor: nil, counts: .nothing).1,
                       "The app refused it. Nothing was done, and it doesn't count toward today's limits", "no reason: no colon")
        let older = try JSONDecoder().decode(KIFFClient.ActivityCall.ToolOutcome.self,
                                             from: Data(#"{"status":"refused_by_tool","message":"No."}"#.utf8))
        XCTAssertNil(older.counted)
        XCTAssertEqual(KIFFMapping.executed(older, approved: false, vendor: "Gmail", counts: .nothing).1,
                       "Gmail refused it, and it still counts toward today's limits: No.", "an older KIFF: today's line")
    }

    /// Only an amount in a currency is money (kiff/tafs#207): a gateway's unit can be a count
    /// of anything, and a read moves nothing.
    func testOnlyACurrencyAmountIsMoney() {
        var call = KIFFClient.ActivityCall(proposalID: "p1", actionName: "refund", outcome: "allowed", createdAt: Date(), held: false)
        call.amount = .init(value: "3000", unit: "EUR")
        XCTAssertEqual(KIFFMapping.counted(call), .money)
        call.amount = .init(value: "3000", unit: "usd")
        XCTAssertEqual(KIFFMapping.counted(call), .money)
        call.amount = .init(value: "3", unit: "seats")
        XCTAssertEqual(KIFFMapping.counted(call), .amount)
        call.amount = .init(value: "3", unit: nil)
        XCTAssertEqual(KIFFMapping.counted(call), .amount)
        call.readOnly = true
        XCTAssertEqual(KIFFMapping.counted(call), .nothing)
        call.readOnly = nil
        call.amount = nil
        XCTAssertEqual(KIFFMapping.counted(call), .nothing)
    }


    /// What happened in tafs itself reads as words in Activity (kiff/tafs#236, items 15 and 19).
    @MainActor
    func testEventsInTafsReadAsWords() {
        let at = Date(timeIntervalSince1970: 1_792_000_000)
        func words(_ kind: String, taf: String? = "taf-1", app: String? = nil, from: String? = nil) -> String? {
            AppModel.eventWords(TafsCloud.AccountEvent(at: at, kind: kind, taf: taf, name: "Refunds 3", app: app, from: from))?.0
        }
        XCTAssertEqual(words("halted"), "Halted")
        XCTAssertEqual(words("halted", taf: nil), "Halted with all your tafs")
        XCTAssertEqual(words("resumed"), "Resumed")
        XCTAssertEqual(words("knocked", app: "email", from: "Maya"), "Maya wrote by email")
        XCTAssertEqual(words("paired", app: "email", from: "Maya"), "You paired Maya")
        XCTAssertEqual(words("door_removed", app: "email"), "You removed its email door")
        XCTAssertNil(words("something new"), "a kind this app doesn't know isn't shown")
    }

    /// The day heading's money moved (`RecordView.spent`) is said in the app's words, `record.day_spent`,
    /// never " spent" appended in code: a sum for each currency, joined with " + ". None moved: nothing.
    func testTheDaysMoneyIsSaidInTheAppsWords() {
        func entry(_ value: String, _ unit: String, _ kind: RecordEntry.Kind = .done, moved: Bool = true) -> RecordEntry {
            var e = RecordEntry(tafID: UUID(), kind: kind, title: "Refund", detail: "", at: Date())
            e.amount = .init(value: value, unit: unit)
            if moved { e.moneyMoved = true }
            return e
        }
        let euros = [entry("400.00", "EUR"), entry("240.00", "EUR")]
        let eurSum = RecordView.spent(euros)
        XCTAssertEqual(eurSum, Words.Record.daySpent(amount: Money(minor: 64000, currency: "EUR", scale: 2).formatted))
        let both = RecordView.spent(euros + [entry("12.00", "USD")])
        XCTAssertEqual(both, Words.Record.daySpent(amount: Money(minor: 64000, currency: "EUR", scale: 2).formatted + " + "
                                                    + Money(minor: 1200, currency: "USD", scale: 2).formatted))
        XCTAssertNil(RecordView.spent([entry("5.00", "EUR", .refused)]), "a refused call moved nothing")
        XCTAssertNil(RecordView.spent([entry("900.00", "EUR", moved: false)]), "an invoice written moved nothing: KIFF said no payment")
        XCTAssertEqual(RecordView.spent(euros + [entry("900.00", "EUR", moved: false)]), eurSum, "only what moved is summed")
        XCTAssertNil(RecordView.spent([]))
    }

    /// The receipt (the owner's iPad, a refused "Fill in and click on a page"): the On row names the target as the record
    /// line does, as Android's; Copy receipt and Share put out KIFF's signed receipt byte for byte, as Android's do, so what
    /// the call acted on is in it as KIFF signed it, and nothing is added that would stop it checking out. A receipt not
    /// signed yet can be checked again from the sheet, as on Android.
    func testTheReceiptsOnRowAndCopiedTextAreAndroids() throws {
        XCTAssertEqual(ReceiptView.onLine(arg: "url", value: "https://example.test/newsletter"), "url https://example.test/newsletter")
        XCTAssertEqual(ReceiptView.onLine(arg: "page_url", value: "https://example.test/a"), "page url https://example.test/a")
        XCTAssertEqual(ReceiptView.onLine(arg: nil, value: "https://example.test/a"), "https://example.test/a", "no leading space")
        let raw = Data(#"{"trace_id":"tr_1","causal_chain":[{"kind":"decision","data":{"on_hash":"sha256:ab","amount":{"value":"12.00","unit":"EUR"}}}]}"#.utf8)
        XCTAssertEqual(ReceiptView.copiedText(raw), String(decoding: raw, as: UTF8.self), "the receipt as KIFF signed it")
        XCTAssertNil(ReceiptView.copiedText(nil))
        let source = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/RecordView.swift"), encoding: .utf8)
        XCTAssertTrue(source.contains("line(Words.Receipt.Fact.on, Self.onLine(arg: entry.onArg, value: value))"))
        XCTAssertTrue(source.contains("if let text = Self.copiedText(raw) {"))
        XCTAssertTrue(source.contains("Button(Words.Approval.checkAgain) { Task { await loadReceipt() } }"))
    }
}
