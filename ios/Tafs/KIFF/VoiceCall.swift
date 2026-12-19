import CryptoKit
import Foundation

/// Voice calls with a taf (docs/voice.md, contracts/voice-call.json), as tafs cloud answers `GET /v1/me/voice`: whether
/// calls are `on` for this person, consent A as they gave it (none until they do), the version in force, and consent A's
/// words in the person's language with their SHA-256. The app draws the words as sent and sends the yes with the version
/// and hash it showed; tafs cloud decides whether a call may start.
struct VoiceConsentRead: Decodable, Equatable {
    var on: Bool = false
    var consent: Given? = nil
    var versionInForce: String = ""
    var words: Words = Words()

    /// Consent A as the person gave it: the version they said yes to, and when.
    struct Given: Decodable, Equatable {
        var version: String = ""
        var givenAt: String = ""
        enum CodingKeys: String, CodingKey { case version, givenAt = "given_at" }
        init(version: String = "", givenAt: String = "") { self.version = version; self.givenAt = givenAt }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            version = (try? c.decodeIfPresent(String.self, forKey: .version)) ?? ""
            givenAt = (try? c.decodeIfPresent(String.self, forKey: .givenAt)) ?? ""
        }
    }

    /// Consent A's words, in `lang`, for `version`, with their `sha256` as tafs cloud signs them.
    struct Words: Decodable, Equatable {
        var lang: String = ""
        var version: String = ""
        var title: String = ""
        var body: String = ""
        var allow: String = ""
        var notNow: String = ""
        var sha256: String = ""

        enum CodingKeys: String, CodingKey { case lang, version, title, body, allow, notNow = "not_now", sha256 }
        init(lang: String = "", version: String = "", title: String = "", body: String = "", allow: String = "", notNow: String = "", sha256: String = "") {
            (self.lang, self.version, self.title, self.body, self.allow, self.notNow, self.sha256) = (lang, version, title, body, allow, notNow, sha256)
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            func s(_ k: CodingKeys) -> String { (try? c.decodeIfPresent(String.self, forKey: k)) ?? "" }
            (lang, version, title, body, allow, notNow, sha256) = (s(.lang), s(.version), s(.title), s(.body), s(.allow), s(.notNow), s(.sha256))
        }

        /// The SHA-256 of the words as drawn, the way tafs cloud hashes them: `title\nbody\n[allow] [not_now]\n`, UTF-8,
        /// in lowercase hex.
        var drawnSHA256: String {
            let text = "\(title)\n\(body)\n[\(allow)] [\(notNow)]\n"
            return SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
        }
    }

    enum CodingKeys: String, CodingKey { case on, consent, versionInForce = "version_in_force", words }
    init(on: Bool = false, consent: Given? = nil, versionInForce: String = "", words: Words = Words()) {
        (self.on, self.consent, self.versionInForce, self.words) = (on, consent, versionInForce, words)
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        on = (try? c.decodeIfPresent(Bool.self, forKey: .on)) ?? false
        consent = try? c.decodeIfPresent(Given.self, forKey: .consent)
        versionInForce = (try? c.decodeIfPresent(String.self, forKey: .versionInForce)) ?? ""
        words = (try? c.decodeIfPresent(Words.self, forKey: .words)) ?? Words()
    }

    /// Consent A is given for the words in force: anything older asks again.
    var given: Bool { guard let consent, !consent.version.isEmpty else { return false }; return consent.version == versionInForce }

    /// tafs cloud sent consent A whole, for the version in force: a title, the body, Allow and Not now, and a SHA-256
    /// that is the hash of exactly those words. Without them nothing is drawn and no yes can be sent, never a blank sheet,
    /// so a yes always names the words on the screen.
    var drawable: Bool {
        // Words that draw nothing (`KIFFMapping.showsNothing`) are none, even with their hash: Allow is never on a blank sheet.
        !words.version.isEmpty && words.version == versionInForce
            && ![words.title, words.body, words.allow, words.notNow].contains(where: KIFFMapping.showsNothing)
            && words.sha256 == words.drawnSHA256
    }
}

