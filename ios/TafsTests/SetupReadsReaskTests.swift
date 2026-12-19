import XCTest
@testable import Tafs

/// planque's re-ask of Setup's reads on a connection already signed in (`setup_reads_ask`), approved on the phone with the
/// person's "It only reads" (kiff/cloud k4 › Setup's read Card): read leniently, drawn from KIFF's setup-reads preview,
/// and signed by the approval key behind Face ID. As Android's `SetupReadsReaskTest`.
@MainActor
final class SetupReadsReaskTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    private func grant(status: String = "connected", ask: String?) throws -> PlanqueClient.Grant {
        let asked = ask.map { #","setup_reads_ask":"# + $0 } ?? ""
        let json = #"{"id":"g1","status":"\#(status)","text":"","digest":"d","request":{"server":"https://mcp.example.com","agent":"setup-1","tools":[]},"events":[]\#(asked)}"#
        return try KIFFClient.decoder.decode(PlanqueClient.Grant.self, from: Data(json.utf8))
    }

    /// The re-ask is read leniently and never fails the grant: only a connected grant's re-ask with a digest is one to approve.
    func testTheReaskIsReadLenientlyAndOnlyAConnectedOneWithADigestIsApproved() throws {
        let asked = try grant(ask: #"{"tools":["wiki.page","wiki.list"],"digest":"sha256:aa"}"#)
        XCTAssertEqual(asked.reask, PlanqueClient.Grant.SetupReadsAsk(tools: ["wiki.page", "wiki.list"], digest: "sha256:aa"))
        XCTAssertNil(try grant(ask: nil).reask, "nothing waits")
        XCTAssertNil(try grant(status: "pending", ask: #"{"tools":["wiki.page"],"digest":"sha256:aa"}"#).reask, "not connected: not a re-ask")
        XCTAssertNil(try grant(ask: #"{"tools":["wiki.page"],"digest":""}"#).reask, "no digest: nothing to sign")
        // A shape planque never sends is no re-ask, and the grant still reads.
        let odd = try grant(ask: #"{"tools":"wiki.page","digest":7}"#)
        XCTAssertEqual(odd.id, "g1")
        XCTAssertNil(odd.reask)
    }

    /// planque's approve body: the digest alone with no picks; with them, the kinds and `kinds_said` beside it, in sorted keys,
    /// and nothing else. Kinds with no `kinds_said` are never sent.
    func testTheApproveBodyIsTheDigestAndThePicksTogetherOrTheDigestAlone() {
        XCTAssertEqual(String(decoding: PlanqueClient.reaskBody(digest: "sha256:aa", kinds: nil), as: UTF8.self), #"{"digest":"sha256:aa"}"#)
        let picks = KIFFClient.KindPicks(kinds: ["wiki.page": "read", "a.b": "read"], kindsSaid: ["setup-reads-g1": "sha256:bb"])
        XCTAssertEqual(String(decoding: PlanqueClient.reaskBody(digest: "sha256:aa", kinds: picks), as: UTF8.self),
                       #"{"digest":"sha256:aa","kinds":{"a.b":"read","wiki.page":"read"},"kinds_said":{"setup-reads-g1":"sha256:bb"}}"#)
        let unsaid = KIFFClient.KindPicks(kinds: ["wiki.page": "read"], kindsSaid: [:])
        XCTAssertEqual(String(decoding: PlanqueClient.reaskBody(digest: "sha256:aa", kinds: unsaid), as: UTF8.self), #"{"digest":"sha256:aa"}"#)
    }

    /// A re-ask is signed only by the approval key, picks or none: none at hand, or picks with no `kinds_said`, sends nothing.
    func testAReaskIsNeverSentWithoutTheApprovalKeyNorPicksWithoutTheirKindsSaid() async throws {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let planque = PlanqueClient(baseURL: URL(string: "https://planque.test")!, session: URLSession(configuration: config))
        planque.tenant = "t_01"
        planque.signer = { _ in "device" }
        let picks = KIFFClient.KindPicks(kinds: ["wiki.page": "read"], kindsSaid: ["setup-reads-g1": "sha256:bb"])
        do {
            _ = try await planque.approveReask(grantID: "g1", digest: "sha256:aa", kinds: picks, approvalKey: nil)
            XCTFail("picks with no approval key were sent")
        } catch {}
        do {
            _ = try await planque.approveReask(grantID: "g1", digest: "sha256:aa", kinds: nil, approvalKey: nil)
            XCTFail("a re-ask with no picks went by the device key")
        } catch {}
        do {
            _ = try await planque.approveReask(grantID: "g1", digest: "sha256:aa", kinds: .init(kinds: ["wiki.page": "read"], kindsSaid: [:]),
                                               approvalKey: { _ in "approval" })
            XCTFail("kinds with no kinds_said were sent")
        } catch {}
        XCTAssertTrue(StubProtocol.sent.isEmpty, "nothing reached planque")
    }

    /// KIFF's preview route names the grant, every tool asked (sorted) and the picks (sorted), and its answer reads as a
    /// one-Card draft keyed `reask:<grant>` at the re-ask's digest.
    func testThePreviewNamesTheGrantItsToolsAndThePicksAndReadsAsAOneCardDraft() throws {
        let kiff = KIFFClient(baseURL: URL(string: "https://api.test")!, session: .shared)
        XCTAssertEqual(kiff.setupReadsPreviewPath(grant: "g1", tools: ["wiki.page", "wiki.list"], kinds: [:]),
                       "/v1/me/setup-reads/preview?grant=g1&tool=wiki.list&tool=wiki.page")
        XCTAssertEqual(kiff.setupReadsPreviewPath(grant: "g1", tools: ["wiki.page"], kinds: ["wiki.page": "read"]),
                       "/v1/me/setup-reads/preview?grant=g1&tool=wiki.page&kind=wiki.page%3Aread")
        let card = #"{"id":"setup-reads-g1","kinds_said":"sha256:bb","lines":["You said “Read a page” only reads."],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}"#
        let draft = try KIFFClient.reaskDraft(grant: "g1", digest: "sha256:aa", card: Data(card.utf8))
        XCTAssertEqual(draft.id, "reask:g1")
        XCTAssertEqual(draft.version, "sha256:aa")
        XCTAssertEqual(AppModel.kindPicksKey(draft), "reask:g1@sha256:aa", "a new re-ask is a new key, and asks again")
        XCTAssertEqual(draft.lines, ["You said “Read a page” only reads."])
        XCTAssertEqual(draft.cards?.first?.kindsSaid, "sha256:bb")
        XCTAssertEqual(ToolKinds.rows(draft.cards ?? []).first?.mayBeSaidToRead, true, "It only reads where KIFF offers it")
    }

    /// The approval reads the re-ask's Card from KIFF, a pick reads KIFF's preview with it, and the approve signs its digest.
    func testAReasksPickIsPreviewedByKIFFAndSignedWithItsDigest() async throws {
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
        let asked = try grant(ask: #"{"tools":["wiki.page"],"digest":"sha256:aa"}"#)
        StubProtocol.responses["GET /v1/me/setup-reads/preview?grant=g1&tool=wiki.page"] = (200, #"{"id":"setup-reads-g1","lines":["Read a page"],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}"#)
        StubProtocol.responses["GET /v1/me/setup-reads/preview?grant=g1&tool=wiki.page&kind=wiki.page%3Aread"] = (200, #"{"id":"setup-reads-g1","kinds_said":"sha256:bb","lines":["You said “Read a page” only reads."],"grants":[{"action":"wiki.page","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}]}"#)
        await model.loadReask(asked)
        let card = try XCTUnwrap(model.reaskCards["g1"])
        XCTAssertEqual(card.version, "sha256:aa")
        XCTAssertNil(model.kindsToSign("reask:g1", version: "sha256:aa"), "no pick: the digest alone")
        model.pickKinds(["wiki.page": .read], for: card)
        XCTAssertTrue(model.kindsWaiting("reask:g1", version: "sha256:aa"), "before KIFF's lines: nothing is signed")
        for _ in 0..<200 where model.kindPreviews["reask:g1@sha256:aa"] == nil { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertEqual(model.kindPreviews["reask:g1@sha256:aa"]?.lines, ["You said “Read a page” only reads."], "KIFF's lines are drawn")
        XCTAssertEqual(model.kindsToSign("reask:g1", version: "sha256:aa"),
                       KIFFClient.KindPicks(kinds: ["wiki.page": "read"], kindsSaid: ["setup-reads-g1": "sha256:bb"]))
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path.contains("agent-drafts") == true }, "a re-ask's Card is never read as a draft")
    }

    /// The approve, the window and the card, pinned: the re-ask's approve signs by the approval key with the picks, a re-ask
    /// with picks never takes a window, a pick still reading signs nothing, and the card shows the re-ask's own digest.
    func testTheApproveTheWindowAndTheCardArePinned() throws {
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("if let grant = grants.first(where: { $0.id == p.grant }), let reask = grant.reask, p.body.digest == reask.digest {"))
        XCTAssertTrue(model.contains("guard reaskCards[grant.id]?.version == reask.digest, !kindsWaiting(key, version: reask.digest) else {"))
        XCTAssertTrue(model.contains("let approved = try await planque.approveReask(grantID: grant.id, digest: reask.digest, kinds: kinds, approvalKey: approvalKey)"))
        XCTAssertTrue(model.contains("let takesWindow = !isReask && Self.approveIsTap("))
        XCTAssertTrue(model.contains("return Came(result: \"failed\", why: noApprovalKeyHere ? Words.Approval.addFaceIdFirst(device: \"\\(ThisDevice.kind)\") : approvalKeyLostWords)"),
                      "no approval key: nothing sent; with no Face ID enrolled, add one, else sign in again")
        XCTAssertTrue(model.contains("if let reask = self.reask(for: component), let grant = component.grant, kindsWaiting(KIFFClient.reaskPrefix + grant, version: reask.digest) {"))
        let view = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("Task { await model.approve(component, shown: reask?.digest ?? grant?.digest, shownDraft: reask == nil ? draft?.version : nil) }"))
        XCTAssertTrue(view.contains("let draft = component.isNoApp ? nil : component.draft.flatMap { model.setupDrafts[$0] } ?? reaskCard"))
        let planque = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/KIFF/PlanqueClient.swift"), encoding: .utf8)
        XCTAssertTrue(planque.contains("signer: approvalKey)"), "the approval key, with or without picks; never a window")
        XCTAssertTrue(planque.contains("guard let approvalKey else { throw PlanqueError.notSigning }"), "no approval key: nothing sent")
    }
}
