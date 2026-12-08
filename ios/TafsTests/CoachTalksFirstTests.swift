import XCTest
@testable import Tafs

/// Coach talks before its own Cards (work#594, tafs cloud's `TAFS_COACH_TALKS_FIRST`): its first start is its agent alone,
/// a KIFF draft with no Card, sent with the device key and no Face ID. Only the exact draft tafs cloud serves is sent that
/// way; anything more needs the fingerprint. And a phone that signed in with no Face ID gets its approval key once one is
/// added, on Check again, with no new sign-in (findings 1 and 5, 8 Dec).
@MainActor
final class CoachTalksFirstTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()

    /// `GET /v1/setup`'s `start` as tafs cloud's `coachTalksFirst()` serves it (runtime/src/cloud/handler.ts), with one part
    /// replaced where a test changes it.
    private static func setup(state: String = "to_give", scheme: String = "kiff.request.v1", agent: String = "setup",
                              talksFirst: String = "true", method: String = "POST", path: String = "/v1/me/agent-drafts",
                              body: String = #"{"agent_id":"setup","label":"Coach","no_tools":true}"#, extra: String = "",
                              cards: String = "") -> Data {
        let more = cards.isEmpty ? "" : #","cards":\#(cards)"#
        return Data(#"""
        {"setup":null,"start":{"state":"\#(state)","scheme":"\#(scheme)","agent_id":"\#(agent)","talks_first":\#(talksFirst),
        "requests":[{"id":"draft","method":"\#(method)","path":"\#(path)","body":\#(body)\#(more)}\#(extra)]}}
        """#.utf8)
    }

    private func startable(_ data: Data) throws -> Bool {
        try XCTUnwrap(TafsCloud.CoachStart.read(data)).talksFirstStartable(coachAgent: AppModel.setupAgent)
    }

    func testTafsCloudsTalksFirstStartIsSentWithTheDeviceKey() throws {
        let start = try XCTUnwrap(TafsCloud.CoachStart.read(Self.setup()))
        XCTAssertTrue(start.talksFirst)
        XCTAssertTrue(start.talksFirstStartable(coachAgent: AppModel.setupAgent))
        // It's never the one-Face-ID start: there are no Cards to read or sign.
        XCTAssertFalse(start.startable)
        XCTAssertEqual(AppModel.setupAgent, "setup", "tafs cloud's COACH_AGENT_ID")
    }

    /// Anything more than an agent with no Card needs the fingerprint: never sent this way.
    func testAnythingMoreThanAnAgentAloneIsNotSentWithoutTheFingerprint() throws {
        let cases: [(String, Data)] = [
            ("the switch off", Self.setup(talksFirst: "false")),
            ("talks_first not a boolean", Self.setup(talksFirst: #""true""#)),
            ("talks_first a number", Self.setup(talksFirst: "1")),
            ("no_tools a number", Self.setup(body: #"{"agent_id":"setup","label":"Coach","no_tools":1}"#)),
            ("already given", Self.setup(state: "given")),
            ("the pair's scheme", Self.setup(scheme: RequestsTogether.scheme)),
            ("another agent", Self.setup(agent: "someone")),
            ("the draft for another agent", Self.setup(body: #"{"agent_id":"someone","label":"Coach","no_tools":true}"#)),
            ("no_tools false", Self.setup(body: #"{"agent_id":"setup","label":"Coach","no_tools":false}"#)),
            ("no_tools missing", Self.setup(body: #"{"agent_id":"setup","label":"Coach"}"#)),
            ("a Card in the body", Self.setup(body: #"{"agent_id":"setup","label":"Coach","no_tools":true,"cards":[{"id":"x"}]}"#)),
            ("another key in the body", Self.setup(body: #"{"agent_id":"setup","label":"Coach","no_tools":true,"grants":[]}"#)),
            ("KIFF's words for a Card", Self.setup(cards: #"[{"title":"Coach's reads","lines":["Read your tafs"]}]"#)),
            ("another path", Self.setup(path: "/v1/me/agents")),
            ("another method", Self.setup(method: "PUT")),
            ("a second request", Self.setup(extra: #",{"id":"connect","method":"POST","path":"/v1/connections/batch","gateway":true,"body":{}}"#)),
        ]
        for (what, data) in cases {
            XCTAssertFalse(try startable(data), what)
        }
    }

    /// While Coach's tools are to give, `tools.talks_first` keeps its box open; only `true` counts.
    func testToolsToGiveSayWhenCoachTalksFirst() throws {
        func tools(_ flag: String) throws -> TafsCloud.CoachTools {
            try XCTUnwrap(TafsCloud.CoachTools.read(Data(#"{"tools":{"state":"to_give"\#(flag)}}"#.utf8)))
        }
        XCTAssertTrue(try tools(#","talks_first":true"#).talksFirst)
        XCTAssertFalse(try tools("").talksFirst, "absent with the switch off")
        XCTAssertFalse(try tools(#","talks_first":"yes""#).talksFirst)
        XCTAssertFalse(try tools(#","talks_first":1"#).talksFirst, "a number is never a yes")
    }

    /// The talks-first start asks for no Face ID and signs only with the device key: never `sign(…)`, never the approval key.
    func testTheTalksFirstStartAsksForNoFaceIdAndUsesTheDeviceKeyAlone() throws {
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        let start = try XCTUnwrap(model.range(of: "func startCoachTalksFirst(tenant: String)"))
        let end = try XCTUnwrap(model.range(of: "func startSetup() async -> Bool", range: start.upperBound..<model.endIndex))
        let body = String(model[start.lowerBound..<end.lowerBound])
        XCTAssertTrue(body.contains("guard coachTalksFirst, let start = coachStart"), "only tafs cloud's exact draft, on a session that isn't view-only")
        XCTAssertTrue(body.contains("signer.signConfirmed($0)"), "the device key")
        for asks in ["signer.sign(", "signApproval", "registerApprovalKey", "enrolPlanque", "approvalBlocked"] {
            XCTAssertFalse(body.contains(asks), asks)
        }
        // Send on a phone that can't approve still starts it: the talks-first case comes before that guard.
        let submit = try XCTUnwrap(model.range(of: "func submitSetup("))
        let rest = String(model[submit.lowerBound...])
        let talks = try XCTUnwrap(rest.range(of: "if coachTalksFirst {"))
        let guarded = try XCTUnwrap(rest.range(of: "guard !approvalBlocked else { return false }"))
        XCTAssertLessThan(talks.lowerBound, guarded.lowerBound)
    }

    /// A view-only session (a phone with no Face ID or Touch ID) is never offered the free start: KIFF refuses its draft
    /// (`403 view_only`), so it keeps the wall and Check again. Every place that starts or shows it
    /// asks `coachTalksFirst`, which needs the session's approval key.
    func testAViewOnlySessionIsNeverOfferedTheFreeStart() throws {
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("sessionHasApprovalKey && !approvalViewOnly && coachStart?.talksFirstStartable(coachAgent: Self.setupAgent) == true"),
                      "the key held and not view-only: KIFF's me read can say view-only with the key flag still set")
        // Nowhere else decides it on the start alone.
        XCTAssertEqual(model.components(separatedBy: "talksFirstStartable(coachAgent:").count - 1, 1)
        let chat = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("private var talksFirst: Bool { model.coachTalksFirst && !model.setupStarted }"))
        XCTAssertFalse(chat.contains("talksFirstStartable("))
    }

    /// After a relaunch, a Coach that talked first reads as started from tafs cloud's read (`tools.talks_first`), and a
    /// sign-out forgets it.
    func testACoachThatTalkedFirstIsStartedAfterARelaunch() throws {
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        let start = try XCTUnwrap(model.range(of: "func loadSetup() async {"))
        let end = try XCTUnwrap(model.range(of: "func loadRecipes() async {", range: start.upperBound..<model.endIndex))
        let body = String(model[start.lowerBound..<end.lowerBound])
        XCTAssertTrue(body.contains("coachTalkedFirst = read.setup != nil && (coachTalkedFirst || read.tools?.talksFirst == true)"))
        XCTAssertTrue(model.contains("var setupStarted: Bool { setupTaf != nil && (planqueReady || coachTalkedFirst) }"))
        XCTAssertEqual(model.components(separatedBy: "setupTaf = nil; coachTalkedFirst = false;").count - 1, 2, "both sign-outs forget it")
    }

    /// Signers that can't make a key (tests' stubs) make none; the app's own signer makes one only when it holds none.
    func testOnlyASignerWithNoKeyAndFaceIdEnrolledMakesOne() {
        XCTAssertFalse(RefusingSigner().makeApprovalKeyIfMissing())
    }

    /// Check again that KIFF doesn't take, for any reason, leaves the view-only words as they were.
    func testCheckAgainNotTakenKeepsTheViewOnlyWords() throws {
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        let start = try XCTUnwrap(model.range(of: "func registerLaterApprovalKey() async -> Bool {"))
        let end = try XCTUnwrap(model.range(of: "var approvalKeyUnheld: Bool", range: start.upperBound..<model.endIndex))
        let body = String(model[start.lowerBound..<end.lowerBound])
        XCTAssertTrue(body.contains("if !sessionHasApprovalKey {\n            approvalViewOnly = approvalViewOnly || wasViewOnly"))
        XCTAssertTrue(body.contains("approvalKeyLost = approvalKeyLost || wasLost"))
    }

    /// Home on a phone with no Face ID or Touch ID: the settings path and Check again, never Sign in again (findings 1 and 5).
    func testHomeWithNoKeySaysWhereToAddOneAndChecksAgain() throws {
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Design/Components.swift"), encoding: .utf8)
        let start = try XCTUnwrap(views.range(of: "} else if model.approvalViewOnly && model.noApprovalKeyHere {"))
        let end = try XCTUnwrap(views.range(of: "} else {", range: start.upperBound..<views.endIndex))
        let branch = String(views[start.lowerBound..<end.lowerBound])
        XCTAssertTrue(branch.contains("ApprovalReadiness.path(Biometry.kind)"))
        XCTAssertTrue(branch.contains("registerLaterApprovalKey()"))
        XCTAssertTrue(branch.contains("Words.Approval.checkAgain"))
        XCTAssertFalse(branch.contains("signInAgainInstead"))
    }
}
