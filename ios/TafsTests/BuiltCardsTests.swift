import CryptoKit
import XCTest
@testable import Tafs

/// tafs cloud's Cards built from what the owner agreed, signed as one request (`built_cards`, docs/secure-connection.md,
/// 3.2 step 4): offered where `tools_and_cards` is; the ask read strictly from tafs cloud's bytes; KIFF's preview drawn on
/// its own sheet before anything is signed; the approval key over the body exactly as written, behind its own Face ID, to
/// KIFF; the report naming KIFF's new draft. Anything else is refused, reported failed and never signed. As Android's.
@MainActor
final class BuiltCardsTests: XCTestCase {
    /// tafs cloud's built body, as written: its key order and its `40.50` are kept, never encoded again.
    nonisolated static func body(agent: String = "refunds", subject: String = "refunds") -> String {
        #"{"agent_id":"\#(agent)","label":"Refunds","cards":[{"subject":"\#(subject)","grants":[{"action":"create_refund","per_action_max":[{"quantity":"amount","max":40.50}]}]}],"openings_digest":"od_1"}"#
    }

    /// KIFF's preview of it: a title and a line with a direction character, and blank lines.
    nonisolated static let preview = #"{"card_title":"Refunds\u202E Cards","cards":[{"lines":["Refunds up to 40.50 EUR each\u202E"," ",""]}]}"#

    nonisolated static func askJSON(method: String = "POST", path: String = "/v1/me/agent-drafts", body: String = BuiltCardsTests.body(),
                        preview: String? = BuiltCardsTests.preview, scheme: String = "kiff.request.v1", message: String = "",
                        requestExtra: String = "") -> String {
        let shown = preview.map { #","preview":\#($0)"# } ?? ""
        return #"{"id":"ask_b","step":"built_cards","scheme":"\#(scheme)","message":"\#(message)","request":{"id":"draft","method":"\#(method)","path":"\#(path)"\#(requestExtra),"body":\#(body)}\#(shown),"reason":"Give Refunds its Cards","key":"critical"}"#
    }

    /// An ask as `TafsCloud.approval` reads it: decoded, and its request read from its own bytes.
    static func ask(_ json: String = BuiltCardsTests.askJSON()) throws -> TafsCloud.ApprovalDecision.Ask {
        var ask = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(json.utf8))
        ask.built = TafsCloud.ApprovalDecision.Ask.Built.read(Data(json.utf8))
        return ask
    }

    // MARK: Offered where tools_and_cards is

    /// The phone says it can sign the step on Approve where it says `tools_and_cards` (a Card drawn on the card), and on
    /// Setup's thread read, so the card is marked as taking Face ID.
    func testBuiltCardsIsOfferedWhereToolsAndCardsIs() throws {
        XCTAssertEqual(RequestsTogether.builtCards, "built_cards")
        XCTAssertTrue(AppModel.stepsSignedHere.contains(RequestsTogether.builtCards))
        XCTAssertTrue(AppModel.stepsSignedHere.contains(RequestsTogether.toolsAndCards))
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        let file = try String(contentsOf: app, encoding: .utf8)
        XCTAssertTrue(file.contains("Self.cardDrawn(drawn, shownDraft: shownDraft) ? [RequestsTogether.toolsAndCards, RequestsTogether.builtCards, RequestsTogether.signs] : nil"))
        // It signs the Card: a card marked as signing it may ask it, one marked as the Card next may not.
        XCTAssertTrue(AppModel.stepMatchesMark(SetupComponent.Signs(card: true), step: RequestsTogether.builtCards))
        XCTAssertFalse(AppModel.stepMatchesMark(SetupComponent.Signs(card: false, words: "Its Card: you approve it next"), step: RequestsTogether.builtCards))
        // What came of it names KIFF's draft, only when there is one.
        let reported = try JSONSerialization.jsonObject(with: JSONEncoder().encode(TafsCloud.ApprovalReportBody(result: "confirmed", draft: "dr_new"))) as? [String: Any]
        XCTAssertEqual(reported?["draft"] as? String, "dr_new")
        let none = try JSONSerialization.jsonObject(with: JSONEncoder().encode(TafsCloud.ApprovalReportBody(result: "failed", why: "no"))) as? [String: Any]
        XCTAssertNil(none?["draft"])
    }

    // MARK: Read strictly

    /// The request is kept as tafs cloud wrote it, and the preview is read as drawn: blank lines dropped, no direction character.
    func testTheAskIsReadFromItsOwnBytes() throws {
        let built = try XCTUnwrap(try Self.ask().built)
        XCTAssertEqual(built.method, "POST")
        XCTAssertEqual(built.path, "/v1/me/agent-drafts")
        XCTAssertEqual(built.body, Data(Self.body().utf8), "the body's bytes exactly as written")
        XCTAssertEqual(built.agent, "refunds")
        XCTAssertEqual(built.cardTitle, "Refunds Cards")
        XCTAssertEqual(built.lines, [["Refunds up to 40.50 EUR each"]])
    }

