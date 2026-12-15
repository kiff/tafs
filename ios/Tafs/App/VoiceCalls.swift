import Foundation

/// Voice calls with a taf (docs/voice.md), beside the app model as Dictation is. The app asks tafs cloud and draws what
/// it says: whether calls are on, consent A and its yes, the start and its refusals; the relay runs the call. Consent A
/// is asked only for words drawn whole, and a yes names the version and hash drawn. Every end, a withdrawn consent and a
/// sign-out hang up. A call starts with tafs cloud's id for the taf, as the chat's reads send it, never the KIFF agent
/// the app keys a taf by.
@MainActor
final class VoiceCalls: ObservableObject {
    /// tafs cloud's voice read: whether calls are on, consent A as given, and its words.
    @Published private(set) var read: VoiceConsentRead?
    /// Consent A asked for, for a taf's call (its tafs cloud id) or from Account.
    @Published private(set) var asking: Asking?
    @Published private(set) var busy = false
    /// tafs cloud's words for a refusal, or the app's own for the microphone; shown above the message box of the taf
    /// it's about (`errorTaf`, its tafs cloud id), or in Account when that's nil, never on another taf's chat.
    @Published private(set) var error: String?
    @Published private(set) var errorTaf: String?
    /// The call on screen: its taf's name and its state, until it's closed.
    @Published private(set) var call: Call?
    /// The call made small (`design/voice-f-mockup`, "During the call, made small"): the call bar over its taf's chat in
    /// place of the call screen, and the call goes on. False opens the call screen again.
    @Published private(set) var small = false
    /// Mute, from the call bar or the call screen: the microphone sends silence until Unmute, and the call goes on.
    @Published private(set) var muted = false
    /// When the call opened (its first state from the relay): the call bar's time counts from it.
    @Published private(set) var openedAt: Date?

    enum Asking: Equatable {
        case taf(cloudID: String, name: String)
        case account
    }

    struct Call: Equatable {
        let cloudID: String
        let name: String
        var state: VoiceCallState
    }

    private let cloud: () -> TafsCloud
    private let dialer: @MainActor () -> VoiceDialer
    private let audio: @MainActor () -> VoiceAudio
    private let microphone: () async -> Bool
    private let language: () -> String
    private var session: VoiceSession?
    /// Which account's calls these are: a sign-out moves it on, so an answer that comes back after it (a start, a yes, a
    /// read) is dropped, never opened or kept for the next person.
    private var generation = 0
    /// Told once a call is over, with its taf's tafs cloud id: the words of the call are that taf's chat messages, so
    /// the app reads its chat again then, as Windows, Linux and Android do, and doesn't wait for the next read.
    var onEnded: ((String) -> Void)?
    /// Told each time the call sends the taf a message, with its taf's tafs cloud id: its words and the run it starts are
    /// in the chat now, so the chat under the call bar is read again as they come, as Android's.
    var onSent: ((String) -> Void)?
    /// How many of this call's sends the chat was told about.
    private var sentTold = 0
    /// Whether the app is on screen (the app's scene phase): a start that lands while it's away opens no microphone, as
    /// Android's `onScreen`. No call runs unseen.
    var onScreen = true
    /// The call is the car's (`CarScene`): the car's screen is where the person sees it, so it opens with the phone away.
    private(set) var car: VoiceCar?

    init(cloud: @escaping () -> TafsCloud, dialer: @escaping @MainActor () -> VoiceDialer = { URLSessionVoiceDialer() },
         audio: @escaping @MainActor () -> VoiceAudio = { PhoneVoiceAudio() }, microphone: @escaping () async -> Bool = { await PhoneVoiceAudio.microphoneAllowed() },
         language: @escaping () -> String = { Words.locale.identifier.replacingOccurrences(of: "_", with: "-") }) {
        self.cloud = cloud
        self.dialer = dialer
        self.audio = audio
        self.microphone = microphone
        self.language = language
        #if !targetEnvironment(macCatalyst)
        // The Live Activity's Mute and End act on this call, in the app (`CallMuteIntent`, `CallEndIntent`).
        CallActivityControl.mute = { [weak self] on in self?.mute(on) }
        CallActivityControl.end = { [weak self] in self?.hangUp(); self?.close() }
        #endif
    }

