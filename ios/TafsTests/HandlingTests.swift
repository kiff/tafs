import XCTest
@testable import Tafs

/// The taf's running list (docs/chat.md › What I'm handling), as the Mac's `WorkRowsTests` and `coachHandlingTests`: read
/// leniently beside the thread, and each row named only in the account's own words.
final class HandlingTests: XCTestCase {
    private func served(_ json: String) throws -> TafsCloud.Handling.Served {
        try JSONDecoder().decode(TafsCloud.Handling.Served.self, from: Data(json.utf8))
    }

    func testRowsAreReadLenientlyWithTheirKindStateDoorAndTime() throws {
        let rows = try served(#"""
        [
          {"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","since":"2026-12-14T21:00:00.123Z","door":"Email","from":"a writer@example"},
          {"item":"r1","kind":"run","state":"waiting_on_you","line":"Needs you","door":"never on a run"},
          {"item":"r2","kind":"run","state":"working","line":"Working on it"},
          {"item":"c2","kind":"case","state":"something_new","line":"Odd"},
          {"kind":"case","state":"working","line":"No id"},
          {"item":"x","kind":"note","state":"working","line":"Unknown kind"},
          {"item":"c3","kind":"case","state":"working"},
          {"item":"c4","kind":"case","state":"working","line":"\u200F\u202E"},
          {"item":"c5","kind":"case","state":"working","line":"Wor\u202Eking","door":"E\u200Bmail"},
          7
        ]
        """#).rows
        XCTAssertEqual(rows.map(\.item), ["c1", "r1", "r2", "c2", "c5"])
        XCTAssertEqual(rows[0].kind, .caseItem)
        XCTAssertEqual(rows[0].state, .waitingOnYou)
        XCTAssertEqual(rows[0].door, "Email")
        XCTAssertEqual(rows[0].since, TafsCloud.HomeTaf.time("2026-12-14T21:00:00.123Z"))
        XCTAssertNotNil(rows[0].since, "since is read, with its fraction")
        XCTAssertNil(rows[1].door, "a run row has no door, even when one is served")
        XCTAssertEqual(rows[2].state, .working)
        XCTAssertEqual(rows[3].state, .other, "an unknown state still draws its served line")
        // Served words are drawn as written, less the marks tafs cloud drops from names: a line of marks only is no line.
        XCTAssertEqual(rows[4].line, "Working")
        XCTAssertEqual(rows[4].door, "Email")
    }

    /// A served line keeps no control character (each becomes a space) and no tag character (U+E0000–E007F, dropped).
    func testAServedLineTurnsControlsIntoSpacesAndDropsTags() throws {
        let rows = try served(#"[{"item":"c6","kind":"case","state":"working","line":"Wor\u0007king\uDB40\uDC41 now","door":"Em\uDB40\uDC7Fail"}]"#).rows
        XCTAssertEqual(rows.map(\.line), ["Wor king now"])
        XCTAssertEqual(rows.first?.door, "Email")
    }

    func testAListThatIsntOneIsNone() {
        XCTAssertThrowsError(try served(#""no""#))
        XCTAssertThrowsError(try served(#"{"item":"c1"}"#))
    }

    func testMoreIsACountNeverBelowZero() throws {
        func more(_ json: String) throws -> Int {
            try JSONDecoder().decode(TafsCloud.Handling.Count.self, from: Data(json.utf8)).count
        }
        XCTAssertEqual(try more("3"), 3)
        XCTAssertEqual(try more("-2"), 0)
        XCTAssertEqual(try more(#""3""#), 0)
    }

    func testARowIsNamedOnlyInTheAccountsOwnWords() {
        func row(_ kind: TafsCloud.Handling.Kind, door: String? = nil) -> TafsCloud.Handling.Row {
            TafsCloud.Handling.Row(item: "i", kind: kind, state: .working, line: "Working on it", since: nil, door: door)
        }
        XCTAssertEqual(HandlingBlock.name(row(.caseItem, door: "Email")), Words.Chat.Handling.caseFrom(door: "Email"))
        XCTAssertEqual(HandlingBlock.name(row(.run)), Words.Chat.Handling.run)
        XCTAssertNil(HandlingBlock.name(row(.caseItem)), "a case with no door is named by nothing")
        XCTAssertTrue(TafsCloud.Handling(rows: [], more: 0).isEmpty)
        XCTAssertFalse(TafsCloud.Handling(rows: [], more: 2).isEmpty, "more alone is still a list")
    }

    /// How a silent run ended (`ended: {run, words}`, docs/chat.md): read leniently, words drawn as served.
    func testARunsEndIsReadLeniently() throws {
        func ended(_ json: String) throws -> TafsCloud.RunEnded? {
            try JSONDecoder().decode(TafsCloud.RunEnded.Lenient.self, from: Data(json.utf8)).ended
        }
        XCTAssertEqual(try ended(#"{"run":"r1","words":"Ended at 11:23 · 1 action's outcome isn't known"}"#),
                       TafsCloud.RunEnded(run: "r1", words: "Ended at 11:23 · 1 action's outcome isn't known"))
        XCTAssertNil(try ended(#"{"run":"r1"}"#), "no words: nothing drawn")
        XCTAssertNil(try ended(#"{"words":"Ended"}"#), "no run: nothing drawn")
        XCTAssertNil(try ended(#""done""#), "another shape is none, never a failed chat")
        XCTAssertEqual(try ended(#"{"run":"r1","words":"Ended\u202E here"}"#)?.words, "Ended here")
    }
}
