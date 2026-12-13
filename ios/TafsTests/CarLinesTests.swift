import XCTest
@testable import Tafs

/// The car's words: a held call is named by the kind of what it asks, from its action alone, never its own words.
final class CarLinesTests: XCTestCase {
    func testAnActionReadsAsItsKind() {
        XCTAssertEqual(CarLines.kind(of: "refund"), .refund)
        XCTAssertEqual(CarLines.kind(of: "stripe.refund_payment"), .refund)
        XCTAssertEqual(CarLines.kind(of: "pay_invoice"), .payment)
        XCTAssertEqual(CarLines.kind(of: "grant_access"), .access)
        XCTAssertEqual(CarLines.kind(of: "cancel_subscription"), .cancellation)
        XCTAssertEqual(CarLines.kind(of: "create_return_label"), .shipment)
        XCTAssertEqual(CarLines.kind(of: "gmail.send_email"), .reply)
        XCTAssertEqual(CarLines.kind(of: "update_customer"), .change)
        // A deletion is never "a change": the car is where the person only hears what waits.
        XCTAssertEqual(CarLines.kind(of: "delete_customer"), .deletion)
        XCTAssertEqual(CarLines.kind(of: "remove_member"), .deletion)
        XCTAssertEqual(CarLines.kind(of: "purge_inbox"), .deletion)
        XCTAssertEqual(CarLines.kind(of: "gmail.trash_message"), .deletion)
    }

    func testAnUnknownActionIsJustARequest() {
        XCTAssertEqual(CarLines.kind(of: "frobnicate"), .request)
        XCTAssertEqual(CarLines.kind(of: ""), .request)
    }

    /// Each kind has the app's words, never its raw name.
    func testEachKindHasItsWords() {
        for kind in CarLines.Kind.allCases { XCTAssertFalse(kind.words.isEmpty, kind.rawValue); XCTAssertNotEqual(kind.words, kind.rawValue) }
    }

    /// The car's first screen: the tafs talked to lately, in that order, then the others; a halted or stopped taf takes no
    /// call, so it's left out. Pins stay on the watch.
    func testTheFirstScreenPutsTheTafsTalkedToLatelyFirst() {
        var a = Taf(name: "Front desk", job: "", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"))
        var b = Taf(name: "Inbox", job: "", tools: [], colorIndex: 1, card: Card(rules: [], issuedBy: "You"))
        var c = Taf(name: "Invoices", job: "", tools: [], colorIndex: 2, card: Card(rules: [], issuedBy: "You"))
        var d = Taf(name: "Halted", job: "", tools: [], colorIndex: 3, card: Card(rules: [], issuedBy: "You"))
        a.state = .idle; b.state = .working; c.state = .idle; d.state = .halted
        let ids = [a.id: "t_a", b.id: "t_b", c.id: "t_c", d.id: "t_d"]
        let rows = CarLines.rows(tafs: [a, b, c, d], cloudID: { ids[$0] }, lately: ["t_c", "t_d", "t_gone", "t_a"])
        XCTAssertEqual(rows.lately.map(\.name), ["Invoices", "Front desk"])
        XCTAssertEqual(rows.others.map(\.name), ["Inbox"])
    }

    /// The last calls are ids only, newest first, each once, four at most.
    func testTheLastCallsKeepFourIdsNewestFirst() {
        XCTAssertEqual(CarLately.noted("t_b", in: ["t_a", "t_b", "t_c"]), ["t_b", "t_a", "t_c"])
        XCTAssertEqual(CarLately.noted("t_e", in: ["t_a", "t_b", "t_c", "t_d"]), ["t_e", "t_a", "t_b", "t_c"])
        XCTAssertEqual(CarLately.noted("", in: ["t_a"]), ["t_a"])
    }

    /// A car call's start says it's the car's and whether the phone was unlocked on this drive; a phone call sends the
    /// language alone, as before. tafs cloud refuses a car call without the unlock (`car_locked`).
    func testACarCallsStartCarriesTheCarAndTheUnlock() throws {
        func keys(_ body: VoiceStartBody) throws -> [String: Any] {
            try XCTUnwrap(try JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        }
        let phone = try keys(VoiceStartBody(lang: "en", car: nil))
        XCTAssertEqual(Set(phone.keys), ["lang"])
        let car = try keys(VoiceStartBody(lang: "en", car: VoiceCar(unlocked: true)))
        XCTAssertEqual(car["car"] as? Bool, true)
        XCTAssertEqual(car["car_unlocked"] as? Bool, true)
        let locked = try keys(VoiceStartBody(lang: "en", car: VoiceCar(unlocked: false)))
        XCTAssertEqual(locked["car_unlocked"] as? Bool, false)
    }

    /// Nothing in the car approves: Needs you's tap only says to approve on the phone, and the scene has no approve call.
    func testTheCarNeverApproves() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/CarPlay/CarScene.swift")
        let scene = try String(contentsOf: url, encoding: .utf8)
        XCTAssertTrue(scene.contains("self?.say(Words.Car.approveOnPhone(taf: line.taf, kind: line.kind))"))
        for word in ["approve(", "decide(", "release(", "signApproval"] { XCTAssertFalse(scene.contains(word), word) }
        // Stop is the sure way to stop the voice, since speech doesn't cut it off in the car.
        XCTAssertTrue(scene.contains("callScreen.actions = [stop, mute, end]"))
        // One unlock per drive: no unlock, no ticket asked.
        XCTAssertTrue(scene.contains("guard unlocked else { return say(Words.Car.unlockOnce) }"))
    }
}
