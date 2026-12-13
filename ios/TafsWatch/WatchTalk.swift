import SwiftUI

/// Talk from the wrist, phone near (`design/watch-talk-mockup`, frames 4, 5, 9 and 10; docs/watch-app.md, "Talk"): the
/// phone starts the call with its own session and hands over only that call's ticket (`voice_start`); the watch dials
/// tafs cloud's relay itself and plays the call on its own speaker or its earbuds. The ticket and the call's session are
/// held in memory for this call only: never written down, logged or kept past End. With no phone in reach, or a phone
/// that says no, nothing is recorded and the phone's own words say why.
@MainActor
final class WatchTalk: ObservableObject {
    enum Stage: Equatable {
        case idle
        /// Asking the phone to start the call.
        case asking
        /// The call, as the relay tells it.
        case call(VoiceCallState)
        /// No call: the phone's words, or why the phone couldn't be asked.
        case refused(String)
    }

    @Published private(set) var stage: Stage = .idle
    private let phone: PhoneAsking
    private let clock: () -> Date
    private let dialer: @MainActor () -> VoiceDialer
    private let audio: @MainActor () -> VoiceAudio
    private let microphone: () async -> Bool
    private var session: VoiceSession?
    /// Bumped at End: an answer from the phone that lands after it opens nothing.
    private var generation = 0
    /// The call being asked for or open on the wrist, if any (one at a time): the account's wipe ends it (`endOpen`).
    private static weak var open: WatchTalk?

    init(phone: PhoneAsking, clock: @escaping () -> Date = Date.init,
         dialer: @escaping @MainActor () -> VoiceDialer = { URLSessionVoiceDialer() },
         audio: @escaping @MainActor () -> VoiceAudio = { PhoneVoiceAudio() },
         microphone: @escaping () async -> Bool = { await PhoneVoiceAudio.microphoneAllowed() }) {
        self.phone = phone
        self.clock = clock
        self.dialer = dialer
        self.audio = audio
        self.microphone = microphone
    }

    var busy: Bool {
        switch stage {
        case .asking: return true
        case .call(let state): return !state.over
        case .idle, .refused: return false
        }
    }

    /// Talk on a taf's page: the phone first (consent A is the phone's, frame 9), then the microphone, then the relay.
    func talk(taf: String) async {
        guard !busy else { return }
        generation += 1
        let gen = generation
        Self.open = self
        stage = .asking
        let reached = await phone.reach(WatchRequest(.voiceStart, made: clock(), taf: taf))
        guard gen == generation else { return }
        let reply: WatchReply
        switch reached {
        case .reply(let answered): reply = answered
        case .failed(let why): stage = .refused(why.waiting); return
        }
        guard reply.outcome == .ok, let call = reply.voiceCall, call.openable else {
            stage = .refused(Self.why(reply))
            return
        }
        // A call the phone started: this taf is talked to lately on this watch (Coach's home, frame 0b).
        WatchPins.noteTalked(taf)
        guard await microphone() else {
            guard gen == generation else { return }
            stage = .refused(Words.Voice.Call.micRefused)
            return
        }
        guard gen == generation else { return }
        let start = VoiceStart(call: call.call, url: call.url, ticket: call.ticket, voiceSession: call.voiceSession,
                               maxSeconds: call.maxSeconds)
        let session = VoiceSession(start: start, dialer: dialer(), audio: audio())
        session.onChange = { [weak self] state in
            guard let self, gen == self.generation else { return }
            self.stage = .call(state)
            if state.over { self.session = nil }
        }
        self.session = session
        stage = .call(session.state)
        session.open()
    }

    /// End: the relay is told, the microphone stops, and nothing of the call stays on the wrist.
    func end() {
        generation += 1
        session?.hangUp()
        session = nil
        stage = .idle
        if Self.open === self { Self.open = nil }
    }

    /// The phone signed out, or another account came (`WatchAccountMark`'s wipe): the call on the wrist ends with it, its
    /// ticket and session dropped, as End drops them. Nothing of one account's call goes on under another.
    static func endOpen() { open?.end() }

    /// The phone's words for a call it didn't start; a phone from before Talk on the wrist says to update it.
    static func why(_ reply: WatchReply) -> String {
        switch reply.outcome {
        case .notYet: return Words.Watch.updatePhone
        case .signedOut: return Words.Watch.signInOnPhone
        default: return reply.line ?? Words.Watch.phoneCouldNotReachCloud
        }
    }
}

/// Talk on a taf's page: the Calling face as the button (the phone's Talk, frame 4's entry).
struct WatchTalkButton: View {
    @ObservedObject var talk: WatchTalk
    let taf: WatchTaf

    var body: some View {
        NavigationLink {
            WatchCallScreen(talk: talk, taf: taf)
        } label: {
            Label {
                Text(Words.Voice.Bubble.talk)
            } icon: {
                // The Calling face, whatever the taf is doing (the owner's direction, as on the phone's Talk).
                Image("mascot-calling").resizable().scaledToFit().frame(width: 28, height: 28).accessibilityHidden(true)
            }
        }
        .accessibilityLabel(Words.Voice.Bubble.label(taf: taf.name))
    }
}

/// The call on the wrist (frames 4 and 5): the taf's name, the call's state as the relay says it, and End. A call that
/// can't start says why in the phone's words (frames 9 and 10), and starts nothing.
struct WatchCallScreen: View {
    @ObservedObject var talk: WatchTalk
    let taf: WatchTaf
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 8) {
            Image("mascot-calling").resizable().scaledToFit().frame(width: 44, height: 44).accessibilityHidden(true)
            Text(taf.name).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            switch talk.stage {
            case .idle, .asking:
                Text(Words.Voice.Call.connecting).font(.headline)
            case .call(let state):
                Text(state.stateWords).font(.headline).multilineTextAlignment(.center)
                if !state.heard.isEmpty {
                    Text(state.heard).font(.footnote).foregroundStyle(.secondary).lineLimit(3)
                }
                if state.over, !state.ended.isEmpty {
                    Text(state.ended).font(.footnote).multilineTextAlignment(.center)
                }
            case .refused(let why):
                Text(why).font(.footnote).multilineTextAlignment(.center)
            }
            Spacer(minLength: 0)
            Button(role: .destructive) {
                talk.end()
                dismiss()
            } label: {
                Text(Words.Voice.Call.endCall).frame(maxWidth: .infinity)
            }
            .tint(WatchLook.danger)
            .accessibilityIdentifier("watch.call.end")
        }
        .task { if case .idle = talk.stage { await talk.talk(taf: taf.id) } }
        .onDisappear { talk.end() }
    }
}
