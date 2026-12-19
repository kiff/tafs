import XCTest
@testable import Tafs

/// E4 3a′: tafs cloud's built Cards signed with an app's tools (`tools_and_cards` with `request`, for a phone that says
/// `built_combined`), read as `built_cards` is and signed with planque's approve under one Face ID, as Android's.
@MainActor
final class BuiltCombinedTests: XCTestCase {
    nonisolated static let planque = #"{"grant":"g_01","body":{"digest":"dg_1"}}"#

    nonisolated static func askJSON(step: String = "tools_and_cards", scheme: String = "kiff.requests.v1", kiff: String? = nil,
                                    planque: String? = BuiltCombinedTests.planque, extra: String = "") -> String {
        let p = planque.map { #","planque":\#($0)"# } ?? ""
        let k = kiff.map { #","kiff":\#($0)"# } ?? ""
        return #"{"id":"ask_c","step":"\#(step)","scheme":"\#(scheme)","message":"","reason":"Connect Zendesk for Refunds","key":"critical"\#(p)\#(k),"request":{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":\#(BuiltCardsTests.body())},"preview":\#(BuiltCardsTests.relayed)\#(extra)}"#
    }

    /// The ask's request, read strictly: planque's part beside it, the two-request scheme, and no Coach draft.
    func testTheCombinedAskIsReadWhole() {
        func read(_ json: String) -> TafsCloud.ApprovalDecision.Ask.Built? {
            TafsCloud.ApprovalDecision.Ask.Built.readCombined(Data(json.utf8))
        }
        let built = read(Self.askJSON())
        XCTAssertEqual(built?.agent, "refunds")
        XCTAssertEqual(built?.method, "POST")
        XCTAssertEqual(built?.path, "/v1/me/agent-drafts")
        XCTAssertNil(read(Self.askJSON(kiff: #"{"draft":"d_01","version":"v3"}"#)), "Coach's draft beside it: not this step")
        XCTAssertNil(read(Self.askJSON(planque: nil)), "no planque part")
        XCTAssertNil(read(Self.askJSON(scheme: "kiff.request.v1")), "the one-request scheme")
        XCTAssertNil(read(Self.askJSON(step: "built_cards")), "another step")
        XCTAssertNil(read(Self.askJSON(extra: #","card":true"#)), "a key the ask doesn't have")
        XCTAssertNil(read(Self.askJSON(extra: #","scheme":"kiff.requests.v1""#)), "a key written twice")
        // The built_cards read never takes it, nor this one a built_cards ask.
        XCTAssertNil(TafsCloud.ApprovalDecision.Ask.Built.read(Data(Self.askJSON().utf8)))
        XCTAssertNil(read(BuiltCardsTests.askJSON()))
    }

    /// The planque part is this card's: its grant, the approve exactly as this phone builds it for the digest shown.
    func testThePlanquePartIsThisCards() throws {
        func ask(_ json: String = BuiltCombinedTests.askJSON()) throws -> TafsCloud.ApprovalDecision.Ask {
            var ask = try KIFFClient.decoder.decode(TafsCloud.ApprovalDecision.Ask.self, from: Data(json.utf8))
            ask.built = TafsCloud.ApprovalDecision.Ask.Built.readCombined(Data(json.utf8))
            return ask
        }
        let body = PlanqueClient.ApproveBody(digest: "dg_1", kiffProfile: nil)
        XCTAssertTrue(AppModel.toolsAndBuiltIsThisCards(try ask(), grant: "g_01", body: body, shownDigest: "dg_1"))
        XCTAssertFalse(AppModel.toolsAndBuiltIsThisCards(try ask(), grant: "g_02", body: body, shownDigest: "dg_1"), "another grant")
        XCTAssertFalse(AppModel.toolsAndBuiltIsThisCards(try ask(), grant: "g_01", body: body, shownDigest: "dg_2"), "a digest not shown")
        XCTAssertFalse(AppModel.toolsAndBuiltIsThisCards(try ask(), grant: "g_01", body: .init(digest: "dg_9", kiffProfile: nil), shownDigest: "dg_9"),
                       "an approve this phone wouldn't build")
        XCTAssertFalse(AppModel.toolsAndBuiltIsThisCards(try ask(Self.askJSON(kiff: #"{"draft":"d_01","version":"v3"}"#)), grant: "g_01", body: body,
                                                         shownDigest: "dg_1"), "Coach's draft in it")
        XCTAssertFalse(AppModel.toolsAndBuiltIsThisCards(try ask(Self.askJSON(scheme: "kiff.request.v1")), grant: "g_01", body: body,
                                                         shownDigest: "dg_1"), "no request read")
    }

    /// The flow's order, read from its source: checked, drawn, one Face ID over planque's approve and the draft request, the tools
    /// first and the draft only once connected, and only where this tap said it can.
    func testTheFlowChecksDrawsSignsOnceAndSendsTheToolsFirst() throws {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs/App/AppModel.swift")
        let file = try String(contentsOf: app, encoding: .utf8)
        let start = try XCTUnwrap(file.range(of: "private func approveToolsAndBuilt("))
        let end = try XCTUnwrap(file.range(of: "nonisolated static func toolsAndBuiltIsThisCards(", range: start.upperBound..<file.endIndex))
        let flow = String(file[start.upperBound..<end.lowerBound])
        func at(_ s: String) throws -> String.Index { try XCTUnwrap(flow.range(of: s), s).lowerBound }
        XCTAssertTrue(try at("Self.toolsAndBuiltIsThisCards(") < (try at("kiff.previewDraft(bytes)")), "the ask is this card's before anything is read")
        XCTAssertTrue(try at("kiff.previewDraft(bytes)") < (try at("Self.builtCardsCheck(bytes, preview: preview")), "held to KIFF's own preview")
        XCTAssertTrue(try at("Self.builtCardsCheck(bytes, preview: preview") < (try at("askBuiltCards(")), "checked before it's drawn")
        XCTAssertTrue(try at("askBuiltCards(") < (try at("signer.signApproval(")), "drawn before anything is signed")
        XCTAssertEqual(flow.components(separatedBy: "signer.signApproval(").count - 1, 1, "one Face ID")
        XCTAssertFalse(flow.contains("signer.sign("), "no other prompt")
        XCTAssertTrue(flow.contains("RequestsTogether.message(tenant: tenant, signedAt: signedAt, approveHash, draftHash)"), "one signature over both")
        XCTAssertTrue(try at("planque.approve(approveRequest") < (try at("kiff.submitDraft(draft")), "the tools first")
        XCTAssertTrue(try at("guard tools.result == \"connected\"") < (try at("kiff.submitDraft(draft")), "the draft only once connected")
        XCTAssertTrue(flow.contains("body: bytes, gateway: false"), "the canonical bytes, to KIFF's API")
        XCTAssertFalse(flow.contains("request.body, gateway"), "never the served bytes")
        XCTAssertTrue(flow.contains("return Came(result: \"confirmed\", draft: made.id)"), "the report names KIFF's draft")
        // Only where this tap said it can: an ask with built Cards to a tap that didn't say built_combined signs nothing.
        XCTAssertTrue(file.contains("if ask.step == RequestsTogether.toolsAndCards, ask.kiff == nil {"))
        XCTAssertTrue(file.contains("guard can?.contains(RequestsTogether.builtCombined) == true,"))
    }
}
