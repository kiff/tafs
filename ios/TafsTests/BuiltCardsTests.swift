import CryptoKit
import XCTest
@testable import Tafs

/// tafs cloud's Cards built from what the owner agreed, signed as one request (`built_cards`, docs/secure-connection.md,
/// 3.2 step 4), as Android's: offered where `tools_and_cards` is, and signed only when this tap offered it; the ask read
/// strictly; its body written as the phone's own canonical JSON and held to KIFF's own preview of exactly those bytes, read
/// with this phone's session (tafs cloud's relayed preview is never drawn); KIFF's words on their own sheet before anything is
/// signed; the approval key over those bytes, behind its own Face ID, to KIFF; the report naming KIFF's new draft. Anything else
/// is refused and never signed.
@MainActor
final class BuiltCardsTests: XCTestCase {
    /// tafs cloud's built body, as it writes it: not canonical (its key order, `40.50`), so never signed as served.
    nonisolated static func body(agent: String = "refunds", subject: String? = "refunds", digest: String = "od_1") -> String {
        let owner = subject.map { #""subject":"\#($0)","# } ?? ""
        return #"{"agent_id":"\#(agent)","label":"Refunds","cards":[{"id":"refunds-refunds",\#(owner)"grants":[{"action":"create_refund","per_action_max":[{"quantity":"amount","max":40.50}]}]}],"openings_digest":"\#(digest)"}"#
    }

    /// KIFF's own preview of the canonical bytes, as the stub at `POST /v1/me/agent-drafts/preview` answers: a title and a
    /// line with a direction character, and blank lines.
    nonisolated static func kiffPreview(title: String? = #"Refunds\u202E Cards"#, lines: String = #"["Refunds up to 40.50 EUR each\u202E"," ",""]"#,
                                        digest: String = "od_1") -> String {
        let named = title.map { #""card_title":"\#($0)","# } ?? ""
        return #"{\#(named)"cards":[{"id":"refunds-refunds","lines":\#(lines)}],"openings_digest":"\#(digest)"}"#
    }

    /// What tafs cloud relays beside the request: never read, never drawn.
    nonisolated static let relayed = #"{"card_title":"Relayed title","cards":[{"lines":["Relayed line"]}]}"#

    nonisolated static func askJSON(method: String = "POST", path: String = "/v1/me/agent-drafts", body: String = BuiltCardsTests.body(),
                                    scheme: String = "kiff.request.v1", message: String = "", requestExtra: String = "",
                                    askExtra: String = "") -> String {
        #"{"id":"ask_b","step":"built_cards","scheme":"\#(scheme)","message":"\#(message)","request":{"id":"draft","method":"\#(method)","path":"\#(path)"\#(requestExtra),"body":\#(body)},"preview":\#(BuiltCardsTests.relayed),"reason":"Give Refunds its Cards","key":"critical"\#(askExtra)}"#
    }

    /// An ask as `TafsCloud.approval` reads it: decoded, and its request read from its own bytes.
    static func ask(_ json: String = BuiltCardsTests.askJSON()) throws -> TafsCloud.ApprovalDecision.Ask {
        var ask = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(json.utf8))
        ask.built = TafsCloud.ApprovalDecision.Ask.Built.read(Data(json.utf8))
        return ask
    }

    /// The bytes signed: the served body's canonical JSON.
    static func signed(_ body: String = BuiltCardsTests.body()) throws -> Data { try JCS.canonical(Data(body.utf8)) }

    // MARK: Offered where tools_and_cards is, signed only where offered

    /// The phone says it can sign the step on Approve where it says `tools_and_cards` (a Card drawn on the card), and on
    /// Setup's thread read; a step it didn't offer on this tap is never signed.
    func testBuiltCardsIsOfferedWhereToolsAndCardsIsAndSignedOnlyWhereOffered() throws {
        XCTAssertEqual(RequestsTogether.builtCards, "built_cards")
        XCTAssertTrue(AppModel.stepsSignedHere.contains(RequestsTogether.builtCards))
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        let file = try String(contentsOf: app, encoding: .utf8)
        XCTAssertTrue(file.contains("Self.cardDrawn(drawn, shownDraft: shownDraft) ? Self.canSign(grant: grant, shown: shown) : nil"))
        XCTAssertTrue(AppModel.stepMatchesMark(SetupComponent.Signs(card: true), step: RequestsTogether.builtCards))
        XCTAssertFalse(AppModel.stepMatchesMark(SetupComponent.Signs(card: false, words: "Its Card: you approve it next"), step: RequestsTogether.builtCards))
        for step in ["built_cards", "tools_and_cards", "key_and_cards"] {
            XCTAssertTrue(AppModel.stepWasOffered(step, can: ["tools_and_cards", "built_cards", "key_and_cards", "signs"]), step)
            XCTAssertFalse(AppModel.stepWasOffered(step, can: nil), "not offered: \(step)")
            XCTAssertFalse(AppModel.stepWasOffered(step, can: ["signs"]), "not offered: \(step)")
        }
        XCTAssertTrue(AppModel.stepWasOffered("cards", can: nil))
        XCTAssertTrue(AppModel.stepWasOffered("connect", can: nil))
        let reported = try JSONSerialization.jsonObject(with: JSONEncoder().encode(TafsCloud.ApprovalReportBody(result: "confirmed", draft: "dr_new"))) as? [String: Any]
        XCTAssertEqual(reported?["draft"] as? String, "dr_new")
        let none = try JSONSerialization.jsonObject(with: JSONEncoder().encode(TafsCloud.ApprovalReportBody(result: "failed", why: "no"))) as? [String: Any]
        XCTAssertNil(none?["draft"])
    }

    // MARK: Read strictly

    func testTheAskIsReadWholeAndTafsCloudsPreviewIsNotRead() throws {
        let built = try XCTUnwrap(try Self.ask().built)
        XCTAssertEqual(built.method, "POST")
        XCTAssertEqual(built.path, "/v1/me/agent-drafts")
        XCTAssertEqual(built.agent, "refunds")
        XCTAssertEqual(built.body, Data(Self.body().utf8))
        // Never signed as served: the canonical bytes are the phone's own, and they differ.
        let bytes = try Self.signed()
        XCTAssertNotEqual(bytes, built.body)
        let text = String(decoding: bytes, as: UTF8.self)
        XCTAssertTrue(text.hasPrefix(#"{"agent_id":"refunds","cards":["#), text)
        XCTAssertTrue(text.contains(#""max":40.5,"#), text)
        XCTAssertFalse(text.contains("40.50"), text)
    }

    func testAnAskOfAnotherShapeIsNotRead() throws {
        func read(_ json: String) -> TafsCloud.ApprovalDecision.Ask.Built? { TafsCloud.ApprovalDecision.Ask.Built.read(Data(json.utf8)) }
        XCTAssertNotNil(read(Self.askJSON()))
        XCTAssertNil(read(#"{"id":"ask_b","step":"built_cards","scheme":"kiff.request.v1","message":"","reason":"r"}"#), "no request")
        XCTAssertNil(read(Self.askJSON(scheme: "kiff.requests.v1")), "another scheme")
        XCTAssertNil(read(Self.askJSON(message: "tafs.cards.v1|t_01|d_01|v3")), "a message to sign beside it")
        XCTAssertNil(read(Self.askJSON(requestExtra: #","gateway":true"#)), "a request with more than its four keys")
        XCTAssertNil(read(Self.askJSON(askExtra: #","kiff":{"draft":"d_01","version":"v3"}"#)), "a key the ask doesn't have")
        XCTAssertNil(read(Self.askJSON(askExtra: #","with":"x""#)), "an unknown key")
        XCTAssertNil(read(Self.askJSON(body: #"{"agent_id":"refunds","agent_id":"mail","cards":[]}"#)), "a key written twice")
        XCTAssertNil(read(Self.askJSON(body: #"{"label":"Refunds","cards":[]}"#)), "no agent")
        XCTAssertNil(read(Self.askJSON().replacingOccurrences(of: #""step":"built_cards""#, with: #""step":"cards""#)), "another step")
    }

    // MARK: Checked before anything is drawn or signed

    func testOnlyKIFFsDraftRouteIsSigned() throws {
        XCTAssertNotNil(AppModel.builtCardsRequest(try Self.ask()))
        XCTAssertNil(AppModel.builtCardsRequest(try Self.ask(Self.askJSON(path: "/v1/connections/batch"))), "a wrong path")
        XCTAssertNil(AppModel.builtCardsRequest(try Self.ask(Self.askJSON(path: "/v1/me/agent-drafts/d_01/confirm"))), "another KIFF route")
        XCTAssertNil(AppModel.builtCardsRequest(try Self.ask(Self.askJSON(path: "https://elsewhere.test/v1/me/agent-drafts"))), "another host")
        XCTAssertNil(AppModel.builtCardsRequest(try Self.ask(Self.askJSON(method: "PUT"))), "a wrong method")
        let cards = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(#"{"id":"a","step":"cards","message":"x","reason":"r","kiff":{"draft":"d_01","version":"v3"}}"#.utf8))
        XCTAssertNil(AppModel.builtCardsRequest(cards), "another step")
    }

    /// Shown = signed: the canonical bytes held to KIFF's own preview, for the card's own draft's agent on it and every Card.
    func testTheBytesAreHeldToKIFFsOwnPreview() throws {
        let words = Words.Coach.askNotThisCards, missing = Words.Approval.cardWordsMissing
        func check(_ body: String = Self.body(), preview: String? = Self.kiffPreview(), agent: String? = "refunds") throws -> AppModel.BuiltCardsCheck {
            AppModel.builtCardsCheck(try Self.signed(body), preview: preview.map { Data($0.utf8) }, agent: agent)
        }
        XCTAssertEqual(try check(), .sign(title: "Refunds Cards", lines: [["Refunds up to 40.50 EUR each"]]), "KIFF's words, as drawn")
        XCTAssertEqual(try check(Self.body(agent: "mail", subject: "mail")), .refused(why: words), "another agent")
        XCTAssertEqual(try check(Self.body(subject: "mail")), .refused(why: words), "a Card for another agent")
        XCTAssertEqual(try check(Self.body(subject: nil)), .refused(why: words), "a Card with no subject")
        XCTAssertEqual(try check(agent: nil), .refused(why: words), "the card's draft not read")
        XCTAssertEqual(try check(preview: nil), .refused(why: words), "KIFF's preview failed")
        XCTAssertEqual(try check(preview: Self.kiffPreview(digest: "od_2")), .refused(why: words), "KIFF's digest isn't the body's")
        XCTAssertEqual(try check(Self.body(digest: "od_2")), .refused(why: words), "the body's digest isn't KIFF's")
        XCTAssertEqual(try check(#"{"agent_id":"refunds","cards":[{"id":"refunds-refunds","subject":"refunds"}],"grants":[]}"#), .refused(why: words), "a key a draft doesn't have")
        XCTAssertEqual(try check(preview: Self.kiffPreview(title: nil)), .refused(why: missing), "no title from KIFF")
        XCTAssertEqual(try check(preview: Self.kiffPreview(title: " ")), .refused(why: missing), "a blank title")
        XCTAssertEqual(try check(preview: Self.kiffPreview(lines: #"[" "]"#)), .refused(why: missing), "no lines for the Card")
        XCTAssertEqual(try check(preview: Self.kiffPreview(lines: #"["\u202E"]"#)), .refused(why: missing), "nothing visible left")
        XCTAssertEqual(try check(preview: Self.relayed), .refused(why: words), "tafs cloud's relayed preview is never KIFF's")
        // Not canonical: never what's signed.
        XCTAssertEqual(AppModel.builtCardsCheck(Data(Self.body().utf8), preview: Data(Self.kiffPreview().utf8), agent: "refunds"), .refused(why: words))
        // An integer above 2^53 has no canonical form (JCS, RFC 8785: it can't be an IEEE double exactly), so the flow gets no
        // bytes and notes the card (`approveBuiltCards`' first guard): nothing is previewed or signed. Its raw bytes are refused too.
        let huge = Self.body().replacingOccurrences(of: "40.50", with: "9007199254740993")
        XCTAssertNotEqual(huge, Self.body())
        XCTAssertNil(try? Self.signed(huge), "no canonical bytes for an integer above 2^53")
        XCTAssertEqual(AppModel.builtCardsCheck(Data(huge.utf8), preview: Data(Self.kiffPreview().utf8), agent: "refunds"), .refused(why: words))
    }

    /// The flow's order, read from its source: the request checked, its canonical bytes previewed by KIFF and held to it, then
    /// drawn, then one Face ID of its own, then KIFF's API, as those bytes.
    func testTheFlowChecksPreviewsDrawsThenSignsOnce() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        let file = try String(contentsOf: app, encoding: .utf8)
        let approve = try XCTUnwrap(file.range(of: "func approve(_ component: SetupComponent, shown: String?, shownDraft: String?) async {"))
        let approveEnd = try XCTUnwrap(file.range(of: "nonisolated static let signInNotConfirmed", range: approve.upperBound..<file.endIndex))
        let card = String(file[approve.upperBound..<approveEnd.lowerBound])
        let mark = try XCTUnwrap(card.range(of: "guard Self.stepMatchesMark(component.signs, step: ask.step) else {")).lowerBound
        let offered = try XCTUnwrap(card.range(of: "guard Self.stepWasOffered(ask.step, can: can) else {")).lowerBound
        let branch = try XCTUnwrap(card.range(of: "} else if ask.step == RequestsTogether.builtCards {")).lowerBound
        let together = try XCTUnwrap(card.range(of: "if ask.step == RequestsTogether.toolsAndCards {")).lowerBound
        XCTAssertTrue(mark < offered && offered < together && together < branch, "what was offered is checked before any step signs")
        XCTAssertTrue(card.contains("draft: came.draft),"), "the report names KIFF's draft")

        let start = try XCTUnwrap(file.range(of: "private func approveBuiltCards("))
        let end = try XCTUnwrap(file.range(of: "nonisolated static let stepsAskedOnlyIfOffered", range: start.upperBound..<file.endIndex))
        let flow = String(file[start.upperBound..<end.lowerBound])
        func at(_ s: String) throws -> String.Index { try XCTUnwrap(flow.range(of: s), s).lowerBound }
        XCTAssertTrue(try at("Self.builtCardsRequest(ask)") < (try at("JCS.canonical(request.body)")))
        XCTAssertTrue(try at("JCS.canonical(request.body)") < (try at("kiff.previewDraft(bytes)")), "KIFF previews the bytes to be signed")
        XCTAssertTrue(try at("kiff.previewDraft(bytes)") < (try at("Self.builtCardsCheck(bytes, preview: preview")), "and they're held to it")
        XCTAssertTrue(try at("Self.builtCardsCheck(bytes, preview: preview") < (try at("askBuiltCards(")), "checked before it's drawn")
        XCTAssertTrue(try at("askBuiltCards(") < (try at("signer.signApproval(")), "drawn before anything is signed")
        XCTAssertTrue(try at("signer.signApproval(") < (try at("kiff.submitDraft(prepared")), "signed before it's sent")
        XCTAssertEqual(flow.components(separatedBy: "signer.signApproval(").count - 1, 1, "one Face ID")
        XCTAssertFalse(flow.contains("signer.sign("), "no other prompt")
        XCTAssertTrue(flow.contains("body: bytes, gateway: false"), "the canonical bytes, to KIFF's API")
        XCTAssertFalse(flow.contains("request.body, gateway"), "never the served bytes")
    }

    // MARK: The flow

    private func model(signer: FaceIDSigner) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        Keychain.delete(AppModel.planqueAccount)
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x", session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: StubVendor())
        model.readApprovalReadiness = { .ready }; model.checkApprovalReadiness()
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(SetupTests.setupJSON)}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "connected"))]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        model.planqueSetUp(for: "t_01")
        await model.loadSetup()
        _ = await model.refreshConnections()
        // Coach's draft of the taf's Card, read and drawn on the card: its agent is the one the built body must name. KIFF
        // serves its lines on every draft Card, and a Card with terms and none is refused (`refusedUnworded`).
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"draft","version":"v3","cards":[{"grants":[{"action":"create_refund","per_action_max":[{"quantity":"count","max":100}]}],"lines":["Refunds: up to 100 calls each"]}]}"#)
        let read = await model.readCardDraft("d_01")
        XCTAssertTrue(read)
        // KIFF's own preview, as this phone asks for it.
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (200, Self.kiffPreview())
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (200, #"{"id":"dr_new","agent_id":"refunds","status":"confirmed","version":"v1"}"#)
        StubProtocol.responses["POST \(Self.approvalPath)/ask_b"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        return model
    }

    private func sent(_ method: String, _ host: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.host == host && $0.url?.path == path }
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    /// Waits until `condition` holds, or fails.
    private func until(_ what: String, file: StaticString = #filePath, line: UInt = #line, _ condition: () -> Bool) async throws {
        for _ in 0..<2000 {
            if condition() { return }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTFail("never: \(what)", file: file, line: line)
        throw CancellationError()
    }

    /// Waits for KIFF's preview to be on screen.
    private func shown(_ model: AppModel, file: StaticString = #filePath, line: UInt = #line) async throws -> AppModel.BuiltCardsPreview {
        try await until("KIFF's words drawn", file: file, line: line) { model.builtCards != nil }
        return try XCTUnwrap(model.builtCards, file: file, line: line)
    }

    static let card = #"{"type":"approval","id":"refunds-card","grant":"g_01","draft":"d_01"}"#
    static let approvalPath = "/v1/tafs/taf-setup/components/refunds-card/approval"

    /// Approve on the card, left running while KIFF's words are on their sheet.
    private func approving(_ model: AppModel, shownDraft: String? = "v3") throws -> Task<Void, Never> {
        let component = try SetupTests.component(Self.card)
        let digest = model.grants.first?.digest
        return Task { await model.approve(component, shown: digest, shownDraft: shownDraft) }
    }

    /// A well-formed ask: KIFF previews exactly the canonical bytes, its words are drawn (never tafs cloud's), and nothing is
    /// signed, sent or reported until the sheet's Approve; then one Face ID over `kiff.request.v1` and those bytes, the POST
    /// to KIFF's API as those bytes, and the report names KIFF's draft. A second Approve signs nothing more.
    func testKIFFsWordsAreDrawnThenTheirApproveSignsTheCanonicalBytesOnce() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.sent = []
        let task = try approving(model)
        let preview = try await shown(model)
        let bytes = try Self.signed()
        XCTAssertEqual(preview.component, "refunds-card")
        XCTAssertEqual(preview.cardTitle, "Refunds Cards", "KIFF's title")
        XCTAssertEqual(preview.lines, [["Refunds up to 40.50 EUR each"]], "KIFF's lines, as drawn")
        XCTAssertFalse(preview.lines.joined().contains("Relayed line"), "tafs cloud's relayed preview is never drawn")
        XCTAssertNotEqual(preview.cardTitle, "Relayed title")
        let previewed = sent("POST", "api.test", "/v1/me/agent-drafts/preview")
        XCTAssertEqual(previewed.count, 1)
        XCTAssertEqual(previewed.first?.httpBody, bytes, "KIFF previews exactly the bytes to be signed")
        XCTAssertEqual(body(sent("POST", "cloud.test", Self.approvalPath).last)["can"] as? [String], ["tools_and_cards", "built_cards", "built_combined", "signs"])
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID before the sheet's Approve")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "nothing sent to KIFF before it")
        XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty, "nothing reported before it")

        // The card's Approve again, while the sheet is open: another approval is running, nothing more is asked.
        await model.approve(try SetupTests.component(Self.card), shown: model.grants.first?.digest, shownDraft: "v3")
        XCTAssertEqual(sent("POST", "cloud.test", Self.approvalPath).count, 1)

        // The sheet's Approve, twice: one signature, one draft.
        model.answerBuiltCards(true)
        model.answerBuiltCards(true)
        await task.value
        XCTAssertNil(model.builtCards)
        let hash = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(signer.prompts.count, 1, "one Face ID of its own")
        let prompt = try XCTUnwrap(signer.prompts.first)
        XCTAssertTrue(prompt.hasPrefix("kiff.request.v1\nt_01\nPOST\n/v1/me/agent-drafts\n\(hash)\n"), prompt)
        XCTAssertEqual(signer.reasons.last, "Give Refunds its Cards")
        let posted = sent("POST", "api.test", "/v1/me/agent-drafts")
        XCTAssertEqual(posted.count, 1, "one draft")
        XCTAssertEqual(posted.first?.httpBody, bytes, "the bytes KIFF previewed, never tafs cloud's as served")
        let signedAt = String(prompt.split(separator: "\n").last ?? "")
        XCTAssertEqual(posted.first?.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=\(signedAt),v1=signature")
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/me/agent-drafts").isEmpty, "never the gateway")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/me/agent-drafts").isEmpty, "never tafs cloud")
        let reported = sent("POST", "cloud.test", Self.approvalPath + "/ask_b")
        XCTAssertEqual(reported.count, 1)
        XCTAssertEqual(body(reported.last)["result"] as? String, "confirmed")
        XCTAssertEqual(body(reported.last)["draft"] as? String, "dr_new", "KIFF's new draft")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty, "Coach's draft is never confirmed")
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// KIFF answers with no draft id: nothing to check, so it's failed, never "confirmed".
    func testKIFFsAnswerWithNoDraftIdIsFailed() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (200, #"{"id":"","agent_id":"refunds","status":"confirmed","version":"v1"}"#)
        StubProtocol.sent = []
        let task = try approving(model)
        _ = try await shown(model)
        model.answerBuiltCards(true)
        await task.value
        let reported = body(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").last)
        XCTAssertEqual(reported["result"] as? String, "failed")
        XCTAssertEqual(reported["why"] as? String, Words.Coach.noDraftNamed)
        XCTAssertNil(reported["draft"])
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Cancel on the sheet: nothing signed, sent or reported, and the card says it was cancelled.
    func testCancelSendsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.sent = []
        let task = try approving(model)
        _ = try await shown(model)
        model.answerBuiltCards(false)
        await task.value
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty, "nothing reported")
        XCTAssertEqual(model.cardNotes["refunds-card"], Words.Approval.cancelled)
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Another account while the sheet is open: the sheet goes, and nothing is signed, sent or reported for either account.
    func testAnAccountChangeWhileTheSheetIsOpenSignsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.sent = []
        let task = try approving(model)
        _ = try await shown(model)
        await model.useSession("kiff_dev_y", tenant: "t_02")
        await task.value
        XCTAssertNil(model.builtCards, "the sheet is gone")
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty)
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A second ask while one is on screen answers the first with Cancel: only the newest is drawn and can be approved.
    func testASecondAskReplacesTheFirst() async throws {
        let model = await model(signer: FaceIDSigner())
        let first = Task { await model.askBuiltCards(.init(component: "first", cardTitle: "One", lines: [["a"]])) }
        try await until("the first drawn") { model.builtCards?.component == "first" }
        let second = Task { await model.askBuiltCards(.init(component: "second", cardTitle: "Two", lines: [["b"]])) }
        try await until("the second drawn") { model.builtCards?.component == "second" }
        let firstAnswer = await first.value
        XCTAssertFalse(firstAnswer, "the first is cancelled")
        model.answerBuiltCards(true)
        let secondAnswer = await second.value
        XCTAssertTrue(secondAnswer)
        XCTAssertNil(model.builtCards)
        model.answerBuiltCards(true)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// A card that didn't offer `built_cards` (its Card not drawn at the version shown): tafs cloud's ask for it is refused,
    /// nothing previewed, drawn, signed or reported.
    func testAStepNotOfferedIsNeverSigned() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.sent = []
        let task = try approving(model, shownDraft: "v9")
        await task.value
        XCTAssertNil(body(sent("POST", "cloud.test", Self.approvalPath).last)["can"], "built_cards wasn't offered")
        XCTAssertNil(model.builtCards)
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/preview").isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty)
        XCTAssertEqual(model.cardNotes["refunds-card"], Words.Coach.askNotThisCards)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Refused, nothing signed: a wrong path, a wrong method, another agent, a Card with no subject, KIFF's digest not the
    /// body's, no title from KIFF, KIFF's preview missing lines or failing. Nothing is drawn, no Face ID is asked, no draft goes
    /// to KIFF, and nothing is reported (nothing was tried, as Android): the card says why, in its words.
    func testARefusedAskIsNotedOnTheCardAndNeverSignedOrReported() async throws {
        let ok = Self.kiffPreview()
        let cases: [(String, String, (Int, String), String)] = [
            ("a wrong path", Self.askJSON(path: "/v1/connections/batch"), (200, ok), Words.Coach.askNotThisCards),
            ("a wrong method", Self.askJSON(method: "PUT"), (200, ok), Words.Coach.askNotThisCards),
            ("an unknown key", Self.askJSON(askExtra: #","with":"x""#), (200, ok), Words.Coach.askNotThisCards),
            ("another agent", Self.askJSON(body: Self.body(agent: "mail", subject: "mail")), (200, ok), Words.Coach.askNotThisCards),
            ("a Card with no subject", Self.askJSON(body: Self.body(subject: nil)), (200, ok), Words.Coach.askNotThisCards),
            ("KIFF's digest not the body's", Self.askJSON(), (200, Self.kiffPreview(digest: "od_2")), Words.Coach.askNotThisCards),
            ("no title from KIFF", Self.askJSON(), (200, Self.kiffPreview(title: nil)), Words.Approval.cardWordsMissing),
            ("KIFF's preview missing lines", Self.askJSON(), (200, Self.kiffPreview(lines: "[]")), Words.Approval.cardWordsMissing),
            ("KIFF's preview failing", Self.askJSON(), (503, #"{"error":"down"}"#), Words.Coach.askNotThisCards),
        ]
        for (why, ask, preview, words) in cases {
            let signer = FaceIDSigner()
            let model = await model(signer: signer)
            StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(ask)}"#)
            StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = preview
            StubProtocol.responses["POST \(Self.approvalPath)/ask_b"] = (200, #"{"outcome":"answered","answer":"failed: not issued","note":"Not issued","session":"s1","run":"r1"}"#)
            StubProtocol.sent = []
            let task = try approving(model)
            await task.value
            XCTAssertNil(model.builtCards, "never drawn: \(why)")
            XCTAssertTrue(signer.prompts.isEmpty, "no Face ID: \(why)")
            XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "no draft to KIFF: \(why)")
            XCTAssertTrue(StubProtocol.sent.allSatisfy { $0.url?.host != "mcp.test" }, "nothing to the gateway: \(why)")
            XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty, "nothing reported: \(why)")
            XCTAssertEqual(model.cardNotes["refunds-card"], words, why)
            XCTAssertNil(model.connecting, why)
            Keychain.delete(AppModel.planqueAccount)
        }
    }

    /// The built set is offered only over a grant read here with an allowed browser (none, or hosted), planque's digest
    /// matched and no re-ask, as Windows and the Mac. The owner's own Chrome, a driver this app doesn't know, a digest not
    /// matched, a re-ask or a grant not read never are; the tools and the signs steps stay as they were.
    func testTheBuiltSetIsOfferedOnlyOverAnAllowedBrowserAMatchedDigestAndNoReask() throws {
        func grant(browser: String = "", extra: String = "", matched: Bool = true) throws -> PlanqueClient.Grant {
            let json = #"{"id":"g1","status":"connected","text":"","digest":"d","request":{"server":"https://mcp.example.com","agent":"a","tools":[]\#(browser)}\#(extra),"events":[]}"#
            var g = try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
            g.digestMatches = matched
            return g
        }
        func built(_ g: PlanqueClient.Grant?, shown: String? = "d") -> Bool { AppModel.canSign(grant: g, shown: shown).contains(RequestsTogether.builtCards) }
        // planque's hosted browser has no driver (it writes only "extension" there); none, or null, is offered.
        for ok in ["", #","browser":null"#, #","browser":{}"#, #","browser":{"driver":null}"#, #","browser":{"sites":["shop.example"]}"#] {
            XCTAssertTrue(built(try grant(browser: ok)), "offered: \(ok)")
        }
        for refused in [#","browser":{"driver":"extension"}"#, #","browser":{"driver":"Extension"}"#, #","browser":{"driver":"hosted"}"#,
                        #","browser":{"driver":""}"#] {
            XCTAssertFalse(built(try grant(browser: refused)), "not offered: \(refused)")
            XCTAssertTrue(AppModel.canSign(grant: try grant(browser: refused), shown: "d").contains(RequestsTogether.toolsAndCards), "the tools step stays")
        }
        // A browser this app can't read leaves the grant unread, and a grant not read is never offered.
        XCTAssertThrowsError(try grant(browser: #","browser":"extension""#))
        XCTAssertFalse(built(nil))
        XCTAssertFalse(built(try grant(matched: false)), "a digest not matched")
        XCTAssertFalse(built(try grant(), shown: "other"), "a digest other than the one shown")
        XCTAssertFalse(built(try grant(), shown: nil), "no digest shown")
        // Any setup_reads_ask planque sent, the re-ask drawn or one with no digest, is never offered.
        let reasked = try grant(extra: #","setup_reads_ask":{"tools":["wiki.page"],"digest":"sha256:aa"}"#)
        XCTAssertNotNil(reasked.reask)
        XCTAssertFalse(built(reasked), "a re-ask")
        let undrawn = try grant(extra: #","setup_reads_ask":{"tools":["wiki.page"]}"#)
        XCTAssertNil(undrawn.reask)
        XCTAssertFalse(built(undrawn), "a setup_reads_ask with no digest, not drawn as a re-ask")
        XCTAssertTrue(built(try grant(extra: #","setup_reads_ask":null"#)), "null is none")
        // A setup_reads_ask that isn't an object leaves the grant unread (its decoding throws), so it's never offered.
        XCTAssertThrowsError(try grant(extra: #","setup_reads_ask":"x""#))
        XCTAssertThrowsError(try grant(extra: #","setup_reads_ask":[]"#))
        // The built set with the tools (built_combined) is offered on the same bar, never apart from built_cards.
        for g in [try grant(), try grant(browser: #","browser":{"driver":"extension"}"#), try grant(matched: false)] {
            let can = AppModel.canSign(grant: g, shown: "d")
            XCTAssertEqual(can.contains(RequestsTogether.builtCombined), can.contains(RequestsTogether.builtCards))
        }
    }

}
