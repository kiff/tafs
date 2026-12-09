import XCTest
@testable import Tafs

/// contracts/flows/rtl-lines.json, the flow every app runs: which side a line sits on (`align`). The side comes from the
/// app's language alone: `AppLanguage.turn` sets every scene, window and sheet from `isRightToLeft`, and the app's text
/// lays out at its leading edge, so a line sits at the right in a right-to-left language whatever its own letters. A case
/// added to the file runs here the day it lands.
final class RightToLeftLinesFlowTests: XCTestCase {
    private struct Flow: Decodable {
        struct Align: Decodable {
            struct Case: Decodable { let id: String; let lang: String; let line: String; let side: String }
            let cases: [Case]
        }
        let flow: String
        let align: Align
    }

    private func flow() throws -> Flow {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/flows/rtl-lines.json")
        return try JSONDecoder().decode(Flow.self, from: Data(contentsOf: url))
    }

    func testEachLineSitsOnTheSideItsScreensLanguageReadsFrom() throws {
        let flow = try flow()
        XCTAssertEqual(flow.flow, "rtl-lines")
        XCTAssertFalse(flow.align.cases.isEmpty)
        for c in flow.align.cases {
            XCTAssertTrue(c.side == "right" || c.side == "left", "\(c.id): a side the file knows")
            XCTAssertEqual(AppLanguage.isRightToLeft(c.lang), c.side == "right", c.id)
        }
    }
}
