import XCTest
@testable import Tafs

/// The shared held-shown table (vectors/held-shown.json, table B of E1's link): a hold is approved only as it's shown, on
/// every app. Each row is one hold as KIFF serves it; the iPhone and iPad draw it through `KIFFMapping.held` and must
/// answer as the row says. A row answered otherwise is this app's bug.
@MainActor
final class HeldShownVectorTests: XCTestCase {
    func testEveryRowOfTheHeldShownTableDrawsAsItSays() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let table = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/held-shown.json"))) as? [String: Any])
        let rows = try XCTUnwrap(table["rows"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(rows.count, 13, "the table holds every row")
        for row in rows {
            let id = row["id"] as? String ?? ""
            let hold = try JSONSerialization.data(withJSONObject: try XCTUnwrap(row["hold"] as? [String: Any], id))
            let e = try KIFFClient.decoder.decode(KIFFClient.CardException.self, from: hold)
            let call = KIFFMapping.held(e, tafID: UUID())
            let expect = try XCTUnwrap(row["expect"] as? [String: Any], id)
            if let reason = expect["reason"] as? String {
                // KIFF's words on one line, as lists draw them; the card keeps their line breaks, and only then.
                XCTAssertEqual(call.reason, reason, "\(id): one line")
                XCTAssertEqual(call.reasonLines, expect["reason_lines"] as? String, "\(id): the card's lines")
            }
            if let outcome = expect["outcome"] as? String {
                // No words of KIFF's to draw: the outcome's shared words, "Outside the Card" for none.
                XCTAssertNil(e.kiffReason, "\(id): no reason of KIFF's read")
                XCTAssertEqual(call.reason, KIFFMapping.outcomeText(outcome.isEmpty ? nil : outcome), "\(id): the outcome's words")
                XCTAssertNil(call.reasonLines, "\(id): no lines of KIFF's")
            }
            XCTAssertEqual(call.approvableOnce, expect["approve_once"] as? Bool ?? false, "\(id): approve once")
        }
    }
}
