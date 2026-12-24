import XCTest
@testable import Tafs

/// "What this taf may do", by kind (design/coach-tool-kinds.md §2, §3): KIFF's `kind`, `tool_class` and `kind_floor` on a
/// drafted Card's grants, read leniently, grouped by kind, each known or guessed, with the kinds the person may pick.
@MainActor
final class ToolKindsTests: XCTestCase {
    private func cards(_ grants: String) throws -> [KIFFClient.DraftCard] {
        let json = #"{"id":"c1","grants":["# + grants + #"],"aggregates":[]}"#
        return [try KIFFClient.decoder.decode(KIFFClient.DraftCard.self, from: Data(json.utf8))]
    }

    /// A tool's choices are KIFF's own `kind_choices`, as served: on a `read` floor KIFF never offers `write` (it won't issue
    /// one), and the app never works the list out itself. None served offers nothing, nor does a list with a kind this app
    /// doesn't know; a value that isn't a list is none, and never fails the grant.
    func testTheChoicesAreKIFFsKindChoicesAsServed() throws {
        let rows = ToolKinds.rows(try cards("""
        {"action":"desk.reply","title":"Reply to a ticket","tool_class":"write","kind_floor":"read","kind_choices":["read","irreversible","delete"]},
        {"action":"desk.read","title":"Read tickets","tool_class":"read","kind_floor":"read"},
        {"action":"desk.tag","title":"Tag a ticket","tool_class":"write","kind_floor":"write","kind_choices":["write","shiny","delete"]},
        {"action":"desk.note","title":"Add a note","tool_class":"write","kind_floor":"write","kind_choices":"write"}
        """))
        let reply = try XCTUnwrap(rows.first { $0.action == "desk.reply" })
        XCTAssertEqual(reply.choices, [.read, .irreversible, .delete], "KIFF's list: read, or the class's stricter kinds; never write")
        XCTAssertTrue(reply.readFloor, "It only reads is offered where KIFF's list starts with read")
        let read = try XCTUnwrap(rows.first { $0.action == "desk.read" })
        XCTAssertEqual(read.choices, [], "none served: nothing is offered")
        XCTAssertFalse(read.readFloor)
        XCTAssertEqual(rows.first { $0.action == "desk.tag" }?.choices, [], "a list with a kind this app doesn't know offers nothing, as Android")
        XCTAssertEqual(rows.first { $0.action == "desk.note" }?.choices, [], "not a list: none, and the grant is still read")
        // A pick of read is kept only where KIFF offers read.
        let picked = ToolKinds.rows(try cards("""
        {"action":"desk.read","title":"Read tickets","tool_class":"write","kind_floor":"read"}
        """), picks: ["desk.read": .read])
        XCTAssertFalse(picked[0].picked, "no read offered by KIFF: the pick isn't kept")
        // The same rule where a pick is stored, so one KIFF doesn't offer is never previewed or signed.
        let draft = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d9","agent_id":"a","status":"draft","version":"v1","cards":[{"id":"c","grants":[{"action":"desk.reply","tool_class":"write","kind_floor":"read","kind_choices":["read","irreversible","delete"]},{"action":"desk.read","tool_class":"write","kind_floor":"read"}]}]}"#.utf8))
        XCTAssertEqual(AppModel.servedPicks(["desk.reply": .read, "desk.read": .read], in: draft), ["desk.reply": .read], "only a pick KIFF offers")
        XCTAssertEqual(AppModel.servedPicks(["desk.reply": .write], in: draft), [:], "write isn't offered on a read floor")
        XCTAssertEqual(AppModel.servedPicks(["desk.reply": .read], in: nil), [:], "no draft: nothing kept")
    }

