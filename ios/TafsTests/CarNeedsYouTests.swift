import XCTest
@testable import Tafs

/// A taf that needs the person while they drive (design/carplay-redesign-mockup, frame 3): said once per hold, with "Remind me
/// after the drive" and "Not now". Neither answers it, and the reminder after the drive is only for a hold still held.
final class CarNeedsYouTests: XCTestCase {
    private func hold(_ action: String = "refund", in seconds: TimeInterval) -> HeldCall {
        HeldCall(tafID: UUID(), proposed: ProposedAction(action: action, summary: "Refund order 42"), reason: "Over",
                 heldAt: Date(), expiresAt: Date().addingTimeInterval(seconds))
    }

    func testEachHoldIsSaidOnceSoonestFirst() {
        let later = hold(in: 600), sooner = hold(in: 60), known = hold(in: 30)
        let new = CarNeedsYou.new([later, sooner, known], seen: [known.id])
        XCTAssertEqual(new.map(\.id), [sooner.id, later.id], "what was there at connect, or said already, isn't said again")
        XCTAssertEqual(CarNeedsYou.new([later], seen: [later.id]), [])
    }

    func testTheReminderIsForAHoldStillHeldAndSaysWhenItExpired() {
        let open = hold("pay_invoice", in: 600), past = hold(in: -5), answered = hold(in: 600), notPicked = hold(in: 600)
        let now = Date()
        let reminders = CarNeedsYou.reminders(picked: [open.id, past.id, answered.id], held: [open, past, notPicked], now: now)
        XCTAssertEqual(reminders.map(\.hold), [past.id, open.id], "one no longer held gets none, nor one not picked")
        XCTAssertEqual(reminders.first { $0.hold == open.id }?.open, true)
        XCTAssertEqual(reminders.first { $0.hold == past.id }?.open, false, "past expires_at: it says it expired, never approve")
        XCTAssertEqual(reminders.first { $0.hold == open.id }?.action, "pay_invoice")
        XCTAssertEqual(CarNeedsYou.reminders(picked: [], held: [open], now: now), [])
    }

    /// Nothing is answered from the car: Remind me only keeps the hold, Not now only closes the alert, and the reminder after
    /// the drive is a local notification on the phone. Its title names no taf, and an expired hold's says it expired.
    func testTheCarAnswersNothing() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let scene = try String(contentsOf: repo.appendingPathComponent("ios/Tafs/CarPlay/CarScene.swift"), encoding: .utf8)
        let start = try XCTUnwrap(scene.range(of: "    private func sayNewHold() {"))
        let end = try XCTUnwrap(scene.range(of: "    // MARK: The lists", range: start.upperBound..<scene.endIndex))
        let frame = String(scene[start.lowerBound..<end.lowerBound])
        // No call that answers a hold: approving, refusing or declining it, nor any read of KIFF or tafs cloud.
        for answer in ["approve(", ".approve(", "refuse(", "reject(", "answer(", "decline(", "kiff.", "cloud."] {
            XCTAssertFalse(frame.contains(answer), answer)
        }
        XCTAssertTrue(frame.contains("self?.remind.insert(hold.id)"))
        XCTAssertTrue(frame.contains("let notNow = CPAlertAction(title: Words.Common.notNow, style: .cancel) { [weak self] _ in\n            Task { @MainActor in self?.interface?.dismissTemplate(animated: true, completion: nil) }"))
        XCTAssertTrue(frame.contains("content.title = Words.Alert.needsYou"))
        XCTAssertTrue(frame.contains("r.open ? Words.Car.approveOnPhone(taf: taf, kind: CarLines.kind(of: r.action).words) : Words.NeedsYou.expiredLine"))
        XCTAssertTrue(scene.contains("remindAfterDrive()\n        watching.removeAll()"), "said at disconnect")
    }
}
