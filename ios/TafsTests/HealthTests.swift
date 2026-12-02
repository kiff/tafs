import XCTest
@testable import Tafs

/// A taf's health as tafs cloud says it (docs/reliability.md, "Its health"): skipped work is
/// never healthy, and each line that has a fix carries it. The app draws the lines and the fixes
/// tafs cloud decided, and decides nothing.
@MainActor
final class HealthTests: XCTestCase {
    private static let tooLarge = #"""
    {"level":"at_risk","lines":["Its last check found work too big for one run, so nothing ran","Two of its last ten runs failed"],
     "fixes":[{"line":0,"kind":"coach","words":"Narrow it with Coach","say":"Its last check found work too big for one run. Narrow what it reads, so each piece fits one run."}]}
    """#

    private func health(_ json: String) throws -> TafsCloud.Health {
        try KIFFClient.decoder.decode(TafsCloud.Health.self, from: Data(json.utf8))
    }

    /// tafs cloud's health lines and its fixes' words are read through `visible`, as every other line of theirs: no
    /// direction character reaches the taf's health panel or its Home row. No line is dropped for it, so each fix still points
    /// at the line it was sent for.
    func testHealthWordsCarryNoDirectionCharacter() throws {
        let read = try health(#"""
        {"level":"at_risk","lines":["\u2066\u2069","Its bank \u202esigning\u202c needs you"],
         "fixes":[{"line":1,"kind":"coach","words":"Ask \u202eCoach","say":"x"}]}
        """#)
        XCTAssertEqual(read.lines, ["", "Its bank signing needs you"], "the lines stay where they were")
        XCTAssertEqual(read.fixes.first?.words, "Ask Coach")
        XCTAssertEqual(read.fixes.first?.line, 1, "the fix still points at its line")
        let drawn = (read.lines + read.fixes.map(\.words)).joined()
        XCTAssertFalse(drawn.unicodeScalars.contains { FileText.isDirection($0) })
    }

    /// The work page reads the health with its lines and fixes, and the skipped list says why
    /// in tafs cloud's words, for the new reasons too.
    func testTheWorkReadsItsHealthAndItsFixes() throws {
        let work = try KIFFClient.decoder.decode(TafsCloud.TafWork.self, from: Data(#"""
        {"summary":{"status":"idle","line":"Nothing waits"},"requests":[],
         "skipped":[{"due":"2026-11-11T08:00:00.000Z","why":"too_large","words":"Skipped the 09:00 run: its work was too big for one run"},
                    {"due":"2026-11-11T07:00:00.000Z","why":"credits","words":"Skipped the 08:00 run: your account's tafs wait for credits"}],
         "health":\#(Self.tooLarge)}
        """#.utf8))
        let health = try XCTUnwrap(work.health)
        XCTAssertEqual(health.level, "at_risk")
        XCTAssertTrue(health.needsAttention)
        XCTAssertFalse(health.failing)
        XCTAssertEqual(health.fixes(for: 0).map(\.kind), ["coach"])
        XCTAssertEqual(health.fixes(for: 0).first?.say, "Its last check found work too big for one run. Narrow what it reads, so each piece fits one run.")
        XCTAssertEqual(health.fixes(for: 1), [], "a line with no fix has none")
        XCTAssertEqual(work.skipped.map(\.why), ["too_large", "credits"])
        XCTAssertEqual(work.skipped.last?.words, "Skipped the 08:00 run: your account's tafs wait for credits")
    }

    /// Credits open Plan & usage, with tafs cloud's words for who's reading. A fix of a kind the
    /// app doesn't know, a Coach fix with nothing to say, or a fix with no words is no button.
    func testOnlyAFixTheAppCanActOnIsDrawn() throws {
        let h = try health(#"""
        {"level":"failing","lines":["Waiting for credits since 09:30"],
         "fixes":[{"line":0,"kind":"credits","words":"Ask an admin for credits"},
                  {"line":0,"kind":"open","words":"Open it"},
                  {"line":0,"kind":"coach","words":"Narrow it with Coach"},
                  {"line":0,"kind":"credits","words":""},
                  {"kind":"credits","words":"Add credits"},
                  "not a fix"]}
        """#)
        XCTAssertTrue(h.failing)
        XCTAssertEqual(h.fixes(for: 0).map(\.words), ["Ask an admin for credits"])
        XCTAssertEqual(h.fixes.count, 5, "one fix that isn't an object is left out; the rest still read")
    }

    /// Healthy, or a level with no line to say why, draws nothing; a health that isn't one never
    /// fails the read it's on.
    func testHealthyDrawsNothingAndABadHealthNeverFailsTheRead() throws {
        XCTAssertFalse(try health(#"{"level":"healthy","lines":[]}"#).needsAttention)
        XCTAssertFalse(try health(#"{"level":"at_risk","lines":["", "  "]}"#).needsAttention, "no line, nothing to draw")
        XCTAssertFalse(try health(#"{"lines":["x"]}"#).needsAttention, "no level reads as healthy")
        XCTAssertTrue(try health(#"{"level":"worse","lines":["Something new"]}"#).needsAttention, "a level the app doesn't know is drawn as its lines")
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([
            HomeJSON.rae.replacingOccurrences(of: #""waiting":0,"#, with: #""waiting":0,"health":"broken","#),
        ]).utf8))
        XCTAssertEqual(home.tafs.first?.health?.needsAttention, false, "a health that isn't one reads as healthy")
        let older = try KIFFClient.decoder.decode(TafsCloud.TafWork.self, from: Data(#"{"summary":{"status":"idle","line":""},"requests":[]}"#.utf8))
        XCTAssertNil(older.health, "an older tafs cloud sends none")
    }

    /// On the taf's page, an idle taf's work line is its first reason without what to do, as tafs
    /// cloud sends them: the page says it once, under its health, and any other line as it is.
    func testTheTafsPageSaysTheFirstReasonOnce() throws {
        let h = try health(#"{"level":"at_risk","lines":["Its last check found work too big for one run, so nothing ran. Narrow what it reads with Coach.","Two of its last ten runs failed."]}"#)
        XCTAssertTrue(h.repeats(workLine: "Its last check found work too big for one run, so nothing ran"), "the work's line is the first reason")
        XCTAssertTrue(h.repeats(workLine: "Its last check found work too big for one run, so nothing ran. Narrow what it reads with Coach."))
        XCTAssertFalse(h.repeats(workLine: "Next run today at 14:00"), "any other line is said")
        XCTAssertFalse(h.repeats(workLine: "Two of its last ten runs failed"), "only the first reason")
        XCTAssertFalse(h.repeats(workLine: "  "))
        XCTAssertFalse(try health(#"{"level":"healthy","lines":["Its last check found work too big for one run"]}"#)
            .repeats(workLine: "Its last check found work too big for one run"), "a healthy taf's line is said")
    }

    /// Home's taf carries its health onto the taf the app draws. Its row says why only where
    /// tafs cloud does: an otherwise idle taf, by the list's `work.line`. A halted taf, or one
    /// that needs its owner or is working, says that first.
    func testHomeSaysWhyOnlyWhereTafsCloudDoes() throws {
        func taf(state: String, work: String?) throws -> Taf {
            var entry = HomeJSON.entry(agent: "rae-k3f9", name: "Rae", state: state)
            let extra = #""health":\#(Self.tooLarge),"# + (work.map { #""work":\#($0),"# } ?? "")
            entry = entry.replacingOccurrences(of: #""waiting":0,"#, with: #""waiting":0,"# + extra)
            let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([entry]).utf8))
            return KIFFMapping.taf(try XCTUnwrap(home.tafs.first), id: UUID(), owner: "owner")
        }
        let reason = "Its last check found work too big for one run, so nothing ran"
        let idle = try taf(state: "working", work: #"{"status":"idle","line":"\#(reason)","needs_you":0}"#)
        XCTAssertEqual(idle.health?.lines.first, reason)
        XCTAssertEqual(idle.health?.fixes(for: 0).first?.words, "Narrow it with Coach")
        XCTAssertEqual(idle.healthNow, reason, "idle: tafs cloud's line says why, where it would say the next run")
        let halted = try taf(state: "halted", work: #"{"status":"halted","line":"Halted · resume it from Halt"}"#)
        XCTAssertNil(halted.healthNow, "a halted taf says it's halted, never its failing line")
        XCTAssertEqual(halted.now, Words.Taf.Now.halted)
        XCTAssertNil(try taf(state: "waiting", work: #"{"status":"needs_you","line":"1 request needs you"}"#).healthNow, "one that needs its owner says that first")
        XCTAssertNil(try taf(state: "working", work: nil).healthNow, "no work sent: the row says what it's doing")
        XCTAssertNil(try taf(state: "working", work: #""broken""#).healthNow, "a work that isn't one never fails Home")
        let plain = KIFFMapping.taf(try XCTUnwrap(KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(HomeJSON.list([HomeJSON.rae]).utf8)).tafs.first),
                                    id: UUID(), owner: "owner")
        XCTAssertNil(plain.health, "no health sent, none drawn")
        XCTAssertNil(plain.healthNow)
    }
}
