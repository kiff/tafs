import AVFoundation
import CryptoKit
import LocalAuthentication
import XCTest
@testable import Tafs

/// Settings, Devices: the devices signed in as this person, and signing
/// another one out behind Face ID. This device signs out with Sign out instead.
@MainActor
final class DevicesTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        super.tearDown()
    }

    private let list = #"{"devices":[{"id":"dev_ipad01","name":"iPad","this_device":true,"last_used_at":"2026-10-28T09:00:00Z"},{"id":"dev_phone01","name":"iPhone","last_used_at":"2026-10-20T09:00:00Z"},{"id":"ses_old","name":"kiff/agents e2e","last_seen_at":"2026-10-27T09:00:00Z"}]}"#

    private func signedIn(signer: FaceIDSigner) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: signer,
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session),
                             planque: PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, list)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return model
    }

    /// A session KIFF no longer accepts, as tafs cloud passes it on (401, "KIFF did not accept this sign-in"): the
    /// session is forgotten and sign-in shows, whichever read says so first, never "Couldn't load your tafs" with a
    /// Try again that can't help. The owner's case: a session left by an older build. Anything but a 401 keeps it.
    func testASessionTafsCloudSaysKIFFRefusedIsForgottenAndSignInShows() async {
        let model = await signedIn(signer: FaceIDSigner())
        XCTAssertTrue(model.signedIn)
        StubProtocol.responses["GET /v1/home"] = (503, #"{"error":"unavailable"}"#)
        await model.refresh()
        XCTAssertTrue(model.signedIn, "an outage keeps the session")
        StubProtocol.responses["GET /v1/home"] = (401, #"{"error":"KIFF did not accept this sign-in"}"#)
        await model.refresh()
        XCTAssertFalse(model.signedIn, "refused: signed out, and sign-in shows")
        XCTAssertNil(Keychain.load(AppModel.tokenAccount), "the kept session is gone")
        XCTAssertEqual(model.lastError, KIFFClient.KIFFError.unauthorized.localizedDescription)
    }

    private func deletes() -> [String] {
        StubProtocol.sent.filter { $0.httpMethod == "DELETE" }.compactMap { $0.url?.path }
    }

    func testTheListShowsEachDeviceWithWhenItWasLastUsed() async {
        let model = await signedIn(signer: FaceIDSigner())
        await model.refreshDevices()
        XCTAssertEqual(model.devices.map(\.id), ["dev_ipad01", "dev_phone01", "ses_old"])
        XCTAssertEqual(model.devices.map(\.thisDevice), [true, false, false])
        // A session from before devices says when it was last seen.
        XCTAssertNotNil(model.devices.last?.lastUsed)
        XCTAssertEqual(DevicesView.lastUsed(nil), "Not used yet")
    }

    func testEachDeviceIsCalledWhatKIFFNamesItInTheAppsLanguage() throws {
        // KIFF's display_name, drawn from the device's kind in the app's language; the name it
        // gave at sign-in (in whatever language the app had then) only from a KIFF that sends none.
        let json = #"{"devices":[{"id":"dev_1","name":"tafs en iPad","display_name":"tafs on iPad"},{"id":"dev_2","name":"Ana's iPhone"}]}"#
        struct Response: Decodable { let devices: [KIFFClient.Device] }
        let r = try JSONDecoder().decode(Response.self, from: Data(json.utf8))
        XCTAssertEqual(r.devices.map(\.name), ["tafs on iPad", "Ana's iPhone"])
    }

    /// Removing a device that holds an approval key or a passkey is an approval (KIFF's pairing contract): the
    /// approval key signs the DELETE itself, `kiff.request.v1` over its path and the empty body, behind
    /// Face ID, and the request carries it.
    func testSigningAnotherDeviceOutIsSignedByTheApprovalKey() async throws {
        let signer = FaceIDSigner()
        let model = await signedIn(signer: signer)
        await model.refreshDevices()
        StubProtocol.responses["DELETE /v1/me/devices/dev_phone01"] = (204, "")
        let phone = try XCTUnwrap(model.devices.first { $0.id == "dev_phone01" })
        let done = await model.removeDevice(phone)
        XCTAssertTrue(done)
        XCTAssertEqual(signer.prompts.count, 1, "one Face ID")
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let lines = try XCTUnwrap(signer.prompts.first).components(separatedBy: "\n")
        XCTAssertEqual(Array(lines.prefix(5)), ["kiff.request.v1", "t_01", "DELETE", "/v1/me/devices/dev_phone01", empty])
        XCTAssertEqual(deletes(), ["/v1/me/devices/dev_phone01"])
        let header = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "DELETE" }?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertEqual(header, "t=\(lines[5]),v1=signature", "v1, never a window's v2")
    }

    /// A computer KIFF marks `ask_paused` is let ask again from its row: one Face ID or Touch ID, the approval key signing
    /// KIFF's lift over its path and empty body, then Devices read again. A row without the mark offers and sends nothing.
    func testAPausedComputerIsLetAskAgainSignedByTheApprovalKey() async throws {
        let signer = FaceIDSigner()
        let model = await signedIn(signer: signer)
        let paused = list.replacingOccurrences(of: #"{"id":"dev_phone01","name":"iPhone","#, with: #"{"id":"dev_mac01","name":"MacBook","ask_paused":true,"last_used_at":"2026-10-27T09:00:00Z"},{"id":"dev_phone01","name":"iPhone","#)
        StubProtocol.responses["GET /v1/me/devices"] = (200, paused)
        await model.refreshDevices()
        let mac = try XCTUnwrap(model.devices.first { $0.id == "dev_mac01" })
        XCTAssertTrue(mac.askPaused)
        XCTAssertEqual(model.devices.filter(\.askPaused).map(\.id), ["dev_mac01"], "only where KIFF says so")

        // Not paused: nothing asked, nothing sent.
        let phone = try XCTUnwrap(model.devices.first { $0.id == "dev_phone01" })
        let unpaused = await model.liftAskPause(phone)
        XCTAssertFalse(unpaused)
        XCTAssertTrue(signer.prompts.isEmpty)

        StubProtocol.responses["POST /v1/me/devices/dev_mac01/lift-ask-pause"] = (204, "")
        StubProtocol.responses["GET /v1/me/devices"] = (200, list)
        StubProtocol.sent = []
        let lifted = await model.liftAskPause(mac)
        XCTAssertTrue(lifted)
        XCTAssertEqual(signer.prompts.count, 1, "one Face ID")
        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        let lines = try XCTUnwrap(signer.prompts.first).components(separatedBy: "\n")
        XCTAssertEqual(Array(lines.prefix(5)), ["kiff.request.v1", "t_01", "POST", "/v1/me/devices/dev_mac01/lift-ask-pause", empty])
        let sent = try XCTUnwrap(StubProtocol.sent.last { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/devices/dev_mac01/lift-ask-pause" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=\(lines[5]),v1=signature")
        XCTAssertTrue(StubProtocol.sent.contains { $0.httpMethod == "GET" && $0.url?.path == "/v1/me/devices" }, "Devices read again")
        XCTAssertNil(model.devicesError)

        // KIFF refuses (not the phone it asks through): said in KIFF's words, and Devices read again.
        StubProtocol.responses["GET /v1/me/devices"] = (200, paused)
        await model.refreshDevices()
        StubProtocol.responses["POST /v1/me/devices/dev_mac01/lift-ask-pause"] = (403, #"{"error":"not_its_phone","detail":"only the phone this computer asks lifts its pause"}"#)
        let refused = await model.liftAskPause(try XCTUnwrap(model.devices.first { $0.id == "dev_mac01" }))
        XCTAssertFalse(refused)
        XCTAssertNotNil(model.devicesError)
    }

    func testThisDeviceAndARefusedFaceIDRemoveNothing() async throws {
        let signer = FaceIDSigner()
        let model = await signedIn(signer: signer)
        await model.refreshDevices()
        let ipad = try XCTUnwrap(model.devices.first { $0.thisDevice })
        let removedSelf = await model.removeDevice(ipad)
        XCTAssertFalse(removedSelf, "this device signs out with Sign out")
        signer.refuse = true
        let phone = try XCTUnwrap(model.devices.first { $0.id == "dev_phone01" })
        let removed = await model.removeDevice(phone)
        XCTAssertFalse(removed)
        XCTAssertTrue(deletes().isEmpty)
        // Said, never silent: a key that couldn't sign says why, and a closed prompt that it wasn't confirmed.
        let what = Words.Settings.Devices.signOutPrompt(device: try XCTUnwrap(phone.name))
        XCTAssertEqual(model.devicesError?.hasPrefix("“" + what + "” didn't go through."), true, model.devicesError ?? "")
        signer.refuse = false
        signer.throwing = LAError(.userCancel)
        let cancelled = await model.removeDevice(phone)
        XCTAssertFalse(cancelled)
        XCTAssertEqual(model.devicesError, "Cancelled. Nothing changed.")
        XCTAssertTrue(deletes().isEmpty)
    }

    // MARK: Pairing a computer (KIFF's pairing contract §5.3)

    private func pairingCode() throws -> PairingRequest {
        let exp = ISO8601DateFormatter().string(from: Date().addingTimeInterval(120))
        let fields: [String: Any] = ["v": "kiff.pair.v1", "pub": PairingTests.pub, "approval_pub": PairingTests.approvalPub, "name": "tafs on this Windows PC",
                                     "platform": "windows", "kind": "hello", "nonce": PairingTests.nonce, "exp": exp]
        return try PairingRequest.read(String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self)).get()
    }

    /// The approval key signs `POST /v1/me/pairings` over the QR's fields, behind one Face ID, never in a
    /// window; KIFF's code, the one checked, is said as done, and Devices is read again.
    func testPairingIsSignedByTheApprovalKeyOverTheCodesFields() async throws {
        let signer = FaceIDSigner()
        let model = await signedIn(signer: signer)
        let request = try pairingCode()
        StubProtocol.responses["POST /v1/me/pairings"] = (201, #"{"pairing":{"id":"pair_1","code":"XFI4MD","expires":"2026-11-14T21:00:00Z"}}"#)
        StubProtocol.sent = []
        let outcome = await model.pairComputer(request)
        XCTAssertEqual(outcome, .paired(Words.Settings.Devices.pairDone(device: "tafs on this Windows PC", code: "XFI4MD")))

        XCTAssertEqual(signer.prompts.count, 1, "one Face ID")
        let lines = try XCTUnwrap(signer.prompts.first).components(separatedBy: "\n")
        let bodyHash = SHA256.hash(data: request.body).map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(Array(lines.prefix(5)), ["kiff.request.v1", "t_01", "POST", "/v1/me/pairings", bodyHash])
        let sent = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/pairings" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=\(lines[5]),v1=signature", "v1, never a window's v2")
        XCTAssertTrue(StubProtocol.sent.contains { $0.httpMethod == "GET" && $0.url?.path == "/v1/me/devices" }, "Devices read again")
    }

    private func reads() -> Int {
        StubProtocol.sent.filter { $0.httpMethod == "GET" && $0.url?.path == "/v1/me/devices" }.count
    }

    /// The computer finishes its half after the phone's yes, so KIFF may list it only later: Devices is
    /// read again until it shows, then no more. As Android's (tafs#1281).
    func testAComputerKIFFListsOnlyAfterItsOwnHalfIsReadUntilItShowsThenNoMore() async throws {
        let model = await signedIn(signer: FaceIDSigner())
        model.pairFollowNanoseconds = 1_000_000
        await model.refreshDevices()
        StubProtocol.responses["POST /v1/me/pairings"] = (201, #"{"pairing":{"id":"pair_1","code":"XFI4MD","expires":"2026-11-14T21:00:00Z"}}"#)
        // The read right after the yes still has the old list; the next one lists the computer.
        let listed = #"{"devices":[{"id":"dev_ipad01","name":"iPad","this_device":true},{"id":"dev_pc01","name":"tafs on this Windows PC"}]}"#
        StubProtocol.thenRespond = ["GET /v1/me/devices": ["GET /v1/me/devices": (200, listed)]]
        StubProtocol.sent = []
        _ = await model.pairComputer(try pairingCode())
        XCTAssertEqual(reads(), 1, "the read right after the yes")
        XCTAssertFalse(model.devices.contains { $0.id == "dev_pc01" })
        await model.pairFollow?.value
        XCTAssertTrue(model.devices.contains { $0.id == "dev_pc01" }, "listed without reopening Devices")
        XCTAssertEqual(reads(), 2, "listed: no more reads")
    }

    /// KIFF never lists a new device: Devices is read at most ten times more, then the phone stops.
    func testADeviceKIFFNeverListsIsReadAtMostTenTimesMore() async throws {
        let model = await signedIn(signer: FaceIDSigner())
        model.pairFollowNanoseconds = 1_000_000
        await model.refreshDevices()
        StubProtocol.responses["POST /v1/me/pairings"] = (201, #"{"pairing":{"id":"pair_1","code":"XFI4MD","expires":"2026-11-14T21:00:00Z"}}"#)
        StubProtocol.sent = []
        _ = await model.pairComputer(try pairingCode())
        await model.pairFollow?.value
        XCTAssertEqual(AppModel.pairFollowReads, 10)
        XCTAssertEqual(reads(), 1 + AppModel.pairFollowReads)
    }

    /// A pairing that didn't go through starts no reads.
    func testARefusedPairingFollowsNothing() async throws {
        let model = await signedIn(signer: FaceIDSigner())
        model.pairFollowNanoseconds = 1_000_000
        await model.refreshDevices()
        StubProtocol.responses["POST /v1/me/pairings"] = (409, #"{"error":"pairing_used"}"#)
        StubProtocol.sent = []
        _ = await model.pairComputer(try pairingCode())
        XCTAssertNil(model.pairFollow)
        XCTAssertEqual(reads(), 0)
    }

    /// Add a device's camera preview follows how the screen is held, the four ways (the owner's iPad
    /// showed a computer turned 90° in landscape). The simulator has no camera, so the turn is checked here.
    func testTheCameraPreviewFollowsTheScreensOrientation() {
        XCTAssertEqual(QRScannerController.previewAngle(.portrait), 90)
        XCTAssertEqual(QRScannerController.previewAngle(.landscapeRight), 0)
        XCTAssertEqual(QRScannerController.previewAngle(.landscapeLeft), 180)
        XCTAssertEqual(QRScannerController.previewAngle(.portraitUpsideDown), 270)
        XCTAssertEqual(QRScannerController.previewAngle(.unknown), 90)
        XCTAssertEqual(QRScannerController.videoOrientation(.portrait), .portrait)
        XCTAssertEqual(QRScannerController.videoOrientation(.landscapeRight), .landscapeRight)
        XCTAssertEqual(QRScannerController.videoOrientation(.landscapeLeft), .landscapeLeft)
        XCTAssertEqual(QRScannerController.videoOrientation(.portraitUpsideDown), .portraitUpsideDown)
    }

    /// KIFF's code differs from the one checked: the person is told, and to sign it out if it isn't theirs.
    func testAKIFFCodeThatDiffersIsSaid() throws {
        let request = try pairingCode()
        XCTAssertEqual(AppModel.pairedWords(request, kiffCode: "ZZZZZZ"),
                       Words.Settings.Devices.pairCodeDiffers(device: "tafs on this Windows PC", kiff: "ZZZZZZ", shown: "XFI4MD"))
    }

    /// A refusal in KIFF's words when it sent them; the app's own for each known code where it sent none.
    func testARefusedPairingIsSaidInKIFFsWordsFirst() {
        XCTAssertEqual(AppModel.pairingRefusal(message: "Ce code a expiré.", reason: "pairing_expired"), "Ce code a expiré.")
        XCTAssertEqual(AppModel.pairingRefusal(message: "pairing_expired", reason: "pairing_expired"), Words.Settings.Devices.pairExpired)
        XCTAssertEqual(AppModel.pairingRefusal(message: "pairing_used", reason: "pairing_used"), Words.Settings.Devices.pairUsed)
        XCTAssertEqual(AppModel.pairingRefusal(message: "key_registered", reason: "key_registered"), Words.Settings.Devices.pairKeyRegistered)
        XCTAssertEqual(AppModel.pairingRefusal(message: "invalid_pairing", reason: "invalid_pairing"), Words.Settings.Devices.pairInvalid)
    }

    /// KIFF's refusal reaches the model with its words as the message and its code as the reason.
    func testKIFFsRefusalCarriesItsWords() async throws {
        let model = await signedIn(signer: FaceIDSigner())
        StubProtocol.responses["POST /v1/me/pairings"] = (409, #"{"error":"pairing_used","words":"Ce code a déjà servi."}"#)
        let used = await model.pairComputer(try pairingCode())
        XCTAssertEqual(used, .failed("Ce code a déjà servi."))
        StubProtocol.responses["POST /v1/me/pairings"] = (400, #"{"error":"pairing_expired"}"#)
        let expired = await model.pairComputer(try pairingCode())
        XCTAssertEqual(expired, .failed(Words.Settings.Devices.pairExpired))
    }

    /// A cancelled Face ID sends nothing.
    func testACancelledFaceIDSendsNoPairing() async throws {
        let signer = FaceIDSigner()
        signer.refuse = true
        let model = await signedIn(signer: signer)
        StubProtocol.sent = []
        let cancelled = await model.pairComputer(try pairingCode())
        XCTAssertEqual(cancelled, .cancelled)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path == "/v1/me/pairings" })
    }

    /// What the alert says before the code, by kind, and a code the phone won't pair in words.
    func testTheAlertSaysWhatPairingGives() throws {
        let lines = PairComputerView.lines(try pairingCode())
        XCTAssertEqual(lines, [Words.Settings.Devices.pairGivesHello(device: "tafs on this Windows PC"), Words.Settings.Devices.pairOnlyNow])
        XCTAssertEqual(PairComputerView.words(.notAPairingCode), Words.Settings.Devices.pairNotAPairing)
        XCTAssertEqual(PairComputerView.words(.expired), Words.Settings.Devices.pairExpired)
        XCTAssertEqual(PairComputerView.words(.badKeys), Words.Settings.Devices.pairInvalid)
        XCTAssertEqual(PairComputerView.check(try pairingCode()), Words.Settings.Devices.pairCheck(code: "XFI4MD"))
    }

    /// A computer with its device key in software (`key_store: "software"`) pairs view-only: the alert says
    /// it shows the tafs and sends approvals to this phone, never that it approves with a passkey.
    func testAViewOnlyComputersAlertSaysItSendsApprovalsToThePhone() throws {
        let exp = ISO8601DateFormatter().string(from: Date().addingTimeInterval(120))
        let fields: [String: Any] = ["v": "kiff.pair.v1", "pub": PairingTests.pub, "name": "tafs on this Mac", "platform": "macos",
                                     "kind": "passkey", "key_store": "software", "nonce": PairingTests.nonce, "exp": exp]
        let mac = try PairingRequest.read(String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self)).get()
        XCTAssertEqual(PairComputerView.lines(mac), [Words.Settings.Devices.pairGivesView(device: "tafs on this Mac"), Words.Settings.Devices.pairOnlyNow])
        XCTAssertFalse(PairComputerView.lines(mac).contains(Words.Settings.Devices.pairGivesPasskey(device: "tafs on this Mac")))
        XCTAssertEqual(Words.Settings.Devices.pairGivesView(device: "tafs on this Mac"), "tafs on this Mac will show your tafs and send approvals to this phone.")
        // A passkey computer with a hardware key keeps today's lines.
        var hardware = fields
        hardware["key_store"] = nil
        let passkey = try PairingRequest.read(String(decoding: try JSONSerialization.data(withJSONObject: hardware), as: UTF8.self)).get()
        XCTAssertEqual(PairComputerView.lines(passkey), [Words.Settings.Devices.pairGivesPasskey(device: "tafs on this Mac"), Words.Settings.Devices.pairOnlyNow])
    }

    /// A phone or tablet (§5.8): what it gets whatever its biometric, only one in hand now, and the
    /// question names the new phone or tablet, not a computer.
    func testThePhoneAlertSaysWhatAPhoneGets() throws {
        let exp = ISO8601DateFormatter().string(from: Date().addingTimeInterval(120))
        let fields: [String: Any] = ["v": "kiff.pair.v1", "pub": PairingTests.pub, "approval_pub": PairingTests.approvalPub, "name": "tafs on iPad",
                                     "platform": "ipados", "kind": "enclave", "device_kind": "ipad", "nonce": PairingTests.nonce, "exp": exp]
        let ipad = try PairingRequest.read(String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self)).get()
        XCTAssertEqual(PairComputerView.lines(ipad), [Words.Settings.Devices.pairGivesPhone(device: "tafs on iPad"), Words.Settings.Devices.pairOnlyNowPhone])
        XCTAssertEqual(PairComputerView.check(ipad), Words.Settings.Devices.pairCheckPhone(code: "XFI4MD"))
        XCTAssertEqual(Words.Settings.Devices.pair, "Add a device")
    }
}
