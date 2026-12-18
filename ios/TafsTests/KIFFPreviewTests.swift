import XCTest
@testable import Tafs

/// KIFF's own previews of what the phone would sign (3.1, shown = signed), as Android's `previewDraft` and `previewBatch`: each
/// reads KIFF's words for exact bytes, stores nothing, and is never signed, since it grants nothing.
@MainActor
final class KIFFPreviewTests: XCTestCase {
    private func client() -> KIFFClient {
        StubProtocol.responses = [:]
        StubProtocol.thenRespond = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return KIFFClient(baseURL: URL(string: "https://api.test")!, gatewayURL: URL(string: "https://mcp.test")!, token: "kiff_dev_x",
                          session: URLSession(configuration: config))
    }

    /// A draft's preview sends the draft's own bytes, untouched, to KIFF's API, unsigned, and hands back KIFF's answer as sent.
    func testADraftsPreviewSendsItsExactBytesUnsigned() async throws {
        let kiff = client()
        let draft = Data(#"{"agent_id":"setup","cards":[],"version":"v1"}"#.utf8)
        StubProtocol.responses["POST /v1/me/agent-drafts/preview"] = (200, #"{"cards":[],"digests":{}}"#)
        let answer = try await kiff.previewDraft(draft)
        XCTAssertEqual(answer, Data(#"{"cards":[],"digests":{}}"#.utf8))
        let sent = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/me/agent-drafts/preview" })
        XCTAssertEqual(sent.httpMethod, "POST")
        XCTAssertEqual(sent.url?.host, "api.test")
        XCTAssertEqual(sent.httpBody, draft, "the exact bytes the check holds")
        XCTAssertNil(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"), "a preview grants nothing, so it isn't signed")
    }

    /// A first start's preview sends `{connections, draft}` from the two bodies' own values, canonical, to the gateway,
    /// unsigned. A body that isn't an object is refused before anything is sent.
    func testABatchsPreviewJoinsTheTwoBodiesUnsignedOnTheGateway() async throws {
        let kiff = client()
        let connections = Data(#"{"connections":[{"name":"stripe","url":"https://mcp.example","audience":"https://mcp.example"}]}"#.utf8)
        let draft = Data(#"{"version":"v1","agent_id":"setup","cards":[]}"#.utf8)
        StubProtocol.responses["POST /v1/connections/batch/preview"] = (200, #"{"cards":[]}"#)
        _ = try await kiff.previewBatch(connections: connections, draft: draft)
        let sent = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/connections/batch/preview" })
        XCTAssertEqual(sent.url?.host, "mcp.test")
        XCTAssertEqual(sent.httpBody, Data(#"{"connections":[{"audience":"https://mcp.example","name":"stripe","url":"https://mcp.example"}],"draft":{"agent_id":"setup","cards":[],"version":"v1"}}"#.utf8))
        XCTAssertNil(sent.value(forHTTPHeaderField: "KIFF-Device-Signature"))

        StubProtocol.sent = []
        do {
            _ = try await kiff.previewBatch(connections: Data("[]".utf8), draft: draft)
            XCTFail("a batch that isn't an object is refused")
        } catch {}
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nothing is sent")
    }
}
