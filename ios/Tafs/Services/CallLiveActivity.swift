import Foundation
#if !targetEnvironment(macCatalyst)
import ActivityKit
#endif

/// The call's Live Activity (`design/call-stays-alive-mockup`, frame 3): started once a call is open, kept to what the call
/// is doing and whether it's muted, and ended with the call. Nothing on the Mac, where there are no Live Activities, or where
/// the person turned them off for tafs.
@MainActor
final class CallLiveActivity {
    #if !targetEnvironment(macCatalyst)
    private var activity: Any?
    private var shown: CallActivityAttributes.ContentState?
    #endif

    /// Brings the Live Activity in line with the call: none before it's open or after it's over, one while it's open.
    func show(_ voice: VoiceCalls) {
        #if !targetEnvironment(macCatalyst)
        guard #available(iOS 16.2, *) else { return }
        guard let call = voice.call, !call.state.over, call.state.phase == .open, let since = voice.openedAt else {
            end()
            return
        }
        // The nudge on the lock screen and in the Island: "Still there? · Tap to go on" (a tap opens the call).
        let words = call.state.nudging ? Words.Voice.Call.stillThere + " · " + Words.Voice.Call.tapToGoOn
            : voice.muted ? Words.Voice.Call.muted : call.state.stateWords
        let state = CallActivityAttributes.ContentState(state: words,
                                                        muted: voice.muted, since: since)
        if let current = activity as? Activity<CallActivityAttributes> {
            guard state != shown else { return }
            shown = state
            let id = current.id
            Task { await Self.update(id, to: state) }
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = CallActivityAttributes(tafName: call.name, muteLabel: Words.Voice.Call.mute,
                                                unmuteLabel: Words.Voice.Call.unmute, endLabel: Words.Voice.Call.endCall,
                                                endedLabel: Words.Voice.Call.ended)
        activity = try? Activity.request(attributes: attributes, content: ActivityContent(state: state, staleDate: Self.staleDate()))
        shown = state
        keepFresh()
        #endif
    }

    /// How long a shown state holds before the system marks it stale: a little past the relay's 15 s check, so an activity
    /// whose app is gone (a force-quit, a crash) reads stale within it rather than "Listening" for hours.
    nonisolated static let freshFor: TimeInterval = 30
    nonisolated static func staleDate(now: Date = Date()) -> Date { now.addingTimeInterval(freshFor) }

    #if !targetEnvironment(macCatalyst)
    /// While the call is open, its state is sent again every 15 s with a new stale date, so a live call never reads stale.
    private var refresh: Task<Void, Never>?
    @available(iOS 16.2, *)
    private func keepFresh() {
        refresh?.cancel()
        refresh = Task { @MainActor [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 15_000_000_000)
                guard let self, !Task.isCancelled,
                      let current = self.activity as? Activity<CallActivityAttributes>, let state = self.shown else { return }
                await Self.update(current.id, to: state)
            }
        }
    }
    #endif

    /// At launch: a call's Live Activity left by a process that's gone (a force-quit, a crash, iPadOS ending the app) ends at
    /// once, since no call can be open in a process that just started and its End would act on nothing. True when there was
    /// one: that call may still be open on tafs cloud, so the app ends it there too (`VoiceCalls.endOnCloud`).
    @discardableResult
    nonisolated static func endLeftovers() async -> Bool {
        #if !targetEnvironment(macCatalyst)
        guard #available(iOS 16.2, *) else { return false }
        let left = Activity<CallActivityAttributes>.activities
        for activity in left { await activity.end(nil, dismissalPolicy: .immediate) }
        return !left.isEmpty
        #else
        return false
        #endif
    }

    /// Ends the Live Activity at once: the call is over.
    func end() {
        #if !targetEnvironment(macCatalyst)
        guard #available(iOS 16.2, *), let current = activity as? Activity<CallActivityAttributes> else { return }
        activity = nil
        shown = nil
        refresh?.cancel()
        refresh = nil
        let id = current.id
        Task { await Self.end(id) }
        #endif
    }

    #if !targetEnvironment(macCatalyst)
    /// The activity is found again by its id where it's sent the change, so no activity object crosses from the main actor.
    @available(iOS 16.2, *)
    nonisolated private static func update(_ id: String, to state: CallActivityAttributes.ContentState) async {
        for activity in Activity<CallActivityAttributes>.activities where activity.id == id {
            await activity.update(ActivityContent(state: state, staleDate: staleDate()))
        }
    }

    @available(iOS 16.2, *)
    nonisolated private static func end(_ id: String) async {
        for activity in Activity<CallActivityAttributes>.activities where activity.id == id {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
    #endif
}
