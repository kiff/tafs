import XCTest
@testable import Tafs

/// A halt: one tap and no Face ID halts a taf, or all of them, through
/// tafs cloud; it reads Halted only once kiff/agents, KIFF and planque all hold it. Resuming
/// asks for Face ID, is signed to KIFF first, and lets tafs cloud run it again only after.
@MainActor
final class HaltTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        super.tearDown()
    }

    private static let halting = #"{"halt":{"state":"halting","halted_at":"2026-10-21T23:00:00Z","runtime":true,"kiff":true,"planque":false,"account":false,"stopped":1}}"#
    private static let halted = #"{"halt":{"state":"halted","halted_at":"2026-10-21T23:00:00Z","runtime":true,"kiff":true,"planque":true,"account":false,"stopped":0}}"#
    private static let running = #"{"halt":{"state":"running","halted_at":"2026-10-21T23:00:00Z","runtime":false,"kiff":false,"planque":false,"account":false,"stopped":0}}"#

    private func signedIn(signer: ApprovalSigning) async throws -> (AppModel, UUID) {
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
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let rae = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)
        return (model, rae)
    }

    private func sent(_ method: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.path == path }
    }

    func testHaltsInOneTapAndReadsHaltedOnlyOnceAllHoldIt() async throws {
        let signer = FaceIDSigner()
        let (model, rae) = try await signedIn(signer: signer)
        XCTAssertNil(model.haltState(rae), "not read yet: never said to run")

        StubProtocol.responses["POST /v1/tafs/depl_1/halt"] = (200, Self.halting)
        await model.halt(rae)
        XCTAssertEqual(model.haltState(rae)?.state, .halting, "planque hasn't confirmed: not halted yet")
        XCTAssertTrue(signer.prompts.isEmpty, "halting asks for no Face ID")
        XCTAssertEqual(sent("POST", "/v1/tafs/depl_1/halt").count, 1)
        XCTAssertNil(sent("POST", "/v1/tafs/depl_1/halt").first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))

        StubProtocol.responses["GET /v1/tafs/depl_1/halt"] = (200, Self.halted)
        await model.refreshHalt(rae)
        let h = try XCTUnwrap(model.haltState(rae))
        XCTAssertEqual(h.state, .halted)
        XCTAssertTrue(h.runtime && h.kiff && h.planque)
    }

    func testResumesInKIFFSignedThenInTafsCloud() async throws {
        let signer = FaceIDSigner()
        let (model, rae) = try await signedIn(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/halt"] = (200, Self.halted)
        await model.halt(rae)
        StubProtocol.responses["POST /v1/agents/rae-k3f9/resume"] = (200, #"{"state":"running"}"#)
        StubProtocol.responses["DELETE /v1/tafs/depl_1/halt"] = (200, Self.running)

        let resumed = await model.resumeHalt(rae)
        XCTAssertTrue(resumed, model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.resume.v1|t_01|rae-k3f9"], "one Face ID")
        let kiff = try XCTUnwrap(sent("POST", "/v1/agents/rae-k3f9/resume").first)
        XCTAssertNotNil(kiff.value(forHTTPHeaderField: "KIFF-Device-Signature"), "KIFF takes a resume only signed by the phone")
        let order = StubProtocol.sent.compactMap { r -> String? in
            guard let m = r.httpMethod, m != "GET" else { return nil }
            return "\(m) \(r.url?.path ?? "")"
        }
        XCTAssertEqual(order, ["POST /v1/tafs/depl_1/halt", "POST /v1/agents/rae-k3f9/resume", "DELETE /v1/tafs/depl_1/halt"])
        XCTAssertEqual(model.haltState(rae)?.state, .running)
        XCTAssertNil(model.kiff.setupSigner)
    }

    func testAResumeKIFFRefusesNeverReachesTafsCloud() async throws {
        let signer = FaceIDSigner()
        let (model, rae) = try await signedIn(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/halt"] = (200, Self.halted)
        await model.halt(rae)
        StubProtocol.responses["POST /v1/agents/rae-k3f9/resume"] = (403, #"{"error":"the device signature doesn't check"}"#)

        let resumed = await model.resumeHalt(rae)
        XCTAssertFalse(resumed)
        XCTAssertTrue(sent("DELETE", "/v1/tafs/depl_1/halt").isEmpty)
        XCTAssertEqual(model.haltState(rae)?.state, .halted)
        XCTAssertTrue(model.lastError?.hasPrefix("KIFF didn't resume Rae") == true, model.lastError ?? "")
        XCTAssertEqual(model.haltError(rae), model.lastError, "the error is available on the Halt screen itself")
    }

    func testNoFaceIDNoResume() async throws {
        let signer = FaceIDSigner()
        signer.refuse = true
        let (model, rae) = try await signedIn(signer: signer)
        StubProtocol.responses["POST /v1/tafs/depl_1/halt"] = (200, Self.halted)
        await model.halt(rae)
        let resumed = await model.resumeHalt(rae)
        XCTAssertFalse(resumed)
        XCTAssertTrue(sent("POST", "/v1/agents/rae-k3f9/resume").isEmpty)
        XCTAssertNotNil(model.haltError(rae), "a missing or cancelled confirmation explains why Resume did not happen")
    }

    func testAStalledResumeReleasesTheButtonAndIgnoresLateConfirmation() async throws {
        let signer = StalledResumeSigner()
        let (model, rae) = try await signedIn(signer: signer)
        model.resumeConfirmationWait = { while signer.answer == nil { await Task.yield() } }
        let resumed = await model.resumeHalt(rae)
        XCTAssertFalse(resumed)
        XCTAssertEqual(model.haltError(rae), "\(Biometry.name) timed out. Try again.")
        XCTAssertTrue(signer.cancelled)
        XCTAssertTrue(sent("POST", "/v1/agents/rae-k3f9/resume").isEmpty)
        signer.answer?.resume(returning: "late-signature"); signer.answer = nil
        await Task.yield()
        XCTAssertTrue(sent("POST", "/v1/agents/rae-k3f9/resume").isEmpty, "the timed-out answer never resumes KIFF")
    }

    func testHaltsAndResumesEveryTaf() async throws {
        let signer = FaceIDSigner()
        let (model, _) = try await signedIn(signer: signer)
        StubProtocol.responses["POST /v1/halt"] = (200, Self.halted)
        await model.halt(nil)
        XCTAssertEqual(model.haltState(nil)?.state, .halted)
        StubProtocol.responses["POST /v1/resume"] = (200, #"{"state":"running"}"#)
        StubProtocol.responses["DELETE /v1/halt"] = (200, Self.running)
        let resumed = await model.resumeHalt(nil)
        XCTAssertTrue(resumed, model.lastError ?? "")
        XCTAssertEqual(signer.prompts, ["tafs.resume.v1|t_01|*"])
        XCTAssertNotNil(sent("POST", "/v1/resume").first?.value(forHTTPHeaderField: "KIFF-Device-Signature"))
        XCTAssertEqual(model.haltState(nil)?.state, .running)
    }

    /// A model signed in to an account whose home list is `home`, with the account's halt as `halt`.
    private func signedIn(home: String, halt: String, answers: Int = 200) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: FaceIDSigner(),
                             kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, home)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/halt"] = (answers, halt)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return model
    }

    /// A halt outlives the tafs it was made over. With no taf left, the account's halt is still
    /// read and Home still offers its row: the only place to resume from.
    func testAHaltedAccountWithNoTafStillOffersItsHalt() async throws {
        let model = await signedIn(home: HomeJSON.empty, halt: Self.halted)
        XCTAssertTrue(model.cloudTafs.isEmpty)
        XCTAssertEqual(model.haltState(nil)?.state, .halted, "read with the refresh, with no row to read it")
        XCTAssertTrue(model.showsAccountHalt)
        XCTAssertEqual(sent("GET", "/v1/halt").count, 1)

        // Resumed from there: with no taf and nothing halted, the row goes. The refresh after a
        // resume reads the account's halt again, and tafs cloud says it runs.
        StubProtocol.responses["POST /v1/resume"] = (200, #"{"state":"running"}"#)
        StubProtocol.responses["DELETE /v1/halt"] = (200, Self.running)
        StubProtocol.responses["GET /v1/halt"] = (200, Self.running)
        let resumed = await model.resumeHalt(nil)
        XCTAssertTrue(resumed, model.lastError ?? "")
        XCTAssertEqual(model.haltState(nil)?.state, .running)
        XCTAssertFalse(model.showsAccountHalt)
        XCTAssertEqual(sent("GET", "/v1/halt").count, 2, "read again by the refresh after the resume")
    }

    /// Halting counts too: the account isn't running, so its row stays while it settles.
    func testAnAccountStillHaltingWithNoTafOffersItsHalt() async throws {
        let model = await signedIn(home: HomeJSON.empty, halt: Self.halting)
        XCTAssertTrue(model.showsAccountHalt)
    }

    /// An account that runs, with no taf, has nothing to halt: no row, as before.
    func testARunningAccountWithNoTafOffersNoHalt() async throws {
        let model = await signedIn(home: HomeJSON.empty, halt: Self.running)
        XCTAssertEqual(model.haltState(nil)?.state, .running)
        XCTAssertFalse(model.showsAccountHalt)
    }

    /// With a taf, the row is there as before, and reads the halt for itself: the refresh doesn't.
    func testWithATafTheRowIsOfferedAndTheRefreshReadsNoHalt() async throws {
        let model = await signedIn(home: HomeJSON.list([HomeJSON.rae]), halt: Self.running)
        XCTAssertFalse(model.cloudTafs.isEmpty)
        XCTAssertTrue(model.showsAccountHalt)
        XCTAssertEqual(sent("GET", "/v1/halt").count, 0)
    }

    /// A halt that couldn't be read is said to be so, never "Running", and what was read before stands beside why.
    func testAHaltThatCouldntBeReadIsNeverSaidToRun() async throws {
        let (model, rae) = try await signedIn(signer: FaceIDSigner())
        XCTAssertNil(model.haltState(rae))
        XCTAssertEqual(HaltScreen.notRead(rae, model.haltUnread(rae)), Words.Common.loading)

        StubProtocol.responses["GET /v1/tafs/depl_1/halt"] = (503, #"{"error":"unavailable"}"#)
        await model.refreshHalt(rae)
        XCTAssertNil(model.haltState(rae))
        let why = try XCTUnwrap(model.haltUnread(rae))
        XCTAssertEqual(HaltScreen.notRead(rae, why), Words.Common.couldNotReadWhy(what: Words.Taf.Halt.title, why: why))

        // Halting only takes authority away: it works with the halt unread, and its answer is a read.
        StubProtocol.responses["POST /v1/tafs/depl_1/halt"] = (200, Self.halted)
        await model.halt(rae)
        XCTAssertEqual(model.haltState(rae)?.state, .halted)
        XCTAssertNil(model.haltUnread(rae))

        await model.refreshHalt(rae)
        XCTAssertEqual(model.haltState(rae)?.state, .halted, "the last one read stands")
        XCTAssertNotNil(model.haltUnread(rae), "and the screen says it couldn't be read again")
    }

    /// With no taf left, an account whose halt couldn't be read may be halted: its row stays, the one way to resume.
    func testAnAccountWhoseHaltCouldntBeReadKeepsItsRow() async throws {
        let model = await signedIn(home: HomeJSON.empty, halt: Self.running, answers: 503)
        XCTAssertNil(model.haltState(nil))
        XCTAssertTrue(model.showsAccountHalt)
    }

    func testKIFFTakesAResumeOnlySigned() {
        XCTAssertTrue(KIFFClient.signsSetup("/v1/agents/rae-k3f9/resume"))
        XCTAssertTrue(KIFFClient.signsSetup("/v1/resume"))
        XCTAssertFalse(KIFFClient.signsSetup("/v1/agents/rae-k3f9/halt"), "a halt only takes authority away: no signature")
        XCTAssertFalse(KIFFClient.signsSetup("/v1/agents//resume"))
    }
}

@MainActor
private final class StalledResumeSigner: ApprovalSigning {
    var publicKeyDER: Data { Data() }
    var answer: CheckedContinuation<String, Error>?
    var cancelled = false
    func sign(_ message: Data, reason: String) async throws -> String {
        try await withCheckedThrowingContinuation { answer = $0 }
    }
    func signConfirmed(_ message: Data) throws -> String { "current" }
    func cancelConfirmation() { cancelled = true }
}
