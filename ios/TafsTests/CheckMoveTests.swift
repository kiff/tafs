import XCTest
@testable import Tafs

/// A version's check moving onto a new connection as it goes live (docs/api.md, the switch and Install): tafs cloud names
/// it (`check_moved`), the phone shows its words before Face ID and carries `{tool, grant}` back with the install; a move
/// that failed after the switch (`check_not_moved`) offers Move the check. The phone decides none of it.
@MainActor
final class CheckMoveTests: XCTestCase {
    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        super.tearDown()
    }

    private static let moved = #"{"tool":"list_client_invoices_ccc3","grant":"grt_ddd4x","words":"Check: List client invoices"}"#
    private static let openTrial = #"{"id":"tr_1","n":2,"draft":"d_02","started":"2026-10-21T09:00:00Z","used":"2026-10-21T09:00:00Z"}"#
    private static let ended = #"{"started":"2026-10-21T09:00:00Z","ended":"2026-10-21T10:00:00Z","why":"installed","calls":3,"held":1,"refused":0}"#
    private static let twoVersions = #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":true},{"n":2,"note":"Reads the new connection","by":"setup","created":"2026-10-20T07:00:00.5Z","digest":"d2","live":false,"draft":"d_02"}]}"#
    private static let liveTwo = #"{"versions":[{"n":1,"by":"setup","created":"2026-10-19T09:00:00Z","digest":"d1","live":false},{"n":2,"by":"setup","created":"2026-10-20T07:00:00.5Z","digest":"d2","live":true}]}"#
    private static let v2 = TafsCloud.Version(n: 2, note: "Reads the new connection", by: "setup", created: Date(), live: false, draft: "d_02")
    private static let notMoved = #"{"words":"Version 2 is live, but its check still reads the connection you removed.","retry":{"label":"Move the check","check":{"tool":"list_client_invoices_ccc3","grant":"grt_ddd4x"}}}"#

    private func kiffModel(signer: ApprovalSigning, trial: String? = nil) async -> (AppModel, UUID) {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, session: session)
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session)
        let model = AppModel(signer: signer, kiff: kiff, cloud: cloud)
        let rae = trial.map { HomeJSON.rae.replacingOccurrences(of: #""waiting":0,"#, with: #""waiting":0,"trial":\#($0),"#) } ?? HomeJSON.rae
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, #"{"versions":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        return (model, try! XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id))
    }

    private func sent(_ method: String, _ path: String) -> [URLRequest] {
        StubProtocol.sent.filter { $0.httpMethod == method && $0.url?.path == path }
    }

    private func body(_ request: URLRequest?) -> [String: Any] {
        guard let data = request?.httpBody, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
        return json
    }

    /// The switch names where the check moves: kept for the version through the versions read (which doesn't repeat
    /// it), shown before Face ID, and carried back with the install as `{tool, grant}`.
    func testTheSwitchsMovedCheckIsKeptAndCarriedBackWithTheInstall() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner())
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"},"check_moved":\#(Self.moved)}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        await model.loadVersions(id)
        let v2 = try XCTUnwrap(model.versions[id]?.last)

        let sw = await model.prepareSwitch(v2, of: id)
        XCTAssertEqual(sw?.checkMoved?.words, "Check: List client invoices")
        // A versions read with a switch under way names no check_moved: the switch's is kept for the same version.
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions.replacingOccurrences(of: #"]}"#, with: #"],"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"}}"#))
        await model.loadVersions(id)
        XCTAssertEqual(model.switches[id]?.checkMoved?.grant, "grt_ddd4x")

        // Use asks the switch again; its answer without check_moved keeps the one shown.
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"}}"#)
        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        let live = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/versions/2/live").first)
        let check = try XCTUnwrap(body(live)["check"] as? [String: String])
        XCTAssertEqual(check, ["tool": "list_client_invoices_ccc3", "grant": "grt_ddd4x"])
    }

    /// A switch that names no check carries none: the install sends no check, as before.
    func testNoMovedCheckCarriesNone() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner())
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/switch"] = (200, #"{"switching":{"n":2,"draft":"d_02","at":"2026-10-20T08:00:00Z"},"check_moved":{"tool":"x","words":"no grant"}}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"draft","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2}"#)
        await model.loadVersions(id)
        let v2 = try XCTUnwrap(model.versions[id]?.last)
        let done = await model.useVersion(v2, of: id, shownDraft: "v7")
        XCTAssertTrue(done, model.versionErrors[id] ?? "")
        XCTAssertNil(model.switches[id]?.checkMoved, "a check_moved missing a part reads as none")
        let live = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/versions/2/live").first)
        XCTAssertNil(body(live)["check"])
    }

    /// The trial's Try names the check's move, and Install carries it back.
    func testTheTrialsTryNamesTheMoveAndInstallCarriesIt() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner(), trial: Self.openTrial)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02","check_moved":\#(Self.moved)}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"trying","version":"v7"}"#)
        StubProtocol.responses["POST /v1/me/agent-drafts/d_02/confirm"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/install"] = (200, #"{"live":2,"ended":\#(Self.ended)}"#)

        _ = await model.trialCard(Self.v2, of: id)
        XCTAssertEqual(model.trialChecks[id]?.moved.words, "Check: List client invoices")
        let done = await model.installTrial(id, shownDraft: "v7")
        XCTAssertTrue(done, model.trialErrors[id] ?? "")
        let install = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/trial/install").first)
        XCTAssertEqual(body(install)["check"] as? [String: String], ["tool": "list_client_invoices_ccc3", "grant": "grt_ddd4x"])
        XCTAssertNil(model.trialChecks[id], "the trial ended: its word on the check goes with it")
    }

    /// A move that failed after the switch is said with Move the check, which sends the same read back to the live version.
    func testACheckNotMovedOffersMoveTheCheck() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner(), trial: Self.openTrial)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02","check_moved":\#(Self.moved)}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/install"] = (200, #"{"live":2,"ended":\#(Self.ended),"check_not_moved":\#(Self.notMoved)}"#)
        _ = await model.trialCard(Self.v2, of: id)
        _ = await model.installTrial(id)
        let pending = try XCTUnwrap(model.checksNotMoved[id])
        XCTAssertEqual(pending.n, 2)
        XCTAssertEqual(pending.notMoved.label, "Move the check")

        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (200, #"{"live":2,"check_moved":\#(Self.moved)}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.liveTwo)
        let moved = await model.moveCheck(id)
        XCTAssertTrue(moved, model.versionErrors[id] ?? "")
        XCTAssertNil(model.checksNotMoved[id])
        let retry = try XCTUnwrap(sent("POST", "/v1/tafs/depl_1/versions/2/live").first)
        XCTAssertEqual(body(retry)["check"] as? [String: String], ["tool": "list_client_invoices_ccc3", "grant": "grt_ddd4x"])
    }

    /// Move the check refused because what it reads changed (409, tafs cloud's words): said, and the offer goes.
    func testMoveTheCheckRefusedSaysTafsCloudsWords() async throws {
        let (model, id) = await kiffModel(signer: RecordingSigner(), trial: Self.openTrial)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/install"] = (200, #"{"live":2,"ended":\#(Self.ended),"check_not_moved":\#(Self.notMoved)}"#)
        _ = await model.trialCard(Self.v2, of: id)
        _ = await model.installTrial(id)
        XCTAssertNotNil(model.checksNotMoved[id])
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (409, #"{"error":"changed","code":"check_changed","words":"Version 2 isn't installed: what its check would read changed after you saw it."}"#)
        let moved = await model.moveCheck(id)
        XCTAssertFalse(moved)
        XCTAssertEqual(model.versionErrors[id], "Version 2 isn't installed: what its check would read changed after you saw it.")
        XCTAssertNil(model.checksNotMoved[id])
        XCTAssertFalse(sent("GET", "/v1/tafs/depl_1/versions").isEmpty, "the versions are read again after the refusal")
    }

    /// Installs version 2 with a check that didn't move, the versions then reading `versionsAfter`: Move the check is offered.
    private func installWithCheckNotMoved(versionsAfter: String) async throws -> (AppModel, UUID) {
        let (model, id) = await kiffModel(signer: RecordingSigner(), trial: Self.openTrial)
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/try"] = (200, #"{"draft":"d_02"}"#)
        StubProtocol.responses["GET /v1/me/agent-drafts/d_02"] = (200, #"{"id":"d_02","agent_id":"rae-k3f9","status":"confirmed","version":"v7"}"#)
        StubProtocol.responses["POST /v1/tafs/depl_1/trial/install"] = (200, #"{"live":2,"ended":\#(Self.ended),"check_not_moved":\#(Self.notMoved)}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, versionsAfter)
        _ = await model.trialCard(Self.v2, of: id)
        _ = await model.installTrial(id)
        return (model, id)
    }

    /// A stale Move the check: once a read of the versions shows another version live (version 1 went live again from
    /// another device), the offer goes, and the button sends nothing.
    func testMoveTheCheckGoesOnceAnotherVersionIsLive() async throws {
        let (model, id) = try await installWithCheckNotMoved(versionsAfter: Self.liveTwo)
        XCTAssertEqual(model.checksNotMoved[id]?.n, 2, "version 2 is live: the offer stays")
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        await model.loadVersions(id)
        XCTAssertNil(model.checksNotMoved[id])
        let moved = await model.moveCheck(id)
        XCTAssertFalse(moved)
        XCTAssertTrue(sent("POST", "/v1/tafs/depl_1/versions/2/live").isEmpty, "a stale button sends nothing")
    }

    /// A switch under way drops the offer too.
    func testMoveTheCheckGoesWhileASwitchIsUnderWay() async throws {
        let (model, id) = try await installWithCheckNotMoved(versionsAfter: Self.liveTwo)
        XCTAssertNotNil(model.checksNotMoved[id])
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.liveTwo.replacingOccurrences(of: #"]}"#, with: #"],"switching":{"n":1,"at":"2026-10-21T11:00:00Z"}}"#))
        await model.loadVersions(id)
        XCTAssertNil(model.checksNotMoved[id])
    }

    /// A list that names no live version says nothing about it: the offer stays.
    func testAListWithNoLiveVersionKeepsMoveTheCheck() async throws {
        let (model, id) = try await installWithCheckNotMoved(versionsAfter: #"{"versions":[]}"#)
        XCTAssertNotNil(model.checksNotMoved[id])
        await model.loadVersions(id)
        XCTAssertNotNil(model.checksNotMoved[id])
    }

    /// tafs cloud refuses a Move the check whose version isn't live (409 check_not_live): its words are said, the offer goes,
    /// and the versions are read again, so the page shows which version is live now.
    func testMoveTheCheckNotLiveIsSaidAndTheVersionsReadAgain() async throws {
        let (model, id) = try await installWithCheckNotMoved(versionsAfter: Self.liveTwo)
        XCTAssertNotNil(model.checksNotMoved[id])
        let reads = sent("GET", "/v1/tafs/depl_1/versions").count
        StubProtocol.responses["POST /v1/tafs/depl_1/versions/2/live"] = (409, #"{"error":"not live","code":"check_not_live","words":"Version 2 isn't live any more, so its check isn't moved."}"#)
        StubProtocol.responses["GET /v1/tafs/depl_1/versions"] = (200, Self.twoVersions)
        let moved = await model.moveCheck(id)
        XCTAssertFalse(moved)
        XCTAssertEqual(model.versionErrors[id], "Version 2 isn't live any more, so its check isn't moved.")
        XCTAssertNil(model.checksNotMoved[id])
        XCTAssertGreaterThan(sent("GET", "/v1/tafs/depl_1/versions").count, reads, "the versions are read again")
    }
}
