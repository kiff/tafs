import XCTest
@testable import Tafs

/// The "Taking shape" panel beside Setup's chat on a wide screen (kiff/tafs#85): the
/// plan, the tools and the Card, read from what the app already holds.
@MainActor
final class SetupShapeTests: XCTestCase {
    private func at(_ s: Int) -> Date { Date(timeIntervalSince1970: 1_800_000_000 + Double(s)) }

    private func shown(_ json: String, _ t: Int) throws -> ShownComponent {
        ShownComponent(firstAt: at(t), session: "s1", run: "r1", component: try SetupTests.component(json))
    }

    private func grant(_ status: String, signedIn: Bool = false) throws -> PlanqueClient.Grant {
        try JSONDecoder().decode(PlanqueClient.Grant.self, from: Data(PlanqueTests.grantJSONFor(status: status, signedIn: signedIn).utf8))
    }

    private func draft(_ status: String, id: String = "drf_1", noTools: Bool = false) throws -> KIFFClient.AgentDraft {
        let json = #"{"id":"\#(id)","agent_id":"refunds-x","status":"\#(status)","version":"v1","no_tools":\#(noTools),"cards":[{"grants":[{"action":"refund_payment","per_action_max":[{"quantity":"sum(amount)","max":15000}]}],"aggregates":[{"quantity":"sum(amount)","limit":200000,"window":"calendar_day"}],"lines":["Refund a payment: up to 150 each","2,000 in total a day"]}]}"#
        return try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(json.utf8))
    }

    /// An empty conversation has nothing to show.
    func testNothingYet() {
        let shape = SetupShape(thread: SetupThread(), grants: [], drafts: [:], waiting: nil, states: [:])
        XCTAssertTrue(shape.isEmpty)
    }

    /// Setup's plan, as it keeps it: its step at work needs the owner while a card waits.
    func testThePlanAsSetupKeepsIt() throws {
        var thread = SetupThread()
        thread.components = [try shown(#"{"type":"steps","id":"plan","title":"Connect Stripe","steps":[{"label":"Read what you want","status":"done"},{"label":"Sign in at Stripe","status":"active"},{"label":"Choose the tools","status":"pending"},{"label":"Test mode","status":"skipped"}]}"#, 1)]
        let waiting = SetupShape(thread: thread, grants: [], drafts: [:], waiting: "connect", states: [:])
        XCTAssertEqual(waiting.title, "Connect Stripe")
        XCTAssertNil(waiting.name, "no taf handed over yet")
        XCTAssertEqual(waiting.steps.map(\.state), [.done, .needsYou, .toDo, .skipped])
        XCTAssertEqual(waiting.steps.map(\.label), ["Read what you want", "Sign in at Stripe", "Choose the tools", "Test mode"])

        let working = SetupShape(thread: thread, grants: [], drafts: [:], waiting: nil, states: [:])
        XCTAssertEqual(working.steps[1].state, .now, "nothing waits for the owner: Setup is at it")
    }

    /// No plan shown: what Setup asked of the owner, and where each stands.
    /// A second taf begun in the same chat isn't headed by the first one's name: from its card on, KIFF's name for it (its draft's
    /// label), and the first one's again after a no to it. Before any taf is made, none, as before. As Windows' v1.2.55.
    func testASecondTafInTheSameChatIsHeadedByItsOwnName() throws {
        var thread = SetupThread()
        thread.components = [
            try shown(#"{"type":"approval","id":"first","draft":"drf_1"}"#, 1),
        ]
        let second = try JSONDecoder().decode(KIFFClient.AgentDraft.self, from: Data(
            #"{"id":"drf_2","agent_id":"invoices-y","status":"draft","version":"v1","label":"Invoices","cards":[]}"#.utf8))
        let drafts = ["drf_1": try draft("draft"), "drf_2": second]
        XCTAssertNil(SetupShape(thread: thread, grants: [], drafts: drafts, waiting: "first", states: ["first": .needsYou]).name,
                     "no taf made yet: none, as before")
        thread.components.append(try shown(#"{"type":"result","id":"done","taf":{"agent":"refunds-x","name":"Refunds","job":"refunds","draft":"drf_1"},"text":"Done."}"#, 2))
        XCTAssertEqual(SetupShape(thread: thread, grants: [], drafts: drafts, waiting: nil, states: ["first": .done]).name, "Refunds")
        thread.components.append(try shown(#"{"type":"approval","id":"second","draft":"drf_2"}"#, 3))
        XCTAssertEqual(SetupShape(thread: thread, grants: [], drafts: drafts, waiting: "second", states: ["first": .done, "second": .needsYou]).name,
                       "Invoices", "the second taf's card: KIFF's name for it, never the first one's")
        XCTAssertEqual(SetupShape(thread: thread, grants: [], drafts: drafts, waiting: nil, states: ["first": .done, "second": .declined]).name,
                       "Refunds", "after a no to it: the one made before")
    }

    func testWithoutAPlanTheAsks() throws {
        var thread = SetupThread()
        thread.messages = [
            TafsCloud.ChatMessage(at: at(0), from: .owner, text: "Refunds, please", session: "s1"),
            TafsCloud.ChatMessage(at: at(5), from: .owner, text: "[confirm which] live", session: "s1"),
        ]
        thread.components = [
            try shown(#"{"type":"confirm","id":"which","text":"Which account?","options":[{"value":"live","label":"Live"}]}"#, 2),
            try shown(#"{"type":"notice","id":"note","tone":"info","text":"Reading Stripe's tools"}"#, 6),
            try shown(#"{"type":"approval","id":"connect","grant":"g_01"}"#, 7),
        ]
        let grants = [try grant("pending")]
        let shape = SetupShape(thread: thread, grants: grants, drafts: [:], waiting: "connect", states: ["connect": .needsYou])
        XCTAssertEqual(shape.steps, [
            SetupShape.Step(label: "Which account?", state: .done),
            SetupShape.Step(label: "Approve Stripe", state: .needsYou),
        ], "a notice asks nothing")

        let declined = SetupShape(thread: thread, grants: grants, drafts: [:], waiting: nil, states: ["connect": .declined])
        XCTAssertEqual(declined.steps.last?.state, .skipped)
        let failed = SetupShape(thread: thread, grants: grants, drafts: [:], waiting: nil, states: ["connect": .failed("planque is down")])
        XCTAssertEqual(failed.steps.last?.state, .failed)
    }

    /// A card Coach drew again for the same connection is history, not a step: the newer card is the step, one that had its yes
    /// before it stays, done, and a ready taf never reads "1 of 2" for good. The four ways it goes (as Windows has them).
    func testACardCoachDrewAgainIsNoStepOfItsOwn() throws {
        var thread = SetupThread()
        thread.messages = [TafsCloud.ChatMessage(at: at(0), from: .owner, text: "Refunds, please", session: "s1")]
        thread.components = [
            try shown(#"{"type":"approval","id":"first","grant":"g_01"}"#, 2),
            try shown(#"{"type":"approval","id":"again","grant":"g_01"}"#, 9),
        ]
        XCTAssertTrue(thread.replaced("first"))
        let grants = [try grant("pending")]
        func steps(_ states: [String: AppModel.CardState], waiting: String?) -> [SetupShape.Step.State] {
            SetupShape(thread: thread, grants: grants, drafts: [:], waiting: waiting, states: states).steps.map(\.state)
        }
        XCTAssertEqual(steps(["first": .needsYou, "again": .needsYou], waiting: "again"), [.needsYou], "nobody answered: one step, the newer")
        XCTAssertEqual(steps(["first": .needsYou, "again": .done], waiting: nil), [.done], "only the newer approved: 1 of 1, done")
        XCTAssertEqual(steps(["first": .declined, "again": .done], waiting: nil), [.done], "declined, then approved: the no is history")
        XCTAssertEqual(steps(["first": .askedAgain, "again": .needsYou], waiting: "again"), [.needsYou],
                       "Coach asked again: the card it took back is history, and the newer needs them")
        XCTAssertEqual(steps(["first": .done, "again": .needsYou], waiting: "again"), [.done, .needsYou],
                       "approved, then asked for more: the yes stays, done, and the newer needs them")
        let model = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("return setupCardState(c) == .needsYou && !setupThread.replaced(c.id)"),
                      "a card drawn again is never the one waiting for its person")
    }

    /// The tools: each grant the conversation names, once, with where it stands; a
    /// connected one lists what the taf calls through it.
    func testTheToolsWhereTheyStand() throws {
        var thread = SetupThread()
        thread.components = [
            try shown(#"{"type":"sign_in","id":"in","grant":"g_01","service":"mcp.stripe.com"}"#, 1),
            try shown(#"{"type":"approval","id":"connect","grant":"g_01"}"#, 2),
            try shown(#"{"type":"approval","id":"other","grant":"g_unknown"}"#, 3),
        ]
        func tools(_ g: PlanqueClient.Grant) -> [SetupShape.Tool] {
            SetupShape(thread: thread, grants: [g], drafts: [:], waiting: nil, states: [:]).tools
        }
        XCTAssertEqual(tools(try grant("pending")), [SetupShape.Tool(id: "g_01", vendor: "Stripe", state: .waiting, actions: [])],
                       "once, and a grant planque hasn't shown is left out")
        XCTAssertEqual(tools(try grant("listed", signedIn: true)).first?.state, .signedIn)
        XCTAssertEqual(tools(try grant("pending", signedIn: true)).first?.state, .signedIn)
        XCTAssertEqual(tools(try grant("failed")).first?.state, .failed(nil))
        // A failed grant says planque's words for its state, never its English `reason`, which is for the log.
        func decoded(_ json: String) throws -> PlanqueClient.Grant { try JSONDecoder().decode(PlanqueClient.Grant.self, from: Data(json.utf8)) }
        XCTAssertEqual(tools(try decoded(PlanqueTests.grantJSONFor(status: "failed", reason: "vendor said no", statusWords: "Échec"))).first?.state, .failed("Échec"))
        XCTAssertEqual(tools(try decoded(PlanqueTests.grantJSONFor(status: "disconnected", reason: "KIFF answered 403: approval_refused"))).first?.state, .failed(nil),
                       "never the reason")
        let connected = try XCTUnwrap(tools(try grant("connected")).first)
        XCTAssertEqual(connected.state, .connected)
        XCTAssertEqual(connected.actions, ["refund_payment", "list_payments"])
    }

    /// A whole job's card names its first app alone, and its draft each app it connects (KIFF's `connections`): with both
    /// connected already no sign-in card comes, so the panel lists the draft's apps after the cards' own, each once.
    func testAWholeJobListsEveryAppItsDraftConnects() throws {
        var thread = SetupThread()
        thread.components = [try shown(#"{"type":"approval","id":"connect","grant":"g_01","draft":"drf_1"}"#, 1)]
        let stripe = try grant("connected")
        let gmail = try JSONDecoder().decode(PlanqueClient.Grant.self, from: Data(PlanqueTests.grantJSONFor(status: "connected")
            .replacingOccurrences(of: "g_01", with: "g_02").replacingOccurrences(of: "Stripe", with: "Gmail").utf8))
        var whole = try draft("draft")
        whole.connects = [.object(["grant": .string("g_01"), "digest": .string("d1")]), .object(["grant": .string("g_02"), "digest": .string("d2")]),
                          .object(["grant": .string("g_unknown")]), .string("not an object")]
        let shape = SetupShape(thread: thread, grants: [stripe, gmail], drafts: ["drf_1": whole], waiting: nil, states: [:])
        XCTAssertEqual(shape.tools.map(\.vendor), ["Stripe", "Gmail"], "every app, each once; one planque hasn't shown stays out")
        let alone = SetupShape(thread: thread, grants: [stripe, gmail], drafts: ["drf_1": try draft("draft")], waiting: nil, states: [:])
        XCTAssertEqual(alone.tools.map(\.vendor), ["Stripe"], "no connections: the cards' own, as before")
    }

    /// The Card: the latest draft an approval names, a draft until confirmed; Setup's own
    /// no-tools draft isn't the taf's Card. The name comes with the hand-over.
    func testTheCardAndTheName() throws {
        var thread = SetupThread()
        thread.components = [
            try shown(#"{"type":"approval","id":"connect","grant":"g_01","draft":"drf_1"}"#, 1),
            try shown(#"{"type":"approval","id":"setup","grant":"g_02","draft":"drf_s"}"#, 2),
        ]
        let drafts = ["drf_1": try draft("draft"), "drf_s": try draft("confirmed", id: "drf_s", noTools: true)]
        let drafted = SetupShape(thread: thread, grants: [], drafts: drafts, waiting: nil, states: [:])
        let card = try XCTUnwrap(drafted.card)
        XCTAssertFalse(card.confirmed)
        XCTAssertEqual(card.agent, "refunds-x")
        // KIFF's own lines for the Card, as sent: never words the app makes from its figures.
        XCTAssertEqual(card.lines, ["Refund a payment: up to 150 each", "2,000 in total a day"])

        let confirmed = SetupShape(thread: thread, grants: [], drafts: ["drf_1": try draft("confirmed")], waiting: nil, states: [:])
        XCTAssertEqual(confirmed.card?.confirmed, true)
        XCTAssertNil(SetupShape(thread: thread, grants: [], drafts: [:], waiting: nil, states: [:]).card, "a draft KIFF hasn't shown")

        thread.components.append(try shown(#"{"type":"result","id":"done","taf":{"agent":"refunds-x","name":"Refunds","job":"refunds","draft":"drf_1"},"text":"Done."}"#, 3))
        XCTAssertEqual(SetupShape(thread: thread, grants: [], drafts: [:], waiting: nil, states: [:]).name, "Refunds")
    }
}
