import XCTest
@testable import Tafs

/// A switch's ⓘ sheet (`TafsCloud.SwitchSheet`): read whole or not at all, in tafs cloud's words and order, on Halt all
/// (`GET /v1/halt` `sheet`) and Pause every start (`GET …/knob` `pause_sheet`).
@MainActor
final class SwitchSheetTests: XCTestCase {
    private let sheet = #"{"title":"Pause every start","sections":[{"heading":"What it does","text":"Nothing starts Refunds until you resume."},{"heading":"What could go wrong","text":"A refund waits."}]}"#
    private let halt = #""state":"running","runtime":false,"kiff":false,"planque":false,"account":false"#

    private func knob(_ json: String) throws -> TafsCloud.Knob { try JSONDecoder().decode(TafsCloud.Knob.self, from: Data(json.utf8)) }
    private func halted(_ json: String) throws -> TafsCloud.Halt { try JSONDecoder().decode(TafsCloud.Halt.self, from: Data(json.utf8)) }

    func testASheetIsReadWholeInTafsCloudsWordsAndOrder() throws {
        let k = try knob(#"{"can_pause":true,"pause_sheet":\#(sheet)}"#)
        XCTAssertEqual(k.pauseSheet?.title, "Pause every start")
        XCTAssertEqual(k.pauseSheet?.sections.map(\.heading), ["What it does", "What could go wrong"])
        XCTAssertEqual(k.pauseSheet?.sections.last?.text, "A refund waits.")
        XCTAssertEqual(try halted("{\(halt),\"sheet\":\(sheet)}").sheet?.sections.count, 2)
    }

    func testNoInfoWithoutAWholeSheetAndTheRestIsStillRead() throws {
        XCTAssertNil(try knob(#"{"can_pause":true}"#).pauseSheet)
        XCTAssertNil(try halted("{\(halt)}").sheet)
        let halves = [
            #"{"sections":[{"heading":"What it does","text":"x"}]}"#,
            #"{"title":"  ","sections":[{"heading":"What it does","text":"x"}]}"#,
            #"{"title":"Halt all","sections":[]}"#,
            #"{"title":"Halt all","sections":[{"heading":"What it does","text":"x"},{"heading":" ","text":"y"}]}"#,
            #"{"title":"Halt all","sections":[{"heading":"What it does"}]}"#,
            #"{"title":"Halt all","sections":"What it does"}"#,
            #"{"title":7,"sections":[{"heading":"What it does","text":"x"}]}"#,
            #""nope""#,
        ]
        for half in halves {
            let h = try halted("{\(halt),\"sheet\":\(half)}")
            XCTAssertNil(h.sheet, half)
            XCTAssertEqual(h.state, .running, "a sheet that isn't whole never stops the halt being read")
        }
    }

    /// `GET /v1/halt` as tafs cloud serves it (runtime/test/doors.test.ts): Halt all's sheet and Resume's line sit beside
    /// `halt`, not in it, and the app reads both from there.
    func testHaltAllsSheetAndResumesLineAreReadBesideTheHalt() throws {
        let served = #"{"halt":{\#(halt)},"held_count":2,"sheet":\#(sheet),"held_line":"2 messages wait: they run as soon as you resume, oldest first."}"#
        let h = try TafsCloud.haltAnswer(Data(served.utf8))
        XCTAssertEqual(h.sheet?.title, "Pause every start")
        XCTAssertEqual(h.sheet?.sections.count, 2)
        XCTAssertEqual(h.heldLine, "2 messages wait: they run as soon as you resume, oldest first.")
        XCTAssertEqual(h.state, .running)
        let bare = try TafsCloud.haltAnswer(Data(#"{"halt":{\#(halt)},"held_count":0}"#.utf8))
        XCTAssertNil(bare.sheet, "no sheet served: no ⓘ")
        XCTAssertNil(bare.heldLine, "nothing waits: no line, never the app's own")
        for odd in [#""held_line":"  ""#, #""held_line":7"#, #""sheet":{"title":"Halt all","sections":[]}"#] {
            let o = try TafsCloud.haltAnswer(Data("{\"halt\":{\(halt)},\(odd)}".utf8))
            XCTAssertNil(o.heldLine, odd)
            XCTAssertNil(o.sheet, odd)
            XCTAssertEqual(o.state, .running, "neither ever stops the halt being read")
        }
    }

    func testAHaltReadsAsBeforeTheSheet() throws {
        let h = try halted(#"{"state":"halted","halted_at":null,"runtime":true,"kiff":true,"planque":false,"account":true,"stopped":3}"#)
        XCTAssertEqual(h, TafsCloud.Halt(state: .halted, haltedAt: nil, runtime: true, kiff: true, planque: false, account: true, stopped: 3))
        XCTAssertThrowsError(try halted(#"{"state":"halted","runtime":true,"kiff":true,"planque":true}"#), "account stays required, as before")
    }
}
