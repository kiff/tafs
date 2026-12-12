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
        let state = CallActivityAttributes.ContentState(state: voice.muted ? Words.Voice.Call.muted : call.state.stateWords,
                                                        muted: voice.muted, since: since)
        if let current = activity as? Activity<CallActivityAttributes> {
            guard state != shown else { return }
            shown = state
            Task { await current.update(ActivityContent(state: state, staleDate: nil)) }
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = CallActivityAttributes(tafName: call.name, muteLabel: Words.Voice.Call.mute,
                                                unmuteLabel: Words.Voice.Call.unmute, endLabel: Words.Voice.Call.endCall)
        activity = try? Activity.request(attributes: attributes, content: ActivityContent(state: state, staleDate: nil))
        shown = state
        #endif
    }

    /// Ends the Live Activity at once: the call is over.
    func end() {
        #if !targetEnvironment(macCatalyst)
        guard #available(iOS 16.2, *), let current = activity as? Activity<CallActivityAttributes> else { return }
        activity = nil
        shown = nil
        Task { await current.end(nil, dismissalPolicy: .immediate) }
        #endif
    }
}
