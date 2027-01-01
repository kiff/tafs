import CryptoKit
import XCTest
@testable import Tafs

/// The approval window (kiff/tafs#494), as Android has it (`ApprovalWindowTest`, `PlanqueTest`,
/// `WindowWordsTest`): one Face ID opens it at KIFF, then a routine approval is a tap, signed by the
/// device key with the window's id. KIFF and planque decide; the phone falls back to the approval
/// key, or opens a new window, when told.
@MainActor
final class ApprovalWindowTests: XCTestCase {
    private let win = "win_abcdefghijklmnopqrstuvwxyz"
    private var windowOpened: String { #"{"window":{"id":"\#(win)","expires":"2026-10-28T09:05:00Z","open":true,"words":"No fingerprint for the next 5 minutes"}}"# }
    private static let setupJSON = #"{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup","status":"active","next_run":null,"last_run":null}"#
    private static let ours = Data([0x30, 0x59, 0x02])

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        Keychain.delete(AppModel.approvalKeyedAccount)
        Keychain.delete(AppModel.planqueAccount)
        super.tearDown()
    }

    // MARK: The clients

    private func session() -> URLSession {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return URLSession(configuration: config)
    }

    private func client(_ signed: WindowBox<[String]>, approvalKey: Bool = true) -> KIFFClient {
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, token: "kiff_dev_x", session: session())
        kiff.tenant = "t_01"
        kiff.setupSigner = { m in signed.value.append("device:" + (String(decoding: m, as: UTF8.self).split(separator: "\n").first.map(String.init) ?? "")); return "dev" }
        if approvalKey {
            kiff.approvalSigner = { m in signed.value.append("approval:" + (String(decoding: m, as: UTF8.self).split(separator: "\n").first.map(String.init) ?? "")); return "app" }
        }
        return kiff
    }

    private func sent(_ method: String, _ path: String, host: String? = nil) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.path == path && (host == nil || $0.url?.host == host) }
    }

    private func json(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return object
    }

    func testTheWindowMessageIsKIFFsRequestWithTheWindowLast() {
        let message = String(decoding: KIFFClient.requestMessageWindow(tenant: "t_01", method: "POST", uri: "/v1/me/mandates", body: Data("{}".utf8),
                                                                       signedAt: "2026-11-05T11:00:00Z", window: win), as: UTF8.self)
        XCTAssertEqual(message.components(separatedBy: "\n"),
                       ["kiff.request.v2", "t_01", "POST", "/v1/me/mandates", "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a", "2026-11-05T11:00:00Z", win])
    }

    func testPlanquesWindowMessageIsItsRequestWithTheWindowLastAndNoneWithoutOne() {
        let base = URL(string: "https://planque.example/")!
        let body = Data("{}".utf8)
        let v2 = String(decoding: PlanqueClient.messageWindow(base: base, tenant: "t_01", method: "POST", uri: "/v1/accounts/t_01/grants/g1/approve",
                                                              body: body, signedAt: "2026-11-05T11:00:00Z", window: win), as: UTF8.self)
        XCTAssertEqual(Array(v2.components(separatedBy: "\n").prefix(5)), ["planque.request.v2", "https://planque.example", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve"])
        XCTAssertEqual(v2.components(separatedBy: "\n").last, win)
        let v1 = PlanqueClient.messageWindow(base: base, tenant: "t_01", method: "POST", uri: "/v1/accounts/t_01/grants/g1/approve", body: body, signedAt: "2026-11-05T11:00:00Z", window: nil)
        XCTAssertEqual(v1, PlanqueClient.message(base: base, tenant: "t_01", method: "POST", uri: "/v1/accounts/t_01/grants/g1/approve", body: body, signedAt: "2026-11-05T11:00:00Z"))
    }

    func testOpeningIsSignedByTheApprovalKeyWithKIFFsMessageAndHoldsTheWindow() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        let opened = try await kiff.openWindow(expires: "2026-11-05T11:05:00Z", nonce: "0123456789abcdef0123456789abcdef")
        XCTAssertEqual(signed.value, ["approval:kiff.request.v1"])
        let request = try XCTUnwrap(sent("POST", "/v1/me/window").first)
        XCTAssertTrue(request.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=app") ?? false)
        XCTAssertEqual(json(request) as NSDictionary, ["message": "kiff.window.v1", "expires": "2026-11-05T11:05:00Z", "nonce": "0123456789abcdef0123456789abcdef"])
        XCTAssertEqual(opened.id, win)
        XCTAssertEqual(kiff.window?.id, win)
        XCTAssertEqual(kiff.window?.words, "No fingerprint for the next 5 minutes")
    }

    func testReadingTheWindowIsLenient() async throws {
        let kiff = client(WindowBox([]))
        StubProtocol.responses["GET /v1/me/window"] = (200, #"{"window":{"id":"\#(win)","open":true,"words":"No fingerprint for the next 4 minutes","cap":"2026-10-28T09:15:00Z"},"words":"No fingerprint for the next 4 minutes"}"#)
        let read = try await kiff.readWindow()
        XCTAssertEqual(read.window, KIFFClient.ApprovalWindow(id: win, cap: "2026-10-28T09:15:00Z", open: true, words: "No fingerprint for the next 4 minutes"))
        XCTAssertEqual(read.words, "No fingerprint for the next 4 minutes")
        XCTAssertEqual(sent("GET", "/v1/me/window").first?.value(forHTTPHeaderField: "Authorization"), "Bearer kiff_dev_x")
        // A field of another shape is none; a window with no id isn't one; no window at all is none.
        let odd = try KIFFClient.decoder.decode(KIFFClient.WindowRead.self, from: Data(#"{"window":{"id":"w","open":"yes","words":5,"expires":1}}"#.utf8))
        XCTAssertEqual(odd.window, KIFFClient.ApprovalWindow(id: "w"))
        XCTAssertFalse(odd.window?.open ?? true)
        XCTAssertNil(try KIFFClient.decoder.decode(KIFFClient.WindowRead.self, from: Data(#"{"window":{"open":true}}"#.utf8)).window)
        XCTAssertNil(try KIFFClient.decoder.decode(KIFFClient.WindowRead.self, from: Data(#"{"window":null}"#.utf8)).window)
        XCTAssertNil(try KIFFClient.decoder.decode(KIFFClient.WindowRead.self, from: Data("{}".utf8)).window)
    }

    func testInsideAWindowWhatTheApprovalKeyWouldSignIsATapByTheDeviceKey() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        kiff.signsInWindow = true
        StubProtocol.responses["POST /v1/me/agent-drafts/d1/confirm"] = (200, #"{"id":"d1","agent_id":"refunds","status":"confirmed","version":"v3"}"#)
        StubProtocol.responses["PUT /v1/me/time-zone"] = (200, #"{"time_zone":"UTC"}"#)
        _ = try await kiff.confirmDraft(id: "d1", version: "v3")
        _ = try await kiff.setTimeZone("UTC")
        XCTAssertEqual(signed.value, ["device:kiff.request.v2", "device:kiff.request.v1"])
        let header = try XCTUnwrap(sent("POST", "/v1/me/agent-drafts/d1/confirm").first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertNotNil(header.range(of: "^t=[^,]+,v2=dev,w=\(win)$", options: .regularExpression), header)
        // What grants nothing is signed as before, never with the window.
        XCTAssertTrue(sent("PUT", "/v1/me/time-zone").first?.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=dev") ?? false)
    }

    /// Adding someone to a group is the approval key's even inside a held window (group changes B): KIFF
    /// would take a window-named signature on that route as the device key's.
    func testAddingSomeoneToAGroupIsNeverATapInTheWindow() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        kiff.signsInWindow = true
        StubProtocol.responses["PUT /v1/groups/grp_support/members/user_ana"] = (200, #"{"subject":"user_ana","role":"member"}"#)
        try await kiff.setGroupMember("grp_support", subject: "user_ana", role: "member")
        XCTAssertEqual(signed.value, ["approval:kiff.request.v1"])
        let header = try XCTUnwrap(sent("PUT", "/v1/groups/grp_support/members/user_ana").first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertFalse(header.contains(",w="), header)
    }

    /// Only the approval step that took the window signs in it: outside that step, a held window
    /// changes nothing, and the approval key signs as before.
    func testOutsideTheStepThatTookItTheApprovalKeySignsAsBefore() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        StubProtocol.responses["POST /v1/me/agent-drafts/d1/confirm"] = (200, #"{"id":"d1","agent_id":"refunds","status":"confirmed","version":"v3"}"#)
        _ = try await kiff.confirmDraft(id: "d1", version: "v3")
        XCTAssertEqual(signed.value, ["approval:kiff.request.v1"])
        XCTAssertFalse(sent("POST", "/v1/me/agent-drafts/d1/confirm").first?.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",w=") ?? true)
    }

    func testAnActThatTakesTheFingerprintEveryTimeIsSignedAgainByTheApprovalKeyAfterFaceIDAndTheWindowStays() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        kiff.signsInWindow = true
        kiff.windowReconfirm = { signed.value.append("face-id") }
        StubProtocol.responses["POST /v1/me/agent-drafts/d1/confirm"] = (403, #"{"error":"critical_key_required","detail":"This takes your fingerprint"}"#)
        StubProtocol.thenRespond["POST /v1/me/agent-drafts/d1/confirm"] = ["POST /v1/me/agent-drafts/d1/confirm": (200, #"{"id":"d1","agent_id":"refunds","status":"confirmed","version":"v3"}"#)]
        _ = try await kiff.confirmDraft(id: "d1", version: "v3")
        XCTAssertEqual(signed.value, ["device:kiff.request.v2", "face-id", "approval:kiff.request.v1"])
        XCTAssertEqual(kiff.window?.id, win)
    }

    /// KIFF refuses a window-signed act for another taf than the window's (`window_scope`): the approval key
    /// signs it again behind Face ID, once, and the window stays for its own taf.
    func testAnActOutsideTheWindowsTafIsSignedAgainByTheApprovalKeyAfterFaceID() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        kiff.signsInWindow = true
        kiff.windowReconfirm = { signed.value.append("face-id") }
        StubProtocol.responses["POST /v1/me/agent-drafts/d1/confirm"] = (403, #"{"error":"window_scope"}"#)
        StubProtocol.thenRespond["POST /v1/me/agent-drafts/d1/confirm"] = ["POST /v1/me/agent-drafts/d1/confirm": (200, #"{"id":"d1","agent_id":"refunds","status":"confirmed","version":"v3"}"#)]
        _ = try await kiff.confirmDraft(id: "d1", version: "v3")
        XCTAssertEqual(signed.value, ["device:kiff.request.v2", "face-id", "approval:kiff.request.v1"])
        XCTAssertEqual(kiff.window?.id, win)
    }

    func testAWindowThatEndedIsForgottenAndTheApprovalKeySignsAgainOnce() async throws {
        let signed = WindowBox<[String]>([])
        let kiff = client(signed)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        kiff.signsInWindow = true
        kiff.windowReconfirm = { signed.value.append("face-id") }
        StubProtocol.responses["POST /v1/me/agent-drafts/d1/confirm"] = (403, #"{"error":"window_required"}"#)
        do {
            _ = try await kiff.confirmDraft(id: "d1", version: "v3")
            XCTFail("a second refusal is the service's")
        } catch KIFFClient.KIFFError.server(let status, _, _) {
            XCTAssertEqual(status, 403)
        }
        XCTAssertEqual(signed.value, ["device:kiff.request.v2", "face-id", "approval:kiff.request.v1"])
        XCTAssertNil(kiff.window)
    }

    func testWithNoApprovalKeyARefusalInTheWindowKeepsKIFFsCodeAndSaysItInTheAppsWords() async {
        let kiff = client(WindowBox([]), approvalKey: false)
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        kiff.signsInWindow = true
        kiff.windowReconfirm = {}
        StubProtocol.responses["POST /v1/me/agent-drafts/d1/confirm"] = (403, #"{"error":"critical_key_required","detail":"This takes your fingerprint"}"#)
        do {
            _ = try await kiff.confirmDraft(id: "d1", version: "v3")
            XCTFail("refused")
        } catch let error as KIFFClient.KIFFError {
            XCTAssertEqual(error, .windowRefused(code: "critical_key_required"))
            // KIFF's `detail` is for the log: the person reads the app's own line.
            XCTAssertEqual(error.errorDescription, Words.Error.needsConfirmationFirst)
        } catch {
            XCTFail("\(error)")
        }
        XCTAssertEqual(KIFFClient.KIFFError.windowRefused(code: "window_required").errorDescription, Words.Error.approvalWindowEnded)
    }

    func testClosingIsDeviceSignedAndForgetsTheWindowWhateverKIFFAnswers() async {
        let kiff = client(WindowBox([]))
        kiff.window = KIFFClient.ApprovalWindow(id: win, open: true)
        StubProtocol.responses["POST /v1/me/window/\(win)/close"] = (503, "{}")
        try? await kiff.closeWindow(signedBy: { _ in "devclose" })
        XCTAssertNil(kiff.window)
        let header = sent("POST", "/v1/me/window/\(win)/close").first?.value(forHTTPHeaderField: "KIFF-Device-Signature") ?? ""
        XCTAssertTrue(header.contains(",v1=devclose"), header)
        XCTAssertEqual(sent("POST", "/v1/me/window/\(win)/close").first?.httpBody, Data("{}".utf8))
    }

    func testPlanqueSignsInTheWindowItIsGivenAndSaysWhenItEnded() async throws {
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.example")!, session: session())
        planque.tenant = "t_01"
        planque.deviceID = "dev_phone"
        planque.signer = { _ in "dev" }
        planque.window = win
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g1/approve"] = (403, #"{"error":"Your approval window has ended.","code":"window_required"}"#)
        do {
            _ = try await planque.approve(grantID: "g1", body: PlanqueClient.ApproveBody(digest: "d1", kiffProfile: nil))
            XCTFail("refused")
        } catch let error as PlanqueClient.PlanqueError {
            XCTAssertEqual(error, .windowRequired)
            // planque's `error` is for the log: the person reads the app's own line.
            XCTAssertEqual(error.errorDescription, Words.Error.approvalWindowEnded)
        }
        let header = sent("POST", "/v1/accounts/t_01/grants/g1/approve").first?.value(forHTTPHeaderField: "Planque-Device-Signature") ?? ""
        XCTAssertNotNil(header.range(of: "^t=[^,]+,v2=dev,w=\(win),d=dev_phone$", options: .regularExpression), header)
        XCTAssertNil(planque.window)
    }

    /// tafs cloud's hint of the key a call takes is read as sent, and another shape is none.
    func testTheAsksKeyHintIsReadLeniently() throws {
        func ask(_ key: String) throws -> TafsCloud.ApprovalDecision.Ask {
            try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(#"{"id":"ask_1","step":"connect","message":"x","reason":"r"\#(key)}"#.utf8))
        }
        XCTAssertEqual(try ask(#","key":"window""#).key, "window")
        XCTAssertEqual(try ask(#","key":"critical""#).key, "critical")
        XCTAssertNil(try ask("").key)
        XCTAssertNil(try ask(#","key":1"#).key, "another shape: none, never the ask unread")
        XCTAssertEqual(try ask(#","key":1"#).step, "connect")
    }

    // MARK: Approve on Coach's card

    private var askRoute: String { "POST /v1/tafs/taf-setup/components/connect-stripe/approval" }
    private var reportRoute: String { "POST /v1/tafs/taf-setup/components/connect-stripe/approval/ask_1" }
    private var approveRoute: String { "POST /v1/accounts/t_01/grants/g_01/approve" }
    private var connectMessage: String { "tafs.connect.v1|t_01|g_01|\(PlanqueTests.digest)" }

    private func ask(key: String?) -> String {
        let hint = key.map { #","key":"\#($0)""# } ?? ""
        return #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"\#(connectMessage)","reason":"Connect Stripe to Refunds"\#(hint),"planque":{"grant":"g_01","body":{"digest":"\#(PlanqueTests.digest)"}}}}"#
    }

    /// Signed in with the approval key KIFF holds, Connect apps set up, Setup's taf and a pending grant read.
    private func model(_ signer: TwoKeySigner, clock: @escaping () -> Date = Date.init) async -> AppModel {
        let session = self.session()
        Keychain.delete(AppModel.planqueAccount)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x", session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session)
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud, planque: planque, vendorSignIn: StubVendor(), clock: clock)
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        StubProtocol.responses["POST /v1/me/device/approval-key"] = (200, #"{"fingerprint":""# + KIFFClient.fingerprint(Self.ours) + #""}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        model.planqueSetUp(for: "t_01")
        await model.loadSetup()
        await model.refreshConnections()
        StubProtocol.responses[approveRoute] = (200, #"{"status":"connected"}"#)
        StubProtocol.responses[reportRoute] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        StubProtocol.sent = []
        return model
    }

    private func approveCard(_ model: AppModel) async throws {
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01","signs":{"card":false,"takes":"tap"}}"#)
        await model.approve(card, shown: model.grants.first?.digest, shownDraft: nil)
    }

    private func planqueHeaders() -> [String] {
        sent("POST", "/v1/accounts/t_01/grants/g_01/approve", host: "planque.test").compactMap { $0.value(forHTTPHeaderField: "Planque-Device-Signature") }
    }

    /// A computer's ask for a new sign-in, approved through `approveAsk`: its grant read by the ask's own digest, in the words
    /// that digest is of (French here, whatever this phone reads planque in), and its list alone; drawn; then sent as its own
    /// request, `connect-fresh`, naming the ask, with exactly the ask's bytes (no profile), signed by the approval key.
    /// Fails if `connect` refuses the ask, or if the yes goes by `connectFresh`, which names no ask.
    func testAComputersAskForANewSignInIsApprovedAsItsOwnRequestNamingTheAsk() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        XCTAssertTrue(model.sessionHasApprovalKey)
        let fresh = PlanqueTests.v2Grant().replacingOccurrences(of: #""status":"pending""#, with: #""reconnect":"fresh","status":"needs_reconnect""#)
        XCTAssertNotEqual(fresh, PlanqueTests.v2Grant())
        let digest = PlanqueTests.v2Digest
        StubProtocol.responses["GET /v1/accounts/t_01/grants?grant=g_02&digest=\(digest)"] = (200, #"{"grants":[\#(fresh)]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_02"] = (200, String(fresh.dropLast()) + #","fresh_moves":[{"id":"g_02","taf":"Books"},{"id":"g_05","taf":"Refunds"}]}"#)
        let moves = [FreshMove(id: "g_02", taf: "Books"), FreshMove(id: "g_05", taf: "Refunds")]
        let body = #"{"digest":"\#(digest)","with_sha256":"\#(FreshMoves.sha256(moves))"}"#
        let sha = SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined()
        let quoted = body.replacingOccurrences(of: "\"", with: "\\\"")
        let ask = #"{"id":"ask_f","status":"open","computer":"dev_mac","computer_name":"Studio Mac","method":"POST","url":"https://planque.test/v1/accounts/t_01/grants/g_02/connect-fresh","body":"\#(quoted)","body_sha256":"\#(sha)","expires_at":"2099-12-15T15:00:00Z"}"#
        StubProtocol.responses["GET /v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"] = (200, #"{"asks":[\#(ask)]}"#)
        await model.loadAsks()
        guard case .fresh(let drawn, let drawnMoves)? = model.askFrames["ask_f"] else { return XCTFail("drawn from the words its digest is of") }
        XCTAssertEqual(drawn.id, "g_02")
        XCTAssertEqual(drawnMoves, moves)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_02/connect-fresh"] = (200, #"{"status":"connected"}"#)
        StubProtocol.sent = []
        _ = await model.approveAsk(model.asks[0], reason: "Approve")
        let sentFresh = try XCTUnwrap(sent("POST", "/v1/accounts/t_01/grants/g_02/connect-fresh", host: "planque.test").last,
                                      model.askError ?? model.lastError ?? "nothing sent")
        XCTAssertEqual(sentFresh.value(forHTTPHeaderField: Asks.header), "ask_f", "the yes names the ask, so KIFF closes it")
        XCTAssertEqual(sentFresh.httpBody, Data(body.utf8), "exactly the ask's bytes")
        XCTAssertTrue(sent("POST", "/v1/accounts/t_01/grants/g_02/approve", host: "planque.test").isEmpty, "never an approve for it")
    }

    func testAWindowAskOpensAWindowWithOneFaceIDAndTheConnectionGoesAsATap() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        XCTAssertTrue(model.sessionHasApprovalKey)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened.replacingOccurrences(of: "5 minutes", with: "4 minutes"))
        try await approveCard(model)
        // One Face ID, over exactly the message tafs cloud named: the window's.
        XCTAssertEqual(signer.currentPrompted, [connectMessage], model.cardNotes["connect-stripe"] ?? "")
        let opening = try XCTUnwrap(sent("POST", "/v1/me/window").first)
        XCTAssertEqual(json(opening)["message"] as? String, "kiff.window.v1")
        XCTAssertEqual((json(opening)["nonce"] as? String)?.count, 32)
        XCTAssertEqual(json(opening)["agent"] as? String, "refunds", "the window is held to the agent the step is for: the grant request's, not Setup's")
        XCTAssertNotNil(json(opening)["expires"] as? String)
        XCTAssertTrue(opening.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=approval") ?? false, "opened by the approval key")
        // planque's approve goes as a tap: the device key, with the window's id.
        let header = try XCTUnwrap(planqueHeaders().first)
        XCTAssertTrue(header.contains(",v2=current,w=\(win),d="), header)
        XCTAssertTrue(signer.current.contains { $0.hasPrefix("planque.request.v2\n") && $0.hasSuffix("\n" + win) })
        // The report is signed as it always was (v1), and KIFF's words for the next tap are read again.
        let report = try XCTUnwrap(sent("POST", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").first)
        XCTAssertTrue(report.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=current") ?? false)
        XCTAssertEqual(json(report)["result"] as? String, "connected")
        XCTAssertEqual(model.windowWords, "No fingerprint for the next 4 minutes")
        // Nothing of the step stays in the window.
        XCTAssertNil(model.planque.window)
        XCTAssertFalse(model.kiff.signsInWindow)
        XCTAssertNil(model.kiff.windowReconfirm)
    }

    /// planque's re-ask of Setup's reads, approved on Coach's card through tafs cloud's `connect` step over the re-ask's digest:
    /// Face ID over exactly that message, never a window, and planque's approve signed by the approval key itself (a v1), with
    /// the person's picks and KIFF's `kinds_said` when there are some. The device key never signs it.
    func testAReaskIsApprovedThroughTheConnectStepByTheApprovalKeyNeverAWindow() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        XCTAssertTrue(model.sessionHasApprovalKey)
        let reaskDigest = "sha256:aa"
        let connected = String(PlanqueTests.grantJSONFor(status: "connected").dropLast()) + #","setup_reads_ask":{"tools":["wiki.page"],"digest":"\#(reaskDigest)"}}"#
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(connected)]}"#)
        await model.refreshConnections()
        let grant = try XCTUnwrap(model.grants.first)
        XCTAssertEqual(grant.reask?.digest, reaskDigest)
        let card = #"{"id":"setup-reads-g_01","lines":["Read a page"],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}"#
        StubProtocol.responses["GET /v1/me/setup-reads/preview?grant=g_01&tool=wiki.page"] = (200, card)
        StubProtocol.responses["GET /v1/me/setup-reads/preview?grant=g_01&tool=wiki.page&kind=wiki.page%3Aread"] = (200,
            #"{"id":"setup-reads-g_01","kinds_said":"sha256:bb","lines":["You said “Read a page” only reads."],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}"#)
        await model.loadReask(grant)
        let message = "tafs.connect.v1|t_01|g_01|\(reaskDigest)"
        // tafs cloud hints a tap: a re-ask takes Face ID all the same.
        StubProtocol.responses[askRoute] = (200, #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"\#(message)","reason":"Let Setup read Stripe again","key":"window","planque":{"grant":"g_01","body":{"digest":"\#(reaskDigest)"}}}}"#)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        let component = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01","signs":{"card":false,"takes":"tap"}}"#)
        // The person says the tool only reads; KIFF's preview with it comes before Approve signs.
        let shown = try XCTUnwrap(model.reaskCards["g_01"])
        model.pickKinds(["wiki.page": .read], for: shown)
        for _ in 0..<200 where model.kindPreviews["reask:g_01@\(reaskDigest)"] == nil { try await Task.sleep(nanoseconds: 10_000_000) }
        StubProtocol.sent = []
        await model.approve(component, shown: reaskDigest, shownDraft: nil)
        XCTAssertEqual(signer.currentPrompted, [message], model.cardNotes["connect-stripe"] ?? "one Face ID, over the re-ask's message")
        XCTAssertTrue(sent("POST", "/v1/me/window").isEmpty, "no window for a re-ask")
        let approve = try XCTUnwrap(sent("POST", "/v1/accounts/t_01/grants/g_01/approve", host: "planque.test").first)
        let header = approve.value(forHTTPHeaderField: "Planque-Device-Signature") ?? ""
        XCTAssertTrue(header.contains(",v1=approval"), "signed by the approval key: \(header)")
        XCTAssertFalse(header.contains("=current"), "never the device key")
        XCTAssertEqual(json(approve)["digest"] as? String, reaskDigest)
        XCTAssertEqual(json(approve)["kinds"] as? [String: String], ["wiki.page": "read"])
        XCTAssertEqual(json(approve)["kinds_said"] as? [String: String], ["setup-reads-g_01": "sha256:bb"])
        XCTAssertTrue(signer.approval.contains { $0.hasPrefix("planque.request.v1\n") })
        // The report tells Coach what happened, device-signed (v1), as every report: tafs cloud answers "approved" only on
        // KIFF's own record of the read Card issued at this digest, never on the report's word.
        let report = try XCTUnwrap(sent("POST", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").first)
        XCTAssertTrue(report.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=current") ?? false, "the report is the device's")
        XCTAssertEqual(json(report)["result"] as? String, "connected")
    }

    /// A re-ask with no picks takes Face ID and the approval key all the same: no window, a v1 by the approval key, and the
    /// body the digest alone.
    func testAReaskWithNoPicksIsApprovedByTheApprovalKeyWithItsDigestAlone() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        let connected = String(PlanqueTests.grantJSONFor(status: "connected").dropLast()) + #","setup_reads_ask":{"tools":["wiki.page"],"digest":"sha256:aa"}}"#
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(connected)]}"#)
        await model.refreshConnections()
        StubProtocol.responses["GET /v1/me/setup-reads/preview?grant=g_01&tool=wiki.page"] = (200,
            #"{"id":"setup-reads-g_01","lines":["Read a page"],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}"#)
        await model.loadReask(try XCTUnwrap(model.grants.first))
        let message = "tafs.connect.v1|t_01|g_01|sha256:aa"
        StubProtocol.responses[askRoute] = (200, #"{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"\#(message)","reason":"Let Setup read Stripe again","key":"window","planque":{"grant":"g_01","body":{"digest":"sha256:aa"}}}}"#)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.sent = []
        let component = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01","signs":{"card":false,"takes":"tap"}}"#)
        await model.approve(component, shown: "sha256:aa", shownDraft: nil)
        XCTAssertEqual(signer.currentPrompted, [message], model.cardNotes["connect-stripe"] ?? "one Face ID, picks or none")
        XCTAssertTrue(sent("POST", "/v1/me/window").isEmpty, "no window for a re-ask, picks or none")
        let approve = try XCTUnwrap(sent("POST", "/v1/accounts/t_01/grants/g_01/approve", host: "planque.test").first)
        let header = approve.value(forHTTPHeaderField: "Planque-Device-Signature") ?? ""
        XCTAssertTrue(header.contains(",v1=approval"), "signed by the approval key: \(header)")
        XCTAssertFalse(header.contains("=current"), "never the device key")
        XCTAssertEqual(String(decoding: approve.httpBody ?? Data(), as: UTF8.self), #"{"digest":"sha256:aa"}"#)
        let report = try XCTUnwrap(sent("POST", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").first)
        XCTAssertTrue(report.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=current") ?? false, "the report is the device's")
        XCTAssertEqual(json(report)["result"] as? String, "connected")
    }

    func testASecondWindowAskInsideTheWindowAsksNoFaceID() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        try await approveCard(model)
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, 1)
        XCTAssertEqual(sent("POST", "/v1/me/window").count, 1)
        XCTAssertEqual(planqueHeaders().filter { $0.contains(",w=\(win),") }.count, 2)
    }

    func testPlanqueSayingTheWindowEndedOpensANewOneAndTriesOnceMore() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        StubProtocol.responses[approveRoute] = (403, #"{"error":"Your approval window has ended.","code":"window_required"}"#)
        StubProtocol.thenRespond[approveRoute] = [approveRoute: (200, #"{"status":"connected"}"#)]
        try await approveCard(model)
        XCTAssertEqual(sent("POST", "/v1/me/window").count, 2)
        XCTAssertEqual(signer.currentPrompted.count, 2)
        XCTAssertEqual(planqueHeaders().count, 2)
        XCTAssertEqual(json(sent("POST", "/v1/tafs/taf-setup/components/connect-stripe/approval/ask_1").first)["result"] as? String, "connected")
    }

    func testAKIFFWithoutWindowsLeavesTheStepAsItWas() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (404, #"{"error":"not_found"}"#)
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted, [connectMessage], "Face ID, as before")
        let header = try XCTUnwrap(planqueHeaders().first)
        XCTAssertTrue(header.contains(",v1=") && !header.contains(",w="), header)
        XCTAssertNil(model.windowWords)
        XCTAssertNil(model.kiff.window)
    }

    func testAnAskWithNoHintOrACriticalOneOpensNoWindow() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        for key in [nil, "critical"] {
            StubProtocol.responses[askRoute] = (200, ask(key: key))
            try await approveCard(model)
        }
        XCTAssertTrue(sent("POST", "/v1/me/window").isEmpty)
        XCTAssertEqual(signer.currentPrompted.count, 2, "Face ID each time")
        XCTAssertTrue(planqueHeaders().allSatisfy { !$0.contains(",w=") })
    }

    /// A window is used only on a card that says Approve is a tap: one whose line still says Face ID is asked (no
    /// `signs.takes`, or `fingerprint`) asks it, even while this phone holds a window and tafs cloud's ask says
    /// "window" (the owner's emulator pass, 21 Nov: Approve never approves without the Face ID it promised).
    func testACardThatPromisesFaceIDAsksItEvenInsideAWindow() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        try await approveCard(model)
        XCTAssertNotNil(model.kiff.window)
        for marks in [#""signs":{"card":false}"#, #""signs":{"card":false,"takes":"fingerprint"}"#] {
            let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01",\#(marks)}"#)
            await model.approve(card, shown: model.grants.first?.digest, shownDraft: nil)
        }
        XCTAssertEqual(signer.currentPrompted.count, 3, "Face ID for the tap card's window, then for each card that promised it")
        XCTAssertEqual(planqueHeaders().filter { $0.contains(",w=") }.count, 1, "only the tap card went in the window")
    }

    /// A critical ask while a window is held still takes Face ID, and signs outside the window.
    func testACriticalAskInsideAWindowStillTakesFaceID() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        try await approveCard(model)
        XCTAssertNotNil(model.kiff.window)
        StubProtocol.responses[askRoute] = (200, ask(key: "critical"))
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, 2)
        XCTAssertFalse(planqueHeaders().last?.contains(",w=") ?? true)
    }

    /// No approval key KIFF holds (a phone with none): no window is opened, and Face ID asks as before.
    func testWithoutTheApprovalKeyNoWindowIsOpened() async throws {
        let signer = FaceIDSigner()
        let session = self.session()
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x", session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: session),
                             planque: PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session), vendorSignIn: StubVendor())
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(Self.setupJSON)}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, #"{"devices":[{"id":"dev_phone01","this_device":true}]}"#)
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "pending"))]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        model.planqueSetUp(for: "t_01")
        await model.loadSetup()
        await model.refreshConnections()
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses[approveRoute] = (200, #"{"status":"connected"}"#)
        StubProtocol.responses[reportRoute] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        try await approveCard(model)
        XCTAssertFalse(model.sessionHasApprovalKey)
        XCTAssertTrue(sent("POST", "/v1/me/window").isEmpty)
        XCTAssertEqual(signer.prompts, [connectMessage])
    }

    // MARK: The direct connect: Connect apps, Connect again, an approval card's Connect

    private func directConnect(_ model: AppModel) async -> PlanqueClient.Grant? {
        await model.connect(grantID: "g_01", shown: model.grants.first?.digest)
    }

    /// A connection planque failed can't be approved: the line under the card is planque's words for its state, or the app's
    /// own "Not connected", never planque's English `reason` (as Android's `aFailedGrantsReasonNeverReachesThePerson`).
    func testAFailedGrantsReasonNeverReachesThePerson() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        let reason = "KIFF answered 403: approval_refused (profile_not_approved)"
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "failed", reason: reason, statusWords: "Échec"))]}"#)
        let failed = await directConnect(model)
        XCTAssertNil(failed)
        XCTAssertEqual(model.lastError, "Échec")
        StubProtocol.responses["GET /v1/accounts/t_01/grants"] = (200, #"{"grants":[\#(PlanqueTests.grantJSONFor(status: "failed", reason: reason))]}"#)
        let again = await directConnect(model)
        XCTAssertNil(again)
        XCTAssertEqual(model.lastError, Words.Coach.Shape.notConnected)
        for word in ["KIFF", "403", "approval_refused", "profile_not_approved"] {
            XCTAssertFalse(model.lastError?.contains(word) ?? false, word)
        }
        XCTAssertTrue(signer.currentPrompted.isEmpty, "nothing to sign for a connection that can't be approved")
    }

    /// As Android's (tafs#1272): the connection's own Face ID opens KIFF's window with the approval key, and planque's
    /// approve goes as a tap in it, never as a windowless v1. The window is closed once the connection is done.
    func testTheDirectConnectApprovesInItsOwnWindow() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        let connected = await directConnect(model)
        XCTAssertNotNil(connected, model.lastError ?? "")
        XCTAssertEqual(signer.currentPrompted, [connectMessage], "one Face ID, naming the grant")
        let opening = try XCTUnwrap(sent("POST", "/v1/me/window").first)
        XCTAssertTrue(opening.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=approval") ?? false, "opened by the approval key")
        let header = try XCTUnwrap(planqueHeaders().first)
        XCTAssertTrue(header.contains(",v2=current,w=\(win),d="), header)
        XCTAssertNil(model.planque.window, "the window is on for planque's call alone")
        XCTAssertFalse(model.kiff.signsInWindow)
        try await waitFor { !self.closes().isEmpty }
        XCTAssertEqual(closes().count, 1, "the connection's window is closed when it's done")
    }

    /// planque holds a new sign-in for its person's yes over the account it landed on (`fresh_landed`): nothing is connected
    /// then. The account, its mode and what comes back are drawn before a second Face ID; Not this account sends nothing; Yes
    /// signs this phone's own hash of what it drew on `connect-landed`. A list planque hashed otherwise draws no sheet at all.
    func testALandedSignInIsShownBeforeItsYesAndTheYesSignsItsOwnHash() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        let hash = "29cf201d55058b4621643d8ed8638656fe88543447ef27eb0bebfeac5bf01602"
        func held(_ landedSHA256: String) -> String {
            var json = PlanqueTests.grantJSONFor(status: "signed_in", signedIn: true)
            let landed = #""fresh_landed":{"account_name":"Demo Shop","vendor_account":"acct_1Synthetic0A","mode":"test","list":[{"id":"grt_a1","taf":"Office pens buyer"}],"landed_sha256":"\#(landedSHA256)","until":"2027-01-01T10:15:00Z"},"#
            json.insert(contentsOf: landed, at: json.index(after: json.startIndex))
            return json
        }
        let landedRoute = "/v1/accounts/t_01/grants/g_01/connect-landed"
        StubProtocol.responses[approveRoute] = (200, #"{"status":"signed_in","confirm":"c_1"}"#)
        StubProtocol.responses["POST /v1/accounts/t_01/grants/g_01/confirm"] = (200, held(hash))
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, held(hash))
        StubProtocol.responses["POST \(landedRoute)"] = (200, #"{"status":"connected"}"#)

        // Not this account: nothing is sent, nothing is connected.
        let refused = Task { await self.directConnect(model) }
        try await waitFor { model.landedAsk != nil }
        let ask = try XCTUnwrap(model.landedAsk)
        XCTAssertEqual(LandedAccountSheet.accountName(ask.view), "Demo Shop")
        XCTAssertEqual(ask.view.list.map(\.taf), ["Office pens buyer"])
        let promptsBefore = signer.currentPrompted.count
        model.answerLandedAsk(false)
        let none = await refused.value
        XCTAssertNil(none)
        XCTAssertNil(model.landedAsk)
        XCTAssertTrue(sent("POST", landedRoute).isEmpty, "Not this account sends nothing")
        XCTAssertEqual(signer.currentPrompted.count, promptsBefore, "and asks no second Face ID")

        // Yes: a second Face ID, then this phone's own hash on connect-landed.
        let yes = Task { await self.directConnect(model) }
        try await waitFor { model.landedAsk != nil }
        let beforeYes = signer.currentPrompted.count
        model.answerLandedAsk(true)
        let connected = await yes.value
        XCTAssertNotNil(connected, model.lastError ?? "")
        XCTAssertEqual(signer.currentPrompted.count, beforeYes + 1, "the yes asks Face ID again")
        let post = try XCTUnwrap(sent("POST", landedRoute).last)
        let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: post.httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(body["landed_sha256"] as? String, hash)

        // A hash planque worked out over something else: no sheet, nothing sent, and the person reads it again.
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, held(String(repeating: "0", count: 64)))
        let count = sent("POST", landedRoute).count
        let other = await directConnect(model)
        XCTAssertNil(other)
        XCTAssertEqual(sent("POST", landedRoute).count, count)
        XCTAssertEqual(model.lastError, Words.Connect.landedChanged)
    }

    /// A computer's landed yes is drawn on this phone only as its own read has it: the approve body the ask carries byte for byte
    /// this phone's own, and its own hash of the account, mode and list it read alone the ask's. Any other hash, an account it
    /// can't draw, another account's tenant, or no read at all: no frame, Decline only.
    func testAComputersLandedAskIsDrawnOnlyWhenItsHashIsThisPhonesOwn() async throws {
        let model = await model(TwoKeySigner())
        // Read as the app reads it, so its digest is checked over the bytes planque sent.
        StubProtocol.responses["GET /v1/accounts/t_01/grants/g_01"] = (200, PlanqueTests.grantJSONFor(status: "signed_in", signedIn: true))
        let read = try await model.planque.grantAlone("g_01", signedBy: { _ in "sig" })
        let grant = try XCTUnwrap(read)
        XCTAssertTrue(grant.digestMatches)
        let approve = try XCTUnwrap(String(data: try PlanqueClient.askedApproveBody(grant), encoding: .utf8))
        let view = FreshLandedView(accountName: "Demo Shop", vendorAccount: "acct_1Synthetic0A", mode: "test",
                                   list: [FreshMove(id: "grt_a1", taf: "Office pens buyer")],
                                   landedSHA256: "29cf201d55058b4621643d8ed8638656fe88543447ef27eb0bebfeac5bf01602", until: nil)
        func ask(_ landed: String) -> Ask {
            let body = String(approve.dropLast()) + #","landed_sha256":"\#(landed)"}"#
            return Ask(id: "a", method: "POST", url: "https://planque.test/v1/accounts/t_01/grants/g_01/connect-landed", body: body,
                       bodySha256: SHA256.hash(data: Data(body.utf8)).map { String(format: "%02x", $0) }.joined())
        }
        let right = ask(view.landedSHA256)
        XCTAssertNotNil(Asks.landedParts(right.body), "the ask's body reads as a landed yes")
        let framed = try XCTUnwrap(AppModel.landedAskFrame(grant, view: view, ask: right, tenant: "t_01", own: "t_01"))
        XCTAssertEqual(framed.1, view)
        XCTAssertNil(AppModel.landedAskFrame(grant, view: view, ask: ask(String(repeating: "0", count: 64)), tenant: "t_01", own: "t_01"), "another hash")
        XCTAssertNil(AppModel.landedAskFrame(grant, view: nil, ask: right, tenant: "t_01", own: "t_01"), "nothing read alone")
        var moved = view
        moved.list = [FreshMove(id: "grt_a1", taf: "Another taf")]
        XCTAssertNil(AppModel.landedAskFrame(grant, view: moved, ask: right, tenant: "t_01", own: "t_01"), "a list that moved")
        XCTAssertNil(AppModel.landedAskFrame(grant, view: view, ask: right, tenant: "t_02", own: "t_01"), "another account's")
        // Each way it ends without an Approve has its own words: the hold ran out, else what was read changed or doesn't match.
        var ran = view
        ran.until = Date(timeIntervalSince1970: 100)
        XCTAssertNil(AppModel.landedAskFrame(grant, view: ran, ask: right, tenant: "t_01", own: "t_01", now: Date(timeIntervalSince1970: 200)),
                     "a hold past its end draws no Approve, even with the right hash")
        XCTAssertEqual(AppModel.landedAskWhy(ran, now: Date(timeIntervalSince1970: 200)), Words.Connect.landedExpired)
        XCTAssertEqual(AppModel.landedAskWhy(moved, now: Date(timeIntervalSince1970: 200)), Words.Connect.landedChanged)
        XCTAssertEqual(AppModel.landedAskWhy(nil, now: Date()), Words.Connect.landedChanged, "planque no longer holds it")
        XCTAssertNotEqual(Words.Connect.landedChanged, Words.Approval.digestUnchecked)
    }

    /// The landed sheet's mode line and planque's refusals, in the shared words.
    func testTheLandedModeLineAndRefusalsAreTheSharedWords() {
        XCTAssertEqual(AppModel.landedModeLine("live"), Words.Connect.landedModeLive)
        XCTAssertEqual(AppModel.landedModeLine("test"), Words.Connect.landedModeTest)
        XCTAssertNil(AppModel.landedModeLine("none"), "an app without modes says nothing")
        XCTAssertEqual(AppModel.landedModeLine("unread"), Words.Connect.landedModeUnread)
        XCTAssertEqual(AppModel.landedModeLine("sandbox"), Words.Connect.landedModeUnread, "a mode this app doesn't know is never read as test")
        XCTAssertEqual(AppModel.landedRefusal("fresh_landed_expired", app: "Stripe"), Words.Connect.landedExpired)
        XCTAssertEqual(AppModel.landedRefusal("fresh_landed_unnamed", app: "Stripe"), Words.Connect.landedUnnamed(app: "Stripe"))
        XCTAssertEqual(AppModel.landedRefusal("fresh_landed_changed", app: "Stripe"), Words.Connect.landedChanged)
        let view = FreshLandedView(accountName: " ", vendorAccount: "acct_1", mode: "none", list: [], landedSHA256: "", until: nil)
        XCTAssertEqual(LandedAccountSheet.accountName(view), "acct_1", "no name given: the id it binds")
    }

    /// A window held from Coach's step is closed first, and the connection opens its own behind its own Face ID.
    func testAWindowHeldFromBeforeIsClosedFirst() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        try await approveCard(model)
        XCTAssertNotNil(model.kiff.window)
        StubProtocol.sent = []
        _ = await directConnect(model)
        let windowPosts = StubProtocol.sent.filter { $0.httpMethod == "POST" && ($0.url?.path.hasPrefix("/v1/me/window") ?? false) }.compactMap { $0.url?.path }
        XCTAssertEqual(windowPosts.first, "/v1/me/window/\(win)/close", "the held window is closed first")
        XCTAssertTrue(windowPosts.contains("/v1/me/window"), "then the connection opens its own")
        XCTAssertEqual(signer.currentPrompted.count, 2, "the connection's own Face ID, not a tap in the old window")
    }

    /// KIFF refusing the window (an unsigned or device-key open, `approval_key_required`) stops the connection:
    /// nothing reaches planque, so a refused open never becomes a windowless v1 approve.
    func testARefusedWindowOpenSendsNothingToPlanque() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses["POST /v1/me/window"] = (403, #"{"error":"approval_key_required","code":"approval_key_required"}"#)
        let connected = await directConnect(model)
        XCTAssertNil(connected)
        XCTAssertNotNil(model.lastError)
        XCTAssertTrue(planqueHeaders().isEmpty, "no approve, in a window or not")
        XCTAssertTrue(sent("POST", "/v1/accounts/t_01/grants/g_01/confirm", host: "planque.test").isEmpty)
    }

    /// A KIFF without windows (404): the connection goes as it did, with Face ID and a v1 approve.
    func testWithAKIFFWithoutWindowsTheDirectConnectGoesAsBefore() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses["POST /v1/me/window"] = (404, #"{"error":"not_found"}"#)
        let connected = await directConnect(model)
        XCTAssertNotNil(connected, model.lastError ?? "")
        let header = try XCTUnwrap(planqueHeaders().first)
        XCTAssertTrue(header.contains(",v1=") && !header.contains(",w="), header)
        XCTAssertTrue(closes().isEmpty)
    }

    /// planque says the window ended before it did anything: one more Face ID opens a new window, and only that call
    /// is made again, in it.
    func testPlanqueSayingTheWindowEndedOnADirectConnectOpensANewOneAndTriesOnceMore() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses[approveRoute] = (403, #"{"error":"Your approval window has ended.","code":"window_required"}"#)
        StubProtocol.thenRespond[approveRoute] = [approveRoute: (200, #"{"status":"connected"}"#)]
        let connected = await directConnect(model)
        XCTAssertNotNil(connected, model.lastError ?? "")
        XCTAssertEqual(sent("POST", "/v1/me/window").count, 2)
        XCTAssertEqual(signer.currentPrompted.count, 2)
        XCTAssertEqual(planqueHeaders().count, 2)
        XCTAssertTrue(planqueHeaders().allSatisfy { $0.contains(",w=\(win),") })
    }

    /// The Face ID for the new window is refused: it stops there, with nothing sent again and no window left.
    func testARefusedFaceIDForTheNewWindowStopsThereWithNothingSentAgain() async throws {
        let signer = TwoKeySigner()
        signer.currentRefusedFrom = 1
        let model = await model(signer)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses[approveRoute] = (403, #"{"error":"Your approval window has ended.","code":"window_required"}"#)
        let connected = await directConnect(model)
        XCTAssertNil(connected)
        XCTAssertEqual(planqueHeaders().count, 1, "the approve is sent once")
        XCTAssertEqual(sent("POST", "/v1/me/window").count, 1, "no second window")
        XCTAssertNil(model.kiff.window)
        XCTAssertNil(model.planque.window)
    }

    /// planque says the window ended, and KIFF won't open a new one: it stops, and the call is never made again
    /// without a window.
    func testWhenKIFFOpensNoNewWindowTheCallIsNotMadeAgainWithoutOne() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.thenRespond["POST /v1/me/window"] = ["POST /v1/me/window": (404, #"{"error":"not_found"}"#)]
        StubProtocol.responses[approveRoute] = (403, #"{"error":"Your approval window has ended.","code":"window_required"}"#)
        let connected = await directConnect(model)
        XCTAssertNil(connected)
        XCTAssertEqual(planqueHeaders().count, 1, "no windowless approve after it")
        XCTAssertTrue(planqueHeaders().allSatisfy { $0.contains(",w=\(win),") })
    }

    // MARK: Closed, dropped, expired

    private func waitFor(_ condition: @MainActor () -> Bool) async throws {
        for _ in 0..<200 where !condition() { try await Task.sleep(nanoseconds: 10_000_000) }
    }

    private func closes() -> [URLRequest] { sent("POST", "/v1/me/window/\(win)/close") }
    private func renews() -> [URLRequest] { sent("POST", "/v1/me/window/\(win)/renew") }

    /// The fingerprint session outlasts leaving the app (a vendor's sign-in page, the share sheet, a call), as on Android:
    /// back on screen, the window is read again and the next approval is a tap. Only the screen locking (or KIFF's clock)
    /// closes it, at once.
    func testTheWindowStaysWhenTheAppLeavesAndClosesAtOnceWhenTheScreenLocks() async throws {
        let signer = TwoKeySigner()
        let now = WindowBox(Date(timeIntervalSince1970: 1_800_000_000))
        let model = await model(signer, clock: { now.value })
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        StubProtocol.responses["POST /v1/me/window/\(win)/close"] = (200, #"{"window":{"id":"\#(win)","open":false}}"#)
        try await approveCard(model)
        // The window asked for runs five minutes from the Face ID, by this phone's clock.
        XCTAssertEqual(json(sent("POST", "/v1/me/window").first)["expires"] as? String, "2027-01-15T08:05:00Z")

        // Away and back (a vendor's page): nothing is closed, KIFF's words are read again, and the next approval is a tap.
        model.cameToForeground()
        try await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertTrue(closes().isEmpty, "leaving the app closes nothing")
        XCTAssertNotNil(model.kiff.window)
        XCTAssertNotNil(model.windowWords(forTaf: "taf-setup"))
        let prompted = signer.currentPrompted.count
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, prompted, "a tap in the window still held")

        // The screen locks: closed at once, device-signed, and its words go before KIFF answers.
        model.screenLocked()
        XCTAssertNil(model.windowWords)
        XCTAssertNil(model.windowTaf)
        XCTAssertNil(model.windowWords(forTaf: "taf-setup"))
        try await waitFor { self.closes().count == 1 && model.windowWords == nil }
        let closed = try XCTUnwrap(closes().first)
        XCTAssertTrue(closed.value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=current") ?? false)
        XCTAssertNil(model.kiff.window)

        // Back on screen after the lock, nothing is held: the next approval takes Face ID again.
        model.cameToForeground()
        let before = signer.currentPrompted.count
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, before + 1)
    }

    /// Using the app renews the window held (the fingerprint session: five minutes from the last use, no cap), device-signed,
    /// at most every 30 seconds; a window KIFF says has ended is forgotten, its words with it. Fails when the pacing goes
    /// (plant: the 30-second check in `usedApp`).
    func testUsingTheAppRenewsTheWindowAtMostEveryThirtySeconds() async throws {
        let signer = TwoKeySigner()
        let now = WindowBox(Date(timeIntervalSince1970: 1_800_000_000))
        let model = await model(signer, clock: { now.value })
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        StubProtocol.responses["POST /v1/me/window/\(win)/renew"] = (200, windowOpened)
        try await approveCard(model)
        model.usedApp()
        try await waitFor { self.renews().count == 1 }
        XCTAssertTrue(renews()[0].value(forHTTPHeaderField: "KIFF-Device-Signature")?.contains(",v1=current") ?? false, "device-signed")
        model.usedApp()
        try await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(renews().count, 1, "at most every 30 seconds")
        XCTAssertNotNil(model.kiff.window)

        // A renewal KIFF answers with new words: those are drawn, not the opening's.
        now.value = now.value.addingTimeInterval(31)
        StubProtocol.responses["POST /v1/me/window/\(win)/renew"] = (200, windowOpened.replacingOccurrences(of: "No fingerprint for the next 5 minutes", with: "No Face ID until 10:05"))
        model.usedApp()
        try await waitFor { self.renews().count == 2 && model.windowWords == "No Face ID until 10:05" }
        XCTAssertNotNil(model.kiff.window)

        // Past 30 seconds the next touch renews again; KIFF says the window ended: it's forgotten, and its words go.
        now.value = now.value.addingTimeInterval(31)
        StubProtocol.responses["POST /v1/me/window/\(win)/renew"] = (409, #"{"error":"window_required"}"#)
        model.usedApp()
        try await waitFor { self.renews().count == 3 && model.kiff.window == nil }
        XCTAssertNil(model.windowWords)
        XCTAssertTrue(closes().isEmpty, "nothing closed: KIFF ended it")
        // The next approval asks for Face ID again: no tap in a window KIFF ended.
        let prompted = signer.currentPrompted.count
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, prompted + 1)

        // A 200 that answers the window closed: forgotten too, never kept as held.
        now.value = now.value.addingTimeInterval(31)
        StubProtocol.responses["POST /v1/me/window/\(win)/renew"] = (200, windowOpened.replacingOccurrences(of: #""open":true"#, with: #""open":false"#))
        model.usedApp()
        try await waitFor { self.renews().count == 4 && model.kiff.window == nil }
        XCTAssertNil(model.windowWords)
        StubProtocol.responses["POST /v1/me/window/\(win)/renew"] = (200, windowOpened)
        try await approveCard(model)
        XCTAssertNotNil(model.kiff.window, "a window held again, for sign-out")

        // Signed out, a touch renews nothing: the window is the session's.
        now.value = now.value.addingTimeInterval(31)
        await model.signOut()
        let before = renews().count
        model.usedApp()
        try await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertEqual(renews().count, before, "nothing after sign-out")
    }

    /// The window is the taf's whose step opened it: that taf's next step is a tap,
    /// and its card says so; another taf's card names Face ID, and its step closes the window and takes Face ID,
    /// which opens that taf's own.
    func testAnotherTafsStepClosesTheWindowAndTakesFaceID() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        StubProtocol.responses["POST /v1/me/window/\(win)/close"] = (200, #"{"window":{"id":"\#(win)","open":false}}"#)
        try await approveCard(model)
        XCTAssertEqual(model.windowTaf, "taf-setup")
        XCTAssertEqual(model.windowWords(forTaf: "taf-setup"), "No fingerprint for the next 5 minutes")
        XCTAssertNil(model.windowWords(forTaf: "taf-other"))
        XCTAssertNil(model.windowWords(forTaf: nil))
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01","signs":{"card":false,"takes":"tap"}}"#)
        XCTAssertEqual(SetupApproval.approveLine(card, held: model.windowWords(forTaf: "taf-other"), approving: false),
                       Words.Coach.approvingAsks(biometry: "\(Biometry.name)"), "another taf's card names Face ID")

        // The same taf's next step: a tap in its window.
        let prompted = signer.currentPrompted.count
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, prompted, "a tap")
        XCTAssertTrue(closes().isEmpty)

        // Another taf's step: the window is closed, Face ID is asked, and the window it opens is that taf's.
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-other","name":"Other","job":"setup","kiff_agent":"other","status":"active","next_run":null,"last_run":null}}"#)
        StubProtocol.responses["GET /v1/tafs/taf-other/conversation"] = (200, #"{"messages":[],"components":[]}"#)
        StubProtocol.responses["POST /v1/tafs/taf-other/components/connect-stripe/approval"] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/tafs/taf-other/components/connect-stripe/approval/ask_1"] = (200, #"{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}"#)
        await model.loadSetup()
        XCTAssertEqual(model.setupTaf?.id, "taf-other")
        try await approveCard(model)
        XCTAssertEqual(closes().count, 1)
        XCTAssertEqual(signer.currentPrompted.count, prompted + 1, "Face ID for the other taf")
        XCTAssertEqual(sent("POST", "/v1/me/window").count, 2)
        XCTAssertEqual(model.windowTaf, "taf-other")
    }

    func testSigningOutDropsTheWindow() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        try await approveCard(model)
        XCTAssertEqual(model.windowWords, "No fingerprint for the next 5 minutes")
        await model.signOut()
        XCTAssertNil(model.windowWords)
        XCTAssertNil(model.kiff.window)
        // Nothing of the last session's window is closed or signed afterwards.
        model.screenLocked()
        try await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertTrue(closes().isEmpty)
    }

    func testANewSignInForgetsTheLastSessionsWindow() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, windowOpened)
        try await approveCard(model)
        XCTAssertNotNil(model.kiff.window)
        await model.useSession("kiff_dev_y", tenant: "t_02")
        XCTAssertNil(model.windowWords)
        XCTAssertNil(model.kiff.window)
        model.screenLocked()
        try await Task.sleep(nanoseconds: 50_000_000)
        XCTAssertTrue(closes().isEmpty)
    }

    /// KIFF says the window isn't open any more (it reached its time): it's forgotten, its words go,
    /// and the next approval asks for Face ID and opens a new one, never a tap in the old one.
    func testAWindowKIFFSaysHasEndedIsNotUsedAgain() async throws {
        let signer = TwoKeySigner()
        let model = await model(signer)
        StubProtocol.responses[askRoute] = (200, ask(key: "window"))
        StubProtocol.responses["POST /v1/me/window"] = (201, windowOpened)
        StubProtocol.responses["GET /v1/me/window"] = (200, #"{"window":{"id":"\#(win)","open":false}}"#)
        try await approveCard(model)
        XCTAssertNil(model.kiff.window)
        XCTAssertNil(model.windowWords)
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"g_01","signs":{"card":false,"takes":"tap"}}"#)
        XCTAssertEqual(SetupApproval.approveLine(card, held: model.windowWords, approving: false), Words.Coach.approvingAsks(biometry: "\(Biometry.name)"))
        try await approveCard(model)
        XCTAssertEqual(signer.currentPrompted.count, 2, "Face ID again")
        XCTAssertEqual(sent("POST", "/v1/me/window").count, 2)

        // No window at all in KIFF's answer counts the same.
        StubProtocol.responses["GET /v1/me/window"] = (200, "{}")
        try await approveCard(model)
        XCTAssertNil(model.kiff.window)
        XCTAssertEqual(signer.currentPrompted.count, 3)
    }

    // MARK: The card

    /// Approve names Face ID only where it still asks for it: on a card tafs cloud marks a tap, while a
    /// window is held, KIFF's words stand in its place (as Android's "Approve" over `windowWordsFor`).
    func testTheLineUnderApproveNamesFaceIDOnlyWhereItsStillAsked() throws {
        let words = "No fingerprint for the next 4 minutes"
        let faceID = Words.Coach.approvingAsks(biometry: "\(Biometry.name)")
        let tap = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":false,"takes":"tap"}}"#)
        XCTAssertEqual(SetupApproval.approveLine(tap, held: words, approving: false), words)
        XCTAssertNil(SetupApproval.approveLine(tap, held: words, approving: true), "hidden while it approves, as on Android")
        XCTAssertEqual(SetupApproval.approveLine(tap, held: nil, approving: false), faceID, "no window: Face ID")
        let fingerprint = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true,"takes":"fingerprint"}}"#)
        XCTAssertEqual(SetupApproval.approveLine(fingerprint, held: words, approving: false), faceID, "tools or a key with their Card")
        let unmarked = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1","signs":{"card":true}}"#)
        XCTAssertEqual(SetupApproval.approveLine(unmarked, held: words, approving: false), faceID, "no takes: no tap promised")
        let none = try SetupTests.component(#"{"type":"approval","id":"c","grant":"g_1"}"#)
        XCTAssertEqual(SetupApproval.approveLine(none, held: words, approving: false), faceID, "no mark")

        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        // Only this taf's window counts: another taf's would be closed by the tap, which asks for Face ID.
        XCTAssertTrue(chat.contains("if let line = Self.approveLine(component, held: model.windowWords(forTaf: model.setupTaf?.id), approving: model.connecting != nil) {"))
        XCTAssertFalse(chat.contains("CardNote(id: component.id)\n                Text(Words.Coach.approvingAsks"), "never Face ID unconditionally under Approve")
    }

    /// planque's connect line may name the app alone: a waiting connect card names the taf by tafs cloud's own title, drawn
    /// above planque's line in every waiting state, draft or none, and never by Coach's own words, which tafs cloud takes away.
    func testAWaitingConnectCardIsHeadedByTafsCloudsTitleAbovePlanquesLine() throws {
        let card = try SetupTests.component(#"{"type":"approval","id":"connect-stripe","grant":"grt_1","title":"Connect Stripe to Refunds","waits":"owner"}"#)
        XCTAssertEqual(card.title, "Connect Stripe to Refunds", "tafs cloud's title, which names the taf")
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let chat = try String(contentsOf: views.appendingPathComponent("SetupChatView.swift"), encoding: .utf8)
        guard let title = chat.range(of: "if let title = component.title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {"),
              let line = chat.range(of: "Text(grant.text).scaledFont(15)") else { return XCTFail("the waiting card's title and planque's line") }
        XCTAssertLessThan(title.lowerBound, line.lowerBound, "tafs cloud's title is drawn before planque's line")
        // In the same branch as planque's line, the one a waiting card draws, and not behind a draft.
        let between = chat[title.upperBound..<line.lowerBound]
        XCTAssertFalse(between.contains("} else"), "the title and planque's line stand in one branch")
        XCTAssertTrue(chat.contains(".accessibilityIdentifier(\"approval.title\")"), "the title is findable on screen")
    }
}

/// A value a test's closures write to and read back.
final class WindowBox<T> {
    var value: T
    init(_ value: T) { self.value = value }
}
