import XCTest
@testable import Tafs

/// A clock a test moves by hand.
final class MovedClock {
    var now: Date
    init(_ now: Date) { self.now = now }
}

/// The Overview opened again (the owner's iPad): the people and each taf's shares are the model's, kept for
/// `AppModel.peopleFreshFor`, so a visit within it asks KIFF nothing and its lines are there at once; one after it reads
/// them again; a pull or a change made here reads them whatever their age; a sign-out forgets them.
@MainActor
final class OverviewReadsTests: XCTestCase {
    private static let start = Date(timeIntervalSince1970: 1_797_602_400) // 2026-12-18T12:00:00Z
    private static let shares = "/v1/agents/rae-k3f9/grants"
    private static let people = ["/v1/groups", "/v1/tenant/members", "/v1/me/access"]

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        super.tearDown()
    }

    /// Signed in on account t_01, whose one taf is Rae (KIFF agent rae-k3f9), managed by the person signed in.
    private func model(_ clock: MovedClock) async -> AppModel {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: StubSigner(), kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
                             cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session), clock: { clock.now })
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        StubProtocol.responses["GET /v1/groups"] = (200, #"{"groups":[]}"#)
        StubProtocol.responses["GET /v1/tenant/members"] = (200, #"{"members":[{"subject":"usr_7Hq2","role":"owner","status":"active","email":"ana@acme.test","you":true}]}"#)
        StubProtocol.responses["GET " + Self.shares] = (200, #"{"grants":[{"subject":"usr_9Zx1"}]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        StubProtocol.sent = []
        return model
    }

    private func reads(_ path: String) -> Int {
        StubProtocol.sent.filter { $0.httpMethod == "GET" && $0.url?.path == path }.count
    }

    private var peopleReads: Int { Self.people.map(reads).reduce(0, +) }

    func testAnOverviewOpenedAgainWithinTheWindowAsksKIFFNothing() async throws {
        let clock = MovedClock(Self.start)
        let model = await model(clock)
        await model.loadOverview()
        XCTAssertEqual(reads(Self.shares), 1, "the first visit reads Rae's shares")
        XCTAssertGreaterThan(peopleReads, 0, "and the people")
        XCTAssertEqual(model.sharesByAgent["rae-k3f9"], [KIFFClient.Share(subject: "usr_9Zx1")])

        // Opened again a minute later: drawn from what was read, nothing asked.
        StubProtocol.sent = []
        clock.now = Self.start.addingTimeInterval(60)
        await model.loadOverview()
        XCTAssertEqual(reads(Self.shares), 0)
        XCTAssertEqual(peopleReads, 0)
        XCTAssertEqual(model.sharesByAgent["rae-k3f9"], [KIFFClient.Share(subject: "usr_9Zx1")], "the line is there at once")

        // A pull reads them again, whatever their age.
        await model.loadOverview(force: true)
        XCTAssertEqual(reads(Self.shares), 1)
        XCTAssertGreaterThan(peopleReads, 0)
    }

    func testAnOverviewOpenedAfterTheWindowReadsAgain() async throws {
        let clock = MovedClock(Self.start)
        let model = await model(clock)
        await model.loadOverview()
        StubProtocol.sent = []
        StubProtocol.responses["GET " + Self.shares] = (200, #"{"grants":[]}"#)
        clock.now = Self.start.addingTimeInterval(AppModel.peopleFreshFor + 1)
        await model.loadOverview()
        XCTAssertEqual(reads(Self.shares), 1)
        XCTAssertGreaterThan(peopleReads, 0)
        XCTAssertEqual(model.sharesByAgent["rae-k3f9"], [], "the new answer replaces the kept one")
        XCTAssertFalse(AppModel.fresh(Self.start, now: Self.start.addingTimeInterval(-1)), "a clock moved back isn't fresh")
        XCTAssertFalse(AppModel.fresh(nil, now: Self.start))
    }

    /// A share changed here reads that taf's again at once (the share sheet's dismiss), into the copy the Overview draws.
    func testAShareChangedHereIsReadAgainIntoTheOverviewsCopy() async throws {
        let clock = MovedClock(Self.start)
        let model = await model(clock)
        await model.loadOverview()
        StubProtocol.sent = []
        StubProtocol.responses["GET " + Self.shares] = (200, #"{"grants":[{"group":"grp_1"}]}"#)
        let read = await model.refreshShares(agent: "rae-k3f9", force: true)
        XCTAssertEqual(read, [KIFFClient.Share(group: "grp_1")])
        XCTAssertEqual(model.sharesByAgent["rae-k3f9"], [KIFFClient.Share(group: "grp_1")])
        XCTAssertEqual(reads(Self.shares), 1)
        let source = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/ShareViews.swift"), encoding: .utf8)
        XCTAssertTrue(source.contains(".sheet(isPresented: $sharing, onDismiss: { Task { shares = await model.refreshShares(agent: agent, force: true) } }) {"))
        XCTAssertTrue(source.contains(".task { await model.loadOverview() }\n        .refreshable { await model.loadOverview(force: true) }"))
        XCTAssertNil(source.range(of: "@State private var shares: [String: [KIFFClient.Share]]"), "the Overview keeps no copy of its own")
    }

    /// A shared taf whose account's groups couldn't be read says so, and once they are, names who has it.
    func testTheSharedLineSaysWhenTheGroupsCouldntBeRead() async throws {
        let clock = MovedClock(Self.start)
        let model = await model(clock)
        let shares = [KIFFClient.Share(group: "grp_1")]
        StubProtocol.responses["GET /v1/groups"] = (500, #"{"error":"later"}"#)
        XCTAssertFalse(model.peopleRead)
        XCTAssertEqual(ShareLine.sharedWith(shares, model), Words.People.sharing, "not read yet")
        await model.refreshPeople()
        XCTAssertFalse(model.peopleRead)
        XCTAssertEqual(ShareLine.sharedWith(shares, model), try XCTUnwrap(model.peopleError))
        StubProtocol.responses["GET /v1/groups"] = (200, #"{"groups":[{"id":"grp_1","name":"Support","members":[],"agents":["rae-k3f9"]}]}"#)
        await model.refreshPeople()
        XCTAssertTrue(model.peopleRead)
        XCTAssertEqual(ShareLine.sharedWith(shares, model), Words.People.sharedWithPrefix + "Support")
    }

    func testASignOutForgetsThePeopleAndTheShares() async throws {
        let clock = MovedClock(Self.start)
        let model = await model(clock)
        await model.loadOverview()
        model.forgetSession()
        XCTAssertTrue(model.sharesByAgent.isEmpty)
        // Signed in again within the window: everything is read again.
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        await model.useSession("kiff_dev_x", tenant: "t_01")
        StubProtocol.sent = []
        await model.loadOverview()
        XCTAssertEqual(reads(Self.shares), 1)
        XCTAssertGreaterThan(peopleReads, 0)
    }
}
