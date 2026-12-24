import LocalAuthentication
import XCTest
@testable import Tafs

/// A signer with both keys, as a phone holds them (kiff/tafs#233): what each key signed,
/// and whether it asked for Face ID first.
@MainActor
final class TwoKeySigner: ApprovalSigning {
    /// Signed by the current key: after Face ID (`prompted`), or under a confirmed step.
    var current: [String] = []
    var currentPrompted: [String] = []
    /// Signed by the approval key: after Face ID (`prompted`), or under a confirmed step.
    var approval: [String] = []
    var approvalPrompted: [String] = []

    var publicKeyDER: Data { Data([0x30, 0x59, 0x01]) }
    /// The approval key's public half: another one when the phone made a new key.
    var approvalKey = Data([0x30, 0x59, 0x02])
    var approvalPublicKeyDER: Data { approvalKey }

    /// Refuses the current key's prompt once this many have been made: the second Face ID closed, say.
    var currentRefusedFrom: Int?
    func sign(_ message: Data, reason: String) async throws -> String {
        if let from = currentRefusedFrom, currentPrompted.count >= from { throw ApprovalSigner.SignerError.notAuthenticated }
        currentPrompted.append(String(decoding: message, as: UTF8.self))
        return "current"
    }

    func signConfirmed(_ message: Data) throws -> String {
        current.append(String(decoding: message, as: UTF8.self))
        return "current"
    }

    /// Set when the next approval prompt closes without a recognized face or finger.
    var approvalUnrecognized = false
    /// Thrown by the next approval prompt instead: the person's own cancel (`LAError.userCancel`), say.
    var approvalThrows: Error?
    func signApproval(_ message: Data, reason: String) async throws -> String {
        if let approvalThrows { throw approvalThrows }
        if approvalUnrecognized { throw ApprovalSigner.SignerError.notAuthenticated }
        approvalPrompted.append(String(decoding: message, as: UTF8.self))
        return "approval"
    }

    /// Set when faces or fingerprints were enrolled since the approval key was made: the next
    /// check makes a new one.
    var biometricsChanged = false
    func renewApprovalKeyIfBiometricsChanged() -> Bool {
        guard biometricsChanged else { return false }
        biometricsChanged = false
        approvalKey = Data([0x30, 0x59, 0x04])
        return true
    }

    func signApprovalConfirmed(_ message: Data) throws -> String {
        approval.append(String(decoding: message, as: UTF8.self))
        return "approval"
    }
}

