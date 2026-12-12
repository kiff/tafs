// Not on the Mac: Live Activities are unavailable to a Mac Catalyst build (docs/mac-app.md).
#if !targetEnvironment(macCatalyst)
import ActivityKit
import AppIntents
import Foundation

/// The Live Activity for a call that's open (`design/call-stays-alive-mockup`): on the lock screen and in the Dynamic Island,
/// the taf's name, the time since the call began and what the call is doing, with Mute and End. Shared by the app and its
/// widget extension. Every word is the app's, in the person's language, carried here: the extension has no words of its own.
struct CallActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// What the call is doing (Listening, Speaking, Muted…), as the call screen says it.
        var state: String
        var muted: Bool
        /// When the call began: the Island and the lock screen count up from it.
        var since: Date
    }
    var tafName: String
    var muteLabel: String
    var unmuteLabel: String
    var endLabel: String
    /// What a stale one says (its app gone, a force-quit or a crash): the call is over, with no timer and no buttons.
    var endedLabel: String
}

/// What the Live Activity's buttons do, in the app that holds the call: set by `VoiceCalls`, nil in the widget extension and
/// with no call, so a stale button does nothing.
enum CallActivityControl {
    @MainActor static var mute: ((Bool) -> Void)?
    @MainActor static var end: (() -> Void)?
}

/// Mute or Unmute from the lock screen or the Dynamic Island. It runs in the app, which holds the call.
@available(iOS 17.0, *)
struct CallMuteIntent: LiveActivityIntent {
    static let title = LocalizedStringResource("voice.call.mute")
    static let isDiscoverable = false
    @Parameter(title: LocalizedStringResource("voice.call.muted")) var on: Bool

    init() {}
    init(on: Bool) { self.on = on }

    func perform() async throws -> some IntentResult {
        let on = on
        await MainActor.run { CallActivityControl.mute?(on) }
        return .result()
    }
}

/// End the call from the lock screen or the Dynamic Island, as End call does in the app.
@available(iOS 17.0, *)
struct CallEndIntent: LiveActivityIntent {
    static let title = LocalizedStringResource("voice.call.end_call")
    static let isDiscoverable = false

    init() {}

    func perform() async throws -> some IntentResult {
        await MainActor.run { CallActivityControl.end?() }
        return .result()
    }
}
#endif
