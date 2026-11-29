import XCTest
@testable import Tafs

/// A connection the taf uses (docs/api.md, "The taf's setup"): tafs cloud says what the plain Remove access stops
/// (`removal`), and the confirmation shows it before the usual line, as on Android. The app decides nothing: blank words
/// or another shape read as none, the row still reads, and a row offered as unused keeps its own confirmation.
final class ConnectionRemovalTests: XCTestCase {
    private let stops = "Version 2 of Rae, the installed one, uses it: Rae stops working until you connect it again."

    private func row(_ id: String, _ extra: String) -> String {
        #"{"id":"\#(id)","name":"Qonto","status":"connected","status_words":"Connected","reconnect":false,"action_count":1,"action_words":"1 action","actions":[],"steps":[],"workflow_steps":[],"running":false,"stats":{"calls":0,"done":0,"held":0,"words":"","complete":true,"activity_query":""}\#(extra)}"#
    }

    private func rows() throws -> [String: TafsCloud.ConnectedApp] {
        let json = #"{"connections":["# + [
            row("g_used", #","removal":{"words":"\#(stops)"}"#),
            row("g_plain", ""),
            row("g_blank", #","removal":{"words":"  "}"#),
            row("g_odd", #","removal":"yes""#),
            row("g_unused", #","removal":{"words":"\#(stops)"},"unused":{"words":"No version uses it.","remove":"Disconnect","confirm":{"title":"Disconnect it?","body":"Its sign-in ends here."}}"#),
        ].joined(separator: ",") + #"],"workflow":{"title":"Workflow","summary":"","steps":[],"running_step":null},"memory":{"count":0,"title":"Memory","latest":null},"versions":{"title":"Versions","summary":"","live":1,"earlier":0},"connections_error":null}"#
        let setup = try JSONDecoder().decode(TafsCloud.SetupView.self, from: Data(json.utf8))
        return Dictionary(uniqueKeysWithValues: setup.connections.map { ($0.id, $0) })
    }

    func testTheRowCarriesTheRemovalLineOnlyWithItsWords() throws {
        let byID = try rows()
        XCTAssertEqual(byID["g_used"]?.removalWords, stops)
        XCTAssertNil(byID["g_plain"]?.removalWords)
        XCTAssertNil(byID["g_blank"]?.removalWords)
        XCTAssertNil(byID["g_odd"]?.removalWords, "another shape reads as none")
        XCTAssertEqual(byID["g_odd"]?.name, "Qonto", "and the row still reads")
        XCTAssertNil(byID["g_unused"]?.removalWords, "an unused row keeps its own confirmation")
    }

    func testTheConfirmationShowsWhatStopsBeforeTheUsualLine() throws {
        let byID = try rows()
        let usual = "Its actions stop working for this taf."
        XCTAssertEqual(byID["g_used"]?.removalMessage(usual: usual), stops + "\n\n" + usual)
        XCTAssertEqual(byID["g_plain"]?.removalMessage(usual: usual), usual, "with no line, only the usual one")
    }
}
