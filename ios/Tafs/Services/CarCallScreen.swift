import Foundation

/// The car's screen for a call, on Apple's voice control screen (design/carplay-redesign-mockup, frames 1 and 2; the owner's
/// redesign of 13 Dec): one state at a time, with its line, the mascot and at most two buttons, the template's most. Frame 1
/// listens on the car's microphone, with Mute and End; frame 2 speaks, with Stop and End, while other audio is lowered
/// (`VoiceSession`'s `.duckOthers`). Frame 2's status line ("Reading", "Working") waits on tafs cloud's `status` message, so it
/// shows the call's own state until then, never a guessed one. Nothing here is the taf's words: they stay on the phone.
enum CarCallScreen {
    enum Button: Equatable { case mute, unmute, stop, end }

    struct Shown: Equatable {
        /// The voice control state's identifier: one per shape, so a change of words in the same shape updates it in place.
        let id: String
        let title: String
        /// The mascot's body for the state (`mascot-body-*` in the app's assets).
        let mascot: String
        let buttons: [Button]
    }

    /// Every shape a call can take on the car's screen, each with fixed words: the template is made once per call with all
    /// of them, and switched between (`shown`).
    static var all: [Shown] {
        [Shown(id: "connecting", title: Words.Voice.Call.connecting, mascot: "mascot-body-working", buttons: [.end]),
         Shown(id: "listening", title: Words.Voice.Call.listening, mascot: "mascot-body-calling", buttons: [.mute, .end]),
         Shown(id: "thinking", title: Words.Voice.Call.thinking, mascot: "mascot-body-working", buttons: [.mute, .end]),
         Shown(id: "speaking", title: Words.Voice.Call.speaking, mascot: "mascot-body-calling", buttons: [.stop, .end]),
         Shown(id: "muted", title: Words.Voice.Call.muted, mascot: "mascot-body-idle", buttons: [.unmute, .end])]
    }

    /// Which of `all` the car shows for the call now, by its id; nil once it's over (the screen goes back to the lists).
    static func shown(_ call: VoiceCallState, muted: Bool) -> String? {
        switch call.phase {
        case .ended, .micRefused: return nil
        case .connecting: return "connecting"
        case .open:
            if muted { return "muted" }
            switch call.state {
            case "speaking": return "speaking"
            case "listening": return "listening"
            default: return "thinking"
            }
        }
    }

    /// A button's words.
    static func title(_ button: Button) -> String {
        switch button {
        case .mute: return Words.Voice.Call.mute
        case .unmute: return Words.Voice.Call.unmute
        case .stop: return Words.Chat.stop
        case .end: return Words.Voice.Call.endCall
        }
    }
}
