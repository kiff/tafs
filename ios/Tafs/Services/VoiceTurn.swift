import Foundation

/// Voice mode's turns in a taf's chat (docs/ios-app.md › Voice mode), as a state machine with no device in it: events in,
/// what to do out. `VoiceMode` runs it with the device's recognizer and voice, and its tests run it alone.
///
/// Voice is never a way to approve anything. What it can send is a message to a taf, and only after the app has read it
/// back and heard "send" or "yes":
/// - The mic opens only on a tap, closes after `idleLimit` with nothing said, and closes when the app goes to the
///   background, unless CarPlay is connected.
/// - What's heard is read back in the app's own words; only "send" or "yes", while that read-back is waiting, sends it.
///   Silence, a timeout or anything else discards it. A taf's reply that says "say yes" can't send anything, since a reply
///   is never a read-back.
/// - Words only Coach can act on (a new taf, a Card, connecting an app) are kept, unsent, for Coach's box on the screen.
/// - A reply is spoken a sentence at a time as it streams, with a quiet working sound while there's nothing to say.
/// - On the phone, any speech over a reply stops it; in the car, only "stop" and "skip" do.
struct VoiceTurn {
    enum Place: Equatable { case phone, car }

    enum State: Equatable {
        case off
        /// The mic is open for the person's words.
        case listening
        /// The app is reading `words` back; the mic is closed until it's done.
        case readingBack(String)
        /// The read-back is done and the mic waits for "send" or "yes" about `words`.
        case confirming(String)
        /// Sent; the taf's reply hasn't started.
        case waiting
        /// The reply is being spoken.
        case speaking
        /// Needs you, read aloud: the call at `index` of `calls` was read, and the mic waits for what to do with it.
        case readingCalls([Call], index: Int)
    }

    /// A held call as voice reads it: its taf and what it asks, the amount already taken out (`WatchRelay.withoutAmount`).
    struct Call: Equatable {
        let id: String
        let taf: String
        let asks: String
        /// When the hold lapses: a reminder is set no later than this.
        var lapses: Date = .distantFuture
    }

    /// How setting a reminder went: set for an hour, set for just before the call lapses, or not set (tafs's alerts are
    /// off, or the call lapses too soon to remind).
    enum Reminder: Equatable { case inAnHour, beforeItLapses, notSet }

    /// How a send ended: it went, it didn't, or tafs cloud refused spoken words that would answer a question gating an
    /// action (409 `needs_your_phone`), so nothing was sent.
    enum Sent: Equatable {
        case sent, failed, needsPhone
        /// In the car, the phone hasn't been unlocked since it connected: nothing was sent.
        case locked
    }

    enum Event: Equatable {
        /// The headphones button.
        case tap
        /// A whole utterance, at a pause.
        case heard(String)
        /// The read-back's words and sound are done.
        case readBackDone
        /// `confirmLimit` passed with nothing said after the read-back.
        case confirmTimedOut
        /// `idleLimit` passed with nothing said while listening.
        case idle
        /// How the send ended.
        case sent(Sent)
        /// The reply so far, and whether it has ended.
        case reply(String, ended: Bool)
        /// Everything handed to the voice has been said.
        case spokenAll
        /// Needs you's held calls, as the app holds them, after `.readNeedsYou`.
        case needsYou([Call])
        /// The call being read has been said: the mic opens for what to do with it, never while it's being read.
        case callRead
        /// How the reminder asked for went.
        case reminded(Reminder)
        /// The app went to the background; `carPlay` when a car is connected.
        case background(carPlay: Bool)
    }

    enum Line: Equatable {
        /// "Send to {taf}: {words}?"
        case readBack(String)
        /// "Not sent."
        case notSent
        /// "I'll keep that for your screen."
        case keptForScreen
        /// "Couldn't send. It's in the box."
        case sendFailed
        /// "Needs your phone." A held call's approving word, or an answer tafs cloud refused because it gates an action.
        case needsPhone
        /// "Unlock your phone to send." In the car, until the phone is unlocked since it connected.
        case unlockToSend
        /// "Nothing needs you."
        case nothingWaits
        /// "{count} calls need you." before the first.
        case callsWaiting(Int)
        /// "{taf}: {asks}. Hold it, or remind me later?"
        case call(Call)
        /// "Left waiting."
        case leftWaiting
        /// "I'll remind you in an hour."
        case reminderSet
        /// "I'll remind you before it lapses."
        case reminderBeforeLapse
        /// "Alerts are off for tafs, so I can't remind you. Left waiting."
        case reminderOff
        /// "That's all."
        case thatsAll
    }

    enum Action: Equatable {
        case openMic, closeMic
        case say(Line)
        case speak([String])
        case stopSpeaking
        case workingSound(Bool)
        case send(String)
        /// Kept unsent in Coach's box on the screen; it never sends itself.
        case keepForCoach(String)
        /// Ask the app for Needs you's held calls; it answers with `.needsYou`.
        case readNeedsYou
        /// A local reminder about this held call, in an hour. Nothing is sent and nothing is answered.
        case remind(Call)
    }

    static let idleLimit: TimeInterval = 30
    static let confirmLimit: TimeInterval = 8

    let place: Place
    let language: String
    private(set) var state: State = .off
    private var sentences = VoiceSentences()
    private var replyEnded = false
    /// What the voice has been given to say in this reply, folded: an utterance inside it is the phone hearing itself.
    private var saying = ""

    init(place: Place, language: String) {
        self.place = place
        self.language = language
    }