/// A call's start, as `POST /v1/tafs/{id}/voice/session` answers it: the relay's socket (`url`), the one-time `ticket`
/// and the call's `voiceSession`, sent first on the socket (contracts/voice-call-socket.json); the call's own limit and
/// the day's seconds left, as tafs cloud counts them.
struct VoiceStart: Decodable, Equatable, CustomStringConvertible {
    var call: String = ""
    var url: String = ""
    var ticket: String = ""
    var voiceSession: String = ""
    var maxSeconds: Int = 0
    var dayLeftSeconds: Int = 0
    /// The plan's included voice seconds left this period, before this call; nil from a tafs cloud from before it.
    var includedSecondsLeft: Int? = nil
    /// The credits a minute past the included seconds; nil from a tafs cloud from before it.
    var creditsPerMinute: Int? = nil
    /// tafs cloud's sentence, in the app's language, where a call in that language may go badly; none elsewhere.
    var languageLine: String? = nil
    var expiresAt: String = ""

    enum CodingKeys: String, CodingKey {
        case call, url, ticket, voiceSession = "voice_session", maxSeconds = "max_seconds", dayLeftSeconds = "day_left_seconds"
        case includedSecondsLeft = "included_seconds_left", creditsPerMinute = "credits_per_minute", languageLine = "language_line"
        case expiresAt = "expires_at"
    }
    init(call: String = "", url: String = "", ticket: String = "", voiceSession: String = "", maxSeconds: Int = 0, dayLeftSeconds: Int = 0,
         includedSecondsLeft: Int? = nil, creditsPerMinute: Int? = nil, languageLine: String? = nil, expiresAt: String = "") {
        (self.call, self.url, self.ticket, self.voiceSession, self.maxSeconds, self.dayLeftSeconds) = (call, url, ticket, voiceSession, maxSeconds, dayLeftSeconds)
        (self.includedSecondsLeft, self.creditsPerMinute, self.languageLine, self.expiresAt) = (includedSecondsLeft, creditsPerMinute, languageLine, expiresAt)
    }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func s(_ k: CodingKeys) -> String { (try? c.decodeIfPresent(String.self, forKey: k)) ?? "" }
        func i(_ k: CodingKeys) -> Int? { try? c.decodeIfPresent(Int.self, forKey: k) }
        (call, url, ticket, voiceSession, expiresAt) = (s(.call), s(.url), s(.ticket), s(.voiceSession), s(.expiresAt))
        (maxSeconds, dayLeftSeconds) = (i(.maxSeconds) ?? 0, i(.dayLeftSeconds) ?? 0)
        (includedSecondsLeft, creditsPerMinute) = (i(.includedSecondsLeft), i(.creditsPerMinute))
        languageLine = try? c.decodeIfPresent(String.self, forKey: .languageLine)
    }

    /// Whole enough to open: a `wss://` address, a ticket, a session and a call. Anything else isn't opened.
    var openable: Bool { url.hasPrefix("wss://") && !ticket.isEmpty && !voiceSession.isEmpty && !call.isEmpty && URL(string: url) != nil }

    /// The ticket and the session are the call's credentials: never in a log line, an error or a crash report.
    var description: String {
        let host = URL(string: url)?.host ?? ""
        return "VoiceStart(call: \(call), host: \(host), maxSeconds: \(maxSeconds), dayLeftSeconds: \(dayLeftSeconds), "
            + "includedSecondsLeft: \(includedSecondsLeft.map(String.init) ?? "nil"), creditsPerMinute: \(creditsPerMinute.map(String.init) ?? "nil"), expiresAt: \(expiresAt))"
    }
}

/// tafs cloud's codes for a call that doesn't start (contracts/voice-call.json, `refused`), and for a yes to words no
/// longer in force.
enum VoiceRefusal {
    static let consentA = "consent_a"
    static let coach = "coach"
    static let voiceOpen = "voice_open"
    static let voiceCredits = "voice_credits"
    static let companyLimit = "company_limit"
    static let noPlan = "no_plan"
    static let consentChanged = "consent_changed"
}

