import SwiftUI

/// Talk (docs/voice.md, the approved voice design): the 56-point mascot
/// button just above the message box at its end side, with a visible "Talk" under it, since the mic in the box stays
/// dictation. Its face shows the taf's state (Idle at rest, Working while it runs, Needs you while it waits), cut out
/// over a soft surface that reads in both themes. Shown only on a taf's chat, never Coach's, once tafs cloud says calls
/// are on and consent A is given or can be drawn whole. A tap asks for the microphone, then consent A if it isn't given,
/// then opens the call, where the mascot is Calling, with tafs cloud's id for the taf.
struct TalkButton: View {
    @ObservedObject var voice: VoiceCalls
    /// tafs cloud's id for the taf, as its chat's reads send it.
    let cloudID: String
    let name: String
    /// The taf's state, which the face shows.
    var face: MascotState = .idle

    var body: some View {
        if voice.talkable {
            Button {
                Task { await voice.talk(cloudID: cloudID, name: name) }
            } label: {
                VStack(spacing: 3) {
                    MascotView(state: face, size: MascotTiming.buttonFace, face: MascotTiming.buttonFace)
                        .frame(width: MascotTiming.buttonFrame, height: MascotTiming.buttonFrame)
                        .background(Circle().fill(Theme.panel))
                        .overlay(Circle().stroke(Theme.line))
                        .clipShape(Circle())
                        .shadow(color: .black.opacity(0.12), radius: 6, y: 4)
                    Text(Words.Voice.Bubble.talk).scaledFont(11, weight: .semibold).foregroundColor(Theme.ink)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(voice.busy || voice.call != nil)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Words.Voice.Bubble.label(taf: name))
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier("voice-talk")
        }
    }

    /// The face for a taf in `state`: Working while it runs, Needs you while it waits, else Idle.
    static func face(_ state: TafState?) -> MascotState {
        switch state {
        case .working?: return .working
        case .waiting?: return .needsYou
        default: return .idle
        }
    }
}

/// tafs cloud's words for a call that didn't start, or the app's for the microphone, above the message box: only on the
/// chat of the taf it's about.
struct VoiceErrorLine: View {
    @ObservedObject var voice: VoiceCalls
    /// tafs cloud's id for this chat's taf.
    let cloudID: String?

    var body: some View {
        if let error = voice.error, cloudID != nil, voice.errorTaf == cloudID, voice.asking == nil, voice.call == nil {
            Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 4)
                .accessibilityIdentifier("voice-error")
        }
    }
}

/// Consent A's sheet and the call's screen, on the view that shows Talk.
struct VoiceSurfaces: ViewModifier {
    @ObservedObject var voice: VoiceCalls

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: Binding(get: { voice.asking != nil }, set: { shown in if !shown { voice.notNow() } })) {
                VoiceConsentSheet(voice: voice)
            }
            .fullScreenCover(isPresented: Binding(get: { voice.call != nil }, set: { shown in if !shown { voice.hangUp(); voice.close() } })) {
                VoiceCallScreen(voice: voice)
            }
    }
}

/// Consent A (docs/voice.md): tafs cloud's words, as sent, then Allow and Not now. It's drawn only whole, so Allow
/// always names the words on the screen. Every word is tafs cloud's.
struct VoiceConsentSheet: View {
    @ObservedObject var voice: VoiceCalls

    var body: some View {
        if let read = voice.read, read.drawable {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text(read.words.title)
                        .scaledFont(24, weight: .bold, design: .rounded, relativeTo: .title2).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("voice-consent.title")
                    Text(read.words.body).scaledFont(16).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    if let why = voice.error {
                        Text(why).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    }
                    Button(read.words.allow) { Task { await voice.allow() } }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(voice.busy)
                        .accessibilityIdentifier("voice-consent.allow")
                    Button(read.words.notNow) { voice.notNow() }
                        .buttonStyle(OutlineButtonStyle())
                        .disabled(voice.busy)
                        .accessibilityIdentifier("voice-consent.not-now")
                }
                .padding(24)
                .frame(maxWidth: 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .screenBackground()
        } else {
            // Words that aren't whole aren't drawn: the sheet goes, and nothing is sent.
            Color.clear.onAppear { voice.notNow() }
        }
    }
}

