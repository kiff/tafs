import XCTest
@testable import Tafs

/// tafs cloud's lines drawn as they come (docs/api.md, docs/reliability.md): the next run with its
/// day, what went wrong in place of "Working", firings that started no run, the Cards in its order.
@MainActor
final class CloudLinesTests: XCTestCase {
    /// Rae's home entry with tafs cloud's next run and, when given, its work line.
    private func rae(work: String? = nil, state: String? = nil) throws -> TafsCloud.HomeTaf {
        var entry = HomeJSON.entry(agent: "rae-k3f9", name: "Rae", state: state)
            .replacingOccurrences(of: #""next_run":null"#, with: #""next_run":"2026-11-16T07:00:00Z","next_run_words":"Next run Mon 08:00""#)
        if let work { entry = String(entry.dropLast()) + #","work":\#(work)}"# }
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([entry]).utf8))
        return try XCTUnwrap(home.tafs.first)
    }

    /// A bare "Next run at 08:00" read as tomorrow when the run was Monday's: tafs cloud's words,
    /// with the day, are drawn as they are, on the home list and the taf's page.
    func testTheNextRunIsTafsCloudsWordsWithItsDay() throws {
        let h = try rae()
        XCTAssertEqual(h.nextRunWords, "Next run Mon 08:00")
        XCTAssertEqual(h.cloudTaf?.nextRunWords, "Next run Mon 08:00", "the taf's page reads the same words")
        let taf = KIFFMapping.taf(h, id: UUID(), owner: "You")
        XCTAssertEqual(taf.now, "Next run Mon 08:00")
        XCTAssertFalse(taf.attention)
    }