    /// The call's Live Activity on the lock screen and in the Dynamic Island, kept in line with the call.
    let activity = CallLiveActivity()

    /// Talk shows only where tafs cloud turned calls on, and consent A is given or can be drawn whole.
    var talkable: Bool { guard let read, read.on else { return false }; return read.given || read.drawable }

    /// Reads whether calls are on and consent A, as tafs cloud serves it in the person's language. A failed read keeps
    /// what was read before.
    func load() async {
        let gen = generation
        guard let read = try? await cloud().voiceConsent(), gen == generation else { return }
        self.read = read
    }

    /// Talk on a taf's chat: consent A first if it isn't given for the words in force, and only then the microphone and the
    /// call, so the system's microphone prompt never comes before consent A (as Android's). `cloudID` is tafs cloud's id for
    /// the taf; Coach's chat has no Talk.
    func talk(cloudID: String, name: String, car: VoiceCar? = nil) async {
        // Talk's state not read yet: the car can open the app, and tap, before any chat on the phone read it. Read it first,
        // so a tap there isn't lost; a read that fails leaves `read` nil, and the caller says so.
        if read == nil, !busy, call == nil { await load() }
        guard !busy, call == nil, let read, read.on else { return }
        self.car = car
        error = nil
        errorTaf = cloudID
        if read.given {
            await callWithMicrophone(cloudID: cloudID, name: name)
        } else if read.drawable {
            asking = .taf(cloudID: cloudID, name: name)
        }
    }

    /// Consent A given: the microphone, asked for the first time here, then the call. A refused microphone starts nothing.
    private func callWithMicrophone(cloudID: String, name: String) async {
        let gen = generation
        let allowed = await microphone()
        guard gen == generation else { return }
        guard allowed else {
            error = Words.Voice.Call.micRefused
            errorTaf = cloudID
            return
        }
        await start(cloudID: cloudID, name: name)
    }

    /// Account's switch turned on: consent A asked there, with no call after it.
    func askFromAccount() {
        guard !busy, let read, read.on, !read.given, read.drawable else { return }
        error = nil
        errorTaf = nil
        asking = .account
    }

    /// Allow: the yes names the version and hash of the words drawn. A taf asked for is called once consent A is given.
    func allow() async {
        guard !busy, let read, read.drawable else { return }
        let words = read.words
        let asked = asking
        busy = true
        error = nil
        if case .taf(let cloudID, _)? = asked { errorTaf = cloudID } else { errorTaf = nil }
        let gen = generation
        do {
            let now = try await cloud().giveVoiceConsent(version: words.version, sha256: words.sha256)
            guard gen == generation else { return }
            self.read = now
            asking = nil
            busy = false
            if now.given, case .taf(let cloudID, let name)? = asked { await callWithMicrophone(cloudID: cloudID, name: name) }
        } catch let refused as TafsCloud.CloudError {
            guard gen == generation else { return }
            busy = false
            // Words that changed since come back to be read again, never a yes to words not drawn.
            if refused.code == VoiceRefusal.consentChanged { await load() }
            error = refused.line ?? refused.words ?? refused.message
        } catch {
            guard gen == generation else { return }
            busy = false
            self.error = error.localizedDescription
        }
    }

    /// Not now: the sheet goes, nothing is sent.
    func notNow() {
        asking = nil
        error = nil
    }

    /// Account's switch off: consent A withdrawn at tafs cloud, which ends an open call; this phone hangs up too.
    func withdraw() async {
        guard !busy else { return }
        hangUp()
        busy = true
        error = nil
        errorTaf = nil
        let gen = generation
        do {
            let now = try await cloud().withdrawVoiceConsent()
            guard gen == generation else { return }
            read = now
        } catch let refused as TafsCloud.CloudError {
            guard gen == generation else { return }
            error = refused.line ?? refused.words ?? refused.message
        } catch {
            guard gen == generation else { return }
            self.error = error.localizedDescription
        }
        busy = false
    }