    mutating func handle(_ event: Event) -> [Action] {
        switch (event, state) {
        case (.tap, .off):
            state = .listening
            return [.openMic]
        case (.tap, _):
            return end()

        case (.background(let carPlay), _) where state != .off:
            return carPlay ? [] : end()

        case (.idle, .listening):
            return end()

        case (.heard(let words), .listening):
            let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !words.isEmpty else { return [] }
            if VoiceWords.normalized(words) == "stop" { return end() }
            if VoiceWords.onlyCoach(words, language: language) {
                return [.keepForCoach(words), .say(.keptForScreen)]
            }
            if VoiceWords.asksNeedsYou(words, language: language) {
                return [.closeMic, .readNeedsYou]
            }
            state = .readingBack(words)
            return [.closeMic, .say(.readBack(words))]

        case (.readBackDone, .readingBack(let words)):
            state = .confirming(words)
            return [.openMic]

        case (.heard(let reply), .confirming(let words)):
            if VoiceWords.command(reply, in: .readBack, language: language) == .send {
                state = .waiting
                sentences = VoiceSentences()
                replyEnded = false
                saying = ""
                return [.closeMic, .send(words), .workingSound(true)]
            }
            state = .listening
            return [.say(.notSent)]
        case (.confirmTimedOut, .confirming):
            state = .listening
            return [.say(.notSent)]

        case (.sent(.failed), .waiting):
            state = .listening
            return [.workingSound(false), .say(.sendFailed), .openMic]
        case (.sent(.needsPhone), .waiting):
            state = .listening
            return [.workingSound(false), .say(.needsPhone), .openMic]
        case (.sent(.locked), .waiting):
            state = .listening
            return [.workingSound(false), .say(.unlockToSend), .openMic]
        case (.sent(.sent), _):
            return []

        case (.reply(let text, let ended), .waiting), (.reply(let text, let ended), .speaking):
            replyEnded = ended
            let now = ended ? sentences.finish(text) : sentences.feed(text)
            guard !now.isEmpty else {
                if ended, state == .waiting { return listenAgain() }
                return []
            }
            var out: [Action] = []
            if state == .waiting {
                out.append(.workingSound(false))
                if place == .phone { out.append(.openMic) }
            }
            state = .speaking
            saying += " " + now.map(VoiceWords.normalized).joined(separator: " ")
            out.append(.speak(now))
            return out

        case (.spokenAll, .speaking):
            if replyEnded { return listenAgain() }
            return [.workingSound(true)]

        case (.needsYou(let calls), .listening):
            guard let first = calls.first else { return [.say(.nothingWaits), .openMic] }
            state = .readingCalls(calls, index: 0)
            return [.closeMic, .say(.callsWaiting(calls.count)), .say(.call(first))]
        case (.callRead, .readingCalls):
            return [.openMic]
        case (.reminded(let how), .readingCalls(let calls, let index)):
            // Said only once it's known: a reminder that can't show is never promised.
            let line: Line
            switch how {
            case .inAnHour: line = .reminderSet
            case .beforeItLapses: line = .reminderBeforeLapse
            case .notSet: line = .reminderOff
            }
            return [.say(line)] + nextCall(calls, after: index)

        case (.heard(let words), .readingCalls(let calls, let index)):
            // On a held call, voice only leaves it waiting or sets a reminder. Approving or refusing it needs the phone.
            let call = calls[index]
            switch VoiceWords.command(words, in: .heldCall, language: language) {
            case .holdIt?: return [.closeMic, .say(.leftWaiting)] + nextCall(calls, after: index)
            case .remindLater?: return [.closeMic, .remind(call)]
            case .needsPhone?: return [.closeMic, .say(.needsPhone)]
            default:
                switch VoiceWords.command(words, in: .speaking, language: language) {
                case .stop?: return [.stopSpeaking] + end()
                case .skip?: return [.closeMic] + nextCall(calls, after: index)
                default: return []
                }
            }

        case (.heard(let words), .speaking):
            switch place {
            case .car:
                switch VoiceWords.command(words, in: .speaking, language: language) {
                case .stop?: return [.stopSpeaking] + end()
                case .skip?: return [.stopSpeaking] + listenAgain()
                default: return []
                }
            case .phone:
                // The phone hearing its own voice is never the person: ignored.
                let said = VoiceWords.normalized(words)
                if said.isEmpty || saying.contains(said) { return [] }
                // Talking over a reply stops it; the words are then a new turn of their own.
                state = .listening
                var out: [Action] = [.stopSpeaking]
                if let c = VoiceWords.command(words, in: .speaking, language: language), c == .stop || c == .skip {
                    return out
                }
                out += handle(.heard(words))
                return out
            }

        default:
            return []
        }
    }

    private mutating func nextCall(_ calls: [Call], after index: Int) -> [Action] {
        let next = index + 1
        guard next < calls.count else {
            state = .listening
            return [.say(.thatsAll), .openMic]
        }
        // The next call is read with the mic closed; `.callRead` opens it.
        state = .readingCalls(calls, index: next)
        return [.say(.call(calls[next]))]
    }

    private mutating func listenAgain() -> [Action] {
        state = .listening
        return [.workingSound(false), .openMic]
    }

    private mutating func end() -> [Action] {
        let was = state
        state = .off
        var out: [Action] = [.closeMic]
        if was == .speaking { out.append(.stopSpeaking) }
        if was == .waiting || was == .speaking { out.append(.workingSound(false)) }
        return out
    }
}