    /// What went wrong last comes before the next run, flagged: its line is drawn, not "Working".
    func testAnAttentionLineTakesTheNextRunsPlace() throws {
        let h = try rae(work: #"{"status":"idle","line":"Its check couldn't read the work list at 08:00","needs_you":0,"attention":true}"#)
        XCTAssertEqual(h.work?.attention, true)
        let taf = KIFFMapping.taf(h, id: UUID(), owner: "You")
        XCTAssertTrue(taf.attention)
        XCTAssertEqual(taf.healthNow, "Its check couldn't read the work list at 08:00")
        // No run is open (`status` idle), so it's ready, as on Android; its line is drawn in the next run's place.
        XCTAssertEqual(taf.state, .idle)
        XCTAssertEqual(taf.now, "Its check couldn't read the work list at 08:00")
        // A line without the flag is the plain next run.
        let calm = KIFFMapping.taf(try rae(work: #"{"status":"idle","line":"Next run Mon 08:00","needs_you":0}"#), id: UUID(), owner: "You")
        XCTAssertFalse(calm.attention)
        XCTAssertNil(calm.healthNow)
    }

    /// Its runs' first page carries the firings that started no run, a failed Run now among them.
    func testItsRunsCarryTheFiringsThatStartedNoRun() throws {
        let json = #"{"requests":[],"next_cursor":null,"title":"Its runs","more_title":"All its runs","skipped":[{"due":"2026-11-11T21:29:00Z","why":"check_failed","words":"22:29: its check couldn't read the work list, so no run started"}]}"#
        let page = try KIFFClient.decoder.decode(TafsCloud.RunsPage.self, from: Data(json.utf8))
        XCTAssertEqual(page.skipped?.map(\.words), ["22:29: its check couldn't read the work list, so no run started"])
        let none = try KIFFClient.decoder.decode(TafsCloud.RunsPage.self, from: Data(#"{"requests":[],"next_cursor":null,"title":"Its runs","more_title":"All"}"#.utf8))
        XCTAssertNil(none.skipped, "an older tafs cloud sends none")
    }

    /// The firings that started no run sit among the runs by time, newest first, on the first page only.
    func testSkippedFiringsTakeTheirPlaceAmongTheRuns() throws {
        let json = #"{"requests":[{"id":"run_new","at":"2026-11-11T22:00:00Z","state":"done","line":"Done at 23:00"},{"id":"run_old","at":"2026-11-11T20:00:00Z","state":"done","line":"Done at 21:00"}],"next_cursor":null,"title":"Its runs","more_title":"All","skipped":[{"due":"2026-11-11T21:29:00Z","why":"check_failed","words":"22:29: no run started"}]}"#
        let page = try KIFFClient.decoder.decode(TafsCloud.RunsPage.self, from: Data(json.utf8))
        XCTAssertEqual(page.rows(first: true).map(\.id), ["r|run_new", "s|\(page.skipped![0].due.timeIntervalSince1970)", "r|run_old"])
        XCTAssertEqual(page.rows(first: false).map(\.id), ["r|run_new", "r|run_old"], "a later page carries runs only")
    }

    /// The Record's title keeps the action's whole title: "Save $800" read as saving the money.
    func testARecordTitleKeepsTheWholeActionTitle() throws {
        var entry = RecordEntry(tafID: UUID(), kind: .done, title: "Save a dispute response", detail: "", at: Date())
        entry.amount = .init(value: "800", unit: "USD")
        let money = try XCTUnwrap(entry.amountText)
        XCTAssertEqual(entry.titleWithAmount, "Save a dispute response · \(money)")
        entry.amount = nil
        XCTAssertEqual(entry.titleWithAmount, "Save a dispute response")
    }

    /// The agreed rule (docs/api.md, a taf's `work`): while `work.attention` is true, the taf's status is `work.line`, with no
    /// state chip and no next run, on every surface (the Tafs list, the Overview, the taf's page, the Watch). One helper on the
    /// model (`Taf.statusLine`, `showsStateChip`, `showsNextRun`) decides for all of them.
    func testUnderAttentionTheLineIsTheStatusWithNoChipOrNextRun() throws {
        let signedOut = "Outlook needs you to sign in again"
        let h = try rae(work: #"{"status":"idle","line":"\#(signedOut)","needs_you":0,"attention":true}"#)
        let taf = KIFFMapping.taf(h, id: UUID(), owner: "You")
        XCTAssertTrue(taf.underAttention)
        XCTAssertEqual(taf.statusLine, signedOut)
        XCTAssertFalse(taf.showsStateChip, "no \"Ready\" or \"Working\"")
        // Only "Ready" and "Working" give way: a paused, halted, waiting or stopped taf keeps its chip and its own words.
        // Each is read from Home with the same `work`, as the app reads it: the mapping gives each its own `now`.
        let keptStates: [(String, TafState)] = [("paused", .paused), ("halted", .halted), ("waiting", .waiting), ("revoked", .revoked)]
        for (home, kept) in keptStates {
            let other = KIFFMapping.taf(try rae(work: #"{"status":"idle","line":"\#(signedOut)","needs_you":0,"attention":true}"#, state: home),
                                        id: UUID(), owner: "You")
            XCTAssertEqual(other.state, kept)
            XCTAssertFalse(other.underAttention, "\(kept) isn't drawn as tafs cloud's line")
            XCTAssertTrue(other.showsStateChip, "\(kept) keeps its chip")
            XCTAssertNotEqual(other.statusLine, signedOut, "\(kept) keeps its own words (the Overview's Now, the Watch's page)")
        }
        var working = taf
        working.state = .working
        XCTAssertFalse(working.showsStateChip, "no \"Working\" under attention")
        XCTAssertFalse(taf.showsNextRun)
        XCTAssertFalse(taf.statusLine.contains("Next run"))
        // Not under attention: its chip and its next run, as before.
        let calm = KIFFMapping.taf(try rae(), id: UUID(), owner: "You")
        XCTAssertFalse(calm.underAttention)
        XCTAssertEqual(calm.statusLine, "Next run Mon 08:00")
        XCTAssertTrue(calm.showsStateChip)
        XCTAssertTrue(calm.showsNextRun)

        // The Watch's row and page, relayed by the phone: the same line, no state word, no next run.
        XCTAssertEqual(KeptWatchReading.attentionLines([h]), ["depl_1": signedOut])
        XCTAssertTrue(KeptWatchReading.attentionLines([try rae()]).isEmpty)
        XCTAssertEqual(KeptWatchReading.tafPage(h, halted: false, waiting: 0)?.state, signedOut)
        // A taf waiting on its person, or stopped, keeps its own words on the Watch too: never only tafs cloud's line.
        for kept in ["waiting", "revoked"] {
            let other = try rae(work: #"{"status":"idle","line":"\#(signedOut)","needs_you":0,"attention":true}"#, state: kept)
            XCTAssertTrue(KeptWatchReading.attentionLines([other]).isEmpty, kept)
            XCTAssertNotEqual(KeptWatchReading.tafPage(other, halted: false, waiting: 0)?.state, signedOut, kept)
        }
        // A line of direction marks alone is no line: nothing under attention, nothing drawn blank.
        let marks = try rae(work: #"{"status":"idle","line":"\u200e\u2066\u2069","needs_you":0,"attention":true}"#)
        XCTAssertFalse(KIFFMapping.taf(marks, id: UUID(), owner: "You").underAttention)

        // Every surface reads the helper.
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        func source(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }
        XCTAssertTrue(try source("Views/HomeView.swift").contains("} else if !taf.settingUp, taf.showsStateChip {"))
        XCTAssertTrue(try source("Views/TafDetailView.swift").contains("if taf.showsStateChip { StateChip(state: taf.state) }"))
        XCTAssertTrue(try source("Views/TafDetailView.swift").contains("let attention = model.taf(tafID).flatMap { $0.showsNextRun ? nil : $0.statusLine }"))
        XCTAssertTrue(try source("Views/TafSetupViews.swift").contains("model.taf(tafID)?.showsNextRun != false"))
        XCTAssertTrue(try source("Views/ShareViews.swift").contains("Text(taf.statusLine).scaledFont(13)"))
        XCTAssertTrue(try source("Services/WatchRelay.swift").contains("line = taf.paused ? Words.Taf.State.paused : (attention[taf.id] ?? taf.nextRunWords ?? states[taf.id])"))
        XCTAssertTrue(try source("Services/WatchRelay.swift").contains("state: halted ? Words.Taf.State.halted : taf.statusLine"))
    }
}