/// A call (docs/voice.md, the approved voice design): the taf's name, the line on
/// where the voice goes, the mascot in its Calling state, the status right under it (Listening, Thinking, Speaking, or why
/// it ended), the latest words under that and the voice's note. Tapping the mascot is the stop. About voice opens consent
/// A's words; one End call hangs up and goes back to the chat, where the results are as cards.
struct VoiceCallScreen: View {
    @ObservedObject var voice: VoiceCalls
    @State private var about = false

    var body: some View {
        if let call = voice.call {
            let state = call.state
            VStack(spacing: 0) {
                Spacer(minLength: 24)
                Text(call.name).scaledFont(26, weight: .bold, design: .rounded).foregroundColor(Theme.ink)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text(Words.Voice.Call.line).scaledFont(12).foregroundColor(Theme.dim)
                    .multilineTextAlignment(.center).padding(.top, 6).fixedSize(horizontal: false, vertical: true)
                if !state.over, let minutes = state.minutesLine {
                    Text(minutes).scaledFont(13).foregroundColor(Theme.soft).multilineTextAlignment(.center).padding(.top, 6)
                }
                if !state.over, let language = state.languageLine {
                    Text(language).scaledFont(13).foregroundColor(Theme.soft).multilineTextAlignment(.center).padding(.top, 6)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 24)
                // The mascot in its Calling state, at the call's size: tapping it is the stop.
                Button { voice.stop() } label: {
                    MascotView(state: .calling, size: MascotTiming.callFrame, face: MascotTiming.callFace)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(state.over)
                .accessibilityLabel(state.stateWords)
                .accessibilityIdentifier("voice-call.stop")
                // The status right under the mascot, the latest words under that.
                Text(state.stateWords).scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                    .multilineTextAlignment(.center).padding(.top, 12).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("voice-call.state")
                if !state.heard.isEmpty {
                    Text(state.heard).scaledFont(15).foregroundColor(Theme.soft).multilineTextAlignment(.center).padding(.top, 8)
                }
                if !state.note.isEmpty {
                    Text(state.note).italic().scaledFont(13).foregroundColor(Theme.dim).multilineTextAlignment(.center).padding(.top, 4)
                }
                Spacer(minLength: 24)
                if voice.read?.drawable == true {
                    Button(Words.Voice.Call.about) { about = true }
                        .scaledFont(14).foregroundColor(Theme.amberText)
                        .padding(.bottom, 12)
                        .accessibilityIdentifier("voice-call.about")
                }
                // One End call: it hangs up and goes back to the chat, where the results are.
                Button(Words.Voice.Call.endCall) { voice.hangUp(); voice.close() }
                    .buttonStyle(OutlineButtonStyle(color: Theme.no))
                    .accessibilityIdentifier("voice-call.end")
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .screenBackground()
            .sheet(isPresented: $about) { VoiceAboutSheet(voice: voice) { about = false } }
        } else {
            Color.clear
        }
    }
}

/// About voice, from the call: consent A's words as given, to read again. Nothing is asked or sent here.
struct VoiceAboutSheet: View {
    @ObservedObject var voice: VoiceCalls
    let done: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let read = voice.read, read.drawable {
                    Text(read.words.title)
                        .scaledFont(22, weight: .bold, design: .rounded).foregroundColor(Theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text(read.words.body).scaledFont(16).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                Button(Words.Common.done, action: done)
                    .buttonStyle(OutlineButtonStyle())
            }
            .padding(24)
            .frame(maxWidth: 560, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .screenBackground()
    }
}

/// Account › Voice (docs/voice.md): a switch, on while consent A is given. Turning it off withdraws consent A, which
/// ends a call at once; turning it on shows consent A, with no call after it. Nothing shows until tafs cloud says calls
/// are on.
struct VoiceAccountSection: View {
    @ObservedObject var voice: VoiceCalls

    var body: some View {
        Group {
            if let read = voice.read, read.on, read.given || read.drawable {
                Section(Words.Account.Voice.title) {
                    Toggle(Words.Account.Voice.switch, isOn: Binding(get: { read.given }, set: { on in
                        if on { voice.askFromAccount() } else { Task { await voice.withdraw() } }
                    }))
                    .disabled(voice.busy)
                    .accessibilityIdentifier("settings.voice")
                    Text(Words.Account.Voice.about).scaledFont(13).foregroundColor(Theme.soft)
                    if let why = voice.error, voice.errorTaf == nil, voice.asking == nil {
                        Text(why).scaledFont(13).foregroundColor(Theme.no)
                    }
                }
            }
        }
        .task { await voice.load() }
    }
}
