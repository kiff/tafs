import XCTest
@testable import Tafs

/// A question that ran out (docs/api.md "A question that ran out", contracts/home-ran-out.json): Home lists it with
/// `can=ran_out`, its taf's chat draws it with Do it now and Leave it, and one tafs cloud says is over goes, in its words.
@MainActor
final class RanOutTests: XCTestCase {
    override func tearDown() {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        Keychain.delete(AppModel.keyedAccount)
        Keychain.delete(AppModel.planqueAccount)
        super.tearDown()
    }

    private static let row = #"{"id":"exc_2","taf":{"id":"depl_1","name":"Rae"},"title":"Refund a payment","amount":"€120.00","about":"Order 1042, the wrong size","asked":"2026-10-28T08:00:00.000Z","ran_out":"2026-10-29T08:00:00.000Z","nothing":"paid"}"#

    private func home(ranOut: String) -> String {
        let base = HomeJSON.list([HomeJSON.rae])
        return String(base.dropLast()) + "," + ranOut + "}"
    }

    private func model(home: String) async throws -> AppModel {
        StubProtocol.responses = [:]; StubProtocol.sent = []; StubProtocol.thenRespond = [:]
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: config)
        let model = AppModel(signer: RecordingSigner(),
            kiff: KIFFClient(baseURL: URL(string: "https://api.test")!, session: session),
            cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, session: session),
            planque: PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: session))
        StubProtocol.responses["GET /v1/home"] = (200, home)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[{"id":"depl_1","name":"Rae","job":"refunds","kiff_agent":"rae-k3f9","status":"active"}]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        await model.refresh()
        return model
    }

    /// The contract's own rows read whole; one that doesn't read is left out alone; each once by its id.
    func testTheContractsRowsReadWholeAndABrokenOneIsLeftOutAlone() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let contract = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("contracts/home-ran-out.json"))) as? [String: Any]
        let answer = try XCTUnwrap(contract?["answer"])
        let rows = try JSONDecoder().decode(RanOuts.self, from: JSONSerialization.data(withJSONObject: XCTUnwrap((answer as? [String: Any])?["ran_out"])))
        XCTAssertEqual(rows.items.map(\.id), ["exc_2", "exc_1"])
        XCTAssertEqual(rows.items.first?.amount, "€120.00")
        XCTAssertEqual(rows.items.first?.nothing, .paid)
        XCTAssertNil(rows.items.last?.amount, "no sum held: none drawn, and none made up")
        XCTAssertEqual(rows.items.last?.nothing, .done)
        let unknown = try JSONDecoder().decode(RanOuts.self, from: Data(("[" + Self.row.replacingOccurrences(of: #""nothing":"paid""#, with: #""nothing":"sent""#) + "]").utf8))
        XCTAssertEqual(unknown.items.map(\.nothing), [.done], "a word this app doesn't know keeps the row, as nothing done")
        let broken = #"{"id":"exc_3","taf":{"id":"depl_1","name":"Rae"},"title":" ","asked":"2026-10-28T08:00:00.000Z","ran_out":"2026-10-29T08:00:00.000Z","nothing":"done"}"#
        let mixed = try JSONDecoder().decode(RanOuts.self, from: Data("[\(Self.row),\(broken),\(Self.row)]".utf8))
        XCTAssertEqual(mixed.items.map(\.id), ["exc_2"], "a blank title is left out alone, and one id is one row")
    }

    /// Home asks for them, keeps them, and says when they couldn't be read; a value of another shape never fails Home.
    func testHomeKeepsThemAndSaysWhenTheyCouldntBeRead() async throws {
        let model = try await model(home: home(ranOut: #""ran_out":[\#(Self.row)]"#))
        XCTAssertEqual(model.ranOut.map(\.id), ["exc_2"])
        XCTAssertFalse(model.ranOutUnread)
        let unread = try await self.model(home: home(ranOut: #""ran_out_unread":true"#))
        XCTAssertTrue(unread.ranOut.isEmpty)
        XCTAssertTrue(unread.ranOutUnread, "couldn't be read is never none")
        let odd = try await self.model(home: home(ranOut: #""ran_out_unread":"yes","ran_out":{"x":1}"#))
        XCTAssertFalse(odd.ranOutUnread)
        XCTAssertTrue(odd.ranOut.isEmpty)
        XCTAssertFalse(odd.tafs.isEmpty, "Home itself still reads")
    }

    /// Do it now starts the taf in a chat of its own and opens its page on its chat; Leave it sets it aside; one tafs cloud
    /// says is over goes, in its words. Each sends its press once.
    func testDoItNowLeaveItAndOneThatsOver() async throws {
        let again = "POST /v1/tafs/depl_1/holds/exc_2/again", leave = "POST /v1/tafs/depl_1/holds/exc_2/leave"
        func sent(_ key: String) -> Int {
            StubProtocol.sent.filter { "\($0.httpMethod ?? "") \($0.url?.path ?? "")" == key }.count
        }
        var m = try await model(home: home(ranOut: #""ran_out":[\#(Self.row)]"#))
        StubProtocol.responses[again] = (200, #"{"session":"s9","run":"r9"}"#)
        await m.ranOutDoItNow(try XCTUnwrap(m.ranOut.first))
        XCTAssertEqual(sent(again), 1)
        XCTAssertTrue(m.ranOut.isEmpty)
        XCTAssertEqual(m.requestedTafPage?.page, .chat, "the taf's page opens on its chat")

        m = try await model(home: home(ranOut: #""ran_out":[\#(Self.row)]"#))
        StubProtocol.responses[leave] = (200, #"{"left":true}"#)
        await m.ranOutLeave(try XCTUnwrap(m.ranOut.first))
        XCTAssertEqual(sent(leave), 1)
        XCTAssertTrue(m.ranOut.isEmpty)

        m = try await model(home: home(ranOut: #""ran_out":[\#(Self.row)]"#))
        StubProtocol.responses[again] = (409, #"{"error":"this question isn't there any more","code":"ran_out_over","words":"This question isn't waiting any more."}"#)
        await m.ranOutDoItNow(try XCTUnwrap(m.ranOut.first))
        XCTAssertTrue(m.ranOut.isEmpty, "over already: it goes")
        XCTAssertEqual(m.ranOutNote, "This question isn't waiting any more.", "in tafs cloud's words")

        // Another refusal on the same route, a 409 too (a taf that waits for its Start), leaves the question and says why.
        m = try await model(home: home(ranOut: #""ran_out":[\#(Self.row)]"#))
        StubProtocol.responses[again] = (409, #"{"error":"this taf waits for its Start","code":"start_first","words":"Start this taf first."}"#)
        await m.ranOutDoItNow(try XCTUnwrap(m.ranOut.first))
        XCTAssertEqual(m.ranOut.map(\.id), ["exc_2"], "not over: the question stays")
        XCTAssertNil(m.ranOutNote)
        XCTAssertTrue(m.ranOutErrors["exc_2"]?.contains("Start this taf first.") == true, "said on its row, in tafs cloud's words")
        StubProtocol.responses[leave] = (409, #"{"error":"this taf waits for its Start","code":"start_first","words":"Start this taf first."}"#)
        await m.ranOutLeave(try XCTUnwrap(m.ranOut.first))
        XCTAssertEqual(m.ranOut.map(\.id), ["exc_2"], "Leave it too")
    }

    /// They stand in their taf's chat, at the time each ran out, and no longer in Needs you, which counts them nowhere; a list
    /// tafs cloud couldn't read is said in the chat, never as none.
    func testTheyStandInTheirTafsChatAndNotInNeedsYou() async throws {
        let m = try await model(home: home(ranOut: #""ran_out":[\#(Self.row),\#(Self.row.replacingOccurrences(of: "exc_2", with: "exc_9").replacingOccurrences(of: "depl_1", with: "depl_other"))]"#))
        let rae = try XCTUnwrap(m.tafs.first { $0.name == "Rae" })
        let shown = m.chatItems(rae.id).compactMap { item -> String? in if case .ranOut(let r) = item { return r.id } else { return nil } }
        XCTAssertEqual(shown, ["exc_2"], "its own alone: another taf's question isn't in Rae's chat")
        XCTAssertEqual(m.chatItems(rae.id).first { $0.id == "o|exc_2" }?.at, try XCTUnwrap(m.ranOut.first { $0.id == "exc_2" }).ranOut)

        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let needsYou = try String(contentsOf: root.appendingPathComponent("Tafs/Views/NeedsYouView.swift"), encoding: .utf8)
        XCTAssertFalse(needsYou.contains("RanOutCard"), "not in Needs you")
        XCTAssertFalse(needsYou.contains("model.ranOut"), "and counted nowhere there")
        let chat = try String(contentsOf: root.appendingPathComponent("Tafs/Views/TafChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("                                case .ranOut(let r):\n                                    // A question that ran out, where it ran out: Do it now or Leave it (docs/api.md).\n                                    RanOutCard(item: r)"))
        XCTAssertTrue(chat.contains(".accessibilityIdentifier(\"chat.ran-out-unread\")"), "a list it couldn't read is said, never none")
    }
}
