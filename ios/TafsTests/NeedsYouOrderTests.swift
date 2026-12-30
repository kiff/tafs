import XCTest
@testable import Tafs

/// Needs you's one order (`needs_you_order` on Home, docs/api.md), as the Mac's, Windows' and Android's: each part read on its own,
/// and the page's cards put in it, nothing dropped and nothing twice.
@MainActor
final class NeedsYouOrderTests: XCTestCase {
    private func home(_ more: String) throws -> TafsCloud.Home {
        try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data((#"{"tafs":[],"others":[],"removing":[]"# + more + "}").utf8))
    }
    private func ref(_ list: String, _ id: String) -> NeedsYouRef { NeedsYouRef(list: list, id: id) }

    /// Home's order, each part once; one that doesn't read is left out alone; none sent, or one of another shape, is none, so the
    /// page keeps its own order, and Home still reads.
    func testHomeReadsItsOrderEachPartOnce() throws {
        let h = try home(#","needs_you_order":[{"list":"sign_ins","id":"s1"},{"list":"kiff_held","id":"h1"},{"list":"sign_ins","id":"s1"},{"list":"","id":"x"},{"list":"doors"},42,{"list":"refusals","id":" r1 "}]"#)
        XCTAssertEqual(h.needsYouOrder?.refs, [ref("sign_ins", "s1"), ref("kiff_held", "h1"), ref("refusals", "r1")])
        XCTAssertNil(try home("").needsYouOrder?.refs, "none sent: the page's own")
        XCTAssertNil(try home(#","needs_you_order":{"list":"x"}"#).needsYouOrder?.refs, "of another shape: the page's own, and Home reads")
    }

    /// KIFF's newest that the order doesn't name first, then each card in its place (one of several parts at its first), then the
    /// rest as the page had them; with no order, the page's own.
    func testTheCardsStandInHomesOrder() {
        let drawn: [(refs: [NeedsYouRef], newest: Bool, item: String)] = [
            ([ref("your_steps", "a")], false, "step"),
            ([ref("sign_ins", "b")], false, "sign-in"),
            ([], true, "did this happen"),
            ([ref("kiff_held", "new")], true, "held, not named yet"),
            ([ref("kiff_held", "h")], true, "held"),
            ([ref("doors", "r2"), ref("doors", "r1")], false, "door row"),
            ([], false, "a row the order doesn't name"),
        ]
        let order = [ref("doors", "r1"), ref("kiff_held", "h"), ref("sign_ins", "b"), ref("your_steps", "a"), ref("doors", "r2")]
        XCTAssertEqual(NeedsYouOrder.arrange(order, drawn),
                       ["did this happen", "held, not named yet", "door row", "held", "sign-in", "step", "a row the order doesn't name"])
        XCTAssertEqual(NeedsYouOrder.arrange(nil, drawn), drawn.map(\.item))
    }

    /// A sign-in goes by Home's own id where it sends one, else the one made here.
    func testASignInGoesByHomesOwnId() throws {
        let h = try home(#","sign_ins":[{"id":"sign_in_stopped:t1:g1:shop.example","kind":"sign_in_stopped","grant":"g1","site":"shop.example","taf":{"id":"t1","name":"T"},"words":{"title":"t","line":"l","sign_in":"Sign in again","skip":"Skip"}},{"kind":"sign_in_soon","grant":"g2","site":"portal.example","taf":{"id":"t2","name":"U"},"words":{"title":"t","line":"l","sign_in":"Sign in again","later":"Later"}}]"#)
        XCTAssertEqual(h.signIns?.items.map(\.orderID), ["sign_in_stopped:t1:g1:shop.example", "sign_in_soon|g2|portal.example|t2"])
    }

    /// Needs you draws every card in one list, put in Home's order, each by the list and id tafs cloud names it by.
    func testNeedsYouDrawsOneListInHomesOrder() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        let view = try String(contentsOf: root.appendingPathComponent("Views/NeedsYouView.swift"), encoding: .utf8)
        XCTAssertTrue(view.contains("ForEach(parts) { part($0) }"))
        XCTAssertTrue(view.contains("return NeedsYouOrder.arrange(model.needsYouOrder, drawn.map { (refs: $0.refs, newest: $0.newest, item: $0) })"))
        for pin in [#"NeedsYouRef(list: "your_steps", id: s.handoff)"#, #"NeedsYouRef(list: "coach_waiting", id: c.session)"#,
                    #"NeedsYouRef(list: "replies_waiting", id: r.run)"#, #"NeedsYouRef(list: "sign_ins", id: n.orderID)"#,
                    #"NeedsYouRef(list: "reconnects", id: r.id)"#, #"NeedsYouRef(list: "card_unit_exceptions", id: a.id)"#,
                    "NeedsYouRef(list: NeedsYouOrder.kiffHeld, id: $0)", #"NeedsYouRef(list: "doors", id: $0)"#] {
            XCTAssertTrue(view.contains(pin), pin)
        }
        XCTAssertFalse(view.contains("ForEach(model.held) { call in HeldCallCard"), "no held call drawn a second time outside the list")
    }
}
