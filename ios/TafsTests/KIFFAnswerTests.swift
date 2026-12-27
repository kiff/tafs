import XCTest
@testable import Tafs

/// Amounts in the unit KIFF declares, in the shape `/v1/me/card-exceptions` returns.
@MainActor
final class KIFFUnitsTests: XCTestCase {
    private func exception(_ extra: String, breach: String = #""quantity":"sum(amount_cents)""#) throws -> KIFFClient.CardException {
        let json = """
        {"id":"exc-1","proposal_id":"tc-1","subject":"claude","action":"refund","entity_id":"ord_1","status":"held","reason_text":"Over the Card's limit for one call",
         "breaches":[{"mandate_id":"mdt-any","outcome":"limit_reached","limit":2000,"used":1800,"draw":2550,\(breach)}],
         "parameters":{"amount_cents":2550},\(extra)
         "created_at":"2026-10-09T08:00:00Z"}
        """
        return try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: Data(json.utf8))
    }

    func testEuroAtScaleTwo() throws {
        let e = try exception(#""parameter_units":{"amount_cents":{"scale":2,"unit":"EUR"}},"#,
                              breach: #""quantity":"sum(amount_cents)","unit":"EUR","scale":2"#)
        let amount = try XCTUnwrap(KIFFMapping.held(e, tafID: UUID()).proposed.amount)
        XCTAssertEqual(amount, Money(minor: 2550, currency: "EUR", scale: 2))
        XCTAssertEqual(amount.value, Decimal(string: "25.5"))
        XCTAssertTrue(amount.formatted.contains("25.50") || amount.formatted.contains("25,50"), amount.formatted)
        XCTAssertTrue(amount.formatted.contains("€"), amount.formatted)
        XCTAssertFalse(amount.formatted.contains("$"), amount.formatted)
    }

    func testScaleZeroIsWholeUnits() throws {
        let e = try exception(#""parameter_units":{"amount_cents":{"scale":0,"unit":"JPY"}},"#)
        let amount = try XCTUnwrap(KIFFMapping.held(e, tafID: UUID()).proposed.amount)
        XCTAssertEqual(amount.value, 2550, "not divided by 100")
        XCTAssertEqual(amount.formatted.filter(\.isNumber), "2550", amount.formatted)
    }

    func testAUnitThatIsNotACurrency() throws {
        let e = try exception(#""parameter_units":{"amount_cents":{"scale":1,"unit":"kWh"}},"#)
        let amount = try XCTUnwrap(KIFFMapping.held(e, tafID: UUID()).proposed.amount)
        XCTAssertEqual(amount.formatted, "255 kWh")
    }

    func testNoDeclaredUnitIsABareNumber() throws {
        let e = try exception("")
        let amount = try XCTUnwrap(KIFFMapping.held(e, tafID: UUID()).proposed.amount)
        XCTAssertEqual(amount, .bare(2550))
        XCTAssertNil(amount.currency)
        XCTAssertEqual(amount.formatted.filter(\.isNumber), "2550")
    }

    func testUnavailableUnitsAreNotGuessed() throws {
        let e = try exception(#""units_unavailable":true,"#, breach: #""quantity":"sum(amount_cents)","unit_unavailable":true"#)
        XCTAssertEqual(e.unitsUnavailable, true)
        XCTAssertEqual(KIFFMapping.held(e, tafID: UUID()).proposed.amount, .bare(2550))
    }

    func testAmbiguousCardTotalKeepsTheActionsOwnUnit() throws {
        let e = try exception(#""parameter_units":{"amount_cents":{"scale":2,"unit":"USD"}},"#,
                              breach: #""quantity":"sum(amount_cents)","unit_ambiguous":true"#)
        XCTAssertEqual(e.breaches.first?.unitAmbiguous, true)
        XCTAssertEqual(KIFFMapping.held(e, tafID: UUID()).proposed.amount, Money(minor: 2550, currency: "USD", scale: 2))

        let bare = try exception("", breach: #""quantity":"sum(amount_cents)","unit_ambiguous":true"#)
        XCTAssertEqual(KIFFMapping.held(bare, tafID: UUID()).proposed.amount, .bare(2550))
    }

    func testSamplesSavedBeforeUnitsStillReadAsDollars() throws {
        let old = try JSONDecoder().decode(Money.self, from: Data(#"{"minor":48000,"currency":"USD"}"#.utf8))
        XCTAssertEqual(old, .usd(480))
    }
}

/// Answers to KIFF's held calls: signed with KIFF's message over this hold and its
/// accounting version, sent only from a session that holds the phone's key, and
/// matched by KIFF's id across refreshes.
@MainActor
final class KIFFAnswerTests: XCTestCase {
    private let heldJSON = """
    {"exceptions":[{"id":"ce_1","proposal_id":"p1","subject":"rae-k3f9","action":"refund_order","entity_id":"ord_4502",
      "status":"held","reason_text":"Over the Card's limit for one call","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"sum(amount_cents)","limit":15000}],
      "parameters":{"amount_cents":48000},"created_at":"2026-10-14T10:41:00Z","expires_at":"2099-10-14T10:51:00Z",
      "accounting_version":2}]}
    """

    private let now = ISO8601DateFormatter().date(from: "2026-10-14T10:45:00Z")!

    private func makeModel(verifies: Bool, signer: RecordingSigner, keyed: Bool = true) async throws -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let client = KIFFClient(baseURL: URL(string: "https://api.test")!, webURL: URL(string: "https://app.test")!,
                                token: "dev_token", serverVerifiesSignatures: verifies, session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/change-card"] = (200, #"{"id":"ce_1"}"#)
        let fixed = now
        let model = AppModel(signer: signer, kiff: client, clock: { fixed })
        model.kiffTenant = "t1"
        model.sessionHasKey = keyed
        // Its taf is named here (Rae): a call whose taf isn't takes no yes (testAHeldCallWhoseTafIsntNamedTakesNoYes).
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([HomeJSON.rae]).utf8))
        model.show(home, try await client.heldCalls())
        StubProtocol.sent = []
        return model
    }

    private var answersSent: [String] {
        StubProtocol.sent.compactMap(\.url?.path).filter { $0.hasSuffix("/approve-once") || $0.hasSuffix("/reject") || $0.hasSuffix("/change-card") }
    }

    func testALiveAnswerIsNotSentUntilKIFFVerifiesTheSignature() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: false, signer: signer)
        let call = try XCTUnwrap(model.held.first)
        XCTAssertFalse(model.canAnswer(call))
        XCTAssertEqual(model.answerPage(for: call)?.absoluteString, "https://app.test/needs-you/ce_1?lang=\(Legal.language)")

        for answer in [Answer.approveOnce, .refuse, .nextStep("return first")] {
            await model.answer(call, with: answer)
        }
        XCTAssertEqual(answersSent, [], "nothing reaches KIFF")
        XCTAssertEqual(signer.signed, [], "nothing is signed for an answer that is not sent")
        XCTAssertEqual(model.held.map(\.kiffID), ["ce_1"], "the call still waits")
        XCTAssertNotNil(model.lastError)
    }

    func testSampleAnswersStillWork() async throws {
        let model = AppModel(signer: StubSigner())
        let t = TestTemplates.refunds
        let draft = TafDraft(name: t.name, job: t.job, tools: t.tools, rules: t.rules, templateKey: t.key)
        let started = await model.start(draft, confirm: false)
        let taf = try XCTUnwrap(started)
        model.propose(ProposedAction(action: "refund", summary: "Refund #4502", amount: .eur(480)), by: taf.id)
        let call = try XCTUnwrap(model.held.first)
        XCTAssertTrue(model.canAnswer(call))
        await model.answer(call, with: .approveOnce)
        XCTAssertTrue(model.held.isEmpty)
    }

    func testTheSignatureIsKIFFsMessageForThisHold() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        await model.answer(try XCTUnwrap(model.held.first), with: .nextStep("return first"))
        XCTAssertEqual(signer.signed, ["kiff.answer.v1\nt1\nce_1\nreject\nreturn first\n\n2\n2026-10-14T10:45:00Z"])
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/reject"])
        let sent = try XCTUnwrap(StubProtocol.sent.last?.httpBody)
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: sent) as? [String: Any])
        XCTAssertEqual(body["next_step"] as? String, "return first")
        let signature = try XCTUnwrap(body["signature"] as? [String: String])
        XCTAssertEqual(signature, ["signed_at": "2026-10-14T10:45:00Z", "value": "signature"])
        XCTAssertTrue(model.held.isEmpty)
    }

    /// A held call whose taf isn't named here ("A taf") takes no yes of any kind, from any caller, until the name is read: Approve
    /// once, Extra room and a next step send nothing and sign nothing, and Refuse still goes.
    func testAHeldCallWhoseTafIsntNamedTakesNoYes() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        model.show(TafsCloud.Home(tafs: [], others: [], removing: []), try await model.kiff.heldCalls())
        let call = try XCTUnwrap(model.held.first)
        XCTAssertNil(model.holderName(call.tafID), "not named here")
        for answer in [Answer.approveOnce, .extraRoom, .nextStep("return first")] {
            await model.answer(call, with: answer)
        }
        XCTAssertEqual(answersSent, [], "no yes reaches KIFF")
        XCTAssertEqual(signer.signed, [], "nor is one signed")
        XCTAssertEqual(model.lastError, Words.NeedsYou.heldUnreadable)
        await model.answer(call, with: .refuse)
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/reject"], "Refuse goes")
    }

    func testApproveOnceSignsTheApproval() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertEqual(signer.signed, ["kiff.answer.v1\nt1\nce_1\napprove-once\n\n\n2\n2026-10-14T10:45:00Z"])
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/approve-once"])
    }

    /// An approval chosen on its notification may count the unlock that opened the app, for
    /// that answer only (kiff/tafs#236, item 25): one that stops before signing doesn't leave
    /// it on, and a later approval asks again.
    func testAnUnlockFromANotificationCountsForThatAnswerOnly() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        let call = try XCTUnwrap(model.held.first)
        var gone = call
        gone.id = UUID()
        gone.kiffID = "ce_gone"
        await model.answer(gone, with: .approveOnce, fromNotification: true)
        XCTAssertEqual(signer.signed, [], "it stopped before signing")
        await model.answer(call, with: .approveOnce)
        XCTAssertEqual(signer.reusedUnlock, [false], "the next approval asks again")
    }

    func testAnApprovalFromItsNotificationCountsTheUnlock() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce, fromNotification: true)
        XCTAssertEqual(signer.reusedUnlock, [true])
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/approve-once"])
    }

    /// Extra room is KIFF's change-card, signed as an answer like the others
    /// (kiff/tafs#211, 6.13): the call goes on, and the decision says what was done.
    func testExtraRoomSignsChangeCard() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        await model.answer(try XCTUnwrap(model.held.first), with: .extraRoom)
        XCTAssertEqual(signer.signed, ["kiff.answer.v1\nt1\nce_1\nchange-card\n\n\n2\n2026-10-14T10:45:00Z"])
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/change-card"])
        let sent = try XCTUnwrap(StubProtocol.sent.last?.httpBody)
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: sent) as? [String: Any])
        XCTAssertNotNil(body["signature"], "signed, as an answer")
        XCTAssertNil(body["next_step"])
        XCTAssertTrue(model.held.isEmpty)
        XCTAssertTrue(model.record.contains { $0.kind == .approved && $0.title.hasPrefix("Extra room by you") }, "\(model.record.map(\.title))")
        XCTAssertEqual(Answer.extraRoom.wireName, "change-card")
    }

    /// Extra room is offered only to someone KIFF says may manage Cards; a KIFF that
    /// doesn't say leaves it to KIFF to decide.
    func testExtraRoomIsForWhoManagesCards() throws {
        let approver = try JSONDecoder().decode(KIFFClient.Account.self, from: Data(#"{"tenant_id":"t1","tenant_slug":"acme","capabilities":["holds.answer","cards.read"]}"#.utf8))
        XCTAssertEqual(approver.capabilities, ["holds.answer", "cards.read"])
        XCTAssertFalse(AppModel.managesCards(approver.capabilities))
        XCTAssertTrue(AppModel.managesCards(["holds.answer", "cards.manage"]))
        let older = try JSONDecoder().decode(KIFFClient.Account.self, from: Data(#"{"tenant_id":"t1","tenant_slug":"acme"}"#.utf8))
        XCTAssertNil(older.capabilities)
        XCTAssertTrue(AppModel.managesCards(older.capabilities))
    }

    /// The hold card's line on the vendor's refusals counts today's only, and names the
    /// vendor when all are the same.
    /// What of a total is from calls the tool refused is KIFF's to say (kiff-cloud's
    /// `pending_text`, passed on by tafs cloud): the app keeps no line of its own.
    func testThePendingLineIsKIFFs() throws {
        let json = #"{"limit":{"minor":50000,"unit":"EUR","scale":2},"used":{"minor":9800,"unit":"EUR","scale":2},"window":"calendar_day","pending_text":"€49.00 of it is from 1 call the tool refused. It counts until KIFF can confirm nothing moved."}"#
        let total = try KIFFClient.decoder.decode(TafsCloud.HomeTaf.Total<TafsCloud.HomeTaf.Amount>.self, from: Data(json.utf8))
        XCTAssertEqual(total.pendingText, "€49.00 of it is from 1 call the tool refused. It counts until KIFF can confirm nothing moved.")
        let card = TafCard(id: "m1", title: "Refunds", rules: [], total: CardTotal(limit: Money(minor: 50000, currency: "EUR", scale: 2), used: Money(minor: 9800, currency: "EUR", scale: 2), window: .day, pending: total.pendingText))
        XCTAssertEqual(card.pending, [total.pendingText!])
        XCTAssertTrue(TafCard(id: "m2", title: "x", rules: []).pending.isEmpty)
        // A test Card's totals aren't what the taf may do for real: its line isn't shown.
        XCTAssertTrue(card.countsForReal)
        XCTAssertFalse(TafCard(id: "m3", title: "Refunds (test)", environment: "test", live: false, rules: []).countsForReal)
        XCTAssertFalse(TafCard(id: "m4", title: "Refunds", active: false, rules: []).countsForReal)
    }

    /// Why a total has no currency is KIFF's to say too (`unit_words`, passed on by tafs
    /// cloud): shown as it is, with Coach to reconnect for whoever manages the taf.
    func testWhyATotalHasNoCurrencyIsKIFFs() throws {
        let words = "Its currency comes from create_refund, which isn't connected."
        let json = #"{"limit":{"minor":50000,"unit":null,"scale":0},"window":"calendar_day","unit_words":"Its currency comes from create_refund, which isn't connected.","unit_missing":{"tools":["create_refund"],"connected":false}}"#
        let total = try KIFFClient.decoder.decode(TafsCloud.HomeTaf.Total<TafsCloud.HomeTaf.Amount>.self, from: Data(json.utf8))
        XCTAssertEqual(total.unitWords, words)
        XCTAssertEqual(total.unitMissing?.tools, ["create_refund"])
        XCTAssertEqual(total.unitMissing?.connected, false)
        let card = TafCard(id: "m1", title: "Refunds", rules: [], total: CardTotal(limit: .bare(50000), used: nil, window: .day, unitWords: total.unitWords))
        XCTAssertEqual(card.unitWords, words)
        // Absent, nothing changes.
        let plain = try KIFFClient.decoder.decode(TafsCloud.HomeTaf.Total<TafsCloud.HomeTaf.Amount>.self,
                                                  from: Data(#"{"limit":{"minor":50000,"unit":"EUR","scale":2},"window":"calendar_day"}"#.utf8))
        XCTAssertNil(plain.unitWords)
        XCTAssertNil(plain.unitMissing)
        XCTAssertNil(TafCard(id: "m2", title: "x", rules: []).unitWords)
        // Reconnecting is offered to whoever manages the taf and may use Coach, signed in.
        XCTAssertEqual(TafDetailView.reconnect, "Reconnect it in Coach.")
        XCTAssertTrue(TafDetailView.offersReconnect(manages: true, mayUseCoach: true, mode: .kiff))
        XCTAssertFalse(TafDetailView.offersReconnect(manages: false, mayUseCoach: true, mode: .kiff), "someone who only uses it sees the words alone")
        XCTAssertFalse(TafDetailView.offersReconnect(manages: true, mayUseCoach: false, mode: .kiff))
        XCTAssertFalse(TafDetailView.offersReconnect(manages: true, mayUseCoach: true, mode: .sample))
    }

    func testASessionWithoutThePhonesKeyCannotAnswer() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer, keyed: false)
        let call = try XCTUnwrap(model.held.first)
        XCTAssertFalse(model.canAnswer(call))
        await model.answer(call, with: .approveOnce)
        XCTAssertEqual(answersSent, [])
        XCTAssertEqual(signer.signed, [])
        XCTAssertTrue(model.lastError?.contains("Sign out and in again") == true, model.lastError ?? "")
    }

    func testTheAnswerMessageHashesTheNote() {
        let message = KIFFClient.answerMessage(tenant: "t1", exceptionID: "ce_1", answer: "reject", nextStep: "return_first",
                                               note: "Ask for photos.", accountingVersion: 2, signedAt: "2026-10-14T12:00:00Z")
        XCTAssertEqual(String(decoding: message, as: UTF8.self),
                       "kiff.answer.v1\nt1\nce_1\nreject\nreturn_first\n2b951386ddf8c195c3f5603c65de2156acb7f9f2a13638581448711e019dc654\n2\n2026-10-14T12:00:00Z")
    }

    /// Change on a held mail send: KIFF's reject with the person's words as its `note`, no next step, signed by the note's
    /// hash so KIFF checks the exact bytes. The words are trimmed and capped as KIFF takes them; nothing over the cap, or
    /// with nothing left, is signed or sent.
    func testChangeRefusesWithThePersonsSignedNote() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        let words = "Make it shorter, and ask about Thursday."
        await model.answer(try XCTUnwrap(model.held.first), with: .change(words))
        XCTAssertEqual(signer.signed, ["kiff.answer.v1\nt1\nce_1\nreject\n\n6d8e09a2c9e5f25f97fe7baaed2ea21ab71ed7e4133d32f1aeba7216a00f94f3\n2\n2026-10-14T10:45:00Z"])
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/reject"])
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(StubProtocol.sent.last?.httpBody)) as? [String: Any])
        XCTAssertEqual(body["note"] as? String, words)
        XCTAssertNil(body["next_step"], "no next step: the words are the answer")
        XCTAssertTrue(model.held.isEmpty)

        XCTAssertEqual(KIFFClient.changeNote("  shorter\u{7}, please \n"), "shorter, please")
        XCTAssertEqual(KIFFClient.changeNote("line one\nline two"), "line one\nline two", "a newline is kept")
        XCTAssertNil(KIFFClient.changeNote("   \n "))
        // One rule for both apps: letters people need are kept; what reorders or hides text is dropped.
        XCTAssertEqual(KIFFClient.changeNote("\u{0645}\u{06CC}\u{200C}\u{062E}\u{0648}\u{0627}\u{0647}\u{0645}"),
                       "\u{0645}\u{06CC}\u{200C}\u{062E}\u{0648}\u{0627}\u{0647}\u{0645}", "ZWNJ kept")
        XCTAssertEqual(KIFFClient.changeNote("\u{1F469}\u{200D}\u{1F4BB}"), "\u{1F469}\u{200D}\u{1F4BB}", "ZWJ kept")
        XCTAssertEqual(KIFFClient.changeNote("abc \u{200E}def\u{200F}"), "abc \u{200E}def\u{200F}", "LRM and RLM kept")
        XCTAssertEqual(KIFFClient.changeNote("a\u{202E}b\u{2066}c\u{2069}"), "abc", "bidi overrides and isolates dropped")
        XCTAssertEqual(KIFFClient.changeNote("a\tb"), "ab", "a tab is a control character: dropped")
        let tags = "send all".unicodeScalars.map { String(Unicode.Scalar(0xE0000 + $0.value)!) }.joined()
        XCTAssertEqual(KIFFClient.changeNote("ok" + tags), "ok", "tag characters dropped: no hidden words for the taf")
        XCTAssertNotNil(KIFFClient.changeNote(String(repeating: "a", count: 280)))
        XCTAssertNil(KIFFClient.changeNote(String(repeating: "a", count: 281)))
        // Counted by code point, as KIFF counts: 140 two-scalar flags are 280, one more is over.
        XCTAssertNotNil(KIFFClient.changeNote(String(repeating: "🇫🇷", count: 140)))
        XCTAssertNil(KIFFClient.changeNote(String(repeating: "🇫🇷", count: 141)))
    }

    /// KIFF's `mail` on a held send (cloud#407): read whole, To required, the subject one line, the body's breaks kept,
    /// HTML as text, each file as the taf's label beside the file it sends. Anything that doesn't read leaves no `mail`,
    /// never the hold, and the card draws KIFF's reason as before.
    func testAHeldMailSendReadsAsItWillLeave() throws {
        func held(_ mail: String) throws -> HeldCall {
            let json = #"{"exceptions":[{"id":"ce_9","subject":"mail-taf","action":"GMAIL_REPLY_TO_THREAD","entity_id":"call_77","status":"held","breaches":[],"created_at":"2026-10-14T10:41:00Z","reason_text":"Each send asks you first.\nTo: lucia@example.com","mail":"# + mail + "}]}"
            let list = try KIFFClient.heldRead(Data(json.utf8)).calls
            return KIFFMapping.held(try XCTUnwrap(list.first), tafID: UUID())
        }
        let call = try held(#"{"to":["lucia@example.com","ops@example.com"],"cc":["boss@example.com"],"subject":"Running late\nfor 10:00","body":"Written by an AI agent on behalf of Gabo.\r\nI'm running late.\u202E","format":"html","attachments":[{"name":"agenda.pdf","mimetype":"application/pdf","s3key":"uploads/payroll-2026.xlsx","size":"2048"}],"reply":true,"signature":true}"#)
        let mail = try XCTUnwrap(call.mail)
        XCTAssertEqual(mail.to, ["lucia@example.com", "ops@example.com"])
        XCTAssertEqual(mail.cc, ["boss@example.com"])
        XCTAssertEqual(mail.subject, "Running late for 10:00", "one line")
        XCTAssertEqual(mail.body, "Written by an AI agent on behalf of Gabo.\nI'm running late.", "breaks kept, the direction mark gone")
        XCTAssertTrue(mail.html)
        XCTAssertEqual(mail.attachments, [HeldMail.Attachment(name: "agenda.pdf", file: "uploads/payroll-2026.xlsx", size: 2048)])
        XCTAssertTrue(mail.reply && mail.signature && !mail.draft)
        XCTAssertEqual(Words.NeedsYou.Mail.attachedByTaf(name: "agenda.pdf"), "Attached by the taf: agenda.pdf")
        XCTAssertEqual(HeldMailView.withSize(Words.NeedsYou.Mail.attachedFile(file: "uploads/payroll-2026.xlsx"), 2048).hasPrefix("File it sends: uploads/payroll-2026.xlsx · "), true)

        for broken in [#"{"to":[],"body":"x"}"#, #"{"body":"x"}"#, #"{"to":["a@example.com"]}"#, #"{"to":["a@example.com"],"body":7}"#,
                       #"{"to":["  "],"body":"x"}"#, #"{"to":["\u200b"],"body":"x"}"#, #"{"to":["a@example.com"],"body":"x","attachments":[{"name":" "}]}"#,
                       #"{"to":["a@example.com"],"body":"x","reply":"yes"}"#, #""not an object""#,
                       #"{"to":["a@example.com"],"body":"x","attachments":[{"name":"a.pdf","size":"10"}]}"#,
                       #"{"to":["a@example.com"],"body":"x","attachments":[{"name":"a.pdf","s3key":"k","size":"ten"}]}"#,
                       #"{"to":["a@example.com"],"body":"x","attachments":[{"name":"a.pdf","s3key":"k","size":-5}]}"#,
                       #"{"to":["a@example.com"],"body":"x","attachments":[{"name":"a.pdf","s3key":"k","size":"-5"}]}"#] {
            let read = try held(broken)
            XCTAssertNil(read.mail, broken)
            XCTAssertEqual(read.kiffID, "ce_9", "the hold still reads: \(broken)")
        }
    }

    /// The owner's answer is filed under the proposal KIFF held, which KIFF's record files the
    /// call under, not under the hold's own id: a refusal showed twice, once where the card
    /// was and once as KIFF's outcome (kiff/tafs#138, item 51). Once KIFF has the outcome, one
    /// line is left.
    func testAnAnswerAndKIFFsOutcomeAreOneLine() async throws {
        let model = try await makeModel(verifies: true, signer: RecordingSigner())
        let call = try XCTUnwrap(model.held.first)
        XCTAssertEqual(call.proposalID, "p1")
        await model.answer(call, with: .refuse)
        let mine = KIFFMapping.recordID("p1")
        XCTAssertEqual(model.record.filter { $0.id == mine }.count, 1, "filed under KIFF's record id")
        XCTAssertTrue(model.record.allSatisfy { $0.id != KIFFMapping.recordID("ce_1") })

        let kiffs = RecordEntry(id: mine, tafID: call.tafID, kind: .refused, title: "Refund order", detail: "Not sent", at: now)
        let merged = AppModel.merge([kiffs], decided: [mine: try XCTUnwrap(model.record.first { $0.id == mine })])
        XCTAssertEqual(merged.record.filter { $0.id == mine }.count, 1)
        // KIFF's outcome takes the answer's place, in the owner's words (kiff/tafs#206).
        XCTAssertEqual(merged.record.first { $0.id == mine }?.detail, "Not sent")
        XCTAssertTrue(merged.record.first { $0.id == mine }?.title.hasPrefix("Refused by you") ?? false)
    }

    func testAHeldCallKeepsItsIdentityAcrossRefreshes() async throws {
        let model = try await makeModel(verifies: true, signer: RecordingSigner())
        let first = model.held.map(\.id)
        model.show(TafsCloud.Home(tafs: [], others: [], removing: []), try await model.kiff.heldCalls())
        XCTAssertEqual(model.held.map(\.id), first)
        XCTAssertEqual(first, [KIFFMapping.heldID("ce_1")])
        XCTAssertNotEqual(KIFFMapping.heldID("ce_1"), KIFFMapping.heldID("ce_2"))
    }

    /// The owner's answer stays in the conversation (kiff/tafs#138, item 31): a refresh just
    /// after it, while KIFF still lists the call as held, reads it as answered; once KIFF has
    /// the same outcome, KIFF's record carries it in the owner's words (kiff/tafs#206); a
    /// different outcome lets the answer go; one KIFF doesn't list yet shows.
    func testAnAnswerOutlivesARefreshThatStillHoldsTheCall() {
        let taf = UUID(), id = KIFFMapping.recordID("p1"), at = now
        let mine = RecordEntry(id: id, tafID: taf, kind: .refused, title: "Refused by you · 10:45 · Refund €480.00", detail: "Over its limit", at: at)
        func kiff(_ kind: RecordEntry.Kind) -> RecordEntry {
            RecordEntry(id: id, tafID: taf, kind: kind, title: "Refund an order", detail: kind == .held ? "Waiting for you" : "Not sent", at: at)
        }
        let held = AppModel.merge([kiff(.held)], decided: [id: mine])
        XCTAssertEqual(held.record, [mine], "still held at KIFF: the answer shows")
        XCTAssertTrue(held.settled.isEmpty)
        let same = AppModel.merge([kiff(.refused)], decided: [id: mine])
        var worded = kiff(.refused)
        worded.title = mine.title
        XCTAssertEqual(same.record, [worded], "KIFF's outcome carries it, in the owner's words")
        XCTAssertTrue(same.settled.isEmpty)
        let other = AppModel.merge([kiff(.notDone)], decided: [id: mine])
        XCTAssertEqual(other.record, [kiff(.notDone)], "a different outcome is KIFF's to say")
        XCTAssertEqual(other.settled, [id], "and the answer is let go")
        let waiting = AppModel.merge([], decided: [id: mine])
        XCTAssertEqual(waiting.record, [mine], "not listed yet: the answer shows")
        XCTAssertTrue(waiting.settled.isEmpty)
    }

    func testARefreshDuringAnAnswerStillRemovesTheRightHold() async throws {
        let signer = RecordingSigner()
        let model = try await makeModel(verifies: true, signer: signer)
        let calls = try await model.kiff.heldCalls()
        // The refresh lands while Face ID is up.
        signer.whileSigning = { model.show(TafsCloud.Home(tafs: [], others: [], removing: []), calls) }
        // Answered from a row whose local id predates the refresh.
        var stale = try XCTUnwrap(model.held.first)
        stale.id = UUID()
        await model.answer(stale, with: .approveOnce)
        XCTAssertTrue(model.held.isEmpty, "resolved by KIFF's id")
        XCTAssertEqual(answersSent, ["/v1/me/card-exceptions/ce_1/approve-once"])
    }
}
