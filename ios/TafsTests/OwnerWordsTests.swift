import XCTest
@testable import Tafs

/// What the owner reads on an approval and a Card is in their words (kiff/tafs#94):
/// no agent id, no "sum(amount)", no minor units.
final class OwnerWordsTests: XCTestCase {
    private func draft(_ json: String) throws -> KIFFClient.AgentDraft {
        try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
    }

    /// Never "€ 2.000 a day" in an English app, the phone's region writing it.
    /// Amounts follow the app's language, each in its own currency and symbol.
    func testMoneyIsWrittenInTheAppsLanguageNotTheRegion() {
        let english = Words.locale.language.languageCode?.identifier == "en"
        guard english else { return }
        XCTAssertEqual(Money(minor: 200000, currency: "EUR", scale: 2).figure, "€2,000")
        XCTAssertEqual(Money(minor: 9050, currency: "EUR", scale: 2).figure, "€90.50")
        XCTAssertEqual(Money(minor: 80000, currency: "USD", scale: 2).figure, "$800")
        XCTAssertEqual(Money(minor: 12000, currency: nil, scale: 0).figure, "12,000")
    }

    /// A draft's Cards read only in KIFF's own words for them (each Card's `lines`), kept as sent, never words the app makes
    /// from the figures: no amount, window, count or action name of the app's. The title is the taf's name, never its id.
    func testADraftsLinesAreKIFFsOwn() throws {
        let d = try draft(#"""
        {"id":"drf_1","agent_id":"refunds-k5j6m5qx","label":"Refunds assistant","status":"draft","version":"v1",
         "cards":[{"grants":[{"action":"create_refund_k3f9","title":"Refund a payment","per_action_max":[{"quantity":"sum(amount)","max":10000,"unit":"EUR","scale":2}]}],
                   "aggregates":[{"quantity":"sum(amount)","limit":100000,"window":"calendar_day","unit":"EUR","scale":2},
                                 {"quantity":"count","limit":20,"window":"calendar_day"}],
                   "lines":["Refund a payment: up to €100 each","€1,000 a day in all","20 a day"]}]}
        """#)
        XCTAssertEqual(d.cards?.flatMap(\.lines), ["Refund a payment: up to €100 each", "€1,000 a day in all", "20 a day"])
        XCTAssertEqual(d.lines, d.cards?.flatMap(\.lines))
        XCTAssertEqual(d.cardTitle, "Refunds assistant's Card", "the taf's name, never refunds-k5j6m5qx")
    }

    /// A held call is approved alone: a vendor's shared label adds the action in words; a
    /// title that says it stays alone (kiff/tafs#138).
    func testAHeldCallSaysWhichToolEvenUnderAVendorsLabel() {
        XCTAssertEqual(KIFFMapping.says("bxkwf7vi_refund_payment", title: "Write Stripe API data"), "Write Stripe API data · refund payment")
        XCTAssertEqual(KIFFMapping.says("bxkwf7vi_refund_payment", title: "Refund a payment"), "Refund a payment")
        XCTAssertEqual(KIFFMapping.says("create_refund", title: "Create refund"), "Create refund")
        XCTAssertEqual(KIFFMapping.says("create_refund", title: "Refund a payment"), "Refund a payment")
        XCTAssertEqual(KIFFMapping.says("bxkwf7vi_refund_payment", title: nil), "refund payment")
        XCTAssertEqual(KIFFMapping.says("stripe_create_refund", title: "Write Stripe API data"), "Write Stripe API data · stripe create refund",
                       "the vendor's own word in both isn't the action")
    }

    /// A draft with no name says whose Card it is without an id.
    func testADraftWithoutANameIsTheTafsCard() throws {
        let d = try draft(#"{"id":"drf_1","agent_id":"refunds-x","status":"draft","version":"v1","cards":[]}"#)
        XCTAssertEqual(d.cardTitle, "The taf's Card")
    }

    /// A Card with no unit declared stays bare, saying so (kiff/tafs#309), and a total and a count
    /// read apart: the old Refunds Card said "≤ 50 each · 10 a day · 20 a day".
    func testABareTotalAndACountReadApart() {
        var rule = CardRule(action: "refund_order", label: "Refund order")
        rule.perAction = .bare(50)
        rule.perWindow = .bare(10)
        rule.countPerWindow = 20
        XCTAssertEqual(rule.summary, "up to 50 (no currency) each; more asks you first · 10 (no currency) in total a day, then it asks you · 20 calls a day, then it asks you")
        rule.outside = .refuse
        XCTAssertEqual(rule.summary, "≤ 50 (no currency) each · 10 (no currency) in total a day · 20 calls a day")

        rule.perWindow = Money(minor: 100000, currency: "EUR", scale: 2)
        rule.countPerWindow = 1
        XCTAssertEqual(rule.summary, "≤ 50 (no currency) each · \(Money(minor: 100000, currency: "EUR", scale: 2).formatted) a day · 1 call a day")
    }
}

/// From the owner's test of 291 (kiff/tafs#102): what a held call is on, what's left on the
/// Card, and what a taf did, as KIFF says them.
@MainActor
final class AfterTheTestTests: XCTestCase {
    private let decoder: JSONDecoder = KIFFClient.decoder

    func testAHeldGatewayCallSaysWhatItIsOnNotItsToolCallID() throws {
        let json = #"""
        {"exceptions":[{"id":"ce_1","subject":"refunds-k5j6m5qx","action":"create_refund","title":"Refund a payment","entity_id":"tc-bc422e3c",
          "status":"held","breaches":[{"outcome":"per_action_exceeded","reason":"150.00 EUR is above the 100.00 EUR limit for one call","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2}],
          "parameters":{"amount":15000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},
          "arguments":{"payment_intent":"pi_3USLXh","amount":15000,"kiff_operation_id":"op_1"},
          "created_at":"2026-10-19T19:00:00.000Z","expires_at":"2026-10-19T19:10:00Z"}]}
        """#
        struct List: Decodable { let exceptions: [KIFFClient.CardException] }
        let e = try decoder.decode(List.self, from: Data(json.utf8)).exceptions[0]
        let held = KIFFMapping.held(e, tafID: UUID())
        XCTAssertEqual(held.proposed.summary, "Refund a payment", "no tool-call id, and no tool name")
        XCTAssertEqual(held.details, ["payment_intent: pi_3USLXh"], "the amount shows above it, and KIFF's operation id isn't the owner's")
        // Without KIFF's `reason_text`, the breach's outcome in the shared words: never KIFF's machine reason, never one the
        // app words from its figures.
        XCTAssertEqual(held.reason, Words.Card.Outcome.overOneAction)
    }

    // A call over both its limit for one call and a day's total gives one reason: the total,
    // which is what blocks it and what the card explains (kiff/tafs#236, item 33).
    func testAHeldCallOverBothLimitsGivesOneReason() throws {
        let json = #"""
        {"exceptions":[{"id":"ce_2","subject":"refunds-k5j6m5qx","action":"create_refund","title":"Refund a payment","entity_id":"tc-1",
          "status":"held","can_approve_once":false,
          "breaches":[{"outcome":"per_action_exceeded","reason":"300.00 EUR is above the 100.00 EUR limit for one call","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2},
                      {"outcome":"limit_reached","reason":"300.00 EUR would go over the 250.00 EUR total","quantity":"sum(amount)","limit":25000,"unit":"EUR","scale":2}],
          "parameters":{"amount":30000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},
          "created_at":"2026-10-24T19:00:00.000Z","expires_at":"2026-10-24T19:10:00Z"}]}
        """#
        struct List: Decodable { let exceptions: [KIFFClient.CardException] }
        let e = try decoder.decode(List.self, from: Data(json.utf8)).exceptions[0]
        let held = KIFFMapping.held(e, tafID: UUID())
        XCTAssertFalse(held.approvableOnce)
        XCTAssertEqual(held.reason, Words.Card.Outcome.overTotal, "the total's outcome, in the shared words")
    }

    func testTheCardSaysWhatsLeft() {
        var rule = CardRule(action: "create_refund", label: "Refund a payment")
        rule.perWindow = Money(minor: 100000, currency: "EUR", scale: 2)
        let left = rule.left(used: Money(minor: 20000, currency: "EUR", scale: 2))
        XCTAssertEqual(left, "\(Money(minor: 80000, currency: "EUR", scale: 2).formatted) left today")
        XCTAssertNil(rule.left(used: .bare(5)), "a use in another unit says nothing")
        XCTAssertNil(rule.left(used: nil))
    }

    func testTheRecordIsWhatKIFFRecorded() throws {
        let json = #"""
        {"calls":[
          {"proposal_id":"p3","action_name":"create_refund","title":"Refund a payment","actor_id":"refunds-k5j6m5qx","outcome":"allowed","held":true,"created_at":"2026-10-19T19:02:09Z","tool_outcome":{"status":"done"},"answer":{"decision":"approved_once","you":true}},
          {"proposal_id":"p2","action_name":"create_refund","actor_id":"refunds-k5j6m5qx","outcome":"allowed","held":false,"created_at":"2026-10-19T19:02:08Z","tool_outcome":{"status":"done"}},
          {"proposal_id":"p1","action_name":"create_refund","actor_id":"someone-else","outcome":"allowed","held":false,"created_at":"2026-10-19T18:57:48Z"}]}
        """#
        struct List: Decodable { let calls: [KIFFClient.ActivityCall] }
        let calls = try decoder.decode(List.self, from: Data(json.utf8)).calls
        let taf = UUID()
        let record = KIFFMapping.record(calls, ids: ["refunds-k5j6m5qx": taf])
        XCTAssertEqual(record.map(\.kind), [.approved, .done], "a call of an agent the app doesn't show is left out")
        XCTAssertEqual(record.map(\.title), ["Refund a payment", "create refund"], "no title: the action in words (kiff/tafs#138, item 52)")
        XCTAssertEqual(record.first?.tafID, taf)
        XCTAssertEqual(KIFFMapping.record(calls, ids: ["refunds-k5j6m5qx": taf]).map(\.id), record.map(\.id), "the same ids on every refresh")
    }

    /// kiff/tafs#2225: a held call is approved once only when KIFF carries the owner's approval as its
    /// answer. One that went through because its Card changed is the Card's, never "approving once";
    /// a refusal is never an approval.
    func testAHeldCallIsApprovedOnlyWhenTheOwnerAnsweredIt() throws {
        func entry(_ answer: String) throws -> RecordEntry {
            let json = #"{"proposal_id":"p1","action_name":"create_refund","actor_id":"rae","outcome":"allowed","held":true,"created_at":"2026-11-27T09:00:00Z","tool_outcome":{"status":"done"}\#(answer)}"#
            let call = try decoder.decode(KIFFClient.ActivityCall.self, from: Data(json.utf8))
            return try XCTUnwrap(KIFFMapping.record([call], ids: ["rae": UUID()]).first)
        }
        let approved = try entry(#","answer":{"decision":"approved_once","you":true}"#)
        XCTAssertEqual(approved.kind, .approved)
        XCTAssertEqual(approved.ownerApproved, true)
        let cardChanged = try entry("")
        XCTAssertEqual(cardChanged.kind, .done, "no answer: the Card's")
        XCTAssertNil(cardChanged.ownerApproved)
        XCTAssertEqual(cardChanged.detail, Words.Record.doneWithinCard)
        let refused = try entry(#","answer":{"decision":"refused","you":true}"#)
        XCTAssertNil(refused.ownerApproved, "a refusal is never an approval")
    }

    /// kiff/tafs#115: KIFF's decision isn't what the tool did. Only the tool's own "done" is
    /// done; a refusal, a call never sent, one still sending, and no outcome at all are not,
    /// for an ordinary call and one the owner approved alike.
    func testTheRecordShowsWhatTheToolDidNotJustWhatKIFFAllowed() throws {
        let statuses: [String?] = ["done", "refused_by_tool", "not_sent", "sending", "unknown", "not_recorded", nil]
        let want: [String?: RecordEntry.Kind] = ["done": .done, "refused_by_tool": .notDone, "not_sent": .notDone,
                                                "sending": .sending, "unknown": .unknown, "not_recorded": .unknown]
        let taf = UUID()
        for held in [false, true] {
            for (i, status) in statuses.enumerated() {
                let outcome = status.map { #","tool_outcome":{"status":"\#($0)","message":"card_declined"}"# } ?? ""
                let answer = held ? #","answer":{"decision":"approved_once","you":true}"# : ""
                let json = #"{"proposal_id":"p\#(i)","action_name":"create_refund","actor_id":"rae","outcome":"allowed","held":\#(held),"created_at":"2026-10-20T09:00:00Z"\#(outcome)\#(answer)}"#
                let call = try decoder.decode(KIFFClient.ActivityCall.self, from: Data(json.utf8))
                let entry = try XCTUnwrap(KIFFMapping.record([call], ids: ["rae": taf]).first)
                var kind = want[status] ?? .unknown
                if kind == .done, held { kind = .approved }
                XCTAssertEqual(entry.kind, kind, "status \(status ?? "none"), held \(held)")
                if status != "done" {
                    XCTAssertFalse([.done, .approved].contains(entry.kind), "\(status ?? "none") read as done")
                    XCTAssertFalse(entry.detail.lowercased().contains("done"), entry.detail)
                }
                XCTAssertEqual(entry.ownerApproved, held ? true : nil, "the owner's approval is kept whatever the tool did")
                if status == "refused_by_tool" {
                    XCTAssertTrue(entry.detail.hasSuffix(": card_declined"), "the tool's own words: \(entry.detail)")
                }
            }
        }
    }

}

/// What the owner's retest of build 473 found in the words (kiff/tafs#138, items 54 and 55).
@MainActor
final class RetestWordsTests: XCTestCase {
    func testANameEndingInSHasItsOwnPossessive() throws {
        let d = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(#"""
        {"id":"drf_2","agent_id":"refunds-bxkwf7vi","label":"Stripe refunds","status":"draft","version":"v1","cards":[]}
        """#.utf8))
        XCTAssertEqual(d.cardTitle, "Stripe refunds' Card")
    }

    /// A taf with no schedule isn't running: it works from its chat, and reads as ready.
    func testATafWithNoScheduleReadsAsWorkingFromItsChat() throws {
        let home = try KIFFClient.decoder.decode(TafsCloud.HomeTaf.self, from: Data(#"""
        {"id":"taf-1","name":"Stripe refunds","job":"refunds","kiff_agent":"refunds-bxkwf7vi","status":"active","unscheduled":true,
         "next_run":null,"last_run":null,"color":1,"state":"working","waiting":0,
         "card":{"ids":["c1"],"active":true,"expires":null,"tools":[],"rules":[],"used":{},"usage_unknown":[]}}
        """#.utf8))
        let taf = KIFFMapping.taf(home, id: UUID(), owner: "You")
        XCTAssertEqual(taf.now, "Works from its chat")
        XCTAssertEqual(taf.state, .idle)
        XCTAssertEqual(taf.state.label, "Ready")
    }
}

/// "Approve once" is offered only where KIFF can pass the call (kiff/tafs#138, item 49): the
/// owner tapped it on €300 over a 250 € a day Card and got KIFF's raw refusal.
@MainActor
final class ApproveOnceTests: XCTestCase {
    /// The answer is KIFF's own `can_approve_once`, never a copy of its rule.
    private func held(_ extra: String) throws -> HeldCall {
        let json = """
        {"id":"exc-1","proposal_id":"tc-1","subject":"claude","action":"refund","entity_id":"ord_1","status":"held","reason_text":"Over the Card's limit for one call",
         "breaches":[{"mandate_id":"mdt-any","outcome":"aggregate_exceeded","limit":25000}],\(extra)
         "created_at":"2026-10-09T08:00:00Z"}
        """
        let e = try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: Data(json.utf8))
        return KIFFMapping.held(e, tafID: UUID())
    }

    func testKIFFSaysWhetherApprovingOnceCanPass() throws {
        XCTAssertFalse(try held(#""can_approve_once":false,"#).approvableOnce, "over the day's total")
        XCTAssertTrue(try held(#""can_approve_once":true,"#).approvableOnce, "KIFF's word, whatever the breach")
    }

    func testAnOlderResponseStillOffersIt() throws {
        XCTAssertTrue(try held("").approvableOnce)
    }
}

/// Tool and vendor names in words, not ids (kiff/tafs#138, item 52).
@MainActor
final class ToolWordsTests: XCTestCase {
    func testAToolsNameReadsInWords() {
        XCTAssertEqual(KIFFMapping.toolWords("bxkwf7vi_list_accounts"), "list accounts", "past the grant's prefix")
        XCTAssertEqual(KIFFMapping.toolWords("bxkwf7vi_refund_payment"), "refund payment")
        XCTAssertEqual(KIFFMapping.toolWords("create_refund"), "create refund", "a word is not a prefix")
        XCTAssertEqual(KIFFMapping.toolWords("stripe.create_refund"), "create refund")
        XCTAssertEqual(KIFFMapping.toolWords("kiff__issue-credit"), "issue credit")
        XCTAssertEqual(AppModel.tafActivityWords("bxkwf7vi_list_accounts"), "Asking KIFF to run list accounts…")
        XCTAssertEqual(KIFFMapping.name("bxkwf7vi_get_charge", title: nil), "get charge")
        XCTAssertEqual(KIFFMapping.name("bxkwf7vi_get_charge", title: "Read Stripe API data"), "Read Stripe API data")
        // planque's browser tools with their grant's mark: the mark is an id, never shown (the owner's review: "browse open
        // wyyq"); bare, or any other tool's last word of four, stays.
        XCTAssertEqual(KIFFMapping.toolWords("browse_open_wyyq"), "browse open")
        XCTAssertEqual(KIFFMapping.toolWords("browse_hand_result_k3f9"), "browse hand result")
        XCTAssertEqual(KIFFMapping.toolWords("browse_read"), "browse read")
        XCTAssertEqual(KIFFMapping.toolWords("list_user_data"), "list user data", "a real last word stays")
        XCTAssertEqual(KIFFMapping.name("browse_checkout_kpzl", title: nil), "browse checkout")
        XCTAssertEqual(KIFFMapping.says("browse_open_wyyq", title: "Open a page on your sites"), "Open a page on your sites")
    }

    func testAVendorReadsAsPeopleSayIt() {
        XCTAssertEqual(KIFFMapping.vendorWords("stripe-mcp"), "Stripe")
        XCTAssertEqual(KIFFMapping.vendorWords("mcp.stripe.com"), "Stripe")
        XCTAssertEqual(KIFFMapping.vendorWords("Stripe"), "Stripe")
        XCTAssertEqual(KIFFMapping.vendorWords("access.stripe.com"), "Access")
    }

    /// KIFF's own lines are shown as they come, on each side of a revision; without them, neither side has a line: the
    /// app words no Card, whatever its policy past its limits.
    func testKIFFsOwnLinesAreTheOnlyLinesOnEachSideOfARevision() throws {
        let sent = try JSONDecoder().decode(KIFFClient.DraftCard.self, from: Data(#"""
        {"on_exceed":"owner","aggregates":[{"quantity":"count","limit":0,"window":"calendar_day"}],"lines":["In KIFF's words"],
         "current":{"aggregates":[{"quantity":"count","limit":20,"window":"calendar_day"}],"lines":["Now, in KIFF's words"]}}
        """#.utf8))
        XCTAssertEqual(sent.lines, ["In KIFF's words"])
        XCTAssertEqual(sent.current?.lines, ["Now, in KIFF's words"])

        let own = try JSONDecoder().decode(KIFFClient.DraftCard.self, from: Data(#"""
        {"revises":"c1","on_exceed":"owner","grants":[{"action":"create_refund","title":"Refund a payment","per_action_max":[{"quantity":"sum(amount)","max":4000,"unit":"USD","scale":2}]}],
         "aggregates":[{"quantity":"count","limit":0,"window":"calendar_day"}],
         "current":{"on_exceed":"refuse","aggregates":[{"quantity":"count","limit":20,"window":"calendar_day"}]}}
        """#.utf8))
        XCTAssertEqual(own.lines, [])
        XCTAssertEqual(own.current?.lines, [])
    }

    /// A taf's Card reads a rule held past its limits in the same words (its `outside`).
    func testARuleThatAsksPastItsLimitsSaysSo() {
        let usd = { (minor: Int64) in Money(minor: minor, currency: "USD", scale: 2) }
        var rule = CardRule(action: "refund", label: "Refunds", perAction: usd(4000), perWindow: usd(30000), countPerWindow: 20)
        XCTAssertEqual(rule.summary, "up to \(usd(4000).formatted) each; more asks you first · \(usd(30000).formatted) in total a day, then it asks you · 20 calls a day, then it asks you")
        XCTAssertEqual(CardRule(action: "list", label: "Lists", countPerWindow: 0).summary, "Each call asks you first")
        XCTAssertEqual(CardRule(action: "list", label: "Lists", countPerWindow: 1).summary, "1 call a day, then it asks you")
        rule.outside = .refuse
        XCTAssertEqual(rule.summary, "≤ \(usd(4000).formatted) each · \(usd(30000).formatted) a day · 20 calls a day")
        let card = TafCard(id: "c", title: "Refunds", rules: [rule], total: CardTotal(limit: usd(30000), used: usd(0), window: .day))
        XCTAssertEqual(card.facts, ["≤ \(usd(4000).formatted) each · refused above"])
    }
}

/// Why a call is held, as the owner reads it: KIFF's own `reason_text`, in the reader's language, when it sends one;
/// without it, the breach's reason as KIFF sent it. The app never words a breach itself.
@MainActor
final class HeldReasonWordsTests: XCTestCase {
    private func held(breach: String, extra: String = "") throws -> HeldCall {
        let json = """
        {"id":"exc-1","proposal_id":"tc-1","subject":"setup","action":"taf_results","entity_id":"x","status":"held",
         "breaches":[\(breach)],\(extra)
         "created_at":"2026-10-30T22:00:00Z"}
        """
        return KIFFMapping.held(try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: Data(json.utf8)), tafID: UUID())
    }

    private func count(_ limit: Int, used: Int, window: String? = "calendar_day", per: String = "") -> String {
        #"{"mandate_id":"m","outcome":"limit_reached","quantity":"count","limit":\#(limit),"used":\#(used),"draw":1,"# +
            (window.map { #""window":"\#($0)","# } ?? "") + per +
            #""reason":"count limit \#(limit) per calendar_day reached: \#(used) used, this action draws 1"}"#
    }

    func testKIFFsOwnWordsComeFirst() throws {
        XCTAssertEqual(try held(breach: count(0, used: 0), extra: #""reason_text":"Each call asks you first, in KIFF's words","#).reason,
                       "Each call asks you first, in KIFF's words")
    }

    /// Every breach is drawn in KIFF's words: its `reason_text` when sent, for a count, a count of 0, a total for each item
    /// and an amount alike; without it, the breach's outcome in the shared words, never KIFF's machine `reason`. None of the
    /// app's own breach words is ever drawn.
    func testABreachIsDrawnOnlyInKIFFsWords() throws {
        let money = #"{"outcome":"per_action_exceeded","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2,"reason":"KIFF: over one call"}"#
        let breaches = [count(0, used: 0), count(20, used: 20), count(5, used: 5, window: nil),
                        count(1, used: 1, window: "rolling_7d", per: #""per":"invoice_id","value":"in_42","#), money]
        let amount = #""parameters":{"amount":15000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},"#
        for breach in breaches {
            XCTAssertEqual(try held(breach: breach, extra: amount + #""reason_text":"Served words","#).reason, "Served words", breach)
            let without = try held(breach: breach, extra: amount).reason
            let outcome = breach == money ? Words.Card.Outcome.overOneAction : Words.Card.Outcome.overTotal
            XCTAssertEqual(without, outcome, "the outcome's shared words, never KIFF's machine reason")
            for own in [Words.Card.Held.eachCallAsks, "this would be the", "is over the", "would go over the", "for each invoice id"] {
                XCTAssertFalse(without.contains(own), "no app-made breach words: \(without)")
            }
        }
        // The source words no breach: none of its own breach lines is left in the held call's mapping.
        let mapping = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/KIFF/KIFFMapping.swift"), encoding: .utf8)
        for gone in ["Words.Card.Held.", "func countReason", "func moneyReason", "Words.Card.overLimitCallsWould"] {
            XCTAssertFalse(mapping.contains(gone), gone)
        }
    }

    /// With no `reason_text` (or a blank one), the call is never approved: it's read only in part, Refuse only, and nothing
    /// is worded from its figures. KIFF's machine `reason` on the breach doesn't count. With `reason_text`, it's answered as
    /// before.
    func testAHoldWithNoneOfKIFFsWordsIsRefuseOnly() throws {
        let money = #"{"outcome":"per_action_exceeded","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2}"#
        let amount = #""parameters":{"amount":15000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},"#
        let machine = #"{"outcome":"per_action_exceeded","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2,"reason":"KIFF: over one call"}"#
        // Only invisible characters (a direction mark, an isolate pair, a control character) are no reason either: the why
        // would be drawn empty, so it's decided on the text as drawn.
        for (breach, extra) in [(money, amount), (money, amount + #""reason_text":"  ","#), (money, amount + #""reason_text":"\u200e","#), (money, amount + #""reason_text":"\u2066\u2069","#), (money, amount + #""reason_text":"\u0007","#), (machine, amount)] {
            let call = try held(breach: breach, extra: extra)
            XCTAssertEqual(call.partlyRead, true, extra)
            XCTAssertFalse(call.approvableOnce, extra)
            XCTAssertFalse(call.offersNextSteps, extra)
            XCTAssertFalse(call.reason.contains("150"), call.reason)
            XCTAssertFalse(call.reason.contains("100"), call.reason)
        }
        let worded = try held(breach: money, extra: amount + #""reason_text":"Over the limit, in KIFF's words","#)
        XCTAssertNil(worded.partlyRead)
        XCTAssertTrue(worded.approvableOnce)
        XCTAssertEqual(worded.reason, "Over the limit, in KIFF's words")
    }

    func testOrdinals() {
        let got = [1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map { Words.ordinal($0) }
        XCTAssertEqual(got, ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"])
    }

    /// The languages the system's ICU writes no ordinal for a call in (English "6th" instead, or Hindi's masculine) are written
    /// from CLDR's ordinal classes, with the language's own digits; every other language stays the system's.
    func testOrdinalsInTheLanguagesTheSystemDoesntWriteForACall() {
        let ns = [1, 2, 3, 4, 6, 9, 10, 21]
        func ordinals(_ code: String) -> [String] { ns.map { Words.ordinal($0, locale: Words.locale(for: code)) } }
        func digits(_ code: String) -> [String] {
            let f = NumberFormatter()
            f.numberStyle = .none
            f.locale = Words.locale(for: code)
            return ns.map { f.string(from: NSNumber(value: $0)) ?? String($0) }
        }
        func with(_ code: String, _ suffixes: [String]) -> [String] { zip(digits(code), suffixes).map { $0 + $1 } }
        XCTAssertEqual(ordinals("tk"), with("tk", ["-nji", "-nji", "-nji", "-nji", "-njy", "-njy", "-njy", "-nji"]))
        XCTAssertEqual(ordinals("ur"), with("ur", Array(repeating: "ویں", count: ns.count)))
        XCTAssertEqual(ordinals("hi"), with("hi", ["ली", "री", "री", "थी", "ठी", "वीं", "वीं", "वीं"]))
        XCTAssertEqual(ordinals("bn"), with("bn", ["ম", "য়", "য়", "র্থ", "ষ্ঠ", "ম", "ম", "তম"]))
        XCTAssertEqual(ordinals("mn"), with("mn", Array(repeating: "-р", count: ns.count)))
        // Hindi's 0 stays bare.
        let zero = NumberFormatter()
        zero.numberStyle = .none
        zero.locale = Words.locale(for: "hi")
        XCTAssertEqual(Words.ordinal(0, locale: Words.locale(for: "hi")), zero.string(from: NSNumber(value: 0)) ?? "0")
        // Every other language is the system's, as before.
        XCTAssertEqual(Words.ordinal(21, locale: Locale(identifier: "en")), "21st")
    }

    func testACoachHoldIsNamedCoachInItsAlert() throws {
        let e = try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: Data("""
        {"id":"exc-1","subject":"setup","action":"taf_results","entity_id":"x","status":"held","breaches":[],
         "created_at":"2026-10-30T22:00:00Z","expires_at":"2026-10-30T22:10:00Z"}
        """.utf8))
        // The extension names it from tafs cloud's list, where Coach isn't: "setup" is Coach.
        XCTAssertEqual(HoldNotification.words(e, taf: "Coach", zone: TimeZone(identifier: "UTC")!).title, "Coach needs you")
    }
}
