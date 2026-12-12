import SwiftUI

/// Talk (docs/voice.md, `design/voice-f-mockup`): the 56-point mascot button floating over the chat's foot at its end side,
/// above the message box, with a visible "Talk" under it, since the mic in the box stays dictation. Its face is always the
/// Calling still, cut out over a soft surface that reads in both themes, floating slowly: never the taf's state, no rings and
/// no bounce. Shown only on a taf's chat, never Coach's, once tafs cloud says calls
/// are on and consent A is given or can be drawn whole. A tap asks for the microphone, then consent A if it isn't given,
/// then opens the call, where the mascot is Calling, with tafs cloud's id for the taf.
struct TalkButton: View {
    @ObservedObject var voice: VoiceCalls
    /// tafs cloud's id for the taf, as its chat's reads send it.
    let cloudID: String
    let name: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// The mockup's slow float (3 points up and down over 4 s), still under Reduce Motion.
    @State private var floating = false

    var body: some View {
        // Hidden while a call is on: the call bar or the call screen stands in its place (the mockup's "During the call, made
        // small"). Read here, where the calls are watched, so Talk is back the moment a call ends.
        if voice.talkable, voice.call == nil {
            Button {
                Task { await voice.talk(cloudID: cloudID, name: name) }
            } label: {
                VStack(spacing: 3) {
                    Image("mascot-calling").resizable().scaledToFit()
                        .frame(width: MascotTiming.buttonFace, height: MascotTiming.buttonFace)
                        .offset(y: floating && !reduceMotion ? -3 : 0)
                        .animation(reduceMotion ? nil : .easeInOut(duration: MascotTiming.floatPeriod / 2).repeatForever(autoreverses: true), value: floating)
                        .onAppear { floating = true }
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
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: Binding(get: { voice.asking != nil }, set: { shown in if !shown { voice.notNow() } })) {
                VoiceConsentSheet(voice: voice)
            }
            // The call screen, unless the call is made small (the call bar over its chat stands in for it). Made small is
            // never a hang-up: only a screen closed some other way ends the call.
            .fullScreenCover(isPresented: Binding(get: { voice.call != nil && !voice.small },
                                                  set: { shown in if !shown, !voice.small { voice.hangUp(); voice.close() } })) {
                VoiceCallScreen(voice: voice)
            }
            // Made small, the call screen isn't up to end a call when the app leaves the screen: it ends here the same way,
            // so no call runs unseen.
            .onChange(of: scenePhase) { phase in
                if voice.small, VoiceCallScreen.endsCall(on: phase) { voice.hangUp(); voice.close() }
            }
    }
}

/// The call made small (`design/voice-f-mockup`, "During the call, made small"): a bar over its taf's chat, under its name,
/// with the Calling mascot, the status as on the call screen (or Muted), the call's time, Mute and End call. A tap on the bar
/// opens the call screen again, and VoiceOver names it "Open the call with {taf}". Mute is a mic in a dark circle; muted, a
/// struck-through mic in a light one, named Unmute. End call ends it, as the call screen's does.
struct VoiceCallBar: View {
    @ObservedObject var voice: VoiceCalls

    var body: some View {
        if voice.small, let call = voice.call, !call.state.over {
            let status = voice.muted ? Words.Voice.Call.muted : call.state.stateWords
            HStack(spacing: 10) {
                Button { voice.makeSmall(false) } label: {
                    HStack(spacing: 10) {
                        Image("mascot-calling").resizable().scaledToFit().frame(width: 30, height: 30)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(status).scaledFont(13, weight: .semibold).foregroundColor(VoiceCallScreen.text)
                            TimelineView(.periodic(from: Date(), by: 1)) { now in
                                Text(Self.time(since: voice.openedAt, now: now.date))
                                    .scaledFont(13).monospacedDigit().foregroundColor(VoiceCallScreen.soft)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Words.Voice.Call.barLabel(taf: call.name))
                .accessibilityValue(status)
                .accessibilityAddTraits(.isButton)
                .accessibilityIdentifier("voice-call.bar")
                Button { voice.mute(!voice.muted) } label: {
                    Image(systemName: voice.muted ? "mic.slash" : "mic").font(.system(size: 15, weight: .semibold))
                        .foregroundColor(voice.muted ? VoiceCallScreen.ground : VoiceCallScreen.text)
                        .frame(width: 34, height: 34)
                        .background(Circle().fill(voice.muted ? VoiceCallScreen.text : VoiceCallScreen.panel))
                }
                .buttonStyle(.plain)
                .frame(minWidth: 44, minHeight: 44)
                .accessibilityLabel(voice.muted ? Words.Voice.Call.unmute : Words.Voice.Call.mute)
                .accessibilityIdentifier("voice-call.mute")
                Button { voice.hangUp(); voice.close() } label: {
                    Text(Words.Voice.Call.endCall).scaledFont(13, weight: .semibold).foregroundColor(.white)
                        .padding(.horizontal, 12).frame(minHeight: 34).background(Capsule().fill(VoiceCallScreen.end))
                }
                .buttonStyle(.plain)
                .frame(minHeight: 44)
                .accessibilityIdentifier("voice-call.bar-end")
            }
            .padding(.horizontal, 12)
            .frame(minHeight: 54)
            .background(VoiceCallScreen.ground)
            .environment(\.colorScheme, .dark)
        }
    }

    /// The call's time on the bar, minutes and seconds ("0:58"), in the person's digits.
    static func time(since opened: Date?, now: Date) -> String {
        let seconds = max(0, Int(now.timeIntervalSince(opened ?? now)))
        let minutes = NumberFormatter()
        let two = NumberFormatter()
        two.minimumIntegerDigits = 2
        return (minutes.string(from: NSNumber(value: seconds / 60)) ?? "\(seconds / 60)") + ":"
            + (two.string(from: NSNumber(value: seconds % 60)) ?? "\(seconds % 60)")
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
    /// The call's raised surface: the chevron's circle and Mute's (the mockup's `.callbar .mute`).
    static let panel = Color(hex: 0x2A2E3A)

    var body: some View {
        if let call = voice.call {
            let state = call.state
            VStack(spacing: 0) {
                Text(call.name).scaledFont(18, weight: .semibold).foregroundColor(Self.text)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                    .frame(maxWidth: .infinity, minHeight: 40)
                    // Make the call small, at the start side of the taf's name (the mockup's chevron): the call bar over the
                    // chat stands in for this screen, and the call goes on. Never on a call that's over.
                    .overlay(alignment: .leading) {
                        if !state.over {
                            Button { voice.makeSmall(true) } label: {
                                Image(systemName: "chevron.down").font(.system(size: 16, weight: .semibold)).foregroundColor(Self.text)
                                    .frame(width: 40, height: 40).background(Circle().fill(Self.panel))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(Words.Voice.Call.minimize)
                            .accessibilityIdentifier("voice-call.small")
                        }
                    }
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
                // The status right under the mascot, the latest words under that. Muted from the bar, it says so, with Unmute
                // under it.
                Text(voice.muted && !state.over ? Words.Voice.Call.muted : state.stateWords)
                    .scaledFont(15, weight: .semibold).foregroundColor(Self.status)
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("voice-call.state")
                if voice.muted, !state.over {
                    Button { voice.mute(false) } label: {
                        Text(Words.Voice.Call.unmute).scaledFont(14, weight: .semibold).foregroundColor(Self.ground)
                            .padding(.horizontal, 18).frame(minHeight: 40).background(Capsule().fill(Self.text))
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 8)
                    .accessibilityIdentifier("voice-call.unmute")
                }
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
