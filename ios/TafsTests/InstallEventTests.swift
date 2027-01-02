import XCTest
@testable import Tafs

/// The one app event an install carries under its Face ID (docs/ios-app.md, "The event at install"), as Android's: which
/// event goes, the body and its bytes, the refusals that send the install again on its own, and tafs cloud's answer.
@MainActor
final class InstallEventTests: XCTestCase {
    private static let filters = #"{"queue":"one","filters":{"tags":["paid","urgent"],"minimum":12.5}}"#

    private func item(_ id: String = "trg_event_1", state: String = "needed", grant: String = "g_9", event: String = "NEW_TICKET",
                      config: String = filters) -> String {
        #"{"id":"\#(id)","kind":"app_event","label":"Support inbox","words":"Listen for new tickets","on":false,"ok":"approve","approval":{"state":"\#(state)","grant":"\#(grant)","event":"\#(event)","config":\#(config)}}"#
    }

    private func knob(_ wakes: [String], version: Int = 2) throws -> TafsCloud.Knob {
        try JSONDecoder().decode(TafsCloud.Knob.self, from: Data(#"{"version":\#(version),"wakes":[\#(wakes.joined(separator: ","))]}"#.utf8))
    }

    private func grant(_ id: String = "g_9", agent: String = "refunds-1", account: String? = "ca_1", status: String = "connected") throws -> PlanqueClient.Grant {
        let a = account.map { #","account":"\#($0)""# } ?? ""
        let json = #"{"id":"\#(id)","status":"\#(status)","text":"","digest":"d","vendor":"Zendesk"\#(a),"request":{"server":"https://backend.composio.dev/api/v3.1","agent":"\#(agent)","tools":[]},"events":[]}"#
        return try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
    }

    /// The one event the version brings, still waiting for its yes, through this taf's own connection with an account, is
    /// carried with exactly its filters. Plant: leave out the live-dial check and the unchanged case below goes red.
    func testAnEventTheVersionBringsIsCarriedWithItsFilters() throws {
        let carried = AppModel.eventToCarry(version: try knob([item()]), live: try knob([], version: 1), grants: [try grant()], agent: "refunds-1")
        let c = try XCTUnwrap(carried)
        XCTAssertEqual(c.trigger, "trg_event_1")
        XCTAssertEqual(c.grant, "g_9")
        XCTAssertEqual(c.account, "ca_1")
        XCTAssertEqual(c.event, "NEW_TICKET")
        XCTAssertEqual(c.config, try knob([item()]).wakes[0].approval?.config)
    }

    /// One the live version already wakes on, the same through the same connection with the same filters, is a line the
    /// change's card needn't draw: a Face ID never signs what its card didn't show, so it keeps its own card.
    func testAnEventTheLiveVersionAlreadyWakesOnIsNeverCarried() throws {
        let live = try knob([item(state: "approved")], version: 1)
        XCTAssertNil(AppModel.eventToCarry(version: try knob([item()]), live: live, grants: [try grant()], agent: "refunds-1"))
        // Its filters changed in the version: that's a change, and it's carried.
        let changed = try knob([item(config: #"{"queue":"two"}"#)])
        XCTAssertNotNil(AppModel.eventToCarry(version: changed, live: live, grants: [try grant()], agent: "refunds-1"))
        // Through another connection: a change too.
        let moved = try knob([item(grant: "g_10")])
        XCTAssertNotNil(AppModel.eventToCarry(version: moved, live: live, grants: [try grant("g_10")], agent: "refunds-1"))
    }

    /// None, or more than one, waiting: nothing is carried, and the install goes as before.
    func testNoneOrTwoWaitingEventsCarryNothing() throws {
        let live = try knob([], version: 1)
        let two = try knob([item(), item("trg_event_2", event: "TICKET_CLOSED")])
        XCTAssertNil(AppModel.eventToCarry(version: two, live: live, grants: [try grant()], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: try knob([item(state: "approved")]), live: live, grants: [try grant()], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: try knob([]), live: live, grants: [try grant()], agent: "refunds-1"))
    }

    /// Heard through another taf's connection, one not connected, or one with no account: never carried. A stop that isn't
    /// a well-formed `trg_event_<n>` isn't either.
    func testAnEventNotHeardThroughThisTafsOwnConnectionIsNeverCarried() throws {
        let version = try knob([item()]), live = try knob([], version: 1)
        XCTAssertNil(AppModel.eventToCarry(version: version, live: live, grants: [try grant(agent: "other-2")], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: version, live: live, grants: [try grant(status: "disconnected")], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: version, live: live, grants: [try grant(account: nil)], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: version, live: live, grants: [try grant(account: "")], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: try knob([item("trg_event_0")]), live: live, grants: [try grant()], agent: "refunds-1"))
        XCTAssertNil(AppModel.eventToCarry(version: try knob([item("trg_door_1")]), live: live, grants: [try grant()], agent: "refunds-1"))
    }

    /// The live POST carries `event: {trigger, grant, subscribe}` with planque's body as its UTF-8 text, the bytes hashed,
    /// beside the check; with no event, the bytes are as they always were.
    func testTheLiveRequestCarriesTheEventWithPlanquesBodyAsSigned() throws {
        let cloud = TafsCloud(token: "t")
        let subscribe = try PlanqueClient.subscribeEventBody(account: "ca_1", slug: "NEW_TICKET", config: ["queue": .string("one")])
        let moved = TafsCloud.CheckMoved(tool: "list_tickets", grant: "g_9", words: "w")
        let request = try cloud.liveRequest("depl_1", version: 2, check: moved,
                                            event: .init(trigger: "trg_event_1", grant: "g_9", subscribe: subscribe))
        XCTAssertEqual(request.path, "/v1/tafs/depl_1/versions/2/live")
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: request.body) as? [String: Any])
        XCTAssertEqual(body["check"] as? [String: String], ["tool": "list_tickets", "grant": "g_9"])
        let event = try XCTUnwrap(body["event"] as? [String: String])
        XCTAssertEqual(event["trigger"], "trg_event_1")
        XCTAssertEqual(event["grant"], "g_9")
        XCTAssertEqual(event["subscribe"].map { Data($0.utf8) }, subscribe, "the subscribe body goes byte for byte as hashed")
        let sent = try XCTUnwrap(JSONSerialization.jsonObject(with: subscribe) as? [String: Any])
        XCTAssertEqual(sent["account"] as? String, "ca_1")
        XCTAssertEqual(sent["slug"] as? String, "NEW_TICKET")
        XCTAssertEqual(sent["config"] as? [String: String], ["queue": "one"])
        XCTAssertEqual(try cloud.liveRequest("depl_1", version: 2, check: moved).body,
                       try JSONEncoder().encode(TafsCloud.CheckBody(moved)), "no event: the bytes as before")
    }

    /// A signed install that carries an event sends planque's two headers beside KIFF's signature, and the bytes it signed.
    func testACarryingInstallSendsPlanquesHeaders() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        StubProtocol.responses = ["POST /v1/tafs/depl_1/versions/2/live": (200, #"{"live":2,"event":{"trigger":"trg_event_1","subscribed":true}}"#)]
        StubProtocol.sent = []
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "t", session: URLSession(configuration: config))
        let bytes = Data(#"{"event":{"grant":"g_9","subscribe":"{}","trigger":"trg_event_1"}}"#.utf8)
        let signed = TafsCloud.SignedLive(path: "/v1/tafs/depl_1/versions/2/live", body: bytes, signature: "t=1,v3=sig,with=sha256:aa",
                                          headers: ["Planque-Subscribe-Signature": "t=1,v3=sig,with=sha256:bb,d=dev_1",
                                                    "Planque-Device-Signature": "t=2,v1=proof,d=dev_1"])
        let answer = try await cloud.makeLive("depl_1", version: 2, check: nil, signed: signed)
        XCTAssertEqual(answer.event, TafsCloud.EventAtInstall(trigger: "trg_event_1", subscribed: true))
        let sent = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/tafs/depl_1/versions/2/live" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"), "t=1,v3=sig,with=sha256:aa")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Planque-Subscribe-Signature"), "t=1,v3=sig,with=sha256:bb,d=dev_1")
        XCTAssertEqual(sent.value(forHTTPHeaderField: "Planque-Device-Signature"), "t=2,v1=proof,d=dev_1")
    }

    /// Only tafs cloud's refusals of the pair send the install again on its own: 400 or 409 with `event_…` or
    /// `one_pair_per_install`. Any other refusal is said, and nothing is sent again.
    func testOnlyAPairTafsCloudRefusesSendsTheInstallAgainAlone() {
        func refused(_ status: Int, _ code: String?) -> Bool {
            var e = TafsCloud.CloudError(status: status, message: "x")
            e.code = code
            return AppModel.carriedPairRefused(e)
        }
        XCTAssertTrue(refused(400, "event_pair_invalid"))
        XCTAssertTrue(refused(409, "event_pair_unsigned"))
        XCTAssertTrue(refused(409, "event_not_own"))
        XCTAssertTrue(refused(400, "one_pair_per_install"))
        XCTAssertFalse(refused(403, "event_pair_invalid"))
        XCTAssertFalse(refused(400, "card_replaced"))
        XCTAssertFalse(refused(409, nil))
    }

    /// tafs cloud's `event: {trigger, subscribed}` is read only with a non-blank trigger and a real boolean, else none.
    func testTheLiveAnswerSaysWhetherTheCarriedEventIsSubscribed() throws {
        func event(_ json: String) throws -> TafsCloud.EventAtInstall? { try TafsCloud.liveAnswer(Data(json.utf8)).event }
        XCTAssertEqual(try event(#"{"live":2,"event":{"trigger":"trg_event_1","subscribed":false}}"#),
                       TafsCloud.EventAtInstall(trigger: "trg_event_1", subscribed: false))
        XCTAssertNil(try event(#"{"live":2}"#))
        XCTAssertNil(try event(#"{"live":2,"event":{"trigger":"","subscribed":true}}"#))
        XCTAssertNil(try event(#"{"live":2,"event":{"trigger":"trg_event_1","subscribed":"yes"}}"#))
        XCTAssertNil(try event(#"{"live":2,"event":"on"}"#))
    }
}
