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
    /// A constant, so any test or view may read it, on or off the main actor.
    nonisolated static let on = false

    enum Shown: Equatable { case off, listening, confirming, thinking, speaking }

    @Published private(set) var shown: Shown = .off
    /// Why voice mode can't start here (no on-device recognition for the language, or no permission); nil when it can.
    @Published private(set) var blocked: String?

    private var turn: VoiceTurn
    private let place: VoiceTurn.Place
    private let engine: SpeechEngine
    private let language: Dictation.Language
    private let tafName: String
    private let send: (String) async -> VoiceTurn.Sent
    private let keepForCoach: (String) -> Void
    private let needsYou: () -> [VoiceTurn.Call]
    private let remind: (VoiceTurn.Call) async -> VoiceTurn.Reminder
    private let voice = AVSpeechSynthesizer()
    private var queued = 0
    private var readingBack = false
    private var idleTimer: Timer?
    private var confirmTimer: Timer?
    private var tick: Timer?
    private var background: NSObjectProtocol?

    /// `send` puts the words in the taf's chat as its normal message, marked spoken, and says how it ended. `keepForCoach` leaves
    /// words only Coach can act on in Coach's box, unsent.
    init(tafName: String, language: Dictation.Language, place: VoiceTurn.Place = .phone,
         engine: SpeechEngine = DeviceSpeech(voiceChat: true),
         send: @escaping (String) async -> VoiceTurn.Sent, keepForCoach: @escaping (String) -> Void,
         needsYou: @escaping () -> [VoiceTurn.Call] = { [] },
         remind: @escaping (VoiceTurn.Call) async -> VoiceTurn.Reminder = { _ in .notSet }) {
        self.turn = VoiceTurn(place: place, language: language.id)
        self.place = place
        self.engine = engine
        self.language = language
        self.tafName = tafName
        self.send = send
        self.keepForCoach = keepForCoach
        self.needsYou = needsYou
        self.remind = remind
        super.init()
        voice.delegate = self
        if let demo = Screenshots.voiceDemo { shown = demo }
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

    /// Reads these held calls aloud, as "What needs me?" does: in the car, a tap on one in Needs you.
    func read(_ calls: [VoiceTurn.Call]) {
        if turn.state == .off { run(.tap) }
        run(.needsYou(calls))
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
        case .speak(let sentences):
            // In the car, passengers hear it: the taf's words go without their amounts, as the watch keeps them.
            sentences.map { place == .car ? WatchAmount.strip($0) : $0 }.filter { !$0.isEmpty }.forEach(speak)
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
        case .remind(let call):
            Task {
                let how = await remind(call)
                run(.reminded(how))
            }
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
            // In the car the words aren't read back aloud to passengers: only that there's a message to send.
            AudioServicesPlaySystemSound(Self.readBackSound)
            readingBack = true
            speak(place == .car ? Words.VoiceMode.readBackCar(taf: tafName) : Words.VoiceMode.readBack(taf: tafName, words: words))
        case .notSent: speak(Words.VoiceMode.notSent)
        case .keptForScreen: speak(Words.VoiceMode.keptForScreen)
        case .sendFailed: speak(Words.VoiceMode.sendFailed)
        case .needsPhone: speak(Words.VoiceMode.needsYourPhone)
        case .unlockToSend: speak(Words.VoiceMode.unlockToSend)
        case .nothingWaits: speak(Words.VoiceMode.nothingWaits)
        case .callsWaiting(let count): speak(Words.VoiceMode.callsWaiting(count: count))
        case .call(let call): speak(Words.VoiceMode.call(taf: call.taf, asks: call.asks))
        case .leftWaiting: speak(Words.VoiceMode.leftWaiting)
        case .reminderSet: speak(Words.VoiceMode.reminderSet)
        case .reminderBeforeLapse: speak(Words.VoiceMode.reminderBeforeLapse)
        case .reminderOff: speak(Words.VoiceMode.reminderOff)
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

    /// "Remind me later" on a held call: a local alert, only when tafs's alerts can show, in an hour or a few minutes before
    /// the call lapses, whichever is first, with the taf's name and no amount, opening Needs you. Nothing is sent and the
    /// call isn't answered. Its words stay true if the call has left Needs you by then; `dropReminders` also takes it away
    /// when it does.
    static func remindLater(_ call: VoiceTurn.Call, now: Date = Date()) async -> VoiceTurn.Reminder {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return .notSet }
        let (after, how) = reminderDelay(lapses: call.lapses, now: now)
        guard let after else { return .notSet }
        let content = UNMutableNotificationContent()
        content.title = call.taf
        content.body = Words.VoiceMode.reminder
        content.sound = .default
        content.userInfo = ["open": "needs-you"]
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: after, repeats: false)
        do {
            try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: reminderPrefix + call.id, content: content, trigger: trigger))
        } catch {
            return .notSet
        }
        return how
    }

    /// When to remind: in an hour, or 5 minutes before the call lapses when that's sooner; none when it lapses within 10
    /// minutes, too soon for a reminder to help.
    nonisolated static func reminderDelay(lapses: Date, now: Date) -> (TimeInterval?, VoiceTurn.Reminder) {
        let left = lapses.timeIntervalSince(now)
        if left >= 3600 + 300 { return (3600, .inAnHour) }
        if left >= 600 { return (left - 300, .beforeItLapses) }
        return (nil, .notSet)
    }

    /// Takes away the reminders of calls no longer in Needs you (answered, refused or lapsed), so none arrives for a call
    /// that's gone while the app has run since.
    /// Nonisolated: the notification centre answers on its own thread, and a closure made on the main actor would stop the
    /// app there (Swift 6).
    nonisolated static func dropReminders(keeping held: Set<String>) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { requests in
            let gone = requests.map(\.identifier).filter { $0.hasPrefix(reminderPrefix) && !held.contains(String($0.dropFirst(reminderPrefix.count))) }
            if !gone.isEmpty { center.removePendingNotificationRequests(withIdentifiers: gone) }
        }
    }

    nonisolated static let reminderPrefix = "voice-remind-"

    private static let readBackSound: SystemSoundID = 1113
    private static let tickSound: SystemSoundID = 1104
}

extension VoiceMode: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.spoke() }
    }
}