/// What the relay says on a call's socket (docs/voice.md, contracts/voice-call-socket.json), read by its `type`. The app
/// shows these as they come and decides nothing from them: the relay and tafs cloud decide what is sent, held and ended.
enum RelayEvent: Equatable {
    /// listening, heard, holding, sending (with its window), working or speaking.
    case state(String, windowMs: Int)
    /// The person's words as heard, for one turn.
    case words(turn: String, text: String)
    /// The voice's own note: shown labelled, never sent.
    case note(String)
    /// The message that went to the taf, as it went.
    case sent(message: String, text: String)
    /// A send cancelled in its window by a stop.
    case cancelled
    /// A card the taf's request is held on: approving stays on the phone.
    case held(String)
    /// Stop playing the voice now.
    case flush
    /// The call is over, for tafs cloud's reason: hangup, quiet, time, day, credits, consent, signed_out or error.
    case ended(String)
    /// The voice asks whether to go on (`true`), or the ask is answered (`false`); sent only to an app whose hello reads it.
    case nudge(Bool)
    /// The credits pay for under 2 more minutes: the seconds left, which the app counts down itself.
    case lowCredit(leftSeconds: Int, creditsPerMinute: Int?)
    /// The included minutes left this month, in seconds, when the whole minute changes and at 0.
    case minutes(includedSecondsLeft: Int)
}

/// The socket's own rules, as the contract writes them: what the app sends, and how its audio goes.
enum VoiceRelay {
    /// 16-bit PCM, mono, at 24 kHz, both ways.
    static let sampleRate: Double = 24_000
    /// A binary frame is at most 16 KB, and an even size: whole 16-bit samples.
    static let maxFrameBytes = 16 * 1024
    /// The hello goes first on the socket, within 5 s of its open: the start's ticket and the call's session, nothing
    /// else. The app sends it as the socket opens.
    static let helloWithin: TimeInterval = 5
    /// How long the app waits for the socket to open before it ends the call, one redial included: long enough for the
    /// relay's cold start (about 24 s from zero, 8 Dec), and well inside the start's 60 s ticket.
    static let connectWithin: TimeInterval = 30
    /// The wait before the one redial of a socket that failed before it opened (ns), as Android's.
    static let redialAfter: UInt64 = 1_000_000_000

    /// The relay's message, read by its `type`; nil for one the app doesn't know or can't read, never guessed at (the
    /// session ends the call on it).
    static func read(_ text: String) -> RelayEvent? {
        guard let data = text.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        func s(_ key: String) -> String { (o[key] as? String) ?? "" }
        switch s("type") {
        case "state":
            let state = s("state")
            guard !state.isEmpty else { return nil }
            return .state(state, windowMs: (o["window_ms"] as? NSNumber)?.intValue ?? 0)
        case "words": return .words(turn: s("turn"), text: s("text"))
        case "note": return .note(s("text"))
        case "sent": return .sent(message: s("message"), text: s("text"))
        case "cancelled": return .cancelled
        case "held":
            let card = s("card")
            return card.isEmpty ? nil : .held(card)
        case "flush": return .flush
        case "ended": return .ended(s("reason"))
        case "nudge":
            guard let on = o["on"] as? Bool else { return nil }
            return .nudge(on)
        case "low_credit":
            guard let left = (o["left_seconds"] as? NSNumber)?.intValue, left >= 0 else { return nil }
            return .lowCredit(leftSeconds: left, creditsPerMinute: (o["credits_per_minute"] as? NSNumber)?.intValue)
        case "minutes":
            guard let left = (o["included_seconds_left"] as? NSNumber)?.intValue, left >= 0 else { return nil }
            return .minutes(includedSecondsLeft: left)
        default: return nil
        }
    }

    /// The types this build reads. Any other type, in a well-formed message, is one the relay added after this build: it's
    /// left alone, so a new message can never end a call on an older app.
    static let knownTypes: Set<String> = ["state", "words", "note", "sent", "cancelled", "held", "flush", "ended", "nudge", "low_credit", "minutes"]

    /// The types this build reads that the relay sends only on asking (the hello's `reads`): a relay never sends them to
    /// an app that doesn't list them.
    static let reads = ["nudge", "minutes", "low_credit"]

    /// A well-formed message (a JSON object with a type) of a type this build doesn't read.
    static func isNewType(_ text: String) -> Bool {
        guard let data = text.data(using: .utf8), let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = o["type"] as? String, !type.isEmpty else { return false }
        return !knownTypes.contains(type)
    }

    /// The first message: the start's one-time ticket and the call's session.
    static func hello(_ start: VoiceStart) -> String {
        message(["type": "hello", "ticket": start.ticket, "voice_session": start.voiceSession, "reads": reads])
    }