    /// The person's tap during a call: cancels a send in its window, or stops the run.
    func stop() { session?.stop() }

    /// Makes the call small (the chevron at the top of the call screen), or opens the call screen again (a tap on the bar).
    /// A call that's over is never made small: its screen closes.
    func makeSmall(_ on: Bool) {
        guard let call, !call.state.over else { return }
        small = on
    }

    /// Mute or Unmute, from the call bar or the call screen (the screenshots' sample has no session: only the state flips).
    func mute(_ on: Bool) {
        guard let call, !call.state.over else { return }
        session?.mute(on)
        muted = on
        activity.show(self)
    }

    /// The nudge answered on screen: Keep going, or no more nudges this call.
    func keepGoing() {
        guard let call, !call.state.over else { return }
        session?.keepGoing()
    }

    func remindersOff() {
        guard let call, !call.state.over else { return }
        session?.remindersOff()
    }

    /// The person's hang-up, or leaving the call.
    func hangUp() {
        hungUp = true
        // tafs cloud ends the person's own open call too, whatever the relay heard: a socket that went while the app was
        // away, or an app iPadOS ended while its Live Activity stayed, never leaves the call open on the account.
        // Only for a call this process holds: tafs cloud's End names no call yet, so one sent for a stale Live Activity
        // could end the person's live call on another device. A call left by a process that's gone is ended by the relay
        // once its app goes quiet (`app_quiet`).
        if session != nil || call != nil { endOnCloud(call: startedCall) }
        if let session { session.hangUp(); return }
        // No session (the app was started again under the call's Live Activity): its Live Activity goes too.
        if call == nil { activity.end() }
        // The screenshots' sample has no session to say the call is over: it ends here, by the same path as a relay's end.
        guard Screenshots.voice, let call, !call.state.over else { return }
        var state = call.state
        state.phase = .ended
        changed(state, cloudID: call.cloudID)
    }

    /// The person hung up this call: its end closes the screen with no line, since they chose it.
    private var hungUp = false

    /// Every change of the call on screen, from its session (or the screenshots' sample). Once it's over, the app is told
    /// (`onEnded`), and a call that ended without the person hanging up (the relay ended it, the line went, the
    /// microphone was refused) closes its screen by itself and says why above the chat's box: the person is back in the
    /// chat, with Talk to tap again, never left on a dead call with End call.
    func changed(_ state: VoiceCallState, cloudID: String) {
        guard call?.cloudID == cloudID else { return }
        let wasOver = call?.state.over == true
        call?.state = state
        if openedAt == nil, state.phase == .open { openedAt = Date() }
        activity.show(self)
        if !state.over, state.sent.count > sentTold {
            sentTold = state.sent.count
            onSent?(cloudID)
        }
        guard state.over, !wasOver else { return }
        onEnded?(cloudID)
        if !hungUp {
            error = state.stateWords
            errorTaf = cloudID
        }
        close()
    }

    /// The call screen closes once the call is over.
    func close() {
        guard let call, call.state.over else { return }
        session = nil
        self.call = nil
        activity.end()
        hungUp = false
        small = false
        muted = false
        openedAt = nil
        sentTold = 0
    }

    /// Ends the person's own open call on tafs cloud: the one this process started (`call`, the id its start answered), so a
    /// late End ends nothing when another call is open by then, here or on another device. The next start here also waits
    /// for it (`start`).
    func endOnCloud(call: String? = nil) {
        let cloud = cloud
        let before = ending
        ending = Task { await before?.value; _ = try? await cloud().endVoice(call: call) }
    }

    /// The id tafs cloud's start answered for this process's call, for End to name.
    private var startedCall: String?

    /// The End on its way to tafs cloud, if any.
    private var ending: Task<Void, Never>?

    /// At each launch of the window: a call's Live Activity left by a process that's gone ends. Its call isn't ended on
    /// tafs cloud from here: End names no call yet, so it could end the person's live call on another device, and the
    /// relay ends a call whose app went quiet by itself. Never while this process holds a call: a window connected again
    /// mid-call (the call keeps the process alive in the background) leaves the live call and its Live Activity alone.
    func endLeftovers(_ leftovers: () async -> Bool = { await CallLiveActivity.endLeftovers() }) async {
        guard call == nil, session == nil else { return }
        _ = await leftovers()
    }