    /// An ask of another shape is none, and so refused: nothing missing, nothing extra, nothing written twice.
    func testAnAskOfAnotherShapeIsNotRead() throws {
        func read(_ json: String) -> TafsCloud.ApprovalDecision.Ask.Built? { TafsCloud.ApprovalDecision.Ask.Built.read(Data(json.utf8)) }
        XCTAssertNotNil(read(Self.askJSON()))
        XCTAssertNil(read(Self.askJSON(preview: nil)), "no preview")
        XCTAssertNil(read(#"{"id":"ask_b","step":"built_cards","scheme":"kiff.request.v1","message":"","preview":\#(Self.preview),"reason":"r"}"#), "no request")
        XCTAssertNil(read(Self.askJSON(scheme: "kiff.requests.v1")), "another scheme")
        XCTAssertNil(read(Self.askJSON(message: "tafs.cards.v1|t_01|d_01|v3")), "a message to sign beside it")
        XCTAssertNil(read(Self.askJSON(requestExtra: #","gateway":true"#)), "a request with more than its four keys")
        XCTAssertNil(read(Self.askJSON(body: #"{"agent_id":"refunds","agent_id":"mail","cards":[]}"#)), "a key written twice")
        XCTAssertNil(read(Self.askJSON(body: #"{"label":"Refunds","cards":[]}"#)), "no agent")
        XCTAssertNil(read(Self.askJSON(preview: #"{"cards":[{"lines":["Refunds",4]}]}"#)), "a line that isn't words")
        XCTAssertNil(read(Self.askJSON(preview: #"{"cards":["Refunds"]}"#)), "a Card that isn't an object")
        XCTAssertNil(read(Self.askJSON(preview: #"{"card_title":"Refunds"}"#)), "no Cards")
        XCTAssertNil(read(Self.askJSON().replacingOccurrences(of: #""step":"built_cards""#, with: #""step":"cards""#)), "another step")
    }

    // MARK: Checked before anything is drawn or signed

    /// KIFF's draft route on its own API, for the agent of the draft this card shows, with KIFF's lines for every Card.
    func testOnlyKIFFsDraftRouteForThisCardsAgentIsSigned() throws {
        let words = Words.Coach.askNotThisCards
        guard case .sign(let built) = AppModel.builtCardsCheck(try Self.ask(), agent: "refunds") else { return XCTFail("a well-formed ask") }
        XCTAssertEqual(built.body, Data(Self.body().utf8))
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(path: "/v1/connections/batch")), agent: "refunds"), .refused(why: words), "a wrong path")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(path: "/v1/me/agent-drafts/d_01/confirm")), agent: "refunds"), .refused(why: words), "another KIFF route")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(path: "https://elsewhere.test/v1/me/agent-drafts")), agent: "refunds"), .refused(why: words), "another host")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(method: "PUT")), agent: "refunds"), .refused(why: words), "a wrong method")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(body: Self.body(agent: "mail", subject: "mail"))), agent: "refunds"), .refused(why: words), "another agent")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(body: Self.body(subject: "mail"))), agent: "refunds"), .refused(why: words), "a Card for another agent")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(), agent: nil), .refused(why: words), "the card's draft not read")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(preview: nil)), agent: "refunds"), .refused(why: words), "no preview")
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(body: #"{"agent_id":"refunds","cards":[{"grants":[]}],"grants":[]}"#)), agent: "refunds"),
                       .refused(why: words), "a key a draft doesn't have")
        // A preview with no lines for a Card that has terms: couldn't be read, never drawn blank and signed.
        let missing = Words.Approval.cardWordsMissing
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(preview: #"{"cards":[{"lines":[" "]}]}"#)), agent: "refunds"), .refused(why: missing))
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(preview: #"{"cards":[{}]}"#)), agent: "refunds"), .refused(why: missing))
        XCTAssertEqual(AppModel.builtCardsCheck(try Self.ask(Self.askJSON(preview: #"{"cards":[]}"#)), agent: "refunds"), .refused(why: missing), "fewer Cards worded than signed")
        // An ask of another step is never this one.
        let cards = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(#"{"id":"a","step":"cards","message":"x","reason":"r","kiff":{"draft":"d_01","version":"v3"}}"#.utf8))
        XCTAssertEqual(AppModel.builtCardsCheck(cards, agent: "refunds"), .refused(why: words))
    }

    /// The flow's order, read from its source: checked, then drawn, then one Face ID of its own, then KIFF's API.
    func testTheFlowChecksDrawsThenSignsOnce() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        let file = try String(contentsOf: app, encoding: .utf8)
        let approve = try XCTUnwrap(file.range(of: "func approve(_ component: SetupComponent, shown: String?, shownDraft: String?) async {"))
        let approveEnd = try XCTUnwrap(file.range(of: "nonisolated static let signInNotConfirmed", range: approve.upperBound..<file.endIndex))
        let card = String(file[approve.upperBound..<approveEnd.lowerBound])
        let guardAt = try XCTUnwrap(card.range(of: "guard Self.stepMatchesMark(component.signs, step: ask.step) else {")).lowerBound
        let branch = try XCTUnwrap(card.range(of: "} else if ask.step == RequestsTogether.builtCards {")).lowerBound
        XCTAssertTrue(guardAt < branch, "the mark is checked first")
        XCTAssertTrue(card.contains("draft: came.draft),"), "the report names KIFF's draft")

        let start = try XCTUnwrap(file.range(of: "private func approveBuiltCards("))
        let end = try XCTUnwrap(file.range(of: "enum BuiltCardsCheck: Equatable {", range: start.upperBound..<file.endIndex))
        let flow = String(file[start.upperBound..<end.lowerBound])
        func at(_ s: String) throws -> String.Index { try XCTUnwrap(flow.range(of: s), s).lowerBound }
        XCTAssertTrue(try at("Self.builtCardsCheck(ask") < (try at("askBuiltCards(")), "checked before it's drawn")
        XCTAssertTrue(try at("askBuiltCards(") < (try at("signer.signApproval(")), "drawn before anything is signed")
        XCTAssertTrue(try at("signer.signApproval(") < (try at("kiff.submitDraft(prepared")), "signed before it's sent")
        XCTAssertEqual(flow.components(separatedBy: "signer.signApproval(").count - 1, 1, "one Face ID")
        XCTAssertFalse(flow.contains("signer.sign("), "no other prompt")
        XCTAssertTrue(flow.contains("body: built.body, gateway: false"), "the bytes as written, to KIFF's API")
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
        // Coach's draft of the taf's Card, read and drawn on the card: its agent is the one the built body must name.
        StubProtocol.responses["GET /v1/me/agent-drafts/d_01"] = (200, #"{"id":"d_01","agent_id":"refunds","status":"draft","version":"v3","cards":[{"grants":[{"action":"create_refund","per_action_max":[{"quantity":"count","max":100}]}]}]}"#)
        let read = await model.readCardDraft("d_01")
        XCTAssertTrue(read)
        return model
    }

    private func sent(_ method: String, _ host: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.host == host && $0.url?.path == path }
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    /// Waits for KIFF's preview to be on screen.
    private func shown(_ model: AppModel, file: StaticString = #filePath, line: UInt = #line) async throws -> AppModel.BuiltCardsPreview {
        for _ in 0..<2000 {
            if let preview = model.builtCards { return preview }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTFail("KIFF's preview was never drawn", file: file, line: line)
        throw CancellationError()
    }

    static let card = #"{"type":"approval","id":"refunds-card","grant":"g_01","draft":"d_01"}"#
    static let approvalPath = "/v1/tafs/taf-setup/components/refunds-card/approval"

    /// A well-formed ask: KIFF's preview is drawn and nothing is signed or sent until its Approve; then one Face ID over
    /// `kiff.request.v1` and the body's exact bytes, the POST to KIFF's API as those bytes, and the report names KIFF's draft.
    func testThePreviewIsDrawnThenItsApproveSignsAndSendsTheBytesAsGiven() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts"] = (200, #"{"id":"dr_new","agent_id":"refunds","status":"confirmed","version":"v1"}"#)
        StubProtocol.responses["POST \(Self.approvalPath)/ask_b"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        StubProtocol.sent = []
        let component = try SetupTests.component(Self.card)
        let draftVersion = model.setupDrafts["d_01"]?.version

        let shownDigest = model.grants.first?.digest
        let approving = Task { await model.approve(component, shown: shownDigest, shownDraft: draftVersion) }
        let preview = try await shown(model)
        XCTAssertEqual(preview.component, "refunds-card")
        XCTAssertEqual(preview.cardTitle, "Refunds Cards")
        XCTAssertEqual(preview.lines, [["Refunds up to 40.50 EUR each"]], "KIFF's lines, as drawn")
        XCTAssertEqual(body(sent("POST", "cloud.test", Self.approvalPath).last)["can"] as? [String], ["tools_and_cards", "built_cards", "signs"])
        XCTAssertTrue(signer.prompts.isEmpty, "no Face ID before the preview's Approve")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty, "nothing sent to KIFF before it")
        XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty, "nothing reported before it")

        model.answerBuiltCards(true)
        await approving.value
        XCTAssertNil(model.builtCards)
        let bytes = Data(Self.body().utf8)
        let hash = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(signer.prompts.count, 1, "one Face ID of its own")
        let prompt = try XCTUnwrap(signer.prompts.first)
        XCTAssertTrue(prompt.hasPrefix("kiff.request.v1\nt_01\nPOST\n/v1/me/agent-drafts\n\(hash)\n"), prompt)
        XCTAssertEqual(signer.reasons.last, "Give Refunds its Cards")
        let posted = try XCTUnwrap(sent("POST", "api.test", "/v1/me/agent-drafts").last)
        XCTAssertEqual(posted.httpBody, bytes, "the bytes tafs cloud wrote, never encoded again")
        let signedAt = String(prompt.split(separator: "\n").last ?? "")
        XCTAssertEqual(posted.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=\(signedAt),v1=signature")
        XCTAssertTrue(sent("POST", "mcp.test", "/v1/me/agent-drafts").isEmpty, "never the gateway")
        XCTAssertTrue(sent("POST", "cloud.test", "/v1/me/agent-drafts").isEmpty, "never tafs cloud")
        let reported = body(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").last)
        XCTAssertEqual(reported["result"] as? String, "confirmed")
        XCTAssertEqual(reported["draft"] as? String, "dr_new", "KIFF's new draft")
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts/d_01/confirm").isEmpty, "Coach's draft is never confirmed")
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Cancel on the preview: nothing signed, sent or reported, and the card says it was cancelled.
    func testCancelSendsNothing() async throws {
        let signer = FaceIDSigner()
        let model = await model(signer: signer)
        StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(Self.askJSON())}"#)
        StubProtocol.sent = []
        let component = try SetupTests.component(Self.card)
        let shownDigest = model.grants.first?.digest, shownDraft = model.setupDrafts["d_01"]?.version
        let approving = Task { await model.approve(component, shown: shownDigest, shownDraft: shownDraft) }
        _ = try await shown(model)
        model.answerBuiltCards(false)
        await approving.value
        XCTAssertTrue(signer.prompts.isEmpty)
        XCTAssertTrue(sent("POST", "api.test", "/v1/me/agent-drafts").isEmpty)
        XCTAssertTrue(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").isEmpty, "nothing reported")
        XCTAssertEqual(model.cardNotes["refunds-card"], Words.Approval.cancelled)
        XCTAssertNil(model.connecting)
        Keychain.delete(AppModel.planqueAccount)
    }

    /// Refused, nothing signed: a wrong path, a wrong method, another agent, a preview missing lines. Nothing is drawn, no
    /// Face ID is asked, nothing goes to KIFF, and the report says it failed, in the card's words.
    func testARefusedAskIsReportedFailedAndNeverSigned() async throws {
        let cases: [(String, String, String)] = [
            ("a wrong path", Self.askJSON(path: "/v1/connections/batch"), Words.Coach.askNotThisCards),
            ("a wrong method", Self.askJSON(method: "PUT"), Words.Coach.askNotThisCards),
            ("another agent", Self.askJSON(body: Self.body(agent: "mail", subject: "mail")), Words.Coach.askNotThisCards),
            ("a preview missing lines", Self.askJSON(preview: #"{"cards":[{"lines":[]}]}"#), Words.Approval.cardWordsMissing),
            ("no preview", Self.askJSON(preview: nil), Words.Coach.askNotThisCards),
        ]
        for (why, ask, words) in cases {
            let signer = FaceIDSigner()
            let model = await model(signer: signer)
            StubProtocol.responses["POST \(Self.approvalPath)"] = (200, #"{"outcome":"sign","ask":\#(ask)}"#)
            StubProtocol.responses["POST \(Self.approvalPath)/ask_b"] = (200, #"{"outcome":"answered","answer":"failed: not issued","note":"Not issued","session":"s1","run":"r1"}"#)
            StubProtocol.sent = []
            let component = try SetupTests.component(Self.card)
            await model.approve(component, shown: model.grants.first?.digest, shownDraft: model.setupDrafts["d_01"]?.version)
            XCTAssertNil(model.builtCards, "never drawn: \(why)")
            XCTAssertTrue(signer.prompts.isEmpty, "no Face ID: \(why)")
            XCTAssertTrue(StubProtocol.sent.allSatisfy { $0.url?.host != "api.test" || $0.httpMethod == "GET" }, "nothing sent to KIFF: \(why)")
            XCTAssertTrue(StubProtocol.sent.allSatisfy { $0.url?.host != "mcp.test" }, "nothing to the gateway: \(why)")
            let reported = body(sent("POST", "cloud.test", Self.approvalPath + "/ask_b").last)
            XCTAssertEqual(reported["result"] as? String, "failed", why)
            XCTAssertEqual(reported["why"] as? String, words, why)
            XCTAssertNil(reported["draft"], why)
            XCTAssertNil(model.connecting, why)
            Keychain.delete(AppModel.planqueAccount)
        }
    }
}