    /// At the confirm, any kept pick the draft read now doesn't serve drops them all with their preview, so nothing is signed:
    /// neither the rest nor the plain draft, since neither was shown. As Android's and the Mac's; the check comes before the ask.
    @MainActor
    func testAConfirmWhosePicksTheDraftNoLongerServesSignsNothing() throws {
        let model = AppModel()
        func draft(_ grants: String) throws -> KIFFClient.AgentDraft {
            try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data((#"{"id":"d9","agent_id":"a","status":"draft","version":"v1","cards":[{"id":"c","grants":["# + grants + "]}]}").utf8))
        }
        let both = try draft(#"{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_choices":["read","irreversible","delete"]},{"action":"wiki.edit","tool_class":"delete","kind_floor":"irreversible","kind_choices":["irreversible","delete"]}"#)
        model.pickKinds(["wiki.page": .read, "wiki.edit": .irreversible], for: both)
        XCTAssertFalse(model.dropsUnservedPicks("d9", version: "v1", drawn: both), "all still served: nothing dropped")
        XCTAssertNotNil(model.kindPicks["d9@v1"])
        // Some dropped: one of two no longer served. Never a subset signed under the full set's preview: both go.
        let one = try draft(#"{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_choices":["read","irreversible","delete"]},{"action":"wiki.edit","tool_class":"delete","kind_floor":"delete","kind_choices":["delete"]}"#)
        XCTAssertTrue(model.dropsUnservedPicks("d9", version: "v1", drawn: one))
        XCTAssertNil(model.kindPicks["d9@v1"])
        XCTAssertNil(model.kindsToSign("d9", version: "v1"), "neither pick signed")
        // All dropped, and no draft read: the same.
        model.pickKinds(["wiki.page": .read], for: both)
        let none = try draft(#"{"action":"wiki.page","tool_class":"irreversible","kind_floor":"irreversible","kind_choices":["irreversible","delete"]}"#)
        XCTAssertTrue(model.dropsUnservedPicks("d9", version: "v1", drawn: none))
        model.pickKinds(["wiki.page": .read], for: both)
        XCTAssertTrue(model.dropsUnservedPicks("d9", version: "v1", drawn: nil), "no draft read: dropped, never signed")
        XCTAssertNil(model.kindPreviews["d9@v1"], "the preview goes with them")
        let source = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(source.contains("if let id = component.draft, let version = shownDraft, dropsUnservedPicks(id, version: version, drawn: setupDrafts[id]) {"),
                      "checked before anything is asked")
    }

    func testEachToolIsGroupedByKindKnownOrGuessedWithItsChoicesFromTheFloorUp() throws {
        let rows = ToolKinds.rows(try cards("""
        {"action":"gmail.list","title":"Read your inbox","tool_class":"read","kind_floor":"read","kind_choices":["read","irreversible","delete"]},
        {"action":"gmail.label","title":"Add a label","tool_class":"irreversible","kind_floor":"write","kind_choices":["write","irreversible","delete"]},
        {"action":"gmail.draft","title":"Save a draft reply","tool_class":"write","kind_floor":"write","kind_choices":["write","irreversible","delete"]},
        {"action":"shop.refund","title":"Refund an order","tool_class":"money","kind_floor":"money","kind_choices":["money"]},
        {"action":"gmail.trash","title":"Delete a draft","tool_class":"delete","kind_floor":"irreversible","kind":"delete","kind_choices":["irreversible","delete"]},
        {"action":"old.tool","title":"No class"}
        """))
        XCTAssertEqual(rows.map(\.action), ["gmail.list", "gmail.label", "gmail.draft", "shop.refund", "gmail.trash"], "a grant with no class isn't drawn")
        let label = try XCTUnwrap(rows.first { $0.action == "gmail.label" })
        XCTAssertEqual(label.sureness, .guessed, "its floor is below its class: guessed")
        XCTAssertEqual(label.choices, [.write, .irreversible, .delete], "one step less strict, or stricter; never a read")
        let draft = try XCTUnwrap(rows.first { $0.action == "gmail.draft" })
        XCTAssertEqual(draft.sureness, .unmarked, "a floor at the class alone says nothing was reviewed")
        XCTAssertEqual(draft.choices, [.write, .irreversible, .delete], "only stricter")
        XCTAssertEqual(rows.first { $0.action == "shop.refund" }?.choices, [.money], "money stays money")
        XCTAssertEqual(rows.first { $0.action == "gmail.trash" }?.kind, .delete, "the Card's own kind")
        XCTAssertEqual(ToolKinds.groups(rows).map(\.kind), [.read, .write, .irreversible, .delete, .money])
    }

    /// Known only on KIFF's own word (`kind_known: true`); anything else isn't.
    func testKnownOnlyWhenKIFFSaysReviewCoversTheTool() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a.r","tool_class":"write","kind_floor":"write","kind_known":true,"kind_choices":["write","irreversible","delete"]},{"action":"a.s","tool_class":"write","kind_floor":"write","kind_known":"yes","kind_choices":["write","irreversible","delete"]},{"action":"a.t","tool_class":"irreversible","kind_floor":"write","kind_known":false,"kind_choices":["write","irreversible","delete"]}"#))
        XCTAssertEqual(rows.map(\.sureness), [.known, .unmarked, .guessed])
    }

    func testAKindOfAnotherShapeIsNoneNeverTheDraft() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a.b","tool_class":7,"kind_floor":"write"},{"action":"a.c","tool_class":"write","kind":["x"],"kind_choices":["write","irreversible","delete"]}"#))
        XCTAssertEqual(rows.map(\.action), ["a.c"], "a class of another shape is none, and the draft is still read")
        XCTAssertEqual(rows.first?.kind, .write, "a kind of another shape falls back to the class")
    }

    /// A tool KIFF doesn't know, whose app marks it read-only: KIFF serves a `read` floor under its closed class. It's
    /// "not known", its choices are `read` or its class and stricter (never `write`), and a pick of `read` is kept only
    /// as a choice it has.
    /// "Not known" is KIFF's own word, `kind_unknown`, on any floor: one on a read floor and one on its class are two, the
    /// second with no "It only reads"; a read class on a read floor without it is unmarked; a `"true"` string isn't KIFF's word.
    func testNotKnownIsKIFFsKindUnknownOnAnyFloorAndCountsEveryOne() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"wiki.page","title":"Read a page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]},{"action":"wiki.edit","title":"Edit a page","tool_class":"write","kind_floor":"write","kind_unknown":true,"kind_choices":["write","irreversible","delete"]},{"action":"wiki.tag","title":"Tag","tool_class":"write","kind_floor":"write","kind_unknown":"true","kind_choices":["write","irreversible","delete"]},{"action":"wiki.list","title":"List pages","tool_class":"read","kind_floor":"read","kind_choices":["read","irreversible","delete"]}"#))
        XCTAssertEqual(rows.map(\.sureness), [.unknown, .unknown, .unmarked, .unmarked])
        XCTAssertEqual(ToolKinds.unknownCount(rows), 2)
        XCTAssertEqual(Words.MayDo.Kind.unknownCount(count: 2), "2 tools KIFF doesn't know")
        XCTAssertTrue(rows[0].mayBeSaidToRead)
        XCTAssertFalse(rows[1].mayBeSaidToRead, "off a read floor: no It only reads")
        // A read class on a read floor that KIFF doesn't know: not known, but nothing stricter to say, so no It only reads.
        let readClass = ToolKinds.rows(try cards(#"{"action":"wiki.count","title":"Count pages","tool_class":"read","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}"#))
        XCTAssertEqual(readClass.first?.sureness, .unknown)
        XCTAssertEqual(readClass.first?.mayBeSaidToRead, false)
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ios/Tafs/Views/ToolKindsSection.swift"), encoding: .utf8)
        // The why under a tool KIFF doesn't know is the gate's, as KIFF serves it (testEveryCaseOfTheSharedGateVectorDrawsAsItSays).
        XCTAssertTrue(view.contains("if let why = ToolKinds.unknownWhy(row, app: app) {"))
    }

    func testAToolKIFFDoesntKnowOnAReadFloorMayBeSaidToOnlyRead() throws {
        let grants = #"{"action":"wiki.page","title":"Read a page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]},{"action":"gmail.label","title":"Add a label","tool_class":"irreversible","kind_floor":"write","kind_choices":["write","irreversible","delete"]},{"action":"gmail.list","title":"Read your inbox","tool_class":"read","kind_floor":"read","kind_known":true,"kind_choices":["read","irreversible","delete"]}"#
        let rows = ToolKinds.rows(try cards(grants))
        let page = try XCTUnwrap(rows.first { $0.action == "wiki.page" })
        XCTAssertEqual(page.sureness, .unknown)
        XCTAssertEqual(page.choices, [.read, .irreversible, .delete], "read, or leave it; never a change")
        XCTAssertEqual(page.kind, .irreversible, "until the person says so, it signs its class")
        XCTAssertFalse(page.saidReads)
        XCTAssertEqual(rows.first { $0.action == "gmail.label" }?.sureness, .guessed, "a floor one step down is still guessed")
        XCTAssertEqual(rows.first { $0.action == "gmail.list" }?.sureness, .known, "a read KIFF knows isn't unknown")
        XCTAssertEqual(ToolKinds.unknownCount(rows), 1)
        XCTAssertTrue(page.mayBeSaidToRead)
        // The person says it only reads: the row signs read and is marked so. A pick that isn't a choice is dropped.
        let said = ToolKinds.rows(try cards(grants), picks: ["wiki.page": .read, "gmail.label": .read])
        let saidPage = try XCTUnwrap(said.first { $0.action == "wiki.page" })
        XCTAssertEqual(saidPage.kind, .read)
        XCTAssertTrue(saidPage.saidReads)
        XCTAssertEqual(said.first { $0.action == "gmail.label" }?.kind, .irreversible, "read isn't one of its choices")
        // It stays under its class, marked, never under "Reads · always allowed": the person's read runs on its own only within
        // the Card's count, and an amount still asks.
        XCTAssertEqual(ToolKinds.groups(said).first { $0.rows.contains { $0.action == "wiki.page" } }?.kind, .irreversible)
        XCTAssertFalse(ToolKinds.groups(said).first { $0.kind == .read }?.rows.contains { $0.action == "wiki.page" } ?? false)
        // The pick lives with the approval, by the draft's version, so a changed Card asks again; it's drawn from there.
        XCTAssertEqual(AppModel.kindPicksKey(try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","version":"v2","status":"draft"}"#.utf8))), "d1@v2")
        let setup = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ios/Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(setup.contains("ToolKindsSection(rows: ToolKinds.rows(draft.cards ?? [], picks: model.kindPicks[picksKey] ?? [:],"))
        XCTAssertTrue(setup.contains("preview: model.kindPreviews[picksKey]?.cards),"), "the rows read KIFF's preview with the pick")
        XCTAssertTrue(setup.contains("set: { model.pickKinds($0, for: draft) }"), "a pick goes through the preview")
        XCTAssertTrue(setup.contains("let shown = model.kindPreviews[picksKey] ?? draft"), "KIFF's lines with the pick are drawn")
    }

    /// The confirm's body: `version` alone with no picks, as it always was; with picks, `kinds` and `kinds_said` beside it,
    /// in sorted keys, so the bytes the approval key signs are the bytes sent (kiff/cloud k4 › the setup's one approval).
    func testTheConfirmCarriesThePersonsKindsBesideItsVersion() throws {
        XCTAssertEqual(String(data: try KIFFClient.ConfirmBody(version: "v3").encoded(), encoding: .utf8), #"{"version":"v3"}"#)
        XCTAssertEqual(String(data: try KIFFClient.ConfirmBody(version: "v3", picks: .init(kinds: [:], kindsSaid: ["c1": "sha256:ab"])).encoded(), encoding: .utf8),
                       #"{"version":"v3"}"#, "no picks: kinds_said alone is never sent (KIFF refuses it)")
        let picks = KIFFClient.KindPicks(kinds: ["wiki.page": "read", "a.b": "irreversible"], kindsSaid: ["c1": "sha256:ab"])
        XCTAssertEqual(String(data: try KIFFClient.ConfirmBody(version: "v3", picks: picks).encoded(), encoding: .utf8),
                       #"{"kinds":{"a.b":"irreversible","wiki.page":"read"},"kinds_said":{"c1":"sha256:ab"},"version":"v3"}"#)
    }

    /// The confirm built in full before it's signed (Coach's signed-together approvals) carries the picks in the bytes its
    /// message covers: the approval key signs the person's kinds, never a body without them.
    func testThePreparedConfirmsSignedBytesCarryThePicks() throws {
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!)
        kiff.tenant = "t_01"
        let picks = KIFFClient.KindPicks(kinds: ["wiki.page": "read"], kindsSaid: ["c1": "sha256:ab"])
        let prepared = try kiff.prepareConfirmDraft(id: "d1", version: "v2", signedAt: "2026-12-13T18:00:00Z", kinds: picks)
        XCTAssertEqual(String(data: prepared.body, encoding: .utf8), #"{"kinds":{"wiki.page":"read"},"kinds_said":{"c1":"sha256:ab"},"version":"v2"}"#)
        XCTAssertEqual(prepared.message, KIFFClient.requestMessage(tenant: "t_01", method: "POST", uri: "/v1/me/agent-drafts/d1/confirm",
                                                                  body: prepared.body, signedAt: "2026-12-13T18:00:00Z"))
        let plain = try kiff.prepareConfirmDraft(id: "d1", version: "v2", signedAt: "2026-12-13T18:00:00Z")
        XCTAssertEqual(String(data: plain.body, encoding: .utf8), #"{"version":"v2"}"#)
    }

    /// A pick reads KIFF's preview of the draft with it (`?kind=<action>:<kind>`), whose Cards' `kinds_said` the confirm then
    /// sends with the pick. A preview for another version drops the pick (the Card changed: asked again); one KIFF refuses
    /// drops it with KIFF's why, so a pick is never signed unshown. A confirm that didn't go through reads it again.
    func testAPickIsShownWithKIFFsLinesAndSignedWithTheirDigest() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, session: URLSession(configuration: config))
        let model = AppModel(signer: TwoKeySigner(), kiff: kiff, cloud: TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config)))
        StubProtocol.responses["GET /v1/home"] = (200, HomeJSON.empty)
        StubProtocol.responses["GET /v1/me/card-exceptions?status=held"] = (200, #"{"exceptions":[]}"#)
        StubProtocol.responses["GET /v1/tafs"] = (200, #"{"tafs":[]}"#)
        await model.useSession("kiff_dev_x", tenant: "t_01")
        let draft = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v2","cards":[{"id":"c1","grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_choices":["read","irreversible","delete"]}],"aggregates":[]}]}"#.utf8))
        XCTAssertNil(model.kindsToSign("d1", version: "v2"), "no pick: the confirm as it always was")
        let preview = "GET /v1/me/agent-drafts/d1?kind=wiki.page%3Aread"
        StubProtocol.responses[preview] = (200, #"{"id":"d1","agent_id":"a1","status":"draft","version":"v2","cards":[{"id":"c1","kinds_said":"sha256:ab","lines":["You said “Read a page” only reads."],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_choices":["read","irreversible","delete"]}],"aggregates":[]}]}"#)
        model.pickKinds(["wiki.page": .read], for: draft)
        // Before KIFF's preview came, the setup card waits: nothing is signed (no Face ID on a body KIFF would refuse). Asked
        // anyway, the pick goes with no digest, and KIFF refuses it (read again), never a confirm that drops it.
        XCTAssertTrue(model.kindsWaiting("d1", version: "v2"))
        XCTAssertEqual(model.kindsToSign("d1", version: "v2"), KIFFClient.KindPicks(kinds: ["wiki.page": "read"], kindsSaid: [:]))
        for _ in 0..<200 where model.kindPreviews["d1@v2"] == nil { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertEqual(model.kindPreviews["d1@v2"]?.lines, ["You said “Read a page” only reads."], "KIFF's lines are what's drawn")
        XCTAssertEqual(model.kindsToSign("d1", version: "v2"), KIFFClient.KindPicks(kinds: ["wiki.page": "read"], kindsSaid: ["c1": "sha256:ab"]))
        XCTAssertFalse(model.kindsWaiting("d1", version: "v2"), "the preview came: the card may sign")
        // The setup card's Approve waits while it doesn't (its guard is pinned: no Face ID before KIFF's lines).
        let source = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(source.contains("if let id = component.draft, let version = shownDraft, kindsWaiting(id, version: version) {"))
        // A confirm that didn't go through: the preview is read again.
        let reads = StubProtocol.sent.filter { $0.url?.query == "kind=wiki.page%3Aread" }.count
        await model.readKindsAgain("d1", version: "v2")
        XCTAssertEqual(StubProtocol.sent.filter { $0.url?.query == "kind=wiki.page%3Aread" }.count, reads + 1)
        XCTAssertNotNil(model.kindPreviews["d1@v2"])
        // Taken back: nothing is sent with the confirm.
        model.pickKinds([:], for: draft)
        XCTAssertNil(model.kindsToSign("d1", version: "v2"))
        XCTAssertNil(model.kindPreviews["d1@v2"])
        // KIFF answers another version: the Card changed, so the pick is dropped and asked again.
        StubProtocol.responses[preview] = (200, #"{"id":"d1","agent_id":"a1","status":"draft","version":"v3","cards":[]}"#)
        model.pickKinds(["wiki.page": .read], for: draft)
        for _ in 0..<200 where model.kindPicks["d1@v2"] != nil { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertNil(model.kindsToSign("d1", version: "v2"))
        // KIFF refuses the preview: the pick is dropped, with KIFF's why under the section.
        StubProtocol.responses[preview] = (403, #"{"error":"KIFF knows this tool"}"#)
        model.pickKinds(["wiki.page": .read], for: draft)
        for _ in 0..<200 where model.kindPickWhy["d1@v2"] == nil { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertNil(model.kindsToSign("d1", version: "v2"))
        XCTAssertNotNil(model.kindPickWhy["d1@v2"])
    }

    /// The shared vector (vectors/card-gate.json, one case for each combination KIFF's gate can take at kiff/cloud
    /// card_gate.go): the served grant in, the row's rule, the lines under it and the not-known why out, as every app draws them.
    func testEveryCaseOfTheSharedGateVectorDrawsAsItSays() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let vector = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("vectors/card-gate.json"))) as? [String: Any])
        let cases = try XCTUnwrap(vector["cases"] as? [[String: Any]])
        XCTAssertGreaterThanOrEqual(cases.count, 30, "the vector holds every case")
        func word(_ key: String, rule: String? = nil) -> String {
            switch key {
            case "may_do.kind.read_rule": return Words.MayDo.Kind.readRule
            case "may_do.kind.change_rule": return Words.MayDo.Kind.changeRule
            case "may_do.kind.asks_each": return Words.MayDo.Kind.asksEach
            case "may_do.kind.asks_always": return Words.MayDo.Kind.asksAlways
            case "may_do.kind.closed": return Words.MayDo.Kind.closed
            case "may_do.kind.opened_limits": return Words.MayDo.Kind.openedLimits
            case "may_do.kind.opened_guard_limit": return Words.MayDo.Kind.openedGuardLimit
            case "may_do.kind.opened_no_limit": return Words.MayDo.Kind.openedNoLimit
            case "may_do.kind.unknown": return Words.MayDo.Kind.unknown
            case "may_do.kind.access_asks": return Words.MayDo.Kind.accessAsks
            case "may_do.kind.access_closed": return Words.MayDo.Kind.accessClosed
            case "may_do.kind.access_every": return Words.MayDo.Kind.accessEvery
            case "may_do.kind.access_else": return Words.MayDo.Kind.accessElse(rule: word(rule ?? ""))
            case "may_do.kind.unknown_why": return Words.MayDo.Kind.unknownWhy(app: "Stripe")
            case "may_do.kind.unknown_why_write": return Words.MayDo.Kind.unknownWhyWrite
            case "may_do.kind.unknown_why_closed_write": return Words.MayDo.Kind.unknownWhyClosedWrite
            case "may_do.kind.unknown_why_gate_missing": return Words.MayDo.Kind.unknownWhyGateMissing
            case "may_do.kind.unknown_why_hands_out": return Words.MayDo.Kind.unknownWhyHandsOut
            default:
                XCTFail("a key this test doesn't draw: \(key)")
                return key
            }
        }
        for c in cases {
            let name = try XCTUnwrap(c["name"] as? String)
            var grant = try XCTUnwrap(c["grant"] as? [String: Any])
            grant["action"] = "t"
            let grantJSON = String(decoding: try JSONSerialization.data(withJSONObject: grant, options: [.sortedKeys]), as: UTF8.self)
            let rows = ToolKinds.rows(try cards(grantJSON))
            XCTAssertEqual(rows.count, 1, name)
            guard let row = rows.first else { continue }
            let rule = word(try XCTUnwrap(c["rule"] as? String, name))
            let expected = (c["rule_when"] as? Bool) == true
                ? Words.MayDo.Kind.ruleWhen(rule: rule, when: try XCTUnwrap(grant["gate_when"] as? String, name)) : rule
            XCTAssertEqual(ToolKinds.rule(row), expected, name)
            let lines = (c["lines"] as? [[String: Any]] ?? []).map { word($0["key"] as? String ?? "", rule: $0["rule"] as? String) }
            XCTAssertEqual(ToolKinds.accessLines(row), lines, name)
            let why = (c["why"] as? String).map { word($0) }
            let drawnWhy = row.sureness == .unknown || row.gateNotKnown ? ToolKinds.unknownWhy(row, app: "Stripe") : nil
            XCTAssertEqual(drawnWhy, why, name)
            // The heading it's filed under, where the case names it: the tool's ordinary calls, not the ones that let somebody in.
            if let group = c["group"] as? String {
                let kinds: [String: ToolKind] = ["may_do.kind.read": .read, "may_do.kind.change": .write, "may_do.kind.irreversible": .irreversible,
                                                 "may_do.kind.delete": .delete, "may_do.kind.money": .money]
                XCTAssertEqual(ToolKinds.groups(rows).map(\.kind), [try XCTUnwrap(kinds[group], "\(name): a heading this test doesn't know")], name)
            }
        }
    }

    /// One heading never holds two rules: the same kind with two served gates is two groups.
    func testAKindWithTwoServedGatesIsTwoHeadings() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a.lookup","tool_class":"money","gate":"closed","kind_choices":["money"]},{"action":"a.refund","tool_class":"money","gate":"asks","kind_choices":["money"]}"#))
        let groups = ToolKinds.groups(rows)
        XCTAssertEqual(groups.map(\.kind), [.money, .money])
        XCTAssertEqual(groups.map { ToolKinds.rule($0.rows[0]) }, [Words.MayDo.Kind.asksAlways, Words.MayDo.Kind.closed])
    }

    /// Headed alike by their ordinary calls, one tool whose access calls ask and one whose are refused are two headings, each
    /// with its own line, never one line true of one of them. Fails with only "access" in the key.
    func testTwoAccessGatesUnderOneOrdinaryGateAreTwoHeadings() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"ask","tool_class":"delete","gate":"asks","gate_why":"access","gate_else":"limits","kind_choices":["delete"]},{"action":"shut","tool_class":"delete","gate":"closed","gate_why":"access","gate_else":"limits","kind_choices":["delete"]}"#))
        let groups = ToolKinds.groups(rows)
        XCTAssertEqual(groups.map { $0.rows.map(\.action) }, [["ask"], ["shut"]])
        XCTAssertEqual(groups.map { ToolKinds.accessLines($0.rows[0]) }, [[Words.MayDo.Kind.accessAsks], [Words.MayDo.Kind.accessClosed]])
    }

    /// "It only reads" is offered only where the drafted kind is above a read: a Card already signed a read has nothing more
    /// to say, and its why is the change's.
    func testItOnlyReadsIsOfferedOnlyWhereTheDraftedKindIsAboveARead() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"drafted","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"gate":"asks","kind_choices":["read","irreversible","delete"]},{"action":"signed","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_unknown":true,"gate":"asks","gate_why":"access","gate_else":"limits","kind_choices":["read","irreversible","delete"]}"#))
        XCTAssertTrue(rows[0].mayBeSaidToRead)
        XCTAssertFalse(rows[1].mayBeSaidToRead, "already signed a read: saying it again changes nothing")
        XCTAssertTrue(rows[1].readFloor, "still a read floor")
        XCTAssertEqual(ToolKinds.unknownWhy(rows[0], app: "Stripe"), Words.MayDo.Kind.unknownWhy(app: "Stripe"))
        // Signed a read, its access calls asking and its other calls within the Card's limits: headed by those other calls,
        // which need no why (the shared table's "signed a read, access asks, other calls within the Card's limits").
        XCTAssertNil(ToolKinds.unknownWhy(rows[1], app: "Stripe"))
        // A pick on this approval is still the person's to take back: its why stays "you can say so".
        let picked = ToolKinds.rows(try cards(#"{"action":"drafted","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"gate":"asks","kind_choices":["read","irreversible","delete"]}"#), picks: ["drafted": .read])
        XCTAssertTrue(picked[0].mayBeSaidToRead)
    }

    /// KIFF's "you said it only reads" mark (`gate_from: person_read`) is drawn only beside a `limits` gate for every call, with
    /// no why, under the tool's class, never under Reads.
    func testKIFFsSaidReadsMarkIsDrawnOnlyBesideALimitsGateForEveryCall() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"marked","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_unknown":true,"gate":"limits","gate_from":"person_read","kind_choices":["read","irreversible","delete"]},{"action":"asks","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"asks","gate_from":"person_read","kind_choices":["read","irreversible","delete"]},{"action":"access","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_why":"access","gate_from":"person_read","kind_choices":["read","irreversible","delete"]},{"action":"other","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_from":"person_reads","kind_choices":["read","irreversible","delete"]},{"action":"quoted","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_from":true,"kind_choices":["read","irreversible","delete"]},{"action":"unmarked","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","kind_choices":["read","irreversible","delete"]}"#))
        XCTAssertEqual(rows.filter(\.markedRead).map(\.action), ["marked"])
        let marked = try XCTUnwrap(rows.first)
        XCTAssertNil(ToolKinds.unknownWhy(marked, app: "Stripe"), "no why on a read KIFF counts")
        XCTAssertEqual(ToolKinds.rule(marked), Words.MayDo.Kind.openedLimits)
        XCTAssertEqual(ToolKinds.groups([marked]).map(\.kind), [.irreversible], "under its class, never under Reads")
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ios/Tafs/Views/ToolKindsSection.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains(".disabled(row.markedRead || (row.sureness == .unmarked && !row.gateNotKnown))"), "nothing to pick or explain")
    }

    /// A row whose gate isn't known is marked "not known" before any ✓ or guess: a `kind_known` grant with no gate is never ✓.
    func testARowWhoseGateIsntKnownIsMarkedNotKnownBeforeAnyCheck() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"known","tool_class":"irreversible","kind_known":true,"kind_choices":["irreversible","delete"]},{"action":"guessed","tool_class":"irreversible","kind_floor":"write","kind_choices":["write","irreversible","delete"]}"#))
        XCTAssertEqual(rows.map(\.sureness), [.known, .guessed])
        XCTAssertTrue(rows.allSatisfy(\.gateNotKnown))
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ios/Tafs/Views/ToolKindsSection.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("case .known where row.gateNotKnown, .guessed where row.gateNotKnown, .unmarked where row.gateNotKnown:"))
    }

    /// The served gate describes the drafted kind, never the person's pick: a re-picked row's rule is read from what KIFF drafted.
    func testARepickedRowsRuleIsTheDraftedKinds() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"t","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"none","kind_choices":["read","irreversible","delete"]}"#), picks: ["t": .irreversible])
        XCTAssertEqual(rows[0].kind, .irreversible, "the pick")
        XCTAssertEqual(ToolKinds.rule(rows[0]), Words.MayDo.Kind.readRule, "the drafted read's rule, as Android")
    }

    /// An access gate KIFF can't say yet names nothing about the access calls, only what the other calls get; and a
    /// `gate_why` this app doesn't know reads "not known", with no said-reads mark beside it.
    func testAnAccessGateNotYetKnownAndAnUnknownGateWhyClaimNothing() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a","tool_class":"irreversible","gate":"unknown","gate_why":"access","gate_else":"limits","kind_choices":["irreversible","delete"]},{"action":"b","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_why":"spend","gate_from":"person_read","kind_choices":["read","irreversible","delete"]}"#))
        XCTAssertEqual(ToolKinds.accessLines(rows[0]), [Words.MayDo.Kind.accessElse(rule: Words.MayDo.Kind.openedLimits)])
        XCTAssertTrue(rows[1].gateNotKnown, "a gate_why this app doesn't know")
        XCTAssertFalse(rows[1].markedRead, "no said-reads mark beside it")
        XCTAssertEqual(ToolKinds.rule(rows[1]), Words.MayDo.Kind.unknown)
        XCTAssertEqual(ToolKinds.unknownWhy(rows[1], app: "Stripe"), Words.MayDo.Kind.unknownWhyGateMissing)
        // Every call hands out access, and KIFF can't say yet: no access line at all.
        let every = ToolKinds.rows(try cards(#"{"action":"c","tool_class":"irreversible","gate":"unknown","gate_why":"access","kind_choices":["irreversible","delete"]}"#))
        XCTAssertEqual(ToolKinds.accessLines(every[0]), [])
    }

    /// A gate value this app doesn't know (one KIFF may add later) reads "not known", on a read and on a change alike: never
    /// "always allowed" or the change rule, which a fallback to `none` would draw.
    func testAGateValueThisAppDoesntKnowIsNotKnownOnAReadAndAChange() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"r","tool_class":"read","gate":"later","kind_choices":["read","irreversible","delete"]},{"action":"w","tool_class":"write","gate":"later","kind_choices":["write","irreversible","delete"]}"#))
        XCTAssertEqual(rows.map(\.action), ["r", "w"])
        for row in rows {
            XCTAssertEqual(row.gate, .missing, row.action)
            XCTAssertTrue(row.gateNotKnown, row.action)
            XCTAssertEqual(ToolKinds.rule(row), Words.MayDo.Kind.unknown, row.action)
            XCTAssertEqual(ToolKinds.unknownWhy(row, app: "Stripe"), Words.MayDo.Kind.unknownWhyGateMissing, row.action)
        }
    }

    /// With the picks' preview read, a row's gate is the preview's grant for its action; the kind, floor, offer and KIFF's
    /// said-reads mark stay the draft's (the Mac's rule, tafs-macos's ToolKinds.rows).
    func testWithThePicksPreviewARowsGateIsThePreviewsAndItsMarkStaysTheDrafts() throws {
        let draft = try cards(#"{"action":"t","title":"Refund","tool_class":"irreversible","kind_floor":"read","kind":"irreversible","gate":"asks","kind_choices":["read","irreversible","delete"]},{"action":"u","tool_class":"money","gate":"closed","kind_choices":["money"]}"#)
        let preview = try cards(#"{"action":"t","tool_class":"write","kind_floor":"write","kind":"read","gate":"unknown","gate_when":"later","gate_from":"person_read","kind_choices":["write","irreversible","delete"]}"#)
        let r = ToolKinds.rows(draft, picks: ["t": .read], preview: preview)
        XCTAssertEqual(r.map(\.action), ["t", "u"])
        XCTAssertEqual(r[0].gate, .unknown)
        XCTAssertTrue(r[0].gateNotKnown, "the preview's unknown gate reads not known, never the draft's asks")
        XCTAssertEqual(r[0].gateWhen, "later")
        XCTAssertEqual(r[0].toolClass, .irreversible)
        XCTAssertEqual(r[0].choices.first, .read)
        XCTAssertEqual(r[0].drafted, .irreversible)
        XCTAssertTrue(r[0].picked && r[0].kind == .read, "the pick stays the person's")
        XCTAssertEqual(r[0].title, "Refund")
        // An action the preview doesn't carry keeps the draft's gate; with no preview, every gate is the draft's.
        XCTAssertEqual(r[1].gate, .closed)
        XCTAssertEqual(ToolKinds.rows(draft, picks: ["t": .read]).map(\.gate), [.asks, .closed])
        XCTAssertEqual(ToolKinds.rows(draft, picks: ["t": .read], preview: []).map(\.gate), [.asks, .closed])

        // An access gate, what the other calls get and the safety limit come from the preview too, never the draft.
        let plain = try cards(#"{"action":"v","tool_class":"irreversible","gate":"asks","kind_choices":["irreversible","delete"]}"#)
        let opened = try cards(#"{"action":"v","tool_class":"irreversible","gate":"unknown","gate_why":"access","gate_else":"limits","gate_limit":"guard","kind_choices":["irreversible","delete"]}"#)
        let v = ToolKinds.rows(plain, preview: opened)
        XCTAssertTrue(v[0].access, "the preview's access gate")
        XCTAssertEqual(v[0].gateElse, .limits, "the preview's gate_else")
        XCTAssertTrue(v[0].guardLimit, "the preview's gate_limit")
        let drafted = ToolKinds.rows(plain)
        XCTAssertFalse(drafted[0].access || drafted[0].guardLimit || drafted[0].gateElse != nil, "the draft alone has none of them")

        // A preview marks the pick `person_read` before anything is signed: the row isn't marked, and its why (with the
        // pick's Cancel beside it) still says why it asks, from the draft's gate.
        let unknown = try cards(#"{"action":"t","tool_class":"irreversible","kind_floor":"read","kind":"irreversible","kind_unknown":true,"gate":"asks","kind_choices":["read","irreversible","delete"]}"#)
        let said = try cards(#"{"action":"t","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_from":"person","gate":"limits","gate_from":"person_read","kind_choices":["read","irreversible","delete"]}"#)
        let picked = ToolKinds.rows(unknown, picks: ["t": .read], preview: said)
        XCTAssertEqual(picked[0].gate, .limits)
        XCTAssertFalse(picked[0].markedRead, "the mark is the draft's: nothing is signed yet")
        XCTAssertTrue(picked[0].saidReads, "the pick is a said read")
        XCTAssertEqual(picked[0].draftGate, .asks)
        XCTAssertEqual(ToolKinds.unknownWhy(picked[0], app: "Stripe"), Words.MayDo.Kind.unknownWhy(app: "Stripe"))

        // A pick that isn't a read keeps the preview's why: picked as a change, the preview closes it.
        let closed = try cards(#"{"action":"t","tool_class":"irreversible","kind_floor":"read","kind":"irreversible","kind_from":"person","gate":"closed","kind_choices":["read","irreversible","delete"]}"#)
        let pw = ToolKinds.rows(unknown, picks: ["t": .irreversible], preview: closed)
        XCTAssertEqual(pw[0].gate, .closed)
        XCTAssertFalse(pw[0].saidReads, "a change is no said read")
        XCTAssertEqual(ToolKinds.unknownWhy(pw[0], app: "Stripe"), Words.MayDo.Kind.unknownWhyClosedWrite)

        // Signed as a read (the draft itself says person_read): the mark shows, from the draft.
        XCTAssertTrue(ToolKinds.rows(said)[0].markedRead, "a draft's own mark still shows")
    }
}
