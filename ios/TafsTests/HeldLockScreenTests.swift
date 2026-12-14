// Not on the Mac: Live Activities are unavailable to a Mac Catalyst build, and so is the view (docs/mac-app.md).
#if !targetEnvironment(macCatalyst)
import SwiftUI
import XCTest
@testable import Tafs

/// The held call's Live Activity on a locked phone (`design/hold-you-cant-miss-mockup`, the iPhone pair): the title and the
/// countdown show; the amount, what it does and why it waits never do, as Android keeps them for the unlock.
@MainActor
final class HeldLockScreenTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    private func state(amount: String, summary: String, reason: String) -> HeldActivityAttributes.ContentState {
        // `expiresAt` in the past: the countdown stands at zero, so two drawings differ only by what's asked of them.
        HeldActivityAttributes.ContentState(tafName: "Front desk", tafInitial: "F", summary: summary, amount: amount, reason: reason,
                                            expiresAt: .distantPast, waiting: 1, title: "Front desk needs you", waitingLine: nil)
    }

    private func drawn(_ state: HeldActivityAttributes.ContentState, locked: Bool) throws -> Data {
        let view = HeldLockScreenView(state: state).frame(width: 360).environment(\.colorScheme, .light)
        let renderer = ImageRenderer(content: locked ? AnyView(view.redacted(reason: .privacy)) : AnyView(view))
        renderer.scale = 1
        return try XCTUnwrap(renderer.uiImage?.pngData())
    }

    /// Two holds with different amounts, payees and reasons draw differently once unlocked, and the same while locked: none of
    /// the three shows, nor its length. Drawing any of them as plain `Text` fails this.
    func testLockedTheAmountSummaryAndReasonNeverShow() throws {
        let rent = state(amount: "€1,240.00", summary: "Studio Rent, December", reason: "Over your €500 limit")
        let coffee = state(amount: "€9.99", summary: "Coffee", reason: "A new payee")
        XCTAssertNotEqual(try drawn(rent, locked: false), try drawn(coffee, locked: false), "unlocked, the details show")
        XCTAssertEqual(try drawn(rent, locked: true), try drawn(coffee, locked: true), "locked, none of the three shows")
    }

    /// Each private line is `HeldPrivateText`, which is `.privacySensitive()` (iOS's redaction on a locked lock screen) and
    /// masked under the privacy reason; the Dynamic Island's expanded lines are too, and no English is left in the widget.
    func testEveryPrivateLineIsRedactedAndTheWidgetHasNoWordsOfItsOwn() throws {
        let shared = try String(contentsOf: Self.repo.appendingPathComponent("ios/Shared/HeldActivity.swift"), encoding: .utf8)
        XCTAssertTrue(shared.contains("Text(reasons.contains(.privacy) ? Self.mask : text)"))
        XCTAssertTrue(shared.contains(".font(font).foregroundColor(color).lineLimit(1)\n            .privacySensitive()"))
        XCTAssertTrue(shared.contains("HeldPrivateText(text: amount, font: .system(size: 30, weight: .bold, design: .rounded), color: Self.ink)"))
        XCTAssertTrue(shared.contains("HeldPrivateText(text: state.summary, font: .footnote, color: Self.ink)"))
        XCTAssertTrue(shared.contains("HeldPrivateText(text: state.reason, font: .caption, color: Self.dim)"))
        XCTAssertFalse(shared.contains("Text(amount)"))
        XCTAssertFalse(shared.contains("Text(state.summary)"))
        XCTAssertFalse(shared.contains("Text(state.reason)"))
        let widget = try String(contentsOf: Self.repo.appendingPathComponent("ios/TafsWidgets/TafsWidgets.swift"), encoding: .utf8)
        XCTAssertTrue(widget.contains("HeldLockScreenView(state: context.state)"))
        XCTAssertTrue(widget.contains("HeldPrivateText(text: context.state.reason, font: .caption, color: islandDim)"))
        XCTAssertFalse(widget.contains("Text(context.state.reason)"))
        for english in ["is waiting on you", " waiting\"", "then refused", "Tap to answer"] {
            XCTAssertFalse(widget.contains(english), english)
            XCTAssertFalse(shared.contains(english), english)
        }
        let lock = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/LockScreen.swift"), encoding: .utf8)
        XCTAssertTrue(lock.contains("title: Words.Alert.tafNeedsYou(taf: name),"))
        XCTAssertTrue(lock.contains("waitingLine: held.count > 1 ? Words.NeedsYou.moreNeedYou(count: held.count - 1) : nil"))
    }
}
#endif
