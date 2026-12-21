import XCTest
@testable import Tafs

/// A taf with no app, against the table every app reads (vectors/approve-offered.json), as Windows' and the Mac's: each row's
/// approval card as tafs cloud sends it, KIFF's draft as this phone read it (null: not read), and whether the no-app rule
/// (`SetupComponent.noAppApprovable`) offers Approve. A row this phone answers otherwise is this phone's bug: on a false row it
/// would sign what no one drew. No model and no network: the card and the draft are the row's own.
@MainActor
final class ApproveOfferedVectorTests: XCTestCase {
    private var root: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    }

    private func table() throws -> [[String: Any]] {
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/approve-offered.json"))) as? [String: Any])
        return try XCTUnwrap(vector["rows"] as? [[String: Any]])
    }

    /// KIFF's draft as `KIFFClient.draft(path:)` reads it: decoded, refused where KIFF sent terms without its lines, and its
    /// Cards kept as sent for the no-app check that reads every key.
    private func read(_ draft: Any?) throws -> KIFFClient.AgentDraft? {
        guard let draft = draft as? [String: Any] else { return nil }
        let data = try JSONSerialization.data(withJSONObject: draft)
        var read = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: data)
        if read.refusedUnworded { return nil }
        struct Cards: Decodable { let cards: [JSONValue]? }
        read.rawCards = (try? KIFFClient.decoder.decode(Cards.self, from: data))?.cards
        return read
    }

    func testEveryRowIsAnsweredAsTheTableSays() throws {
        let rows = try table()
        XCTAssertGreaterThanOrEqual(rows.count, 16, "the table has its rows")
        for row in rows {
            let name = try XCTUnwrap(row["name"] as? String)
            let card = try JSONDecoder().decode(SetupComponent.self, from: JSONSerialization.data(withJSONObject: try XCTUnwrap(row["card"], name)))
            let want = try XCTUnwrap(row["no_app_approve"] as? Bool, name)
            XCTAssertEqual(card.noAppApprovable(draft: try read(row["draft"])) != nil, want, name)
        }
    }

    /// The table holds the one shape that's approved and at least one refusal, so neither side goes untested.
    func testTheTableApprovesOnceAndRefusesTheRest() throws {
        let said = try table().compactMap { $0["no_app_approve"] as? Bool }
        XCTAssertEqual(said.filter { $0 }.count, 1, "one row approves")
        XCTAssertGreaterThanOrEqual(said.filter { !$0 }.count, 15, "every other row refuses")
    }
}
// Plant run (throwaway).
// Plant run 2 (throwaway).
