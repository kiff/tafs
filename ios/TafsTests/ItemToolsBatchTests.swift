import XCTest
@testable import Tafs

/// Coach's first start with the item tools (contracts/setup-start-items.json, as tafs cloud sends it to an app that says it
/// checks them with `X-Tafs-Item-Tools: 1`): the iPhone signs the batch only when Coach's tools are at Coach's server and the
/// four item tools alone are at the items server, each as tafs cloud writes it. Any tool moved to the other server is a
/// mismatch, and nothing is signed.
@MainActor
final class ItemToolsBatchTests: XCTestCase {
    private let mcp = "https://tafs.test/v1/mcp"

    private func answer() throws -> [String: Any] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/setup-start-items.json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        return try XCTUnwrap(root?["answer"] as? [String: Any], "setup-start-items.json has no answer")
    }

    /// The contract's answer with its batch's connections changed by `change`, read as the app reads the first start.
    private func start(_ change: (inout [[String: Any]]) -> Void = { _ in }) throws -> TafsCloud.CoachStart {
        var a = try answer()
        var requests = try XCTUnwrap(a["requests"] as? [[String: Any]])
        let i = try XCTUnwrap(requests.firstIndex { $0["id"] as? String == "connect" }, "the batch")
        var body = try XCTUnwrap(requests[i]["body"] as? [String: Any])
        var connections = try XCTUnwrap(body["connections"] as? [[String: Any]])
        change(&connections)
        body["connections"] = connections
        requests[i]["body"] = body
        a["requests"] = requests
        // The contract's `answer` is `start` itself, so it's parsed as `start` is.
        return try XCTUnwrap(TafsCloud.CoachStart.parse(JSONSerialization.data(withJSONObject: a)), "the first start reads")
    }

    private func index(_ connections: [[String: Any]], _ tool: String) -> Int? {
        connections.firstIndex { $0["name"] as? String == tool }
    }

    func testTheFirstStartWithItemToolsSignsAsTafsCloudSendsIt() throws {
        let s = try start()
        XCTAssertTrue(s.batchSigns(mcp: mcp), "Coach's tools at its server, the four item tools at the items server")
        let tools = Set(s.step?.groups.flatMap { $0.tools.compactMap(\.tool) } ?? [])
        XCTAssertTrue(TafsCloud.CardStepCheck.itemTools.isSubset(of: tools), "the step lists the four item tools")
        XCTAssertEqual(TafsCloud.CardStepCheck.itemsURL(mcp: mcp), "https://tafs.test/v1/items/mcp")
        XCTAssertNil(TafsCloud.CardStepCheck.itemsURL(mcp: "https://tafs.test/other"), "no items server from another shape")
    }

    func testAnItemToolAtCoachsServerIsAMismatch() throws {
        let s = try start { c in
            guard let i = self.index(c, "tafs_create_item") else { return }
            c[i]["url"] = self.mcp; c[i]["audience"] = self.mcp
        }
        XCTAssertFalse(s.batchSigns(mcp: mcp))
    }

    func testAnItemToolNamedInAnotherCaseAtCoachsServerIsAMismatch() throws {
        // The name in other letters is still an item tool: it belongs at the items server, never at Coach's.
        let s = try start { c in
            guard let i = self.index(c, "tafs_create_item") else { return }
            c[i]["name"] = "TAFS_Create_Item"; c[i]["tool"] = "TAFS_Create_Item"
            c[i]["url"] = self.mcp; c[i]["audience"] = self.mcp
        }
        XCTAssertFalse(s.batchSigns(mcp: mcp))
    }

    func testAnItemToolNamedInAnotherCaseAtTheItemsServerIsAMismatch() throws {
        // Even at the right server, an item tool is taken only as tafs cloud writes it.
        let s = try start { c in
            guard let i = self.index(c, "tafs_create_item") else { return }
            c[i]["name"] = "TAFS_CREATE_ITEM"; c[i]["tool"] = "CREATE_ITEM"
        }
        XCTAssertFalse(s.batchSigns(mcp: mcp))
    }

    func testACoachToolAtTheItemsServerIsAMismatch() throws {
        let s = try start { c in
            guard let i = c.firstIndex(where: { !TafsCloud.CardStepCheck.itemTools.contains(($0["name"] as? String) ?? "") }) else { return }
            c[i]["url"] = "https://tafs.test/v1/items/mcp"; c[i]["audience"] = "https://tafs.test/v1/items/mcp"
        }
        XCTAssertFalse(s.batchSigns(mcp: mcp))
    }

    func testAnItemToolWrittenOtherwiseIsAMismatch() throws {
        // A write marked read only, a read not marked, the url and audience apart, another idempotency argument, the item
        // server's tool named as the gateway's.
        let changes: [(String, (inout [String: Any]) -> Void)] = [
            ("tafs_create_item", { $0["read_only"] = true }),
            ("tafs_list_items", { $0.removeValue(forKey: "read_only") }),
            ("tafs_read_item", { $0["audience"] = self.mcp }),
            ("tafs_update_item", { $0["idempotency_argument"] = "op" }),
            ("tafs_create_item", { $0["tool"] = "tafs_create_item" }),
        ]
        for (tool, change) in changes {
            let s = try start { c in if let i = self.index(c, tool) { change(&c[i]) } }
            XCTAssertFalse(s.batchSigns(mcp: mcp), tool)
        }
    }

    func testTheSetupReadSaysThisAppChecksTheItemTools() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/setup"] = (200, #"{"setup":null}"#)
        _ = try await cloud.setupRead()
        let sent = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/setup" })
        XCTAssertEqual(sent.value(forHTTPHeaderField: TafsCloud.itemToolsHeader), "1")
    }
}
