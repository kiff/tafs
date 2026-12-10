import XCTest
@testable import Tafs

/// What a taf does while it answers, and what it did once it has (kiff/tafs#285).
final class WorkLogTests: XCTestCase {
    typealias S = AppModel.LiveStep.Status

    /// Tries of the same step after a failed one are one row, with the last try's outcome;
    /// a failure is left out once something worked, or while the answer is still worked on.
    func testStepsFoldTheirTriesAndHideStumbles() {
        let steps: [(words: String, status: S)] = [("Reading the order", .error), ("Reading the order", .error), ("Reading the order", .done), ("Refunding", .done)]
        XCTAssertEqual(WorkLog.rows(steps, running: false), [
            WorkLog.Row(words: "Reading the order", status: .done, tries: 3),
            WorkLog.Row(words: "Refunding", status: .done, tries: 1),
        ])
        // Nothing worked: the failures say why.
        let failed: [(words: String, status: S)] = [("Reading the order", .error), ("Refunding", .error)]
        XCTAssertEqual(WorkLog.rows(failed, running: false).map(\.status), [.error, .error])
        // Still at work: every step that ended shows, a failed one too (in the failure colour), as tafs cloud sent it.
        XCTAssertEqual(WorkLog.rows(failed + [("Checking", .done)], running: true).map(\.status), [.error, .error, .done])
        XCTAssertEqual(WorkLog.rows(failed, running: true).map(\.status), [.error, .error])
        // Once it ends, a failure the run got past folds away.
        XCTAssertEqual(WorkLog.rows(failed + [("Checking", .done)], running: false).map(\.words), ["Checking"])
        // The same step after one that worked is a new row.
        XCTAssertEqual(WorkLog.rows([("Reading", .done), ("Reading", .done)], running: false).map(\.tries), [1, 1])
    }

    /// A call refused back unmade (an act sent beside a read) isn't a failure: made again,
    /// it's one row with its tries; not made again, it stays, while the answer is worked on
    /// and after something else worked.
    func testAStepNotMadeStaysUnlessMadeAgain() {
        let again: [(words: String, status: S)] = [("Reading the order", .done), ("Refunding", .notMade), ("Refunding", .done)]
        XCTAssertEqual(WorkLog.rows(again, running: false), [
            WorkLog.Row(words: "Reading the order", status: .done, tries: 1),
            WorkLog.Row(words: "Refunding", status: .done, tries: 2),
        ])
        let left: [(words: String, status: S)] = [("Refunding", .notMade), ("Reading the order", .done)]
        XCTAssertEqual(WorkLog.rows(left, running: false).map(\.status), [.notMade, .done])
        XCTAssertEqual(WorkLog.rows(left, running: true).map(\.status), [.notMade, .done])
        XCTAssertEqual(AppModel.LiveStep.Status(stream: "not_made"), .notMade)
        XCTAssertEqual(AppModel.LiveStep.Status(stream: "error"), .error)
        XCTAssertEqual(AppModel.LiveStep.Status(stream: "done"), .done)
    }

    /// Coach's folded work reads in Coach's words, past the prefix a run records a tool
    /// under, and leaves out what it showed (the 870 test: "Asking KIFF to run planque").
    func testCoachsWorkReadsInItsWords() {
        XCTAssertEqual(AppModel.activityWords("planque"), "Working on the connection…")
        XCTAssertEqual(AppModel.activityWords("kiff__kiff_draft"), "Preparing the Card…")
        XCTAssertEqual(AppModel.activityWords("tafs__taf_task"), "Handing the taf its task…")
        XCTAssertNil(AppModel.activityWords("show"), "what Coach shows draws in the chat, not as a step")
    }

    /// The list sets apart the tafs shared with this person (kiff/tafs#306): KIFF says use
    /// without manage. One with no answer yet stays theirs, so it doesn't move twice.
    func testATafSharedWithYouIsUseWithoutManage() {
        XCTAssertTrue(AppModel.sharedWithMe(KIFFClient.Access(use: true)))
        XCTAssertFalse(AppModel.sharedWithMe(KIFFClient.Access(use: true, manage: true)))
        XCTAssertFalse(AppModel.sharedWithMe(nil))
    }

