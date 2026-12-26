import XCTest
@testable import Tafs

/// A change's card in Coach's thread, answered on another device: a yes there installs the version without a word in the
/// thread, so the card here learns it only from its taf's dial. While the card waits, the thread is read on and so is the dial;
/// once the version is live, or another has taken its place, nothing waits. A version turned down and a later one installed
/// is "replaced", never "live".
@MainActor
final class ChangeCardYesElsewhereTests: XCTestCase {
    private let knobPath = "/v1/tafs/depl_1/knob"

    override func tearDown() {
        Keychain.delete(AppModel.tokenAccount)
        Keychain.delete(AppModel.tenantAccount)
        Keychain.delete(AppModel.keyedAccount)
        Keychain.delete(AppModel.planqueAccount)
        super.tearDown()
    }

    private func model(versions: [Int] = [8]) async throws -> (AppModel, UUID) {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: RecordingSigner(),
            kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
            cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session),
            planque: PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.list([HomeJSON.rae]))
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        StubProtocol.responses["GET /v1/me/access"] = (200, #"{"agents":{"rae-k3f9":{"use":true,"oversee":true,"manage":true,"groups":[]}}}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        await model.refreshPeople()
        let id = try XCTUnwrap(model.tafs.first { $0.name == "Rae" }?.id)
        let cards = versions.enumerated().map { i, v in
            #"{"at":"2026-12-26T09:0\#(i):00.000Z","session":"s1","run":"r1","seq":\#(i + 2),"component":{"type":"knob","id":"dial-v\#(v)","taf_id":"depl_1","version":\#(v)}}"#
        }.joined(separator: ",")
        let asked = #"{"at":"2026-12-26T08:59:00.000Z","from":"owner","kind":"message","text":"Make it run at 9","session":"s1"}"#
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":\#(SetupTests.setupJSON)}"#)
        StubProtocol.responses["GET /v1/tafs/taf-setup/conversation"] = (200, #"{"messages":[\#(asked)],"components":[\#(cards)]}"#)
        await model.loadSetup()
        return (model, id)
    }

    func testAWaitingChangeCardKeepsItsDialReadTillAYesElsewhereMakesItLive() async throws {
        let (model, id) = try await model()
        XCTAssertEqual(model.knobCardsWaiting, [id], "the dial isn't read yet: the card waits")
        XCTAssertTrue(model.cardWaitsForItsAnswer, "so the thread is read on, past the budget")

        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":7,"draft":{"version":8,"wakes":["Weekdays at 09:00"],"what":[],"results":[]}}"#)
        await model.loadKnob(id)
        XCTAssertEqual(model.knobCardsWaiting, [id], "version 8 is the draft and 7 is live: it still waits")

        // A yes on the phone installed version 8: the dial says so, and nothing waits any more.
        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":8,"wakes":[]}"#)
        await model.loadKnob(id)
        XCTAssertEqual(model.knobCardsWaiting, [], "live at its own version")
        XCTAssertFalse(model.cardWaitsForItsAnswer)

        // Another version took its place: the card no longer waits either.
        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":7,"draft":{"version":9,"wakes":["Weekdays at 10:00"],"what":[],"results":[]}}"#)
        await model.loadKnob(id)
        XCTAssertEqual(model.knobCardsWaiting, [], "a draft of another version: replaced")

        let app = try source("Tafs/App/AppModel.swift")
        XCTAssertTrue(app.contains("            await loadSetupThread()\n            for taf in knobCardsWaiting { await loadKnob(taf) }"),
                      "each read of the thread reads the waiting card's dial too")
        XCTAssertTrue(app.contains("for taf in self?.knobCardsWaiting ?? [] { await self?.loadKnob(taf) }"), "and on coming back")
        XCTAssertTrue(app.contains("        } || !knobCardsWaiting.isEmpty\n"), "a waiting change card keeps the thread read")
        let view = try source("Tafs/Views/SetupChatView.swift")
        XCTAssertTrue(view.contains("if let version = component.version, let live, live == version {"),
                      "live only at its own version: one turned down, then another installed, is replaced")
    }

    /// A taf changed twice in one chat: the first change live, the second's card waiting. The second is followed, and a dial
    /// moving under the waiting card holds its yes a moment.
    func testASecondChangeToTheSameTafInOneChatIsFollowedToo() async throws {
        let (model, id) = try await model(versions: [8, 9])
        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":8,"draft":{"version":9,"wakes":["Weekdays at 08:00"],"what":[],"results":[]}}"#)
        await model.loadKnob(id)
        XCTAssertEqual(model.knobCardsWaiting, [id], "the first card is live, the second waits: its taf is followed")
        XCTAssertNil(model.knobsChanged[id], "the first read of the dial is no change")

        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":8,"draft":{"version":10,"wakes":["Weekdays at 07:00"],"what":[],"results":[]}}"#)
        await model.loadKnob(id)
        XCTAssertNotNil(model.knobsChanged[id], "the dial's draft moved while drawn: the yes waits a moment")
        let view = try source("Tafs/Views/SetupChatView.swift")
        XCTAssertTrue(view.contains(".buttonStyle(PrimaryButtonStyle()).disabled(busy || moved)"), "the change card's yes waits")
    }

    /// "This taf changed" for Coach itself (a card in its chat answered on another device): Coach isn't in Home's list, so its
    /// own id reads its chat again and the dial of the change card waiting there, at once. Another taf's id doesn't read it.
    func testCoachsOwnChangeReadsItsChatAndTheWaitingCardsDialAtOnce() async throws {
        let (model, id) = try await model()
        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":7,"draft":{"version":8,"wakes":["Weekdays at 09:00"],"what":[],"results":[]}}"#)
        await model.loadKnob(id)
        XCTAssertEqual(model.knobCardsWaiting, [id], "the change card waits")

        let read = { StubProtocol.sent.filter { $0.httpMethod == "GET" }.compactMap { $0.url?.path } }
        StubProtocol.sent = []
        await model.liveChange("taf", cloudTafID: "depl_1")
        XCTAssertFalse(read().contains("/v1/tafs/taf-setup/conversation"), "another taf's change doesn't read Coach's chat")

        // The yes was given on the phone: version 8 is live.
        StubProtocol.responses["GET " + knobPath] = (200, #"{"version":8,"wakes":[]}"#)
        StubProtocol.sent = []
        await model.liveChange("taf", cloudTafID: "taf-setup")
        XCTAssertTrue(read().contains("/v1/tafs/taf-setup/conversation"), "Coach's own change reads its chat again")
        XCTAssertTrue(read().contains(knobPath), "and the waiting card's dial")
        XCTAssertEqual(model.knobCardsWaiting, [], "so the card's buttons go here at once")

        StubProtocol.sent = []
        await model.liveChange("taf_chat", cloudTafID: "taf-setup")
        XCTAssertTrue(read().contains("/v1/tafs/taf-setup/conversation"), "a line in Coach's chat with nobody writing reads it too")
    }

    private func source(_ path: String) throws -> String {
        try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent(path), encoding: .utf8)
    }
}
