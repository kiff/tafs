import AVFoundation
import AudioToolbox
import Foundation
import UIKit
import UserNotifications

/// Voice mode in a taf's chat (docs/ios-app.md › Voice mode): talk to a taf hands-free and hear its reply. It runs
/// `VoiceTurn` with the device's own recognizer (`DeviceSpeech`, on the device only, no server fallback) and the device's
/// own voice (`AVSpeechSynthesizer`). Only the words, once read back and confirmed, leave the phone, as the chat's normal
/// message. No audio is sent or kept, and no transcript beyond what the chat shows.
///
/// Behind `on`, off in every build until iOS 1.3. Voice works with tafs only, never Coach, and never approves anything.
@MainActor
final class VoiceMode: NSObject, ObservableObject {
    static let on = false

    enum Shown: Equatable { case off, listening, confirming, thinking, speaking }

    @Published private(set) var shown: Shown = .off
    /// Why voice mode can't start here (no on-device recognition for the language, or no permission); nil when it can.
    @Published private(set) var blocked: String?

    private var turn: VoiceTurn
    private let engine: SpeechEngine
    private let language: Dictation.Language
    private let tafName: String
    private let send: (String) async -> VoiceTurn.Sent
    private let keepForCoach: (String) -> Void
    private let needsYou: () -> [VoiceTurn.Call]
    private let remind: (VoiceTurn.Call) -> Void
    private let voice = AVSpeechSynthesizer()
    private var queued = 0
    private var readingBack = false
    private var idleTimer: Timer?
    private var confirmTimer: Timer?
    private var tick: Timer?
    private var background: NSObjectProtocol?

    /// `send` puts the words in the taf's chat as its normal message, marked spoken, and says how it ended. `keepForCoach` leaves
    /// words only Coach can act on in Coach's box, unsent.
    init(tafName: String, language: Dictation.Language, engine: SpeechEngine = DeviceSpeech(voiceChat: true),
         send: @escaping (String) async -> VoiceTurn.Sent, keepForCoach: @escaping (String) -> Void,
         needsYou: @escaping () -> [VoiceTurn.Call] = { [] }, remind: @escaping (VoiceTurn.Call) -> Void = { _ in }) {
        self.turn = VoiceTurn(place: .phone, language: language.id)
        self.engine = engine
        self.language = language
        self.tafName = tafName
        self.send = send
        self.keepForCoach = keepForCoach
        self.needsYou = needsYou
        self.remind = remind
        super.init()
        voice.delegate = self
    }

