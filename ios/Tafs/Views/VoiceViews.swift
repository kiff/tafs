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

    /// Success, once (the mascot brief: "one bounce, then back to idle"; a missed success shows Idle): a result the open
    /// chat already showed working or waiting is now done with something to show. A result first seen done, or one that
    /// came while the chat wasn't on screen, is none. The same rule as Android's, from the chat read's own results, with
    /// no new field and no clock.
    static func succeeded(before: [TafsCloud.RunResult], after: [TafsCloud.RunResult]) -> Bool {
        let was = Dictionary(before.map { ($0.id, $0.state) }, uniquingKeysWith: { _, last in last })
        return after.contains { r in
            guard r.state == .done, r.result != nil || !(r.answer ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
            switch was[r.id] {
            case .working?, .waiting?: return true
            default: return false
            }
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
    @Environment(\.scenePhase) private var scenePhase
    @State private var about = false

    /// Whether the app's scene going to `phase` ends the call and closes its screen: only the background, so no microphone
    /// keeps listening while the app isn't seen. Inactive (a notification pulled down, the app switcher) keeps the call.
    static func endsCall(on phase: ScenePhase) -> Bool { phase == .background }

    /// The call's own dark, in every theme, as the design draws it.
    static let ground = Color(hex: 0x11131A)
    static let text = Color(hex: 0xE9ECF3)
    static let status = Color(hex: 0xCFE9FF)
    static let soft = Color(hex: 0xC9CEDE)
    /// The voice's note, under its label (the mockup's `.vnote`).
    static let noteText = Color(hex: 0x9AA3B8)
    static let end = Color(hex: 0xD64545)

    var body: some View {
        if let call = voice.call {
            let state = call.state
            VStack(spacing: 0) {
                Text(call.name).scaledFont(18, weight: .semibold).foregroundColor(Self.text)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text(Words.Voice.Call.line).scaledFont(12).foregroundColor(Self.soft)
                    .multilineTextAlignment(.center).padding(.top, 6).fixedSize(horizontal: false, vertical: true)
                if !state.over, let minutes = state.minutesLine {
                    Text(minutes).scaledFont(12).foregroundColor(Self.soft).multilineTextAlignment(.center).padding(.top, 4)
                }
                if !state.over, let language = state.languageLine {
                    Text(language).scaledFont(12).foregroundColor(Self.soft).multilineTextAlignment(.center).padding(.top, 4)
                        .fixedSize(horizontal: false, vertical: true)
                }
                // The mascot in its Calling state, at the call's size: tapping it is the stop.
                Button { voice.stop() } label: {
                    MascotView(state: .calling, size: MascotTiming.callFrame, face: MascotTiming.callFace)
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(state.over)
                .padding(.top, 26).padding(.bottom, 10)
                .accessibilityLabel(state.stateWords)
                .accessibilityIdentifier("voice-call.stop")
                // The status right under the mascot, the latest words under that.
                Text(state.stateWords).scaledFont(15, weight: .semibold).foregroundColor(Self.status)
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("voice-call.state")
                if !state.heard.isEmpty {
                    Text(state.heard).scaledFont(13).foregroundColor(Self.soft).multilineTextAlignment(.center).padding(.top, 6)
                }
                if !state.note.isEmpty {
                    // The voice's wording of what it heard, never the person's words or what's sent: labelled as its note, not
                    // sent to the taf (the mockup's call frame, `voice.call.note_label`).
                    (Text(Words.Voice.Call.noteLabel).fontWeight(.semibold).foregroundColor(Self.soft) + Text(" ")
                        + Text(state.note).italic().foregroundColor(Self.noteText))
                        .scaledFont(13).multilineTextAlignment(.center).padding(.top, 4)
                        .accessibilityIdentifier("voice-call.note")
                }
                Spacer(minLength: 24)
                if voice.read?.drawable == true {
                    Button { about = true } label: {
                        Text(Words.Voice.Call.about).underline().scaledFont(14).foregroundColor(Self.soft)
                            .frame(minHeight: 44).padding(.horizontal, 16)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("voice-call.about")
                }
                // One End call: it hangs up and goes back to the chat, where the results are.
                Button { voice.hangUp(); voice.close() } label: {
                    Text(Words.Voice.Call.endCall).scaledFont(16, weight: .semibold).foregroundColor(.white)
                        .frame(maxWidth: 220, minHeight: 52)
                        .background(Capsule().fill(Self.end))
                }
                .buttonStyle(.plain)
                .padding(.top, 12)
                .accessibilityIdentifier("voice-call.end")
                // Only with `-callEnds YES` (the UI test of a call the server ends): the server's end, when the test says.
                if Screenshots.callEnds {
                    Button { voice.sampleServerEnds() } label: { Image(systemName: "bolt.horizontal").frame(width: 44, height: 44) }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("voice-call.server-ends")
                }
            }
            .padding(.horizontal, 18).padding(.top, 28).padding(.bottom, 22)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Self.ground.ignoresSafeArea())
            .environment(\.colorScheme, .dark)
            // No call runs unseen: the app leaving the screen ends it, and the chat is what's there on return.
            .onChange(of: scenePhase) { phase in
                if Self.endsCall(on: phase) { voice.hangUp(); voice.close() }
            }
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

/// A call's turn in the taf's chat (`contracts/voice-call-turns.json`, docs/voice.md; `design/voice-f-mockup`'s "After the
/// call" frame): the person's words said in the call in their own bubble, with "Said in a call" over it; the voice's full width,
/// where a taf's answer stands, under "The voice · Said in a call" (`voice.turn.voice`), never the taf's name, so it never
/// reads as the taf's answer. Plain text: nothing in a spoken turn opens, and it answers no card.
struct SpokenTurn: View {
    let message: TafsCloud.ChatMessage

    var body: some View {
        if message.from == .voice {
            VStack(alignment: .leading, spacing: 4) {
                Text(Words.Voice.Turn.voice + " · " + Words.Voice.Turn.saidInCall)
                    .scaledFont(11, weight: .semibold).foregroundColor(Theme.dim)
                    .accessibilityIdentifier("voice-turn.by")
                Text(message.text).scaledFont(16).foregroundColor(Theme.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .textSelection(.enabled)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("voice-turn")
        } else {
            VStack(alignment: .trailing, spacing: 4) {
                SaidInCall()
                HStack {
                    Spacer(minLength: 48)
                    Text(message.text).scaledFont(15).foregroundColor(.white)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                        .background(Theme.brand)
                        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                        .textSelection(.enabled)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("said-turn")
        }
    }
}

/// The mark on every turn said in a call, the person's and the voice's alike (`voice.turn.said_in_call`).
struct SaidInCall: View {
    var body: some View {
        // Text only, 11 semibold, as the frame's `.said`.
        Text(Words.Voice.Turn.saidInCall)
            .scaledFont(11, weight: .semibold).foregroundColor(Theme.dim)
            .accessibilityIdentifier("said-in-call")
    }
}