    /// The nudge answered on screen: Keep going, or no more nudges this call (then 3 minutes of complete quiet end it).
    static var keepGoing: String { message(["type": "keep_going"]) }
    static var remindersOff: String { message(["type": "reminders_off"]) }

    /// The person's tap: cancels a send in its window, or stops the run.
    static var stop: String { message(["type": "stop"]) }

    /// Mute or Unmute (docs/voice.md): the relay is told each time it changes, with a JSON boolean, and while muted the
    /// microphone's frames go as silence, never as none, so quiet ends a muted call only after its own limit.
    static func mute(_ on: Bool) -> String { message(["type": "mute", "on": on]) }

    /// The person's hang-up.
    static var hangup: String { message(["type": "hangup"]) }

    /// How often an open call tells the relay what its microphone and socket did (`mic`).
    static let micEvery: UInt64 = 5_000_000_000

    /// What this call's microphone and socket did so far, as whole numbers only: no audio and no words.
    struct MicCounts: Equatable {
        var buffers = 0, converted = 0, failed = 0, bytes = 0, channels = 0, rate = 0, sent = 0, sendFailed = 0
        /// 1 while the phone's voice processing is on, 0 once the capture went on without it.
        var processed = 1
        /// The loudest sample heard, 0 to 32768: 0 means exact silence only.
        var peak = 0
        /// The taf's sound the speaker was given to play, and what it couldn't take: whether the taf was heard.
        var played = 0, playDropped = 0
        /// The taf's voice while it spoke, 0 to 32768: its level as the relay sent it (`voice_`) and as the speaker was
        /// given it, raised and limited (`loud_`), each as RMS and peak. The same call's before and after, at one volume.
        var voiceRMS = 0, voicePeak = 0, loudRMS = 0, loudPeak = 0
        /// On an iPad, why its own echo-cancelled input wasn't taken (`pad_ec`): 0 it was, 1 an iPadOS before 18.2, 2 not
        /// available on this iPad and route, 3 the session refused it. None off an iPad, so the key isn't sent.
        var padEC: Int?
        /// Which input the microphone was on (`in_port`: 0 the phone's, 1 Bluetooth hands-free, 2 the car, 3 another, 4 none)
        /// and how many times the route changed during the call (`route_changes`). None where the audio doesn't say.
        var inPort: Int?
        var routeChanges: Int?
    }

    /// The `mic` message: the counts, each a whole number from 0 to 2^31 − 1, so the relay's `ended` line says whether
    /// the microphone heard, converted and sent, and whether the speaker played the taf, even on a call the relay ends itself.
    static func mic(_ c: MicCounts) -> String {
        func n(_ v: Int) -> Int { min(max(v, 0), Int(Int32.max)) }
        let o: [String: Any] = ["type": "mic", "buffers": n(c.buffers), "converted": n(c.converted), "failed": n(c.failed),
                                "bytes": n(c.bytes), "channels": n(c.channels), "rate": n(c.rate), "sent": n(c.sent),
                                "send_failed": n(c.sendFailed), "processed": n(c.processed), "peak": n(c.peak),
                                "played": n(c.played), "play_dropped": n(c.playDropped),
                                "voice_rms": n(c.voiceRMS), "voice_peak": n(c.voicePeak),
                                "loud_rms": n(c.loudRMS), "loud_peak": n(c.loudPeak)]
            .merging(c.padEC.map { ["pad_ec": n($0)] } ?? [:]) { a, _ in a }
            .merging(c.inPort.map { ["in_port": n($0)] } ?? [:]) { a, _ in a }
            .merging(c.routeChanges.map { ["route_changes": n($0)] } ?? [:]) { a, _ in a }
        guard let data = try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }

    /// Recorded PCM as the socket takes it: frames of at most `maxFrameBytes`, each an even size (a trailing odd byte is
    /// dropped).
    static func frames(_ pcm: Data) -> [Data] {
        let whole = pcm.count - pcm.count % 2
        guard whole > 0 else { return [] }
        return stride(from: 0, to: whole, by: maxFrameBytes).map { from in
            pcm.subdata(in: (pcm.startIndex + from)..<(pcm.startIndex + min(from + maxFrameBytes, whole)))
        }
    }

    /// A frame from the relay that the speaker may play: whole 16-bit PCM of at most 16 KB.
    static func playable(_ pcm: Data) -> Bool { !pcm.isEmpty && pcm.count <= maxFrameBytes && pcm.count % 2 == 0 }

