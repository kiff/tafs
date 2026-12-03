import XCTest
@testable import Tafs

/// "Get tafs ready" (`GET /v1/ready`, contracts/tafs-ready*.json): each step as tafs cloud reads it, in its order; an
/// unknown state drawn as to do; a step the app doesn't know left out, never the list; and "N of M done" counted from
/// what's shown, never from tafs cloud's `left`.
@MainActor
final class ReadyTests: XCTestCase {
    private func contract(_ name: String) throws -> TafsCloud.Ready {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(name).json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        let answer = try XCTUnwrap(root?["answer"])
        return try JSONDecoder().decode(TafsCloud.Ready.self, from: JSONSerialization.data(withJSONObject: answer))
    }

    private func ready(_ json: String) throws -> TafsCloud.Ready {
        try JSONDecoder().decode(TafsCloud.Ready.self, from: Data(json.utf8))
    }

    /// A new account: the five counted steps, then the three optional ones, nothing done.
    func testANewAccountHasFiveStepsToDoAndThreeOptional() throws {
        let r = try contract("tafs-ready")
        XCTAssertEqual(r.counted.map(\.id), [.plan, .alerts, .app, .job, .card])
        XCTAssertEqual(r.optionalSteps.map(\.id), [.chrome, .computer, .watch])
        XCTAssertEqual(r.doneCount, 0)
        XCTAssertFalse(r.complete)
    }

    /// Partway: done where tafs cloud says done; an unknown state (the connections couldn't be read) drawn as to do.
    func testPartwayCountsOnlyDoneAndDrawsUnknownAsToDo() throws {
        let r = try contract("tafs-ready-some")
        XCTAssertEqual(r.doneCount, 3)
        let app = try XCTUnwrap(r.steps.first { $0.id == .app })
        XCTAssertEqual(app.state, .unknown)
        XCTAssertFalse(app.done)
        XCTAssertTrue(r.optionalSteps.first { $0.id == .chrome }?.done == true)
        XCTAssertFalse(r.complete)
    }

    /// Every counted step done: the checklist leaves Home, whatever the optional ones are.
    func testEveryCountedStepDoneCompletesIt() throws {
        let ids = ["plan", "alerts", "app", "job", "card"].map { #"{"id":"\#($0)","state":"done"}"# }.joined(separator: ",")
        let r = try ready(#"{"steps":[\#(ids),{"id":"watch","state":"todo","optional":true}],"left":0}"#)
        XCTAssertEqual(r.doneCount, 5)
        XCTAssertTrue(r.complete)
    }

    /// A list with no counted step this build reads is never complete: none at all, only steps it doesn't know, only optional
    /// ones, or steps that aren't a list.
    func testNoCountedStepIsNeverComplete() throws {
        for json in [#"{"steps":[]}"#, #"{"steps":[{"id":"passkey","state":"done"}]}"#,
                     #"{"steps":[{"id":"watch","state":"done","optional":true}]}"#, #"{"steps":"done"}"#, "{}"] {
            let r = try ready(json)
            XCTAssertFalse(r.complete, json)
            XCTAssertEqual(r.doneCount, 0, json)
        }
    }

    /// A step added later, or one that doesn't read, is left out; an id twice counts once; an odd state is unknown and an
    /// odd `optional` isn't optional; `left` is never the count.
    func testAStepTheAppDoesntKnowIsLeftOutAndLeftIsOnlyAHint() throws {
        let r = try ready(#"""
        {"steps":[
          {"id":"plan","state":"done"},
          {"id":"passkey","state":"todo"},
          {"id":"alerts","state":"maybe","optional":"yes"},
          {"id":"plan","state":"todo"},
          {"state":"done"},
          "card"
        ],"left":9}
        """#)
        XCTAssertEqual(r.steps.map(\.id), [.plan, .alerts])
        XCTAssertEqual(r.steps.last?.state, .unknown)
        XCTAssertEqual(r.steps.last?.optional, false)
        XCTAssertEqual(r.doneCount, 1, "counted from what's shown, never from left")
    }

    /// The read is tafs cloud's `GET /v1/ready`.
    func testTheReadIsTafsCloudsReady() async throws {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [StubProtocol.self]
        // A signed-in session: without one, tafs cloud is never asked.
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/ready"] = (200, #"{"steps":[{"id":"plan","state":"done"}],"left":4}"#)
        let r = try await cloud.ready()
        XCTAssertEqual(r.steps.map(\.id), [.plan])
        XCTAssertEqual(StubProtocol.sent.map { $0.url?.path ?? "" }, ["/v1/ready"])
    }
}
