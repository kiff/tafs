import XCTest
@testable import Tafs

/// A draft's lines as KIFF serves them (`lines`, design/card-lines.md, cloud#733), read whole or not at all and grouped
/// in the approval's order (design/card-lines-apple-mockup).
@MainActor
final class CardLinesTests: XCTestCase {
    private func draft(_ lines: String, key: String = "category_lines") throws -> KIFFClient.AgentDraft {
        let json = #"{"id":"d1","agent_id":"a1","status":"draft","version":"v1",""# + key + #"":\#(lines)}"#
        return try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
    }

    /// KIFF serves the lines as `category_lines`, and only those are read: a top-level `lines`, which KIFF no longer serves,
    /// is not (as Windows and Linux).
    func testTheLinesAreReadFromCategoryLinesOnly() throws {
        let line = #"[{"group":"goes_ahead","category":"read","words":"Read product pages"}]"#
        XCTAssertEqual(try draft(line).mayDo?.lines.map(\.words), ["Read product pages"], "category_lines")
        XCTAssertNil(try draft(line, key: "lines").mayDo, "only lines: no lines, the Cards' are drawn")
    }

    func testTheLinesAreReadInTheApprovalsOrder() throws {
        let d = try draft(#"""
        [{"group":"cant","category":"money","words":"Pay or place an order"},
         {"group":"goes_ahead","category":"read","words":"Read product pages"},
         {"group":"goes_ahead","category":"search","words":"Search a shop's box"},
         {"group":"hands_to_you","category":"identity","words":"Signing in to a shop"}]
        """#)
        let groups = try XCTUnwrap(d.mayDo).groups
        XCTAssertEqual(groups.map(\.0), [.goesAhead, .handsToYou, .cant], "only groups with a line, in order")
        XCTAssertEqual(groups[0].1.map(\.words), ["Read product pages", "Search a shop's box"])
        XCTAssertEqual(groups[0].1.map(\.category), ["read", "search"])
    }

    /// KIFF's own heading for a group (`group_words`) is drawn in place of the shared words where it came, from the group's first
    /// line that has it, as Android draws it; one that shows nothing, or of another shape, is none, and the shared words stand.
    func testAGroupsHeadingIsKIFFsWordsWhereItSentThem() throws {
        let d = try XCTUnwrap(draft(#"""
        [{"group":"asks_first","category":"read","words":"Read in Outlook: asks you first","group_words":"Asks you first"},
         {"group":"asks_first","category":"limit","words":"If you don't answer within 1 day, nothing is done."},
         {"group":"cant","category":"closed","words":"It can't send anything.","group_words":"\u200b"},
         {"group":"goes_ahead","category":"read","words":"Read product pages","group_words":42}]
        """#).mayDo)
        XCTAssertEqual(d.lines.map(\.groupWords), ["Asks you first", nil, nil, nil], "KIFF's words, and none that show nothing or aren't words")
        let groups = d.groups
        XCTAssertEqual(MayDoLinesView.title(.asksFirst, from: groups[1].1), "Asks you first", "KIFF's heading, from the line that has it")
        XCTAssertEqual(MayDoLinesView.title(.cant, from: groups[2].1), MayDoLinesView.title(.cant), "none sent: the shared words")
        XCTAssertEqual(MayDoLinesView.title(.goesAhead, from: groups[0].1), MayDoLinesView.title(.goesAhead))
        XCTAssertEqual(d.lines.count, 4, "a heading of another shape keeps its line")
    }

    /// One line that doesn't read (a group KIFF doesn't name, no category, no words, not an object) and none are kept: the
    /// approval draws the Cards' lines, never a list with a permission missing. The draft still reads.
    func testOneLineThatDoesntReadKeepsNoneAndTheDraftStillReads() throws {
        let good = #"{"group":"goes_ahead","category":"read","words":"Read product pages"}"#
        for bad in [#"{"group":"later","category":"read","words":"x"}"#, #"{"group":"asks_first","category":"","words":"y"}"#,
                    #"{"group":"asks_first","category":"unclear"}"#, "42",
                    #"{"group":"goes_ahead","category":"read","words":"\u200b"}"#, #"{"group":"goes_ahead","category":"\u2060","words":"x"}"#] {
            let d = try draft("[\(good),\(bad)]")
            XCTAssertEqual(d.mayDo?.isEmpty, true, bad)
            XCTAssertEqual(d.id, "d1", "the draft still reads")
        }
        XCTAssertEqual(try draft("[\(good)]").mayDo?.lines.count, 1)
    }

    /// The owner's shorter card (design/card-before-the-yes): a line KIFF folds goes under Details on the same card, word for
    /// word, with the names of the categories drawn on top; were every line folded, none is.
    func testWhatKIFFFoldsGoesUnderDetailsAndNothingSignedIsLeftOut() throws {
        let d = try XCTUnwrap(draft(#"""
        [{"group":"goes_ahead","category":"read","words":"Read in Outlook"},
         {"group":"cant","category":"unclear","words":"If it can't tell what a step would do, it doesn't do it.","folded":true},
         {"group":"cant","category":"closed","words":"It can't send, change or share anything.","folded":"yes"}]
        """#).mayDo)
        let layout = d.layout()
        XCTAssertEqual(layout.top.map(\.0), [.goesAhead, .cant])
        XCTAssertEqual(layout.top.flatMap(\.1).map(\.words), ["Read in Outlook", "It can't send, change or share anything."],
                       "only true folds: another value keeps a line on top")
        XCTAssertEqual(layout.folded, ["If it can't tell what a step would do, it doesn't do it."])
        XCTAssertEqual(layout.categories, ["read"], "a name for what it may do, none for what it can't")
        let all = try XCTUnwrap(draft(#"[{"group":"goes_ahead","category":"read","words":"Read in Outlook","folded":true}]"#).mayDo)
        XCTAssertEqual(all.layout().top.flatMap(\.1).map(\.words), ["Read in Outlook"], "every line folded: none is")
        XCTAssertEqual(all.layout().folded, [])
    }

    /// A line that buys, term by term (kiff/cloud#1028): each term on its own row, a folded one under Details; drawn whole where
    /// a term doesn't read, or where the terms don't join to exactly the line signed.
    func testALineThatBuysIsDrawnTermByTermOnlyWhereItsTermsAreTheLine() throws {
        let line = "Buys up to €30 a purchase without asking you · to buy, it fills in and clicks on the shop's pages by itself"
        func buys(_ terms: String) throws -> KIFFClient.AgentDraft.MayDoLines {
            try XCTUnwrap(draft(#"[{"group":"goes_ahead","category":"money","words":"\#(line)","terms":\#(terms)}]"#).mayDo)
        }
        let good = #"[{"kind":"buys","words":"Buys up to €30 a purchase without asking you"},{"kind":"fills_in","words":"to buy, it fills in and clicks on the shop's pages by itself","folded":true}]"#
        let split = try buys(good).layout()
        XCTAssertEqual(split.top.flatMap(\.1).map(\.words), ["Buys up to €30 a purchase without asking you"])
        XCTAssertEqual(split.folded, ["to buy, it fills in and clicks on the shop's pages by itself"], "how it buys, under Details")
        XCTAssertEqual(try buys(good).lines.first?.terms.map(\.kind), ["buys", "fills_in"])
        // A figure marked folded stays on top whatever its mark: only how it buys may go under Details.
        let sumFolded = #"[{"kind":"buys","words":"Buys up to €30 a purchase without asking you","folded":true},{"kind":"fills_in","words":"to buy, it fills in and clicks on the shop's pages by itself","folded":true}]"#
        let kept = try buys(sumFolded).layout()
        XCTAssertEqual(kept.top.flatMap(\.1).map(\.words), ["Buys up to €30 a purchase without asking you"], "a sum never folds")
        XCTAssertEqual(kept.folded, ["to buy, it fills in and clicks on the shop's pages by itself"])
        for bad in [#"[{"kind":"buys","words":"Buys up to €300 a purchase without asking you"},{"kind":"fills_in","words":"to buy, it fills in and clicks on the shop's pages by itself"}]"#,
                    #"[{"kind":"buys","words":"Buys up to €30 a purchase without asking you"}]"#,
                    #"[{"words":"Buys up to €30 a purchase without asking you"},{"kind":"fills_in","words":"to buy, it fills in and clicks on the shop's pages by itself"}]"#,
                    #""a string""#] {
            let whole = try buys(bad)
            XCTAssertEqual(whole.lines.count, 1, "the line still reads")
            XCTAssertEqual(whole.layout().top.flatMap(\.1).map(\.words), [line], "drawn whole: \(bad)")
        }
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/MayDoLinesView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("ForEach(layout.top, id: \\.0) { group, ls in"), "the card draws the layout")
        XCTAssertTrue(view.contains("ForEach(Array((layout.folded + names).enumerated()), id: \\.offset)"), "and Details on the same card")
    }

    /// With picks, the preview is what's signed: the approval draws only its lines, never the un-picked draft's groups.
    func testTheApprovalDrawsOnlyWhatsSignedsLines() throws {
        let src = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(src.contains("if let mayDo = shown.mayDo, !mayDo.isEmpty {"))
        XCTAssertFalse(src.contains("shown.mayDo ?? draft.mayDo"))
    }

    func testADraftWithNoLinesOrLinesOfAnotherShapeIsDrawnFromItsCards() throws {
        let none = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v1"}"#.utf8))
        XCTAssertNil(none.mayDo)
        XCTAssertEqual(try draft(#""not a list""#).mayDo?.isEmpty, true)
        XCTAssertEqual(try draft("[]").mayDo?.isEmpty, true)
    }

    func testADraftDrawnByItsLinesAloneCountsAsDrawnAtItsVersionAndNoneDrawnNever() throws {
        var d = try draft(#"[{"group":"goes_ahead","category":"read","words":"Read product pages"}]"#)
        XCTAssertTrue(d.lines.isEmpty, "no Cards: only KIFF's lines are drawn")
        XCTAssertTrue(AppModel.cardDrawn(d, shownDraft: "v1"))
        XCTAssertFalse(AppModel.cardDrawn(d, shownDraft: "v2"), "another version than the one shown")
        d.mayDo = KIFFClient.AgentDraft.MayDoLines([])
        XCTAssertFalse(AppModel.cardDrawn(d, shownDraft: "v1"), "nothing drawn")
    }

    /// Every place that shows a draft's Cards draws only KIFF's own lines for each (`cards[].lines`): a new Card, a changed
    /// Card on both sides, and a Card it retires. A Card KIFF sent none for has none, whatever its grants, limits and policy
    /// past them, so nothing the app words is ever drawn, or counted as drawn.
    func testADraftsCardsAreDrawnOnlyInKIFFsLines() throws {
        let terms = #""grants":[{"action":"stripe_refund","title":"Refund a payment","per_action_max":[{"quantity":"sum(amount)","max":4000,"unit":"EUR","scale":2}]}],"#
            + #""aggregates":[{"quantity":"sum(amount)","limit":30000,"window":"calendar_day","unit":"EUR","scale":2},{"quantity":"count","limit":0,"window":"calendar_day"}],"on_exceed":"owner""#
        func read(_ lines: String) throws -> KIFFClient.AgentDraft {
            let card = terms + lines
            let json = #"{"id":"d1","agent_id":"a1","status":"draft","version":"v1","cards":[{"# + card + #"},{"revises":"c1","#
                + card + #","current":{"# + card + #"}}],"retires":[{"id":"c2","current":{"# + card + "}}]}"
            return try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
        }
        let words = ["Refunds: up to €40 each", "€300 a day in all", "Each call asks you"]
        let served = try read(#","lines":["Refunds: up to €40 each","€300 a day in all","Each call asks you"]"#)
        XCTAssertEqual(served.cardLines, [words, words])
        XCTAssertEqual(served.cards?.last?.current?.lines, words)
        XCTAssertEqual(served.retires?.first?.current?.lines, words)
        XCTAssertTrue(AppModel.cardDrawn(served, shownDraft: "v1"))
        XCTAssertFalse(served.refusedUnworded)

        let none = try read("")
        XCTAssertEqual(none.cardLines, [[], []])
        XCTAssertEqual(none.lines, [])
        XCTAssertEqual(none.cards?.last?.current?.lines, [])
        XCTAssertEqual(none.retires?.first?.current?.lines, [])
        XCTAssertEqual(DraftCardsView.shown(none).first, DraftCardsView.Shown.new(lines: []), "a new Card's panel draws no line of the app's")
        XCTAssertFalse(AppModel.cardDrawn(none, shownDraft: "v1"), "nothing drawn: not signed with the tools")
        // Terms with none of KIFF's lines: refused where every path reads a draft (`CardWordsMissing`), never signed unread.
        XCTAssertTrue(none.refusedUnworded)

        // The source words no Card: none of the app's own Card lines is left where a draft is read.
        let client = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("Tafs/KIFF/KIFFClient.swift"), encoding: .utf8)
        for gone in ["Words.Card.Line.", "Words.Card.Held.", "func lines(alike", "asksPastLimits"] {
            XCTAssertFalse(client.contains(gone), gone)
        }
    }

    /// A Card with terms and no line of KIFF's is refused, even when KIFF words the draft by category: every screen that
    /// shows a Card draws its own lines. So are the Card in force a revision reads as "now", and a Card it retires. A Card
    /// with no terms needs none. A draft already signed is read as it is.
    func testACardWithTermsAndNoneOfKIFFsLinesIsRefused() throws {
        func read(_ json: String) throws -> KIFFClient.AgentDraft {
            try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v1",\#(json)}"#.utf8))
        }
        let grant = #""grants":[{"action":"stripe_refund","title":"Refund a payment"}]"#
        let total = #""aggregates":[{"quantity":"count","limit":20,"window":"calendar_day"}]"#
        let byCategory = #""category_lines":[{"group":"goes_ahead","category":"change","words":"Refund a payment"}],"#
        XCTAssertTrue(try read(#""cards":[{\#(grant)}]"#).refusedUnworded, "an action, no lines")
        XCTAssertTrue(try read(#""cards":[{\#(total)}]"#).refusedUnworded, "a total alone, no lines")
        XCTAssertTrue(try read(#""cards":[{\#(grant),"lines":[" ","\u202e"]}]"#).refusedUnworded, "only blank lines are none")
        XCTAssertFalse(try read(#""cards":[{\#(grant),"lines":["Refund a payment"]}]"#).refusedUnworded)
        XCTAssertTrue(try read(#"\#(byCategory)"cards":[{\#(grant)}]"#).refusedUnworded, "worded by category alone: refused")
        XCTAssertFalse(try read(#"\#(byCategory)"cards":[{\#(grant),"lines":["Refund a payment"]}]"#).refusedUnworded,
                       "by category and its own lines")
        XCTAssertFalse(try read(#""cards":[{"grants":[]}]"#).refusedUnworded, "no terms: nothing to read")
        XCTAssertTrue(try read(#"\#(byCategory)"cards":[{"revises":"c1",\#(grant),"current":{\#(grant)}}]"#).refusedUnworded,
                      "the Card in force, read as now, has no line")
        XCTAssertTrue(try read(#"\#(byCategory)"cards":[],"retires":[{"id":"c2","current":{\#(total)}}]"#).refusedUnworded,
                      "a Card it retires has no line")
        let signed = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"confirmed","version":"v1","cards":[{\#(grant)}]}"#.utf8))
        XCTAssertTrue(signed.opensUnworded && !signed.refusedUnworded, "signed already: read as it is")
    }
}