    private static func message(_ o: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}

/// A call as its screen draws it: where it is (`phase`), the relay's latest state, what was heard, the voice's note,
/// what went to the taf, a held card and why it ended. `on(_:)` keeps what the relay said and decides nothing; the
/// seconds left are tafs cloud's, from the start.
struct VoiceCallState: Equatable {
    enum Phase: Equatable { case connecting, open, ended, micRefused }

    var phase: Phase = .connecting
    var state: String = ""
    var windowMs: Int = 0
    var heard: String = ""
    var note: String = ""
    var sent: [String] = []
    var held: [String] = []
    var ended: String = ""
    var dayLeftSeconds: Int = 0
    var maxSeconds: Int = 0
    var includedSecondsLeft: Int? = nil
    var creditsPerMinute: Int? = nil
    var languageLine: String? = nil
    /// The voice is asking whether to go on (the relay's `nudge`), until it's answered.
    var nudging = false
    /// No more nudges this call: the person said so on screen.
    var remindersOff = false
    /// When the credits run out, from the relay's `low_credit` (its seconds left, counted from when it came).
    var creditsEndAt: Date? = nil

    static func of(_ start: VoiceStart) -> VoiceCallState {
        let line = start.languageLine?.trimmingCharacters(in: .whitespacesAndNewlines)
        return VoiceCallState(dayLeftSeconds: start.dayLeftSeconds, maxSeconds: start.maxSeconds, includedSecondsLeft: start.includedSecondsLeft,
                              creditsPerMinute: start.creditsPerMinute, languageLine: (line?.isEmpty ?? true) ? nil : start.languageLine)
    }

    func on(_ event: RelayEvent) -> VoiceCallState {
        var next = self
        switch event {
        case .state(let s, let window):
            if next.phase == .connecting { next.phase = .open }
            next.state = s
            next.windowMs = window
        case .words(_, let text): next.heard = text
        case .note(let text): next.note = text
        case .sent(_, let text):
            next.sent.append(text)
            next.heard = ""
            next.note = ""
        case .cancelled:
            next.heard = ""
            next.note = ""
            next.windowMs = 0
        case .held(let card): next.held.append(card)
        case .flush: break
        case .ended(let reason):
            next.phase = .ended
            next.ended = reason
            next.windowMs = 0
            next.nudging = false
        case .nudge(let on): next.nudging = on && !next.remindersOff
        case .lowCredit(let left, let rate):
            next.creditsEndAt = Date().addingTimeInterval(TimeInterval(left))
            if let rate { next.creditsPerMinute = rate }
        case .minutes(let left): next.includedSecondsLeft = left
        }
        return next
    }

    var over: Bool { phase == .ended || phase == .micRefused }

    /// The call's minutes, from the start: the included minutes left this month while a whole one is left (rounded down,
    /// never up), else the credits a minute when tafs cloud says what a minute costs; nothing from a tafs cloud from
    /// before them. Never the start's `day_left_seconds`, the day's safety cap.
    var minutesLine: String? {
        if let included = includedSecondsLeft, included >= 60 { return Words.Voice.Call.minutesLeft(minutes: String(included / 60)) }
        if let perMinute = creditsPerMinute, perMinute > 0 { return Words.Voice.Call.usesCredits(credits: String(perMinute)) }
        return nil
    }

    /// What the screen says the call is doing, or why it ended.
    var stateWords: String {
        switch phase {
        case .connecting: return Words.Voice.Call.connecting
        case .micRefused: return Words.Voice.Call.micRefused
        case .ended: return Self.endedWords(ended)
        case .open:
            switch state {
            case "listening": return Words.Voice.Call.listening
            case "speaking": return Words.Voice.Call.speaking
            default: return Words.Voice.Call.thinking
            }
        }
    }

    /// Why a call ended, in the app's words: `credits` ran out, `time` its limit, `day` the day's minutes; any other
    /// reason "The call ended."
    static func endedWords(_ reason: String) -> String {
        switch reason {
        case "credits": return Words.Voice.Call.endedCredits
        case "time": return Words.Voice.Call.endedLimit
        case "day": return Words.Voice.minutesOut
        default: return Words.Voice.Call.ended
        }
    }
}