/// The approval key (kiff/tafs#233): what grants authority is signed by a key whose own
/// access control requires Face ID, once KIFF holds it for the session; everything else
/// stays on the current key.
@MainActor
final class ApprovalKeyTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        Keychain.delete(AppModel.approvalKeyedAccount)
        super.tearDown()
    }

    private static let heldJSON = """
    {"exceptions":[{"id":"ce_1","proposal_id":"p1","subject":"rae-k3f9","action":"refund_order","entity_id":"ord_4502",
      "status":"held","reason_text":"Over the Card's limit for one call","breaches":[{"mandate_id":"m1","outcome":"per_action_exceeded","quantity":"sum(amount_cents)","limit":15000}],
      "parameters":{"amount_cents":48000},"created_at":"2026-10-14T10:41:00Z","expires_at":"2099-10-14T10:51:00Z",
      "accounting_version":2}]}
    """

    /// KIFF's answer naming the key it holds.
    private static func holds(_ der: Data) -> String { #"{"fingerprint":""# + KIFFClient.fingerprint(der) + #""}"# }
    private static let ours = Data([0x30, 0x59, 0x02])

    /// Signed in with `registration` as KIFF's answer to the approval key.
    private func signedIn(_ signer: TwoKeySigner, registration: (Int, String) = (200, holds(ours)),
                          held: String = #"{"exceptions":[]}"#) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: signer,
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, held)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["POST /v1/me/device/approval-key"] = registration
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return model
    }

    private func sent(_ method: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.path == path }
    }

    func testASessionRegistersItsApprovalKeyOnceSignedByTheCurrentKey() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer)
        XCTAssertTrue(model.sessionHasApprovalKey)
        let register = try XCTUnwrap(sent("POST", "/v1/me/device/approval-key").first)
        let body = try JSONDecoder().decode([String: String].self, from: try XCTUnwrap(register.httpBody))
        XCTAssertEqual(body, ["public_key": Data([0x30, 0x59, 0x02]).base64EncodedString()])
        XCTAssertTrue(register.value(forHTTPHeaderField: "KIFF-Device-Signature")?.hasSuffix(",v1=current") == true,
                      "the current key vouches for it, without Face ID")
        XCTAssertTrue(signer.currentPrompted.isEmpty && signer.approvalPrompted.isEmpty, "registering asks for no Face ID")
    }

    /// KIFF keeps this session view-only (`view_only`): the phone says to sign in again on it or approve
    /// from the other phone, offers no Approve again, and asks KIFF nothing more until a new sign-in (as
    /// Android 100 does).
    func testAViewOnlySessionSaysToSignInAgainOrUseTheOtherPhoneAndAsksNoMore() async throws {
        let model = await signedIn(TwoKeySigner(), registration: (403, #"{"error":"view_only","message":"this device can't approve"}"#))
        XCTAssertTrue(model.approvalKeyLost)
        XCTAssertTrue(model.approvalViewOnly)
        XCTAssertFalse(model.sessionHasApprovalKey)
        XCTAssertEqual(model.approvalKeyLostWords, ThisDevice.isMac ? Words.Approval.viewOnlyMac : Words.Approval.viewOnly)
        XCTAssertEqual(Words.Approval.viewOnly, "Sign in again on this phone to approve, or approve from your other phone.")
        let asked = sent("POST", "/v1/me/device/approval-key").count
        XCTAssertEqual(asked, 1)
        await model.refresh()
        await model.registerApprovalKey()
        XCTAssertEqual(sent("POST", "/v1/me/device/approval-key").count, asked, "no retry loop")
        let relink = await model.startRelink()
        XCTAssertNil(relink, "a view-only session isn't re-linked: only a new sign-in, or the other phone")
    }

    /// A view-only session isn't offered Revoke on a taf's Card, on every device alike (Android 104): the
    /// shared line says where it's done instead. The sample, and a session that approves, keep Revoke.
    func testAViewOnlySessionIsToldWhereToRevokeInsteadOfRevoke() throws {
        XCTAssertEqual(Words.Taf.revokeNeedsApprover, "To revoke this Card, use a device that can approve.")
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/Views")
        let file = try String(contentsOf: views.appendingPathComponent("TafDetailView.swift"), encoding: .utf8)
        let gate = try XCTUnwrap(file.range(of: "if taf.state != .revoked, model.mode == .sample || model.manages(taf.id) {"))
        let rest = String(file[gate.upperBound...].prefix(900))
        let line = try XCTUnwrap(rest.range(of: "if model.mode == .kiff && model.approvalViewOnly {"))
        let words = try XCTUnwrap(rest.range(of: "Text(Words.Taf.revokeNeedsApprover)"))
        let button = try XCTUnwrap(rest.range(of: "Button(Words.Taf.revoke) { confirmRevoke = true }"))
        XCTAssertTrue(line.upperBound <= words.lowerBound && words.upperBound <= button.lowerBound, "the line in Revoke's place")
        XCTAssertTrue(rest[words.upperBound..<button.lowerBound].contains("} else {"), "Revoke only where the line isn't")
    }

    /// KIFF says at sign-in that the session is view-only (`approval_mode: view`), as for a computer
    /// signed in through the browser on an account with a device that approves:
    /// the app knows from the start, asks KIFF for no approval key, and says why.
    func testASessionKIFFSignsInViewOnlyIsViewOnlyFromTheStart() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: TwoKeySigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01", viewOnly: true)
        XCTAssertTrue(model.approvalViewOnly)
        XCTAssertTrue(model.approvalKeyLost)
        XCTAssertEqual(model.approvalKeyLostWords, ThisDevice.isMac ? Words.Approval.viewOnlyMac : Words.Approval.viewOnly)
        XCTAssertTrue(sent("POST", "/v1/me/device/approval-key").isEmpty, "a view-only session registers no approval key")
        // A new sign-in that may approve clears it.
        await model.useSession("kiff_dev_y", tenant: "t_01")
        XCTAssertFalse(model.approvalViewOnly)
    }

    /// A phone with no Face ID or fingerprint holds no approval key, so KIFF signs it in view-only. Signing in again changes
    /// nothing until one is added, so the line says to add one, never only to sign in again (as Android's `viewOnlyLine`,
    /// tafs#1661). A view-only phone that holds a key keeps KIFF's line (above).
    func testAPhoneWithNoApprovalKeySaysToAddFaceIDNotToSignInAgain() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let signer = TwoKeySigner()
        signer.approvalKey = Data()
        let model = AppModel(signer: signer,
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01", viewOnly: true)
        XCTAssertTrue(model.approvalViewOnly)
        XCTAssertTrue(model.noApprovalKeyHere)
        XCTAssertEqual(model.approvalKeyLostWords,
                       ThisDevice.isMac ? Words.Approval.viewOnlyMac : Words.Approval.addFaceIdFirst(device: "\(ThisDevice.kind)"))
        XCTAssertNotEqual(model.approvalKeyLostWords, Words.Approval.viewOnly)
    }

    /// KIFF also says it in the account (`approval_mode: "view"` in `GET /v1/me`): a session whose sign-in didn't say so
    /// is view-only as soon as the account loads, as on Android.
    func testTheAccountSaysASessionIsViewOnly() async throws {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: TwoKeySigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me"] = (200, #"{"tenant_id":"t_01","tenant_slug":"acme","time_zone":"UTC","approval_mode":"view"}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        await model.refresh()
        XCTAssertNotNil(model.kiffAccount, "the account was read")
        XCTAssertTrue(model.approvalViewOnly)
        XCTAssertTrue(model.approvalKeyLost)
        XCTAssertEqual(model.approvalKeyLostWords, ThisDevice.isMac ? Words.Approval.viewOnlyMac : Words.Approval.viewOnly)
        XCTAssertFalse(try KIFFClient.decoder.decode(KIFFClient.Account.self, from: Data(#"{"tenant_id":"t","tenant_slug":"a"}"#.utf8)).viewOnly,
                       "a KIFF that doesn't say")
        XCTAssertFalse(try KIFFClient.decoder.decode(KIFFClient.Account.self, from: Data(#"{"tenant_id":"t","tenant_slug":"a","approval_mode":"approve"}"#.utf8)).viewOnly,
                       "an account that approves")
    }

    /// Coach's Approve on a view-only session stops before Face ID or Touch ID, with the view-only words on
    /// the card, in both of its ways (an app's sign-in, and a key with its Card).
    func testCoachsApproveOnAViewOnlySessionStopsBeforeTheFingerprint() throws {
        let file = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        for start in ["private func approveAsked(", "func approveKeyAndCard("] {
            let at = try XCTUnwrap(file.range(of: start))
            let body = String(file[at.upperBound...].prefix(700))
            let gate = try XCTUnwrap(body.range(of: "approvalViewOnly { cardNotes[component.id] = approvalKeyLostWords; return"), start)
            for prompt in ["signer.sign", "signConfirmed", "sign("] {
                if let p = body.range(of: prompt) { XCTAssertTrue(gate.upperBound <= p.lowerBound, "\(start) asks before the gate") }
            }
        }
    }

    /// A view-only Mac says how to add it from a phone, never "sign in again on this phone".
    func testAViewOnlyMacSaysToAddItFromThePhone() {
        XCTAssertEqual(Words.Approval.viewOnlyMac, "This Mac can only view. To approve here, add it from your phone: Account › Devices › Add a device.")
        XCTAssertFalse(Words.Approval.viewOnlyMac.contains("this phone"))
    }

    /// Another refusal leaves the session as before: no view-only words.
    func testAnotherRefusalIsntViewOnly() async throws {
        let model = await signedIn(TwoKeySigner(), registration: (404, #"{"error":"not_found"}"#))
        XCTAssertFalse(model.approvalViewOnly)
        XCTAssertEqual(model.approvalKeyLostWords, KIFFClient.approvalKeyLost)
    }

    /// Whether this test host keeps Keychain items: an unsigned test bundle on CI's
    /// Simulator can't, and the app's Keychain reads come back empty there.
    private var keychainKeeps: Bool {
        Keychain.save("x", for: "tafs.test-probe")
        defer { Keychain.delete("tafs.test-probe") }
        return Keychain.load("tafs.test-probe") == "x"
    }

    func testTheNextLaunchUsesTheRegisteredKeyWithoutRegisteringAgain() async throws {
        try XCTSkipUnless(keychainKeeps, "this test host keeps no Keychain items")
        let signer = TwoKeySigner()
        let model = await signedIn(signer)
        XCTAssertEqual(Keychain.load(AppModel.approvalKeyedAccount), KIFFClient.fingerprint(Self.ours), "it keeps which key KIFF holds")
        StubProtocol.sent = []
        await model.resumeSession("kiff_dev_x", tenant: "t_01", keyed: true)
        XCTAssertTrue(model.sessionHasApprovalKey)
        XCTAssertTrue(sent("POST", "/v1/me/device/approval-key").isEmpty)
    }

    func testASessionThatHasOneAlreadyUsesIt() async {
        // 409: the key went with the sign-in, or an earlier launch registered it.
        let model = await signedIn(TwoKeySigner(), registration: (409, #"{"error":"approval_key_exists","fingerprint":""# + KIFFClient.fingerprint(Self.ours) + #""}"#))
        XCTAssertTrue(model.sessionHasApprovalKey)
        XCTAssertFalse(model.approvalKeyLost)
    }

    func testAKIFFWithoutTheRouteKeepsTheCurrentKeyAndTriesAgainNextLaunch() async {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, registration: (404, #"{"error":"not found"}"#))
        XCTAssertFalse(model.sessionHasApprovalKey)
        XCTAssertNil(model.kiff.approvalSigner)

        StubProtocol.responses["POST /v1/me/device/approval-key"] = (200, Self.holds(Self.ours))
        await model.resumeSession("kiff_dev_x", tenant: "t_01", keyed: true)
        XCTAssertTrue(model.sessionHasApprovalKey)
    }

    /// Coach's held install of version `n` of `taf`, from Coach's own agent (`setup-acme`), as KIFF lists it.
    private static func coachInstall(id: String, taf: String, n: Int) -> String {
        #"{"id":"\#(id)","proposal_id":"p_\#(id)","subject":"setup-acme","action":"version_install","entity_id":"call_\#(id)","title":"Install a version","status":"held","reason_text":"Over the Card's limit for one call","breaches":[{"mandate_id":"coach-version-install","outcome":"limit_reached","quantity":"count","limit":0}],"arguments":{"taf":"\#(taf)","n":\#(n),"tafs_op":"op_\#(id)"},"details":["taf: \#(taf)","n: \#(n)"],"created_at":"2026-10-23T18:00:00Z","expires_at":"2099-10-23T18:10:00Z","accounting_version":1}"#
    }

    /// A plain-tap install takes no Face ID, so Coach's held install of that version is answered behind a Face ID of its
    /// own, once the version is live: the hold leaves Needs you, and nothing is signed without it.
    func testATapInstallAnswersCoachsHeldInstallBehindItsOwnFaceID() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: #"{"exceptions":[\#(Self.coachInstall(id: "ce_9", taf: "depl_1", n: 1))]}"#)
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup-acme","status":"active","next_run":null,"last_run":null},"tools":{"state":"given"}}"#)
        await model.loadSetup()
        await model.refresh()
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, #"{"switching":{"n":1,"at":"2026-10-20T08:00:00Z"},"change":{"kind":"words","changed":["instructions"],"confirm":"tap"}}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true}]}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_9/approve-once"] = (200, #"{"id":"ce_9"}"#)
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)

        async let done = model.useVersion(v1, of: rae)
        // Install on the tap's own sheet, as the person would.
        var asked = false
        for _ in 0..<200 where !asked {
            if model.tapInstall != nil { model.answerTapInstall(true); asked = true } else { try await Task.sleep(nanoseconds: 10_000_000) }
        }
        XCTAssertTrue(asked, "the tap install was asked")
        let installed = await done
        XCTAssertTrue(installed, model.versionErrors[rae] ?? model.lastError ?? "")
        XCTAssertEqual(sent("POST", "/v1/me/card-exceptions/ce_9/approve-once").count, 1, model.lastError ?? "")
        XCTAssertEqual(signer.approvalPrompted.count, 1, "one Face ID, the answer's own: the tap took none")
        XCTAssertTrue(signer.approvalPrompted.first?.hasPrefix("kiff.answer.v1\nt_01\nce_9\napprove-once") == true, signer.approvalPrompted.first ?? "")
    }

    func testInstallingAVersionFromItsPageAnswersCoachsHeldInstallOfThatTafAndVersionOnly() async throws {
        let signer = TwoKeySigner()
        let held = #"{"exceptions":[\#(Self.coachInstall(id: "ce_9", taf: "depl_1", n: 1)),\#(Self.coachInstall(id: "ce_8", taf: "depl_9", n: 1))]}"#
        let model = await signedIn(signer, held: held)
        // Coach is started with its tools given, so a held version_install of its agent is its install.
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":{"id":"taf-setup","name":"Setup","job":"setup","kiff_agent":"setup-acme","status":"active","next_run":null,"last_run":null},"tools":{"state":"given"}}"#)
        await model.loadSetup()
        await model.refresh()
        XCTAssertEqual(model.held.compactMap(\.install), [VersionInstall(taf: "depl_1", n: 1), VersionInstall(taf: "depl_9", n: 1)])
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/switch"] = (200, #"{"switching":{"n":1,"at":"2026-10-20T08:00:00Z"}}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/1/live"] = (200, #"{"live":1}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true}]}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_9/approve-once"] = (200, #"{"id":"ce_9"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_8/approve-once"] = (200, #"{"id":"ce_8"}"#)
        // Installed from the taf's page, with no held call passed: Coach's held install of this version is answered too.
        let v1 = TafsCloud.Version(n: 1, note: nil, by: "setup", created: Date(), live: false, draft: nil)
        let done = await model.useVersion(v1, of: rae)
        XCTAssertTrue(done, model.versionErrors[rae] ?? model.lastError ?? "")
        XCTAssertEqual(sent("POST", "/v1/me/card-exceptions/ce_9/approve-once").count, 1, model.lastError ?? "")
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_8/approve-once").isEmpty, "the same version on another taf isn't touched")
    }

    func testApprovingIsSignedByTheApprovalKeyAndRefusingByTheCurrentKey() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        let call = try XCTUnwrap(model.held.first)

        await model.answer(call, with: .approveOnce)
        XCTAssertEqual(signer.approvalPrompted.count, 1, model.lastError ?? "")
        XCTAssertTrue(signer.approvalPrompted[0].hasPrefix("kiff.answer.v1\nt_01\nce_1\napprove-once"), signer.approvalPrompted[0])
        XCTAssertTrue(signer.currentPrompted.isEmpty, "the current key signs no approval")
        let approve = try XCTUnwrap(sent("POST", "/v1/me/card-exceptions/ce_1/approve-once").first)
        XCTAssertTrue(String(decoding: approve.httpBody ?? Data(), as: UTF8.self).contains(#""value":"approval""#))

        // A refusal takes authority away: the current key, as before.
        let again = await signedIn(signer, held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        let refused = try XCTUnwrap(again.held.first)
        signer.approvalPrompted = []
        await again.answer(refused, with: .refuse)
        XCTAssertEqual(signer.currentPrompted.count, 1, again.lastError ?? "")
        XCTAssertTrue(signer.approvalPrompted.isEmpty)
    }

    /// A sign-in fill is never allowed without its release, which iPhone and iPad can't make yet: whatever asks (a
    /// notification's action, any later caller), approving once or extra room asks for no Face ID and sends nothing. Refuse
    /// still goes.
    func testASignInFillIsNeverApprovedOrGivenExtraRoomOnlyRefused() async throws {
        let fill = Self.heldJSON.replacingOccurrences(of: #""accounting_version":2}"#,
                                                      with: #""accounting_version":2,"browser":{"sealed_fill":{"chrome_id":"chr_a"}}}"#)
        XCTAssertNotEqual(fill, Self.heldJSON)
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: fill)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/change-card"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        var call = try XCTUnwrap(model.held.first)
        XCTAssertEqual(call.needsRelease, true)
        for answer in [Answer.approveOnce, .extraRoom] {
            await model.answer(call, with: answer, fromNotification: true)
            XCTAssertEqual(model.lastError, Words.Chrome.releaseUnreadable, "\(answer)")
        }
        // Even a copy of the call that lost the flag: the held one still has it.
        call.needsRelease = nil
        await model.answer(call, with: .approveOnce)
        XCTAssertTrue(signer.approvalPrompted.isEmpty && signer.currentPrompted.isEmpty, "no Face ID for an allowing answer")
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/approve-once").isEmpty)
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/change-card").isEmpty)
        // Refuse goes as any refusal.
        await model.answer(try XCTUnwrap(model.held.first), with: .refuse)
        XCTAssertEqual(sent("POST", "/v1/me/card-exceptions/ce_1/reject").count, 1, model.lastError ?? "")
    }

    func testWithoutTheApprovalKeyApprovingStaysOnTheCurrentKey() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, registration: (404, #"{"error":"not found"}"#), held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertEqual(signer.currentPrompted.count, 1, model.lastError ?? "")
        XCTAssertTrue(signer.approvalPrompted.isEmpty, "KIFF doesn't hold the approval key: it couldn't check it")
    }

    func testResumingIsSignedByTheApprovalKeyAndHaltingIsNot() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer)
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)
        StubProtocol.responses["POST /v1/tafs/depl_1/halt"] = (200, #"{"halt":{"state":"halted","halted_at":"2026-10-21T23:00:00Z","runtime":true,"kiff":true,"planque":true,"account":false,"stopped":0}}"#)
        await model.halt(rae)
        XCTAssertTrue(signer.approval.isEmpty && signer.approvalPrompted.isEmpty, "a halt grants nothing")

        StubProtocol.responses["POST /v1/agents/rae-k3f9/resume"] = (200, #"{"state":"running"}"#)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/halt"] = (200, #"{"halt":{"state":"running","halted_at":"2026-10-21T23:00:00Z","runtime":false,"kiff":false,"planque":false,"account":false,"stopped":0}}"#)
        let resumed = await model.resumeHalt(rae)
        XCTAssertTrue(resumed, model.lastError ?? "")
        let resume = try XCTUnwrap(sent("POST", "/v1/agents/rae-k3f9/resume").first)
        XCTAssertTrue(resume.value(forHTTPHeaderField: "KIFF-Device-Signature")?.hasSuffix(",v1=approval") == true,
                      "the same header, signed by the approval key: KIFF picks the key by route")
        XCTAssertEqual(signer.approval.count, 1)
        XCTAssertTrue(signer.approval[0].hasPrefix("kiff.request.v1\nt_01\nPOST\n/v1/agents/rae-k3f9/resume"), signer.approval[0])
    }

    /// Sharing a taf gives people its use: signed by the approval key, under one Face ID for
    /// the whole share, as adding someone to a group is (group changes B). Taking a share away
    /// is the current key's.
    func testSharingIsSignedByTheApprovalKeyAndUnsharingIsNot() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer)
        StubProtocol.responses["POST /v1/agents/rae-k3f9/grants"] = (200, #"{"group":"grp_support"}"#)
        StubProtocol.responses["DELETE /v1/agents/rae-k3f9/grants?subject=user_bo"] = (204, "")
        StubProtocol.responses["PUT /v1/groups/grp_support/members/user_ana"] = (200, #"{"subject":"user_ana","role":"member"}"#)
        StubProtocol.responses["GET /v1/groups"] = (200, #"{"groups":[{"id":"grp_support","name":"Support","members":[{"subject":"user_ana","role":"member"}],"agents":["rae-k3f9"]}]}"#)
        StubProtocol.responses["GET /v1/tenant/members"] = (200, #"{"members":[{"subject":"user_ana","role":"approver","status":"active","email":"ana@acme.test","you":true}]}"#)
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":["grp_support"]}},"checked_at":"2026-10-26T01:00:00Z"}"#)

        let shared = await model.changePeople("Share Rae") { kiff in
            try await kiff.share(agent: "rae-k3f9", with: .init(group: "grp_support"))
            try await kiff.unshare(agent: "rae-k3f9", from: .init(subject: "user_bo"))
        }
        XCTAssertTrue(shared, model.peopleError ?? "")
        XCTAssertEqual(signer.currentPrompted.count, 1, "one Face ID for the whole share")
        let share = try XCTUnwrap(sent("POST", "/v1/agents/rae-k3f9/grants").first)
        XCTAssertTrue(share.value(forHTTPHeaderField: "KIFF-Device-Signature")?.hasSuffix(",v1=approval") == true, "sharing grants use")
        let unshare = try XCTUnwrap(sent("DELETE", "/v1/agents/rae-k3f9/grants").first)
        XCTAssertEqual(unshare.url?.query, "subject=user_bo")
        XCTAssertTrue(unshare.value(forHTTPHeaderField: "KIFF-Device-Signature")?.hasSuffix(",v1=current") == true, "unsharing takes use away")
        XCTAssertTrue(signer.current.contains { $0.hasPrefix("kiff.request.v1\nt_01\nDELETE\n/v1/agents/rae-k3f9/grants?subject=user_bo") },
                      "the query is signed with the path")

        let added = await model.changePeople("Add ana@acme.test to Support") { try await $0.setGroupMember("grp_support", subject: "user_ana", role: "member") }
        XCTAssertTrue(added, model.peopleError ?? "")
        let put = try XCTUnwrap(sent("PUT", "/v1/groups/grp_support/members/user_ana").first)
        XCTAssertTrue(put.value(forHTTPHeaderField: "KIFF-Device-Signature")?.hasSuffix(",v1=approval") == true,
                      "adding someone to a group gives them its tafs: the approval key (group changes B)")
        // What KIFF says, read again after the change.
        XCTAssertEqual(model.groups.map(\.name), ["Support"])
        XCTAssertEqual(model.me?.label, "ana@acme.test")
        XCTAssertEqual(model.access["rae-k3f9"]?.oversee, true)
        XCTAssertEqual(model.tafName(agent: "rae-k3f9"), "Rae")
    }

    /// Whether this person manages a taf is read with the list, not only from People: on an
    /// iPad that never opened People, the owner's own taf had no Doors (nor its dial).
    func testWhoManagesATafIsReadWithTheList() async throws {
        let model = await signedIn(TwoKeySigner())
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]}},"checked_at":"2026-11-03T01:00:00Z"}"#)
        StubProtocol.responses["GET /v1/groups"] = (403, #"{"error":"no"}"#) // People unread doesn't matter
        await model.refresh()
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" })
        XCTAssertTrue(model.manages(rae.id))
        XCTAssertTrue(model.groups.isEmpty)
    }

    /// A change KIFF refuses says why, after the people are read again: the reread that works
    /// used to clear the reason before the owner saw it.
    func testAFailedPeopleChangeKeepsItsReason() async throws {
        let model = await signedIn(TwoKeySigner())
        StubProtocol.responses["PUT /v1/groups/grp_support/members/user_ana"] = (403, #"{"error":"a manager can't name another manager"}"#)
        StubProtocol.responses["GET /v1/groups"] = (200, #"{"groups":[{"id":"grp_support","name":"Support","members":[],"agents":[]}]}"#)
        StubProtocol.responses["GET /v1/tenant/members"] = (200, #"{"members":[{"subject":"user_ana","role":"approver","status":"active","email":"ana@acme.test","you":true}]}"#)
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{},"checked_at":"2026-10-26T01:00:00Z"}"#)

        let added = await model.changePeople("Make ana@acme.test a manager") { try await $0.setGroupMember("grp_support", subject: "user_ana", role: "manager") }
        XCTAssertFalse(added)
        XCTAssertEqual(model.groups.map(\.name), ["Support"], "read again after the failure")
        let error = try XCTUnwrap(model.peopleError, "the reason survives the reread")
        XCTAssertTrue(error.hasPrefix("“Make ana@acme.test a manager” didn't go through. "), error)
    }

    func testWhatGrantsAuthority() {
        XCTAssertTrue(KIFFClient.grantsAuthority("POST", "/v1/me/agent-drafts/drf_1/confirm"), "issuing a Card, or starting a trial")
        XCTAssertTrue(KIFFClient.grantsAuthority("POST", "/v1/resume"))
        XCTAssertTrue(KIFFClient.grantsAuthority("POST", "/v1/agents/rae-k3f9/resume"))
        XCTAssertFalse(KIFFClient.grantsAuthority("DELETE", "/v1/me/agent-drafts/drf_1/trial"), "ending a trial takes authority away")
        XCTAssertTrue(KIFFClient.grantsAuthority("POST", "/v1/me/agent-drafts"), "a phone's draft is confirmed as it's submitted: it issues Cards")
        XCTAssertFalse(KIFFClient.grantsAuthority("GET", "/v1/me/agent-drafts"))
        XCTAssertFalse(KIFFClient.grantsAuthority("POST", "/v1/agents/rae-k3f9/halt"))
        XCTAssertFalse(KIFFClient.grantsAuthority("POST", "/v1/me/pack-requests/pr_1/decline"))
        XCTAssertFalse(KIFFClient.grantsAuthority("POST", "/v1/me/agent-drafts//confirm"))
        XCTAssertTrue(KIFFClient.grantsAuthority("POST", "/v1/agents/rae-k3f9/grants"), "sharing a taf gives its use")
        XCTAssertFalse(KIFFClient.grantsAuthority("DELETE", "/v1/agents/rae-k3f9/grants?group=grp_1"), "unsharing takes it away")
        XCTAssertFalse(KIFFClient.grantsAuthority("POST", "/v1/groups"))
        // Group changes B: adding someone to a group, or changing their role, is the approval key's;
        // taking them out, and the group itself, stay the current key's.
        XCTAssertTrue(KIFFClient.grantsAuthority("PUT", "/v1/groups/grp_1/members/user_ana"), "adding someone gives them the group's tafs")
        XCTAssertFalse(KIFFClient.grantsAuthority("DELETE", "/v1/groups/grp_1/members/user_ana"), "taking someone out takes use away")
        XCTAssertFalse(KIFFClient.grantsAuthority("POST", "/v1/groups/grp_1/members/user_ana"))
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/groups/grp_1"), "renaming a group")
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/groups/grp_1/members"))
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/groups//members/user_ana"))
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/groups/grp_1/members/"))
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/groups/grp_1/people/user_ana"))
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/groups/grp_1/members/user_ana/role"))
        XCTAssertFalse(KIFFClient.grantsAuthority("PUT", "/v1/agents/rae-k3f9/members/user_ana"))
    }

    /// Groups and sharing are each the person's act behind Face ID, as KIFF asks of a phone.
    func testGroupsAndSharingAreSigned() {
        for path in ["/v1/groups", "/v1/groups/grp_1", "/v1/groups/grp_1/members/user_ana",
                     "/v1/agents/rae-k3f9/grants", "/v1/agents/rae-k3f9/grants?subject=user_bo"] {
            XCTAssertTrue(KIFFClient.signsSetup(path), path)
        }
        for path in ["/v1/groups/", "/v1/groups/grp_1/people", "/v1/agents//grants", "/v1/me/access", "/v1/tenant/members"] {
            XCTAssertFalse(KIFFClient.signsSetup(path), path)
        }
    }

    func testSignInSendsBothKeys() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer)
        StubProtocol.responses["POST /v1/auth/app/token"] = (200, #"{"access_token":"kiff_dev_new","token_type":"Bearer","expires_in":3600,"tenant":"t_01","subject":"u_1"}"#)
        try await model.signInInApp(termsVersion: "2026-11-20", sheet: AppSignInTests.Sheet())
        let body = try JSONDecoder().decode([String: String].self, from: try XCTUnwrap(sent("POST", "/v1/auth/app/token").last?.httpBody))
        XCTAssertEqual(body["public_key"], Data([0x30, 0x59, 0x01]).base64EncodedString())
        XCTAssertEqual(body["approval_public_key"], Data([0x30, 0x59, 0x02]).base64EncodedString())
        XCTAssertEqual(body["terms_version"], "2026-11-20")
    }

    func testSigningOutForgetsIt() async {
        let model = await signedIn(TwoKeySigner())
        XCTAssertTrue(model.sessionHasApprovalKey)
        await model.signOut()
        XCTAssertFalse(model.sessionHasApprovalKey)
        XCTAssertNil(model.kiff.approvalSigner)
        XCTAssertNil(Keychain.load(AppModel.approvalKeyedAccount))
    }

    /// Signing out ends the session at KIFF first: when KIFF doesn't confirm, the phone stays signed
    /// in, with its key, and says why; a session KIFF had already ended counts as ended.
    func testSigningOutWaitsForKIFF() async {
        let model = await signedIn(TwoKeySigner())
        StubProtocol.responses["POST /v1/auth/device/logout"] = (503, #"{"error":"down"}"#)
        let first = await model.signOut()
        XCTAssertFalse(first)
        XCTAssertEqual(model.mode, .kiff)
        XCTAssertTrue(model.sessionHasApprovalKey)
        XCTAssertNotNil(model.kiff.token)
        XCTAssertTrue(model.signOutError?.hasPrefix("Not signed out at KIFF yet") == true)
        XCTAssertEqual(sent("POST", "/v1/auth/device/logout").count, 1)
        StubProtocol.responses["POST /v1/auth/device/logout"] = (401, #"{"error":"session ended"}"#)
        let second = await model.signOut()
        XCTAssertTrue(second)
        XCTAssertNil(model.signOutError)
        XCTAssertFalse(model.sessionHasApprovalKey)
        XCTAssertNil(model.kiff.token)
    }

    /// The key KIFF holds isn't this phone's: approving waits for a new sign-in, and says so.
    private func assertCantApprove(_ model: AppModel, _ signer: TwoKeySigner, file: StaticString = #filePath, line: UInt = #line) async throws {
        XCTAssertTrue(model.approvalKeyLost, file: file, line: line)
        XCTAssertFalse(model.sessionHasApprovalKey, file: file, line: line)
        XCTAssertNil(model.kiff.approvalSigner, file: file, line: line)
        signer.approvalPrompted = []
        signer.currentPrompted = []
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertEqual(model.lastError, KIFFClient.approvalKeyLost, file: file, line: line)
        XCTAssertTrue(signer.approvalPrompted.isEmpty && signer.currentPrompted.isEmpty, "no Face ID for an answer KIFF would refuse", file: file, line: line)
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/approve-once").isEmpty, file: file, line: line)
    }

    func testAKeyMadeAnewAfterRegisteringCantApproveUntilSignIn() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        XCTAssertTrue(model.sessionHasApprovalKey)

        // The passcode went off and on: the phone has a new approval key, KIFF the old one.
        signer.approvalKey = Data([0x30, 0x59, 0x03])
        StubProtocol.responses["POST /v1/me/device/approval-key"] = (409, #"{"error":"approval_key_exists","fingerprint":""# + KIFFClient.fingerprint(Self.ours) + #""}"#)
        await model.resumeSession("kiff_dev_x", tenant: "t_01", keyed: true)
        try await assertCantApprove(model, signer)
        // Refusing still works: it takes authority away, with the current key.
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        await model.answer(try XCTUnwrap(model.held.first), with: .refuse)
        XCTAssertEqual(sent("POST", "/v1/me/card-exceptions/ce_1/reject").count, 1, model.lastError ?? "")
    }

    func testA409WithAnotherKeyCantApproveUntilSignIn() async throws {
        let signer = TwoKeySigner()
        let other = Data([0x30, 0x59, 0x09])
        let model = await signedIn(signer, registration: (409, #"{"error":"approval_key_exists","fingerprint":""# + KIFFClient.fingerprint(other) + #""}"#),
                                   held: Self.heldJSON)
        try await assertCantApprove(model, signer)
        XCTAssertNil(Keychain.load(AppModel.approvalKeyedAccount))
    }

    func testKIFFAskingForTheApprovalKeySaysSignInAgain() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (403, #"{"error":"approval_key_required"}"#)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertEqual(model.lastError, KIFFClient.approvalKeyLost)
        XCTAssertTrue(model.approvalKeyLost)
        XCTAssertNil(model.kiff.approvalSigner)

        // A new sign-in starts over: KIFF holds this phone's key again.
        let again = await signedIn(signer)
        XCTAssertTrue(again.sessionHasApprovalKey)
        XCTAssertFalse(again.approvalKeyLost)
    }

    func testNewBiometricsAreSaidAtRefreshNotAfterATap() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        XCTAssertTrue(model.sessionHasApprovalKey)

        // A face or finger was enrolled: the next refresh finds it, with no prompt.
        signer.biometricsChanged = true
        await model.refresh()
        try await assertCantApprove(model, signer)
        XCTAssertNil(Keychain.load(AppModel.approvalKeyedAccount))
    }

    func testAnUnrecognizedPromptSaysTryAgainWhileTheKeyIsGood() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        signer.approvalUnrecognized = true
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertEqual(model.lastError, KIFFClient.notRecognized)
        XCTAssertFalse(model.approvalKeyLost)
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/approve-once").isEmpty)
    }

    // The approval sheet's states as the model meets them (the test-gap read of 6 Dec): approve, cancel, a prompt that
    // fails, a hold that ran out while the prompt was open, and sign-out. Each answer KIFF could hear is checked: a
    // cancel or a failed prompt must never reach KIFF as a refusal, and the request must still be there to answer.

    /// Every answer KIFF could have heard for ce_1.
    private func answersSent() -> [URLRequest] {
        ["approve-once", "reject", "change-card"].flatMap { sent("POST", "/v1/me/card-exceptions/ce_1/\($0)") }
    }

    /// Approve: one Face ID on the approval key, one approve-once, and the request leaves Needs you.
    func testApprovingSendsOneApproveOnceAndTheRequestLeaves() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertNil(model.lastError)
        XCTAssertEqual(signer.approvalPrompted.count, 1)
        XCTAssertEqual(sent("POST", "/v1/me/card-exceptions/ce_1/approve-once").count, 1)
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/reject").isEmpty, "an approval is never also a refusal")
        XCTAssertTrue(model.held.isEmpty)
    }

    /// Cancel: the person closed Face ID (or the system did). Nothing reaches KIFF, not even a refusal, and the request
    /// stays in Needs you with words saying so. Risk: a cancel read as "refused" ends the taf's run for good.
    func testCancellingTheFaceIDPromptSendsNothingAndKeepsTheRequest() async throws {
        for code in [LAError.Code.userCancel, .systemCancel, .appCancel, .userFallback] {
            let signer = TwoKeySigner()
            let model = await signedIn(signer, held: Self.heldJSON)
            StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
            StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
            signer.approvalThrows = LAError(code)
            for answer in [Answer.approveOnce, .extraRoom] {
                await model.answer(try XCTUnwrap(model.held.first), with: answer)
                XCTAssertEqual(model.lastError, Words.Approval.cancelledNothingApprovedRequestKept, "\(code) on \(answer)")
                XCTAssertTrue(answersSent().isEmpty, "\(code) on \(answer): KIFF hears nothing")
                XCTAssertEqual(model.held.map(\.kiffID), ["ce_1"], "\(code) on \(answer): the request stays")
            }
            XCTAssertFalse(model.approvalKeyLost, "a cancel says nothing about the key")
        }
    }

    /// A prompt that fails (a face not recognized, or the key not signing): no refusal goes either, and the request stays.
    func testAFailedPromptSendsNoRefusalAndKeepsTheRequest() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        signer.approvalThrows = LAError(.authenticationFailed)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertEqual(model.lastError, KIFFClient.notRecognized)
        signer.approvalThrows = ApprovalSigner.SignerError.notAuthenticated
        await model.answer(try XCTUnwrap(model.held.first), with: .extraRoom)
        XCTAssertEqual(model.lastError, KIFFClient.notRecognized)
        XCTAssertTrue(answersSent().isEmpty)
        XCTAssertEqual(model.held.map(\.kiffID), ["ce_1"])
        XCTAssertFalse(model.approvalKeyLost)
    }

    /// Timeout: the hold ran out at KIFF while Face ID was open, so KIFF refuses the approval. The phone says so, sends no
    /// refusal of its own and records no approval; the next read of KIFF's held list, which no longer has it, takes it away.
    func testAHoldThatRanOutWhileThePromptWasOpenIsNeitherApprovedNorRefused() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (409, #"{"error":"exception_expired"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        await model.answer(try XCTUnwrap(model.held.first), with: .approveOnce)
        XCTAssertNotNil(model.lastError, "never silence")
        XCTAssertEqual(signer.approvalPrompted.count, 1)
        XCTAssertEqual(sent("POST", "/v1/me/card-exceptions/ce_1/approve-once").count, 1)
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/reject").isEmpty, "a refused approval is never sent on as a refusal")
        XCTAssertEqual(model.held.map(\.kiffID), ["ce_1"], "not shown as approved")
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        await model.refresh()
        XCTAssertTrue(model.held.isEmpty)
        XCTAssertTrue(sent("POST", "/v1/me/card-exceptions/ce_1/reject").isEmpty)
    }

    /// Sign-out with a request on the sheet: Needs you empties, and a copy of the request kept by a screen (or a
    /// notification's action arriving late) asks for no Face ID and sends nothing.
    func testAfterSigningOutARequestStillOnScreenAsksAndSendsNothing() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        let call = try XCTUnwrap(model.held.first)
        StubProtocol.responses["POST /v1/auth/device/logout"] = (200, "{}")
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/approve-once"] = (200, #"{"id":"ce_1"}"#)
        StubProtocol.responses["POST /v1/me/card-exceptions/ce_1/reject"] = (200, #"{"id":"ce_1"}"#)
        let out = await model.signOut(anyway: true)
        XCTAssertTrue(out, model.signOutError ?? "")
        XCTAssertTrue(model.held.isEmpty)
        for answer in [Answer.approveOnce, .refuse] {
            await model.answer(call, with: answer, fromNotification: true)
        }
        XCTAssertTrue(signer.approvalPrompted.isEmpty && signer.currentPrompted.isEmpty)
        XCTAssertTrue(answersSent().isEmpty)
    }

    func testTheApprovalKeyTakesTodaysBiometricsOnly() {
        // Never the passcode, and a new enrollment ends the key.
        XCTAssertEqual(ApprovalSigner.approvalKeyFlags, [.privateKeyUsage, .biometryCurrentSet])
    }

    func testOnlyTwoKnownDomainsThatDifferEndTheKey() {
        let a = Data([1]), b = Data([2])
        XCTAssertTrue(ApprovalSigner.biometricsChanged(made: a, now: b))
        XCTAssertFalse(ApprovalSigner.biometricsChanged(made: a, now: a))
        // A lockout after a few misses, or a face not available, reads no domain: the key stays.
        XCTAssertFalse(ApprovalSigner.biometricsChanged(made: a, now: nil))
        XCTAssertFalse(ApprovalSigner.biometricsChanged(made: nil, now: b))
    }

    func testTheFingerprintIsKIFFs() {
        let fp = KIFFClient.fingerprint(Data([0x30, 0x59, 0x02]))
        XCTAssertEqual(fp.count, 19)
        XCTAssertEqual(fp.split(separator: " ").count, 4)
        XCTAssertTrue(KIFFClient.sameKey(fp.uppercased(), Data([0x30, 0x59, 0x02])))
        XCTAssertFalse(KIFFClient.sameKey(fp, Data([0x30, 0x59, 0x03])))
        XCTAssertFalse(KIFFClient.sameKey(nil, Data([0x30, 0x59, 0x02])))
    }

    func testSignersWithOneKeySignEverythingWithIt() async throws {
        let signer = StubSigner()
        XCTAssertTrue(signer.approvalPublicKeyDER.isEmpty)
        let signed = try await signer.signApproval(Data("x".utf8), reason: "test")
        XCTAssertEqual(signed, "stub-signature")
    }

    /// A call Coach's own agent holds is titled Coach: no taf in the list is Coach (phone check 4
    /// read "A taf").
    func testACoachHoldIsTitledCoach() async throws {
        let signer = TwoKeySigner()
        let coachHeld = Self.heldJSON.replacingOccurrences(of: #""subject":"rae-k3f9""#, with: #""subject":"setup""#)
        let model = await signedIn(signer, held: coachHeld)
        let call = try XCTUnwrap(model.held.first)
        XCTAssertNil(model.taf(call.tafID))
        XCTAssertTrue(model.isCoach(call.tafID))
        XCTAssertEqual(model.holderName(call.tafID), "Coach")
        let rae = await signedIn(signer, held: Self.heldJSON)
        let raeCall = try XCTUnwrap(rae.held.first)
        XCTAssertFalse(rae.isCoach(raeCall.tafID))
        XCTAssertEqual(rae.holderName(raeCall.tafID), "Rae")
    }

    /// A start of a re-link as KIFF answers it, polled at once.
    private static let relinkStart = #"{"device_code":"rl","user_code":"WXYZ-BCDF","verification_uri":"https://app.test/auth/device","verification_uri_complete":"https://app.test/auth/device?code=WXYZ-BCDF","expires_in":600,"interval":0}"#

    /// A phone whose faces or fingerprints changed approves again through the browser, with
    /// no sign-out (kiff/tafs#233, case 2): the new key proves itself under Face ID, the
    /// device key signs the request, and the session, its token and its list stay.
    func testARelinkLetsThePhoneApproveAgainWithoutSigningOut() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, held: Self.heldJSON)
        model.signInSlice = 1_000_000
        model.signInMinimumInterval = 0
        signer.biometricsChanged = true
        await model.refresh()
        XCTAssertTrue(model.approvalKeyLost)
        let newKey = signer.approvalKey

        StubProtocol.responses["POST /v1/me/device/relink"] = (200, Self.relinkStart)
        StubProtocol.responses["POST /v1/auth/device/token"] = (400, #"{"error":"authorization_pending"}"#)
        StubProtocol.thenRespond["POST /v1/auth/device/token"] =
            ["POST /v1/auth/device/token": (200, #"{"status":"relinked","fingerprint":""# + KIFFClient.fingerprint(newKey) + #""}"#)]
        signer.approvalPrompted = []
        let url = await model.startRelink()
        // KIFF's approval page opens in the app's language, whatever the browser's.
        XCTAssertEqual(url?.absoluteString, "https://app.test/auth/device?code=WXYZ-BCDF&lang=\(Legal.language)")

        // The new key signed KIFF's message, after Face ID; the device key signed the request.
        let proof = try XCTUnwrap(signer.approvalPrompted.first)
        XCTAssertTrue(proof.hasPrefix("kiff.approval-key-relink.v1\nt_01\n"), proof)
        let request = try XCTUnwrap(sent("POST", "/v1/me/device/relink").first)
        let body = try JSONDecoder().decode([String: String].self, from: try XCTUnwrap(request.httpBody))
        XCTAssertEqual(body["approval_public_key"], newKey.base64EncodedString())
        XCTAssertEqual(body["signature"], "approval")
        XCTAssertTrue(request.value(forHTTPHeaderField: "KIFF-Device-Signature")?.hasSuffix(",v1=current") == true)

        for _ in 0..<200 where model.approvalKeyLost { try await Task.sleep(nanoseconds: 5_000_000) }
        XCTAssertFalse(model.approvalKeyLost)
        XCTAssertTrue(model.sessionHasApprovalKey)
        XCTAssertNil(model.relink)
        XCTAssertEqual(model.kiff.token, "kiff_dev_x", "the session goes on")
        XCTAssertTrue(sent("POST", "/v1/auth/device/logout").isEmpty, "no sign-out")
    }

    func testARelinkThatKIFFDoesntHaveSaysToSignInAgain() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, registration: (409, Self.holds(Data([0x30, 0x59, 0x09]))))
        XCTAssertTrue(model.approvalKeyLost)
        StubProtocol.responses["POST /v1/me/device/relink"] = (404, #"{"error":"not found"}"#)
        let url = await model.startRelink()
        XCTAssertNil(url)
        XCTAssertNil(model.relink)
        XCTAssertTrue(model.lastError?.contains("sign in again from Settings") == true, model.lastError ?? "")
        XCTAssertTrue(model.approvalKeyLost)
    }

    func testARelinkWhosePromptIsntRecognizedAsksNothingOfKIFF() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, registration: (409, Self.holds(Data([0x30, 0x59, 0x09]))))
        signer.approvalUnrecognized = true
        let url = await model.startRelink()
        XCTAssertNil(url)
        XCTAssertEqual(model.lastError, KIFFClient.notRecognized)
        XCTAssertTrue(sent("POST", "/v1/me/device/relink").isEmpty)
    }

    /// Face ID turned off for tafs and the key gone must never say two things at
    /// once. One state shows: the device's words while it can't approve, the lost key after.
    func testTheLostKeyWaitsForTheDeviceToBeReady() async throws {
        let signer = TwoKeySigner()
        let model = await signedIn(signer, registration: (409, #"{"error":"approval_key_exists","fingerprint":""# + KIFFClient.fingerprint(Data([0x30, 0x59, 0x09])) + #""}"#),
                                   held: Self.heldJSON)
        XCTAssertTrue(model.approvalKeyLost)
        var device = ApprovalReadiness.offForTafs
        model.readApprovalReadiness = { device }
        model.checkApprovalReadiness()
        XCTAssertTrue(model.approvalBlocked)
        XCTAssertFalse(model.showsApprovalKeyLost, "the device's words, not the lost key's")
        device = .ready
        model.checkApprovalReadiness()
        XCTAssertTrue(model.showsApprovalKeyLost)
    }

    /// Its words name what this device asks for, never "Face ID or fingerprints".
    func testTheLostKeyWordsNameThisDevicesBiometry() {
        let kind = Biometry.kind ?? Words.Approval.faceIdTouchId
        XCTAssertTrue(KIFFClient.approvalKeyLost.contains(kind))
        XCTAssertTrue(KIFFClient.notRecognized.contains(kind))
        XCTAssertFalse(KIFFClient.approvalKeyLost.contains("fingerprint"))
        XCTAssertNotEqual(Biometry.kind, Words.Approval.yourPasscode)
    }

    func testTheRelinkMessageIsKIFFs() {
        let message = String(decoding: KIFFClient.relinkMessage(tenant: "t_01", deviceKey: Data([1]), newKey: Data([2]), signedAt: "2026-10-30T22:00:00Z"), as: UTF8.self)
        XCTAssertEqual(message, "kiff.approval-key-relink.v1\nt_01\n" +
                       "4bf5122f344554c53bde2ebb8cd2b7e3d1600ad631c385a5d7cce23c7785459a\n" +
                       "dbc1b4c900ffe48d575b5da5c638040125f65db0fe3e24494b76ea986457d986\n2026-10-30T22:00:00Z")
    }
}