    /// The headphones button: starts voice mode, or ends it.
    func toggle() async {
        if turn.state == .off {
            // On the device only, failing closed: a language this phone can't recognise itself doesn't start.
            if let why = await engine.authorize() { blocked = why; return }
            if let why = engine.unavailable(language) { blocked = why; return }
            blocked = nil
            background = NotificationCenter.default.addObserver(
                forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.run(.background(carPlay: false)) }
            }
        }
        run(.tap)
    }

    /// The taf's reply so far, as the chat holds it, and whether it has ended.
    func reply(_ text: String, ended: Bool) {
        run(.reply(text, ended: ended))
    }

    private func run(_ event: VoiceTurn.Event) {
        for action in turn.handle(event) { perform(action) }
        shown = switch turn.state {
        case .off: .off
        case .listening: .listening
        case .readingBack, .confirming: .confirming
        case .waiting: .thinking
        case .speaking, .readingCalls: .speaking
        }
        if turn.state == .off, let background {
            NotificationCenter.default.removeObserver(background)
            self.background = nil
        }
    }

    private func perform(_ action: VoiceTurn.Action) {
        switch action {
        case .openMic: openMic()
        case .closeMic: closeMic()
        case .say(let line): say(line)
        case .speak(let sentences): sentences.forEach(speak)
        case .stopSpeaking:
            voice.stopSpeaking(at: .immediate)
            queued = 0
        case .workingSound(let on): working(on)
        case .send(let words):
            Task {
                let went = await send(words)
                run(.sent(went))
            }
        case .keepForCoach(let words): keepForCoach(words)
        case .readNeedsYou: run(.needsYou(needsYou()))
        case .remind(let call): remind(call)
        }
    }

    // MARK: The microphone

    private func openMic() {
        engine.stop()
        do {
            try engine.start(language: language, hints: [tafName], onText: { [weak self] heard, done in
                Task { @MainActor in self?.heard(heard, done: done) }
            }, onLevel: { _ in }, onEnd: { _ in })
        } catch {
            blocked = Words.Voice.dictationCouldNotStart(why: error.localizedDescription)
            run(.tap)
            return
        }
        restartIdle()
        if case .confirming = turn.state { restartConfirm() }
    }

    private func closeMic() {
        engine.stop()
        idleTimer?.invalidate()
        confirmTimer?.invalidate()
        if turn.state == .off { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }

    private func heard(_ text: String, done: Bool) {
        restartIdle()
        guard done else { return }
        confirmTimer?.invalidate()
        run(.heard(text))
    }

    private func restartIdle() {
        idleTimer?.invalidate()
        idleTimer = Timer.scheduledTimer(withTimeInterval: VoiceTurn.idleLimit, repeats: false) { [weak self] _ in
            Task { @MainActor in self?.run(.idle) }
        }
    }

    private func restartConfirm() {
        confirmTimer?.invalidate()
        confirmTimer = Timer.scheduledTimer(withTimeInterval: VoiceTurn.confirmLimit, repeats: false) { [weak self] _ in
            Task { @MainActor in self?.run(.confirmTimedOut) }
        }
    }

    // MARK: The device's voice

    private func say(_ line: VoiceTurn.Line) {
        switch line {
        case .readBack(let words):
            // The app's own read-back: a distinct sound, then its fixed words. Only a "send" or "yes" after it sends.
            AudioServicesPlaySystemSound(Self.readBackSound)
            readingBack = true
            speak(Words.VoiceMode.readBack(taf: tafName, words: words))
        case .notSent: speak(Words.VoiceMode.notSent)
        case .keptForScreen: speak(Words.VoiceMode.keptForScreen)
        case .sendFailed: speak(Words.VoiceMode.sendFailed)
        case .needsPhone: speak(Words.VoiceMode.needsYourPhone)
        case .nothingWaits: speak(Words.VoiceMode.nothingWaits)
        case .callsWaiting(let count): speak(Words.VoiceMode.callsWaiting(count: count))
        case .call(let call): speak(Words.VoiceMode.call(taf: call.taf, asks: call.asks))
        case .leftWaiting: speak(Words.VoiceMode.leftWaiting)
        case .reminderSet: speak(Words.VoiceMode.reminderSet)
        case .thatsAll: speak(Words.VoiceMode.thatsAll)
        }
    }

    private func speak(_ text: String) {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: language.id)
        queued += 1
        voice.speak(utterance)
    }

    private func spoke() {
        queued = max(0, queued - 1)
        guard queued == 0 else { return }
        if readingBack {
            readingBack = false
            run(.readBackDone)
        } else if turn.state == .speaking {
            run(.spokenAll)
        } else if case .readingCalls = turn.state {
            run(.callRead)
        }
    }

    /// A quiet tick while the taf works and nothing is being said, so silence doesn't read as a failure.
    private func working(_ on: Bool) {
        tick?.invalidate()
        tick = nil
        guard on else { return }
        tick = Timer.scheduledTimer(withTimeInterval: 1.6, repeats: true) { _ in
            AudioServicesPlaySystemSound(Self.tickSound)
        }
    }

    /// "Remind me later" on a held call: a local alert in an hour, with the taf's name and no amount, which opens Needs
    /// you. Nothing is sent and the call isn't answered.
    static func remindLater(_ call: VoiceTurn.Call, after: TimeInterval = 3600) {
        let content = UNMutableNotificationContent()
        content.title = call.taf
        content.body = Words.VoiceMode.reminder
        content.sound = .default
        content.userInfo = ["open": "needs-you"]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: after, repeats: false)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "voice-remind-" + call.id, content: content, trigger: trigger))
    }

    private static let readBackSound: SystemSoundID = 1113
    private static let tickSound: SystemSoundID = 1104
}

extension VoiceMode: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.spoke() }
    }
}
