import XCTest
@testable import Tafs

/// A run's result in the taf's chat, against the pinned vectors (vectors/taf-result.json): every case reads as tafs cloud
/// serves it, a stranger's words stay plain text, an item reads leniently, and the card and ▶ say what Linux's do.
final class TafResultTests: XCTestCase {
    typealias Res = TafsCloud.TafResult
    typealias Run = TafsCloud.RunResult
    typealias Card = TafsCloud.ResultCard

    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    private func value(_ text: String) throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
    }

    private func cases() throws -> [JSONValue] {
        let data = try Data(contentsOf: Self.repo.appendingPathComponent("vectors/taf-result.json"))
        return try XCTUnwrap(JSONDecoder().decode(JSONValue.self, from: data).object?["cases"]?.array)
    }

    private func item(_ state: String, _ extra: String = "{}") throws -> JSONValue {
        var o: [String: JSONValue] = ["id": .string("result.run_1"), "at": .string("2026-12-05T16:02:00Z"), "session": .string("s1"),
                                      "run": .string("run_1"), "from": .string("By Outlook · new email"), "state": .string(state)]
        for (k, v) in try XCTUnwrap(value(extra).object) { o[k] = v }
        return .object(o)
    }

    /// Every case at the pin: what kiff/agents kept, checked here, is what tafs cloud serves; one it serves nothing for is
    /// nil here too, but a kind this app doesn't know, drawn by its title and `spoken.short`.
    func testEveryResultCaseAtThePinReadsAsTafsCloudServesIt() throws {
        let all = try cases()
        XCTAssertGreaterThanOrEqual(all.count, 9)
        for c in all {
            let o = try XCTUnwrap(c.object)
            let name = o["name"]?.string ?? ""
            let kept = Res.read(o["kept"])
            switch o["served"] {
            case nil, .null?:
                if let kept { XCTAssertEqual(kept.body, .other, name) }
            case let served?:
                let k = try XCTUnwrap(kept, "\(name): kept doesn't read")
                XCTAssertEqual(k.json, served, name)
                XCTAssertEqual(Res.read(served), k, name)
            }
        }
    }

    func testAStrangersWordsStayPlainTextWithTheirJoiners() {
        XCTAssertEqual(Res.plain("a\u{202E}b\u{200B}c\u{7}"), "abc")
        XCTAssertEqual(Res.plain(" x\ny\tz "), "x\ny\tz")
        XCTAssertEqual(Res.plain("می\u{200C}خواهم"), "می\u{200C}خواهم")
        XCTAssertEqual(Res.plain("👩\u{200D}💻"), "👩\u{200D}💻")
        XCTAssertEqual(Res.plain("a\u{FFFD}b"), "ab")
        XCTAssertEqual(Res.line(" a \n b\tc "), "a b c")
    }

    func testATableRowShortOfACellOrAFileOfAnotherTypeIsNoResult() throws {
        XCTAssertNil(Res.read(try value(#"{"kind": "table", "title": "t", "spoken": {"short": "s"}, "body": {"columns": ["a", "b"], "rows": [["1"]]}}"#)))
        XCTAssertNil(Res.read(try value(#"{"kind": "file", "of": "table", "title": "t", "spoken": {"short": "s"}, "file": {"id": "fil_1", "name": "x.html", "type": "text/html", "size": 1}}"#)))
        XCTAssertNil(Res.read(try value(#"{"kind": "list", "title": "t", "spoken": {"short": "s"}, "body": {"items": ["a"], "text": "b"}}"#)))
        XCTAssertNil(Res.read(try value(#"{"kind": "file", "of": "table", "title": "t", "spoken": {"short": "s"}, "file": {"id": "../x", "name": "x.csv", "type": "text/csv", "size": 1}}"#)))
    }

    func testAnItemReadsLenientlyAndAResultThatDoesntCheckLeavesItsAnswer() throws {
        let done = try XCTUnwrap(Run.read(try item("done", #"{"result": {"kind": "summary", "title": "", "spoken": {"short": "s"}, "body": {"text": "x"}}, "answer": "Plain\u202E answer", "answer_cut": true}"#)))
        XCTAssertNil(done.result)
        XCTAssertEqual(done.answer, "Plain answer")
        XCTAssertTrue(done.answerCut)
        XCTAssertEqual(Run.read(try item("waiting", #"{"waits_on": "app"}"#))?.state, .waiting(onApp: true))
        XCTAssertNil(Run.read(try item("someday")))
        let long = try XCTUnwrap(Run.read(try item("done", "{\"answer\": \"\(String(repeating: "a", count: Res.cardText + 5))\"}")))
        XCTAssertEqual(long.answer?.unicodeScalars.count, Res.cardText)
        XCTAssertTrue(long.answerCut)
        XCTAssertNil(Run.read(try value(#"{"id": "x", "at": "2026-12-05T16:02:00Z", "state": "done"}"#)))
        // `answer_cut` is a JSON boolean or nothing: the string "true" is not a cut.
        XCTAssertEqual(Run.read(try item("done", #"{"answer": "a", "answer_cut": "true"}"#))?.answerCut, false)
    }

    func testTheCardSaysItsKindAndCountAndAWorkingRunIsBeingRead() throws {
        let list = try XCTUnwrap(Run.read(try item("done", #"{"result": {"kind": "list", "title": "This afternoon's mail", "spoken": {"short": "Three emails."}, "body": {"items": ["a", "b", "c"]}}}"#)))
        let l = try XCTUnwrap(Card(list))
        XCTAssertEqual(l.head, "\(Words.Result.Kind.list) · \(Words.Result.items(count: 3))")
        XCTAssertEqual(l.title, "This afternoon's mail")
        XCTAssertEqual(l.from, "By Outlook · new email")
        XCTAssertEqual(l.body, .list(["a", "b", "c"]))
        let table = try XCTUnwrap(Run.read(try item("done", #"{"result": {"kind": "table", "title": "t", "spoken": {"short": "s"}, "body": {"columns": ["a"], "rows": [["1"], ["2"]]}}}"#)))
        XCTAssertEqual(Card(table)?.head, "\(Words.Result.Kind.table) · \(Words.Result.rows(count: 2))")
        let working = try XCTUnwrap(Card(try XCTUnwrap(Run.read(try item("working")))))
        XCTAssertEqual(working.body, .note(Words.Result.reading))
        XCTAssertNil(working.head)
        XCTAssertNil(working.readAloud)
        let other = try XCTUnwrap(Card(try XCTUnwrap(Run.read(try item("done", #"{"result": {"kind": "chart", "title": "Sales", "spoken": {"short": "Up 4%."}}}"#)))))
        XCTAssertNil(other.head)
        XCTAssertEqual(other.title, "Sales")
        XCTAssertEqual(other.body, .short("Up 4%."))
        XCTAssertNil(Card(try XCTUnwrap(Run.read(try item("done")))))
    }

    func testReadAloudSaysTheShortLineThenAListsItemsAndNeverAFileOrACell() throws {
        let list = try XCTUnwrap(Res.read(try value(#"{"kind": "list", "title": "t", "spoken": {"short": "Three emails.", "more": "All answered."}, "body": {"items": ["Acme", "Lopez", "News"]}}"#)))
        XCTAssertEqual(list.readAloud, ["Three emails.", "Acme", "Lopez", "News"])
        XCTAssertEqual(list.spoken.more, "All answered.")
        let table = try XCTUnwrap(Res.read(try value(#"{"kind": "table", "title": "t", "spoken": {"short": "2 refunds."}, "body": {"columns": ["a"], "rows": [["1"], ["2"]]}}"#)))
        XCTAssertEqual(table.readAloud, ["2 refunds."])
        XCTAssertNil(table.spoken.more)
        let file = try XCTUnwrap(Res.read(try value(#"{"kind": "file", "of": "table", "title": "t", "spoken": {"short": "21 refunds."}, "file": {"id": "fil_1", "name": "x.csv", "type": "text/csv", "size": 9}}"#)))
        XCTAssertEqual(file.readAloud, ["21 refunds.", Words.Result.inChatAsFile])
    }

    /// A working run that already carries a result draws it, but offers neither ▶ nor "Want more?" until it's no longer working.
    func testNothingIsReadAloudWhileTheRunIsWorking() throws {
        let result = #""result": {"kind": "list", "title": "t", "spoken": {"short": "Three emails.", "more": "All answered."}, "body": {"items": ["a"]}}"#
        let working = try XCTUnwrap(Card(try XCTUnwrap(Run.read(try item("working", "{\(result)}")))))
        XCTAssertEqual(working.body, .list(["a"]))
        XCTAssertNil(working.readAloud)
        XCTAssertNil(working.more)
        for state in ["waiting", "done", "stopped"] {
            let card = try XCTUnwrap(Card(try XCTUnwrap(Run.read(try item(state, "{\(result)}")))), state)
            XCTAssertEqual(card.readAloud, ["Three emails.", "a"], state)
            XCTAssertEqual(card.more, "All answered.", state)
        }
    }

    func testALongResultShowsItsShortLineAndItsFile() throws {
        let r = try XCTUnwrap(Run.read(try item("done", #"{"result": {"kind": "file", "of": "table", "title": "Refunds, week 49", "spoken": {"short": "21 refunds this week."}, "file": {"id": "fil_1", "name": "Refunds, week 49.csv", "type": "text/csv", "size": 1204}}}"#)))
        let l = try XCTUnwrap(Card(r))
        XCTAssertEqual(l.head, Words.Result.Kind.file)
        guard case .file(let short, let file, let line) = l.body else { return XCTFail("\(l.body)") }
        XCTAssertEqual(short, "21 refunds this week.")
        XCTAssertEqual(file.id, "fil_1")
        XCTAssertTrue(line.hasPrefix("Refunds, week 49.csv · "), line)
    }

    /// The chat reads its thread again while a run's result is to come, and stops once it's done.
    func testAResultToComeIsFollowedUntilItsRunIsDone() throws {
        var r = try XCTUnwrap(Run.read(try item("waiting")))
        XCTAssertTrue(r.toCome)
        r.state = .done
        XCTAssertFalse(r.toCome)
        XCTAssertTrue(try XCTUnwrap(Run.read(try item("working"))).toCome)
        XCTAssertFalse(try XCTUnwrap(Run.read(try item("stopped"))).toCome)
    }

    /// A done run whose answer is blank, or only marks a person can't see, has nothing to show: no card.
    func testABlankAnswerDrawsNoCard() throws {
        for answer in [#"" \n\t ""#, #""\u200E\u2066""#] {
            let r = try XCTUnwrap(Run.read(try item("done", #"{"answer": "# + answer + #"}"#)))
            XCTAssertNil(r.answer)
            XCTAssertNil(Card(r))
        }
    }

    /// A run's id read twice gives one card: the later item, in the earlier one's place, as the Mac keeps them.
    func testARepeatedRunIdGivesOneCardInItsFirstPlace() throws {
        let first = try XCTUnwrap(Run.read(try item("working")))
        let other = try XCTUnwrap(Run.read(try item("done", #"{"id": "result.run_2", "answer": "Other"}"#)))
        let later = try XCTUnwrap(Run.read(try item("done", #"{"answer": "Later"}"#)))
        let kept = Run.unique([first, other, later])
        XCTAssertEqual(kept.map(\.id), ["result.run_1", "result.run_2"])
        XCTAssertEqual(kept.first?.state, .done)
        XCTAssertEqual(kept.first?.answer, "Later")
    }

    /// ▶ on a run's card follows the pinned rule (vectors/taf-result.json `read_aloud`): only with a result, and only once the
    /// run isn't working. The same cases Android runs.
    func testReadAloudFollowsTheVectorsByStateAndResult() throws {
        let data = try Data(contentsOf: Self.repo.appendingPathComponent("vectors/taf-result.json"))
        let block = try XCTUnwrap(JSONDecoder().decode(JSONValue.self, from: data).object?["read_aloud"]?.object)
        XCTAssertEqual(block["rule"]?.string, "read_aloud = result present && state != working")
        let all = try XCTUnwrap(block["cases"]?.array)
        XCTAssertGreaterThanOrEqual(all.count, 8)
        let result = #""result": {"kind": "list", "title": "t", "spoken": {"short": "Three emails."}, "body": {"items": ["a"]}}"#
        for c in all {
            let o = try XCTUnwrap(c.object)
            let state = try XCTUnwrap(o["state"]?.string)
            guard case .bool(let has)? = o["result"], case .bool(let reads)? = o["read_aloud"] else { return XCTFail("\(state): result and read_aloud are true or false") }
            let run = try XCTUnwrap(Run.read(try item(state, has ? "{\(result)}" : "{}")), state)
            XCTAssertEqual(Card(run)?.readAloud != nil, reads, "\(state), result \(has): \(o["why"]?.string ?? "")")
        }
    }
}
