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

    func testEachToolIsGroupedByKindKnownOrGuessedWithItsChoicesFromTheFloorUp() throws {
        let rows = ToolKinds.rows(try cards("""
        {"action":"gmail.list","title":"Read your inbox","tool_class":"read","kind_floor":"read"},
        {"action":"gmail.label","title":"Add a label","tool_class":"irreversible","kind_floor":"write"},
        {"action":"gmail.draft","title":"Save a draft reply","tool_class":"write","kind_floor":"write"},
        {"action":"shop.refund","title":"Refund an order","tool_class":"money","kind_floor":"money"},
        {"action":"gmail.trash","title":"Delete a draft","tool_class":"delete","kind_floor":"irreversible","kind":"delete"},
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
        let rows = ToolKinds.rows(try cards(#"{"action":"a.r","tool_class":"write","kind_floor":"write","kind_known":true},{"action":"a.s","tool_class":"write","kind_floor":"write","kind_known":"yes"},{"action":"a.t","tool_class":"irreversible","kind_floor":"write","kind_known":false}"#))
        XCTAssertEqual(rows.map(\.sureness), [.known, .unmarked, .guessed])
    }

    func testAKindOfAnotherShapeIsNoneNeverTheDraft() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"a.b","tool_class":7,"kind_floor":"write"},{"action":"a.c","tool_class":"write","kind":["x"]}"#))
        XCTAssertEqual(rows.map(\.action), ["a.c"], "a class of another shape is none, and the draft is still read")
        XCTAssertEqual(rows.first?.kind, .write, "a kind of another shape falls back to the class")
    }

    /// A tool KIFF doesn't know, whose app marks it read-only: KIFF serves a `read` floor under its closed class. It's
    /// "not known", its choices are `read` or its class and stricter (never `write`), and a pick of `read` is kept only
    /// as a choice it has.
    /// "Not known" is KIFF's own word, `kind_unknown`, on any floor: one on a read floor and one on its class are two, the
    /// second with no "It only reads"; a read class on a read floor without it is unmarked; a `"true"` string isn't KIFF's word.
    func testNotKnownIsKIFFsKindUnknownOnAnyFloorAndCountsEveryOne() throws {
        let rows = ToolKinds.rows(try cards(#"{"action":"wiki.page","title":"Read a page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true},{"action":"wiki.edit","title":"Edit a page","tool_class":"write","kind_floor":"write","kind_unknown":true},{"action":"wiki.tag","title":"Tag","tool_class":"write","kind_floor":"write","kind_unknown":"true"},{"action":"wiki.list","title":"List pages","tool_class":"read","kind_floor":"read"}"#))
        XCTAssertEqual(rows.map(\.sureness), [.unknown, .unknown, .unmarked, .unmarked])
        XCTAssertEqual(ToolKinds.unknownCount(rows), 2)
        XCTAssertEqual(Words.MayDo.Kind.unknownCount(count: 2), "2 tools KIFF doesn't know")
        XCTAssertTrue(rows[0].mayBeSaidToRead)
        XCTAssertFalse(rows[1].mayBeSaidToRead, "off a read floor: no It only reads")
        // A read class on a read floor that KIFF doesn't know: not known, but nothing stricter to say, so no It only reads.
        let readClass = ToolKinds.rows(try cards(#"{"action":"wiki.count","title":"Count pages","tool_class":"read","kind_floor":"read","kind_unknown":true}"#))
        XCTAssertEqual(readClass.first?.sureness, .unknown)
        XCTAssertEqual(readClass.first?.mayBeSaidToRead, false)
        let view = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("ios/Tafs/Views/ToolKindsSection.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("Text(row.mayBeSaidToRead ? Words.MayDo.Kind.unknownWhy(app: app) : Words.MayDo.Kind.unknownWhyWrite)"))
    }

    func testAToolKIFFDoesntKnowOnAReadFloorMayBeSaidToOnlyRead() throws {
        let grants = #"{"action":"wiki.page","title":"Read a page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true},{"action":"gmail.label","title":"Add a label","tool_class":"irreversible","kind_floor":"write"},{"action":"gmail.list","title":"Read your inbox","tool_class":"read","kind_floor":"read","kind_known":true}"#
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
        XCTAssertTrue(setup.contains("ToolKindsSection(rows: ToolKinds.rows(draft.cards ?? [], picks: model.kindPicks[picksKey] ?? [:]),"))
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
        let draft = try KIFFClient.decoder.decode(KIFFClient.AgentDraft.self, from: Data(#"{"id":"d1","agent_id":"a1","status":"draft","version":"v2","cards":[{"id":"c1","grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read"}],"aggregates":[]}]}"#.utf8))
        XCTAssertNil(model.kindsToSign("d1", version: "v2"), "no pick: the confirm as it always was")
        let preview = "GET /v1/me/agent-drafts/d1?kind=wiki.page%3Aread"
        StubProtocol.responses[preview] = (200, #"{"id":"d1","agent_id":"a1","status":"draft","version":"v2","cards":[{"id":"c1","kinds_said":"sha256:ab","lines":["You said “Read a page” only reads."],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind":"read"}],"aggregates":[]}]}"#)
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
}