    /// Clears a refusal shown above the box.
    func clearError() { error = nil; errorTaf = nil }

    /// Signed out, or another account: hang up, and nothing of the account stays.
    func signedOut() {
        generation += 1
        session?.hangUp()
        session = nil
        read = nil
        asking = nil
        busy = false
        error = nil
        errorTaf = nil
        call = nil
        activity.end()
        small = false
        muted = false
        openedAt = nil
        sentTold = 0
    }

    /// The screenshots' sample (`Screenshots.voice`): calls on and consent A given, and with `call`, a call to `name` that's
    /// listening, with the start's minutes. Nothing is read or sent; the socket is never opened.
    func sample(name: String, call: Bool) {
        guard Screenshots.voice else { return }
        read = VoiceConsentRead(on: true, consent: .init(version: "1"), versionInForce: "1")
        // Once per launch: the chat opens again whenever the call screen closes over it, and a call the server ended
        // never comes back (the end test's Talk, drawn again).
        guard call, self.call == nil, !sampled else { return }
        sampled = true
        var state = VoiceCallState(phase: .open, state: "listening", includedSecondsLeft: 600)
        // The person's words heard and the voice's note, from the sample's own lines, so the note's label shows.
        state.heard = Words.Sample.Chat.question
        state.note = Words.Sample.Support.nextStep
        self.call = Call(cloudID: "", name: name, state: state)
        // The call bar's sample: made small, a minute in, and muted with `-muted YES`.
        openedAt = Date().addingTimeInterval(-58)
        small = Screenshots.small
        muted = Screenshots.muted
    }

    /// Whether the sample's call was made this launch.
    private var sampled = false

    /// `-callEnds YES`: the server ends the sample's call, through the same path as the relay's end, when the UI test says
    /// so (`voice-call.server-ends`), never on a clock: a slow simulator would end it before the test ever saw the call.
    func sampleServerEnds() {
        guard Screenshots.callEnds, var state = call?.state else { return }
        state.phase = .ended
        changed(state, cloudID: "")
    }

    private func start(cloudID: String, name: String) async {
        guard !cloudID.isEmpty else { return }
        busy = true
        error = nil
        errorTaf = cloudID
        let gen = generation
        // An End still on its way ends the last call first, never this one.
        if let ending { await ending.value; self.ending = nil }
        guard gen == generation else { busy = false; return }
        let started: VoiceStart
        do {
            started = try await cloud().startVoice(cloudID: cloudID, lang: language(), car: car)
        } catch let refused as TafsCloud.CloudError {
            guard gen == generation else { return }
            busy = false
            if refused.code == VoiceRefusal.consentA {
                // Consent A no longer in force: read it again, and ask for it before any call.
                await load()
                if read?.drawable == true { asking = .taf(cloudID: cloudID, name: name) }
            }
            // tafs cloud's `line`, in the app's language (docs/voice.md); a tafs cloud from before it sent its message.
            error = refused.line ?? refused.words ?? refused.message
            return
        } catch {
            guard gen == generation else { return }
            busy = false
            self.error = error.localizedDescription
            return
        }
        // Signed out, or another account, while the start was on its way: its call is never opened.
        guard gen == generation else { return }
        busy = false
        // Left the screen while the start was on its way: nothing is opened, so no microphone runs unseen.
        guard onScreen || car != nil, started.openable else { return }
        CarLately.note(cloudID)
        let callAudio = audio()
        // From the car: the car's microphone and speakers, and other audio lowered while it runs.
        callAudio.inCar(car != nil)
        let session = VoiceSession(start: started, dialer: dialer(), audio: callAudio)
        self.session = session
        call = Call(cloudID: cloudID, name: name, state: session.state)
        startedCall = started.call.isEmpty ? nil : started.call
        hungUp = false
        small = false
        muted = false
        openedAt = nil
        sentTold = 0
        session.onChange = { [weak self] state in self?.changed(state, cloudID: cloudID) }
        session.open()
    }
}
