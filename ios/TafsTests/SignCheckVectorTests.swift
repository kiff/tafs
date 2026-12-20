import XCTest
@testable import Tafs

/// Shown = signed, against the table every app reads (vectors/sign-check.json), as Android's `SignCheckVectorTest`: each row's
/// exact draft bytes, KIFF's answer to this phone's own preview of them (null: it failed), the step's agent, and the draft its
/// card shows with the version it showed (`card_draft`, `card_version`, where a row has them), and what
/// `SignCheck.draft` must say: KIFF's lines for each Card in the draft's order, or a refusal with its reason. A row this phone
/// answers otherwise is this phone's bug. No model and no network: the preview is the row's own.
final class SignCheckVectorTests: XCTestCase {
    private var root: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    }

    private func table() throws -> [[String: Any]] {
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/sign-check.json"))) as? [String: Any])
        return try XCTUnwrap(vector["rows"] as? [[String: Any]])
    }

    func testEveryRowIsAnsweredAsTheTableSays() throws {
        let rows = try table()
        XCTAssertGreaterThanOrEqual(rows.count, 30, "the table has its rows")
        for row in rows {
            let name = try XCTUnwrap(row["name"] as? String)
            // The draft is the exact bytes to sign; KIFF's preview is read as JSON, so any writing of it is the same answer.
            let draft = Data(try XCTUnwrap(row["draft"] as? String, name).utf8)
            let preview: Data? = try (row["preview"] as? [String: Any]).map { try JSONSerialization.data(withJSONObject: $0) }
            let agent = try XCTUnwrap(row["agent"] as? String, name)
            let got = SignCheck.draft(draft, preview: preview, expected: .init(agent: agent, draft: row["card_draft"] as? String, version: row["card_version"] as? String))
            let want = try XCTUnwrap(row["out"] as? [String: Any], name)
            if let lines = want["sign"] {
                XCTAssertEqual(got, .sign(lines: try XCTUnwrap(lines as? [[String]], name)), name)
            } else {
                XCTAssertEqual(got, .refuse(why: try XCTUnwrap(want["refuse"] as? String, name)), name)
            }
        }
    }

    /// Each reason `SignCheck` can give is in the table at least once, so none goes untested.
    func testTheTableHoldsEveryRefusal() throws {
        let rows = try table()
        let said = Set(rows.compactMap { ($0["out"] as? [String: Any])?["refuse"] as? String })
        XCTAssertEqual(said, ["canonical", "preview", "keys", "agent", "replaces", "digest", "unworded"])
        XCTAssertTrue(rows.contains { ($0["out"] as? [String: Any])?["sign"] != nil }, "it signs too")
    }
}
