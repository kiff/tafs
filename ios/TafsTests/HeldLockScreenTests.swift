// Not on the Mac: Live Activities are unavailable to a Mac Catalyst build, and so is the view (docs/mac-app.md).
#if !targetEnvironment(macCatalyst)
import XCTest
@testable import Tafs

/// The held call's Live Activity (`design/hold-you-cant-miss-mockup`, the iPhone pair). It shows on a locked phone, so it
/// carries nothing private: no taf name, amount, payee or reason, only "A taf needs you", how many more wait and the
/// countdown. That holds whatever iOS redacts on a locked screen, since there's nothing to redact.
final class HeldLockScreenTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    /// The state's fields are these three, and what it encodes is these keys: adding a taf name, an amount, a summary or a
    /// reason back fails this.
    func testTheActivityCarriesNothingPrivate() throws {
        let state = HeldActivityAttributes.ContentState(title: "A taf needs you", waitingLine: "1 more needs you", expiresAt: Date(timeIntervalSince1970: 0))
        XCTAssertEqual(Mirror(reflecting: state).children.compactMap(\.label), ["title", "waitingLine", "expiresAt"])
        let keys = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(state)) as? [String: Any]).keys
        XCTAssertEqual(Set(keys), ["title", "waitingLine", "expiresAt"])
    }

    /// The app fills it with `alert.needs_you` and `needs_you.more_need_you` only, and the widget draws only those: no English
    /// of its own, and nothing that would name the taf.
    func testTheTitleNamesNoTafAndTheWidgetHasNoWordsOfItsOwn() throws {
        let file = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/LockScreen.swift"), encoding: .utf8)
        // Only the activity's part: the local alert's body above keeps tafs cloud's words, behind iOS's Show Previews.
        let start = try XCTUnwrap(file.range(of: "private func updateActivity("))
        let end = try XCTUnwrap(file.range(of: "\n    }\n", range: start.upperBound..<file.endIndex))
        let lock = String(file[start.lowerBound..<end.upperBound])
        XCTAssertTrue(lock.contains("title: Words.Alert.needsYou,"))
        XCTAssertTrue(lock.contains("waitingLine: held.count > 1 ? Words.NeedsYou.moreNeedYou(count: held.count - 1) : nil,"))
        XCTAssertFalse(lock.contains("proposed"), "nothing of the held call's proposal reaches the activity")
        XCTAssertFalse(lock.contains(".reason"))
        let widget = try String(contentsOf: Self.repo.appendingPathComponent("ios/TafsWidgets/TafsWidgets.swift"), encoding: .utf8)
        let shared = try String(contentsOf: Self.repo.appendingPathComponent("ios/Shared/HeldActivity.swift"), encoding: .utf8)
        XCTAssertTrue(widget.contains("HeldLockScreenView(state: context.state)"))
        for english in ["is waiting on you", " waiting\"", "then refused", "Tap to answer"] {
            XCTAssertFalse(widget.contains(english), english)
            XCTAssertFalse(shared.contains(english), english)
        }
    }
}
#endif
