import SwiftUI
import XCTest
@testable import Tafs

/// contracts/flows/rtl-lines.json, the flow every app runs: which side a line sits on (`align`). The side comes from the
/// app's language alone: `AppLanguage.turn` sets every scene, window and sheet from `isRightToLeft`, and the app's text
/// lays out at its leading edge, so a line sits at the right in a right-to-left language whatever its own letters. A case
/// added to the file runs here the day it lands.
final class RightToLeftLinesFlowTests: XCTestCase {
    private struct Flow: Decodable {
        struct Case: Decodable { let id: String; let lang: String; let line: String; let marks: [Bool] }
        struct Open: Decodable { let id: String; let question: String }
        struct Align: Decodable {
            struct Case: Decodable { let id: String; let lang: String; let line: String; let side: String }
            let cases: [Case]
        }
        let flow: String
        let cases: [Case]
        let open: [Open]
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

    /// The side comes from the language alone only while no view fixes one: no view is pinned left to right (the Mac's
    /// key sheets are its only ones; the iPhone and iPad have none), and no UIKit text is set to `.left` or `.right` (`textAlignment`, or a paragraph style's `alignment`), which
    /// are absolute, unlike `.leading`. One landing fails here, so a right-to-left line never sits on the left unseen.
    func testNoViewFixesALinesSide() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        var fixed: [String] = []
        let enumerator = try XCTUnwrap(FileManager.default.enumerator(at: app, includingPropertiesForKeys: nil))
        for case let file as URL in enumerator where file.pathExtension == "swift" {
            for line in try String(contentsOf: file, encoding: .utf8).components(separatedBy: "\n")
                where line.contains(".environment(\\.layoutDirection, .leftToRight)")
                || line.range(of: #"([Aa]lignment\s*=\s*\.(left|right)\b)|(NSTextAlignment\.(left|right)\b)"#, options: .regularExpression) != nil {
                fixed.append("\(file.lastPathComponent): \(line.trimmingCharacters(in: .whitespaces))")
            }
        }
        XCTAssertEqual(fixed, [], "a fixed side: a right-to-left line would sit on the left")
    }

    /// Each paragraph of a drawn line opens with U+200F exactly when the shared file says, through `Words.drawn` in the
    /// case's language's layout, with nothing but marks changed, and drawing twice changes nothing more.
    func testEachParagraphOpensWithTheMarkExactlyWhenTheFileSays() throws {
        let flow = try flow()
        // The cases the app doesn't draw as the file says yet, each with why. Each must still fail, so the fix that closes
        // one also takes it off this list.
        let gaps: [String: String] = [:]
        let ids = flow.cases.map(\.id) + flow.open.map(\.id)
        XCTAssertEqual(Set(ids).count, ids.count)
        let marks: Set<UInt32> = [0x200E, 0x200F, 0x061C]
        func unmarked(_ s: String) -> String { String(String.UnicodeScalarView(s.unicodeScalars.filter { !marks.contains($0.value) })) }
        // Split at bidi class B scalar by scalar, as the file's rule does: "\r\n" is two ends, with an empty paragraph between.
        func opens(_ s: String) -> [Bool] {
            var out: [Bool] = [], first: Unicode.Scalar? = nil, start = true
            for scalar in s.unicodeScalars {
                if Words.paragraphEnds.contains(scalar.value) {
                    out.append(first == "\u{200F}"); first = nil; start = true
                } else if start {
                    first = scalar; start = false
                }
            }
            out.append(first == "\u{200F}")
            return out
        }
        for c in flow.cases {
            let rightToLeft = AppLanguage.isRightToLeft(c.lang)
            let out = Words.drawn(c.line, rightToLeft: rightToLeft)
            let meets = opens(out) == c.marks && unmarked(out) == unmarked(c.line) && Words.drawn(out, rightToLeft: rightToLeft) == out
            if let why = gaps[c.id] { XCTAssertFalse(meets, "\(c.id) is drawn as the file says: take it off the gaps (\(why))") }
            else { XCTAssertTrue(meets, "\(c.id) opens \(opens(out)), the file says \(c.marks)") }
        }
        for o in flow.open { XCTAssertFalse(o.question.isEmpty, "\(o.id) names its question") }
    }