    /// The live line reads as Android's: tafs cloud's state once it comes, with a step's
    /// words or Coach's own progress note while working; before it, the step at work, else
    /// "Thinking…" or "Writing…". The thinking text is never in it.
    func testTheLiveLineIsTafsCloudsAsOnAndroid() {
        var live = AppModel.LiveAnswer()
        live.thinking = "The owner wants refunds capped, I should"
        XCTAssertEqual(live.line(current: nil), "Thinking…")
        XCTAssertEqual(live.line(current: "Reading your payments…"), "Reading your payments…")
        live.state = .init(state: "working", words: "Miro las últimas ejecuciones de Reembolsos")
        XCTAssertEqual(live.line(current: nil), "Miro las últimas ejecuciones de Reembolsos…")
        live.state = .init(state: "working")
        XCTAssertEqual(live.line(current: nil), "Working…")
        live.state = .init(state: "waiting_for_you")
        XCTAssertEqual(live.line(current: "Refunding"), "Waiting for you")
        live.state = .init(state: "something new")
        XCTAssertEqual(live.line(current: nil), "Thinking…")
        live.state = .init(state: "done")
        live.text = "Done."
        XCTAssertEqual(live.line(current: nil), "Writing…")
        live.newPart()
        XCTAssertNil(live.state)
    }

    func testHowLongItWorkedReads() {
        XCTAssertEqual(WorkLog.duration(ms: 300), "1 s")
        XCTAssertEqual(WorkLog.duration(ms: 12_400), "12 s")
        XCTAssertEqual(WorkLog.duration(ms: 65_000), "1 min 5 s")
    }

    /// An answer still being written never shows a Markdown symbol: what it's in the middle
    /// of is closed, and a link without its address yet shows its text.
    func testTextBeingWrittenIsHealed() {
        XCTAssertEqual(MarkdownBlock.healed("Refunded **$20"), "Refunded **$20**")
        XCTAssertEqual(MarkdownBlock.healed("Run `refund"), "Run `refund`")
        XCTAssertEqual(MarkdownBlock.healed("See [the order](https://shop.te"), "See the order")
        XCTAssertEqual(MarkdownBlock.healed("See [the ord"), "See the ord")
        XCTAssertEqual(MarkdownBlock.healed("Refunded **"), "Refunded ")
        // Finished formatting, earlier lines and an open code block stay as they are.
        XCTAssertEqual(MarkdownBlock.healed("**Done**"), "**Done**")
        XCTAssertEqual(MarkdownBlock.healed("**a**\nnext"), "**a**\nnext")
        XCTAssertEqual(MarkdownBlock.healed("```\nlet x = `"), "```\nlet x = `")
        for text in ["Refunded **$20", "See [the order](https://shop.te", "Run `refund"] {
            let drawn = MarkdownBlock.parse(MarkdownBlock.healed(text)).map { String($0.text.characters) }.joined()
            XCTAssertFalse(drawn.contains("*") || drawn.contains("`") || drawn.contains("["), "\(text) drew \(drawn)")
        }
    }

