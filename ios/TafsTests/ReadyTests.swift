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
                     #"{"steps":[{"id":"watch","state":"done","optional":true}]}"#] {
            let r = try ready(json)
            XCTAssertFalse(r.complete, json)
            XCTAssertFalse(r.shows, json)
            XCTAssertEqual(r.doneCount, 0, json)
        }
        // No `steps`, or one that isn't a list: the answer doesn't read at all, so no checklist and what was shown stays.
        for json in [#"{"steps":"done"}"#, "{}"] { XCTAssertThrowsError(try ready(json), json) }
    }

    /// The shared vector (vectors/ready-read.json): each case's answer, its pointers applied (a pointer with no target fails
    /// the case), read as this app reads it, and compared whole: the steps drawn, done and total, complete and shows. A case
    /// whose `steps` is null is an answer that doesn't read.
    func testEveryCaseOfTheReadyVectorReadsAsItSays() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/ready-read.json"))) as? [String: Any])
        XCTAssertEqual(Set(try XCTUnwrap(vector["known"] as? [String])), Set(TafsCloud.Ready.StepID.allCases.map(\.rawValue)), "the vector's ids are this app's")
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 11)
        for c in cases {
            let name = try XCTUnwrap(c["name"] as? String)
            let file = (c["contract"] as? String) ?? "contracts/tafs-ready.json"
            let contract = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent(file))) as? [String: Any], name)
            var answer: Any = try XCTUnwrap(contract["answer"], name)
            for (pointer, value) in ((c["set"] as? [String: Any]) ?? [:]).sorted(by: { $0.key < $1.key }) {
                answer = try Self.setting(answer, Self.path(pointer), to: value, name)
            }
            for pointer in (c["remove"] as? [String]) ?? [] { answer = try Self.setting(answer, Self.path(pointer), to: nil, name) }
            let expect = try XCTUnwrap(c["expect"] as? [String: Any], name)
            let read = try? JSONDecoder().decode(TafsCloud.Ready.self, from: JSONSerialization.data(withJSONObject: answer))
            guard let wanted = expect["steps"] as? [[String: Any]] else {
                XCTAssertNil(read, "\(name): no checklist")
                continue
            }
            let r = try XCTUnwrap(read, name)
            XCTAssertEqual(r.steps.map(\.id.rawValue), wanted.map { $0["id"] as? String ?? "" }, name)
            XCTAssertEqual(r.steps.map(\.done), wanted.map { $0["done"] as? Bool ?? false }, name)
            XCTAssertEqual(r.steps.map(\.optional), wanted.map { $0["optional"] as? Bool ?? false }, name)
            XCTAssertEqual(r.doneCount, expect["done"] as? Int, name)
            XCTAssertEqual(r.counted.count, expect["total"] as? Int, name)
            XCTAssertEqual(r.complete, expect["complete"] as? Bool, name)
            XCTAssertEqual(r.shows, expect["shows"] as? Bool, name)
        }
    }

    /// An RFC 6901 pointer's tokens, with ~1 and ~0 read back.
    private static func path(_ pointer: String) -> [String] {
        pointer.split(separator: "/", omittingEmptySubsequences: false).dropFirst()
            .map { $0.replacingOccurrences(of: "~1", with: "/").replacingOccurrences(of: "~0", with: "~") }
    }

    /// `doc` with the value at `path` set (an index one past the end appends), or removed when `value` is nil; a pointer
    /// with no target throws, so a mistyped case fails rather than passing quietly.
    private static func setting(_ doc: Any, _ path: [String], to value: Any?, _ name: String) throws -> Any {
        guard let key = path.first else { return value ?? doc }
        let rest = Array(path.dropFirst())
        if var object = doc as? [String: Any] {
            if rest.isEmpty {
                if value == nil, object[key] == nil { throw NSError(domain: "pointer", code: 1, userInfo: [NSLocalizedDescriptionKey: "\(name): nothing at \(key)"]) }
                object[key] = value
            } else {
                object[key] = try setting(try XCTUnwrap(object[key], "\(name): nothing at \(key)"), rest, to: value, name)
            }
            return object
        }
        if var list = doc as? [Any], let i = Int(key) {
            if rest.isEmpty {
                if let value {
                    if i == list.count { list.append(value) } else if list.indices.contains(i) { list[i] = value } else { throw NSError(domain: "pointer", code: 2, userInfo: [NSLocalizedDescriptionKey: "\(name): no index \(i)"]) }
                } else {
                    guard list.indices.contains(i) else { throw NSError(domain: "pointer", code: 3, userInfo: [NSLocalizedDescriptionKey: "\(name): no index \(i)"]) }
                    list.remove(at: i)
                }
            } else {
                guard list.indices.contains(i) else { throw NSError(domain: "pointer", code: 4, userInfo: [NSLocalizedDescriptionKey: "\(name): no index \(i)"]) }
                list[i] = try setting(list[i], rest, to: value, name)
            }
            return list
        }
        throw NSError(domain: "pointer", code: 5, userInfo: [NSLocalizedDescriptionKey: "\(name): \(key) isn't in an object or a list"])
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