    /// The app's table is contracts/unicode/bidi-r-al.json, generated by ios/scripts/bidi-table.py: sorted, none touching,
    /// each range's ends right to left and the code points just outside them not.
    func testTheTableIsTheSharedOne() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/unicode/bidi-r-al.json")
        let table = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        XCTAssertEqual(table["unicode"] as? String, Words.strongRightToLeftUnicode)
        let ranges = (table["ranges"] as? [[Int]] ?? []).map { UInt32($0[0])...UInt32($0[1]) }
        XCTAssertEqual(ranges, Words.strongRightToLeft)
        for (a, b) in zip(ranges, ranges.dropFirst()) { XCTAssertLessThan(a.upperBound + 1, b.lowerBound, "sorted, not touching at \(a)") }
        for r in ranges {
            for v in [r.lowerBound, r.upperBound] where v != 0x200F && v != 0x061C {
                XCTAssertTrue(Words.hasRightToLeftLetter(String(Unicode.Scalar(v)!)), "U+\(String(v, radix: 16))")
            }
            for v in [r.lowerBound &- 1, r.upperBound &+ 1] where r.lowerBound > 0 || v == r.upperBound &+ 1 {
                guard let scalar = Unicode.Scalar(v) else { continue }
                XCTAssertFalse(Words.hasRightToLeftLetter(String(scalar)), "U+\(String(v, radix: 16)) just outside \(r)")
            }
        }
    }

    /// (b): the served lines the flow's cases are, marked where they're drawn. Each site, with an Arabic line that opens
    /// with Latin words (drawn marked in a right-to-left layout) and an English one (unchanged).
    func testEachServedLineSiteDrawsMarkedInRightToLeftAndUnchangedInLeftToRight() {
        let sites: [(site: String, arabic: String, english: String)] = [
            ("a step's words (StepList)", "Open a page: فتح صفحة aemet.es", "Opened aemet.es"),
            ("a card's tool line (CardStepList)", "Open a page: يفتح صفحات على aemet.es.", "Open a page: opens pages on aemet.es."),
            ("a held call's summary, context and reason (HeldCallCard)", "Refund 12 € إلى Acme", "Refund €12 to Acme"),
        ]
        for c in sites {
            let marked = Words.shown(c.arabic, .rightToLeft)
            XCTAssertEqual(marked.unicodeScalars.first, "\u{200F}", c.site)
            XCTAssertEqual(String(String.UnicodeScalarView(marked.unicodeScalars.dropFirst())), c.arabic, "\(c.site): only the mark is added")
            XCTAssertEqual(Words.shown(c.english, .rightToLeft), c.english, "\(c.site): a line with no right-to-left letter keeps its own direction")
            XCTAssertEqual(Words.shown(c.arabic, .leftToRight), c.arabic, "\(c.site): left to right, nothing changes")
            XCTAssertEqual(Words.shown(marked, .rightToLeft), marked, "\(c.site): drawn twice, no second mark")
        }
    }

    /// The mark is added at draw time only: each named site draws through `Words.shown`, and no model, service or copy
    /// path calls it, so what's copied, shared, sent or compared stays bare.
    func testTheMarkIsAddedOnlyWhereALineIsDrawn() throws {
        let tafs = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        func source(_ path: String) throws -> String { try String(contentsOf: tafs.appendingPathComponent(path), encoding: .utf8) }
        XCTAssertTrue(try source("Views/WorkLog.swift").contains("Text(Words.shown(Self.past(row.words), direction))"), "a step's words")
        XCTAssertTrue(try source("Views/CoachToolsStep.swift").contains("Text(Words.shown(tool.does, direction))"), "a card's tool line")
        let tools = try source("Views/CoachToolsStep.swift")
        XCTAssertTrue(tools.contains("Text(Words.shown(tool.name, direction))"), "a card's tool name")
        XCTAssertTrue(tools.contains("Text(Words.shown(group.name, direction))"), "a card's group name")
        XCTAssertEqual(tools.components(separatedBy: "Text(Words.shown(words, direction))").count - 1, 2, "both line helpers (tool names, does and why on the tools sheets)")
        let held = try source("Views/NeedsYouView.swift")
        XCTAssertTrue(held.contains("Text(Words.shown(call.proposed.summary, direction))"), "a held call's summary")
        XCTAssertTrue(held.contains("Text(Words.shown(call.proposed.context, direction))"), "a held call's context")
        XCTAssertTrue(held.contains("Text(Words.shown(call.mail != nil ? call.reason : (call.reasonLines ?? call.reason), direction))"), "a held call's reason")
        var callers: [String] = []
        for case let file as URL in FileManager.default.enumerator(at: tafs, includingPropertiesForKeys: nil) ?? FileManager.DirectoryEnumerator()
            where file.pathExtension == "swift" {
            let text = try String(contentsOf: file, encoding: .utf8)
            if text.contains("Words.shown(") || text.contains("Words.drawn(") { callers.append(file.path) }
            for line in text.components(separatedBy: "\n") where line.contains("Clipboard.copy(") || line.contains("UIPasteboard") {
                XCTAssertFalse(line.contains("Words.shown(") || line.contains("Words.drawn("), "a copy carries no mark: \(line)")
            }
        }
        XCTAssertTrue(callers.allSatisfy { $0.contains("/Views/") || $0.hasSuffix("Design/DrawnLines.swift") }, "only views draw the mark: \(callers)")
    }
}