    /// A taf's message keeps what it did before writing it; one without says nothing.
    func testAMessagesWorkIsRead() throws {
        let json = #"""
        [{"at":"2026-10-14T09:01:20Z","from":"taf","kind":"message","text":"Refunded.","session":"s1",
          "work":{"ms":12000,"steps":[{"tool":"get_order","error":true},{"tool":"create_refund","not_made":true},{"tool":"create_refund"}]}},
         {"at":"2026-10-14T09:01:30Z","from":"taf","kind":"message","text":"Anything else?","session":"s1"},
         {"at":"2026-10-14T09:01:40Z","from":"taf","kind":"message","text":"Odd.","session":"s1","work":{"ms":"x"}}]
        """#
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let messages = try decoder.decode([TafsCloud.ChatMessage].self, from: Data(json.utf8))
        XCTAssertEqual(messages[0].work, TafsCloud.Work(ms: 12000, steps: [.init(tool: "get_order", error: true), .init(tool: "create_refund", notMade: true), .init(tool: "create_refund")]))
        XCTAssertNil(messages[1].work)
        XCTAssertNil(messages[2].work, "one the app can't read leaves the message as it is")
    }

    /// A call the stream sends again (a run picked back up replays its steps) keeps its status:
    /// a finished step never goes back to running (the 859 test). One without an id is a new step.
    func testAStepSentAgainKeepsItsStatus() {
        var live = AppModel.LiveAnswer()
        live.began("kiff_pending", words: nil, call: "c1")
        live.ended("c1", .done)
        live.began("memory", words: nil, call: "c2")
        live.ended("c2", .done)
        live.began("list_things", words: nil, call: "c3")
        live.began("kiff_pending", words: nil, call: "c1")
        live.began("memory", words: nil, call: "c2")
        XCTAssertEqual(live.steps.map(\.status), [.done, .done, .running])
        live.began("memory", words: nil, call: nil)
        XCTAssertEqual(live.steps.count, 4)
    }

    /// The room under a pinned message is the screen less its turn (the 845 test): a whole
    /// screen until the turn is measured, shrinking as the answer grows, never below nothing.
    func testTheRoomUnderAPinnedMessageIsTheScreenLessItsTurn() {
        XCTAssertEqual(PinnedTurn().room(800), 800)
        XCTAssertEqual(PinnedTurn(top: 300, foot: 420).room(800), 680)
        XCTAssertEqual(PinnedTurn(top: 300, foot: 900).room(800), 200, "the answer grew: the room shrank by as much")
        XCTAssertEqual(PinnedTurn(top: 300, foot: 1400).room(800), 0)
        XCTAssertEqual(PinnedTurn(top: 300, foot: 200).room(800), 800, "not laid out yet")
    }

    /// A step's words as the list shows them: tafs cloud's without the live "…", and none at all rather than the tool's
    /// name (docs/chat.md, "The answer as it comes").
    func testAStepsWordsLoseTheLiveEllipsisAndAStepWithNoneIsLeftOut() {
        XCTAssertEqual(WorkLog.shown("Reading the orders sheet…"), "Reading the orders sheet")
        XCTAssertEqual(WorkLog.shown("Reading the orders sheet..."), "Reading the orders sheet")
        XCTAssertEqual(WorkLog.shown("  Checked Qonto  "), "Checked Qonto")
        XCTAssertNil(WorkLog.shown(nil))
        XCTAssertNil(WorkLog.shown("   "))
        XCTAssertNil(WorkLog.shown("…"))
    }

    /// Through the chat's real paths, live and folded: a taf's step tafs cloud sent no words for, with a tool the app has
    /// no words of its own for, is left out (never "Asking KIFF to run" plus the tool's name). The app's own lines for
    /// notes and waits still read.
    @MainActor
    func testAStepWithNoWordsIsLeftOutThroughTheChatsPaths() {
        let model = AppModel(signer: StubSigner())
        let unknown = AppModel.LiveStep(call: "c1", tool: "qonto_list", words: nil)
        XCTAssertNil(LiveWork.words(unknown, model), "live: left out")
        XCTAssertNil(WorkSummary.words(TafsCloud.Work.Step(tool: "qonto_list", error: true), coach: false, model), "folded: left out")
        XCTAssertEqual(LiveWork.words(AppModel.LiveStep(call: "c2", tool: "qonto_list", words: "Listing clients…"), model), "Listing clients")
        XCTAssertEqual(WorkSummary.words(TafsCloud.Work.Step(tool: "memory"), coach: false, model), WorkLog.shown(Words.Taf.Activity.readingNotes))
        XCTAssertEqual(AppModel.chatStepWords("kiff_pending"), Words.Taf.Activity.checkingWaits)
        XCTAssertNil(AppModel.chatStepWords("send_invoice"))
    }

    /// A folded step carries tafs cloud's words when sent, as the live one does.
    func testAFoldedStepReadsItsWords() throws {
        let json = #"{"ms":1200,"steps":[{"tool":"sheets_read","words":"Read the orders sheet"},{"tool":"qonto_list","error":true}]}"#
        let work = try JSONDecoder().decode(TafsCloud.Work.self, from: Data(json.utf8))
        XCTAssertEqual(work.steps.map(\.words), ["Read the orders sheet", nil])
    }

    /// A step that failed or wasn't made carries tafs cloud's `why` under it (a trial's "would ask you first", the owner's
    /// (A)); a done one never does, and a blank why is none.
    func testAStepThatWasntMadeShowsWhy() throws {
        let json = #"{"ms":900,"steps":[{"tool":"browse_open","words":"Opened decathlon.fr"},{"tool":"browse_act","words":"Typed in the search box","not_made":true,"why":"Your Card would ask you first, so nothing was sent while you try it."},{"tool":"browse_read","words":"Read the page","why":"   "}]}"#
        let work = try JSONDecoder().decode(TafsCloud.Work.self, from: Data(json.utf8))
        XCTAssertEqual(work.steps.map(\.why), [nil, "Your Card would ask you first, so nothing was sent while you try it.", nil])
        let steps = work.steps.map { (words: $0.words ?? "", status: $0.notMade ? AppModel.LiveStep.Status.notMade : $0.error ? .error : .done, why: $0.why) }
        let rows = WorkLog.rows(steps, running: false)
        XCTAssertEqual(rows.map(\.why), [nil, "Your Card would ask you first, so nothing was sent while you try it.", nil])
        // A done row never carries a why, even one sent beside it.
        XCTAssertNil(WorkLog.rows([(words: "Read", status: .done, why: "x")], running: false)[0].why)
        // Two separate rows with the same words (not adjacent, so not merged) each keep their own why.
        let apart = WorkLog.rows([(words: "Typed in the box", status: .notMade, why: "first"),
                                  (words: "Opened the page", status: .done, why: nil),
                                  (words: "Typed in the box", status: .notMade, why: "second")], running: false)
        XCTAssertEqual(apart.map(\.why), ["first", nil, "second"])
    }
}
