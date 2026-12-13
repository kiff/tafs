import AVFoundation
import Foundation
import os
#if os(iOS) && !targetEnvironment(macCatalyst)
import UIKit
#endif

/// A call's open socket, as the session uses it: text and audio out, and closing.
@MainActor
protocol VoiceLine: AnyObject {
    /// Sends a text; `failed` is called on the main actor when the send fails.
    func text(_ message: String, failed: (@MainActor @Sendable () -> Void)?)
    func audio(_ pcm: Data)
    func close()
    /// Frames handed to the socket so far, and sends it reported failed.
    func sendCounts() -> (sent: Int, failed: Int)
}

extension VoiceLine {
    func sendCounts() -> (sent: Int, failed: Int) { (0, 0) }
}

/// What the socket tells the session: open, a text message, an audio frame, or gone (closed or failed).
@MainActor
protocol VoiceLineListener: AnyObject {
    func lineOpened()
    func lineText(_ message: String)
    func lineAudio(_ pcm: Data)
    func lineGone()
}

/// Opens a call's socket at the relay's `wss://` address.
@MainActor
protocol VoiceDialer {
    func dial(_ url: URL, listener: VoiceLineListener) -> VoiceLine
}

/// The phone's microphone and speaker for a call: 16-bit PCM, mono, at `VoiceRelay.sampleRate`.
@MainActor
protocol VoiceAudio: AnyObject {
    /// Starts recording and hands each recorded buffer on, from the audio thread; false when the microphone can't be
    /// used.
    func startMic(_ onPCM: @escaping @Sendable (Data) -> Void) -> Bool
    func play(_ pcm: Data)
    /// Stops playing now: what's queued is dropped.
    func flush()
    func stop()
    /// What the microphone heard and converted so far, and its input's channels and rate.
    func micCounts() -> VoiceRelay.MicCounts
    /// True while the microphone runs with no echo cancelling at all: voice processing heard only silence and the raw
    /// microphone took over (`processed` 3). The voice from the loudspeaker then reaches it, so the session sends silence
    /// while the voice plays (`VoiceSession.recorded`).
    var echoUnguarded: Bool { get }
    /// The call's own sounds, beside the taf's voice and never sent up the microphone (`VoiceCue`).
    func cue(_ cue: VoiceCue)
    /// A call started from the car (CarPlay): the car's microphone and speakers, and other audio lowered while it runs.
    /// Said before `startMic`.
    func inCar(_ on: Bool)
}

extension VoiceAudio {
    func inCar(_ on: Bool) {}
    func micCounts() -> VoiceRelay.MicCounts { VoiceRelay.MicCounts() }
    var echoUnguarded: Bool { false }
    func cue(_ cue: VoiceCue) {}
}

/// The call's own sounds, as the voice test page made them, which the owner heard there: a short rising tone when the call starts listening, and soft, uneven taps
/// while the taf works, which stop before the voice's first word.
enum VoiceCue: Equatable {
    case listening
    case working(Bool)
}

/// The cues' sound, made in code from the test page's numbers, so no sound file ships: samples from -1 to 1 at `rate`.
enum VoiceCues {
    /// 440 Hz rising to 880 Hz over 160 ms, up to 0.12 in 8 ms and back down by its end, then 20 ms of quiet.
    static let listeningSeconds = 0.18
    static func listening(rate: Double) -> [Float] {
        let length = 0.16, rise = 0.008, top = 0.12, floor = 0.0001
        let count = Int((listeningSeconds * rate).rounded())
        return (0..<count).map { i -> Float in
            let t = Double(i) / rate
            guard t < length else { return 0 }
            // An exponential sweep, as Web Audio's exponentialRampToValueAtTime: its phase is the frequency's integral.
            let phase = 2 * Double.pi * 440 * length / log(2) * (pow(2, t / length) - 1)
            let gain = t < rise ? floor * pow(top / floor, t / rise) : top * pow(floor / top, (t - rise) / (length - rise))
            return Float(sin(phase) * gain)
        }
    }

    /// About 1.6 s of eight soft taps (18 ms of noise each, dying in 4 ms) through a 2.4 kHz band-pass, at 0.05, looped.
    static let workingSeconds = 1.6
    static let tapsAt: [Double] = [0.0, 0.17, 0.29, 0.52, 0.66, 0.9, 1.02, 1.31]
    static func working(rate: Double) -> [Float] {
        let count = Int((workingSeconds * rate).rounded())
        var raw = [Double](repeating: 0, count: count)
        var seed: UInt64 = 0x7AF5_C0DE // the same taps every time
        func noise() -> Double {
            seed &+= 0x9E37_79B9_7F4A_7C15
            var z = seed
            z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
            z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
            return Double(z ^ (z >> 31)) / Double(UInt64.max) * 2 - 1
        }
        for at in tapsAt {
            let start = Int((at * rate).rounded())
            for i in 0..<Int(rate * 0.018) where start + i < count {
                raw[start + i] += noise() * exp(-Double(i) / (rate * 0.004))
            }
        }
        // Web Audio's band-pass (Q 1, the peak at 0 dB): the biquad of the Audio EQ Cookbook.
        let w = 2 * Double.pi * 2400 / rate, alpha = sin(w) / 2
        let a0 = 1 + alpha
        let b0 = alpha / a0, b2 = -alpha / a0, a1 = -2 * cos(w) / a0, a2 = (1 - alpha) / a0
        var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0
        return raw.map { x in
            let y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
            x2 = x1; x1 = x; y2 = y1; y1 = y
            return Float(y * 0.05)
        }
    }
}

/// URLSession's WebSocket, and only that: the platform's TLS as it is (no trust override or pinning of our own), its own
/// ephemeral session with no cache or cookies, `wss://` only, and no redirect followed. The ticket and session go in
/// the hello frame, never in the address or a header. A failure is logged as a fixed code, never the response or the
/// error's text.
@MainActor
final class URLSessionVoiceDialer: VoiceDialer {
    func dial(_ url: URL, listener: VoiceLineListener) -> VoiceLine {
        VoiceSocket(url: url, listener: listener)
    }
}

@MainActor
private final class VoiceSocket: NSObject, VoiceLine, URLSessionWebSocketDelegate {
    private static let log = Logger(subsystem: "dev.kiff.tafs", category: "voice")
    private var session: URLSession?
    private var task: URLSessionWebSocketTask?
    private var receiving: Task<Void, Never>?
    private weak var listener: VoiceLineListener?
    private var gone = false
    /// When it was dialled and whether it opened, for the failure's line (numbers only).
    private let dialledAt = Date()
    private var didOpen = false

    init(url: URL, listener: VoiceLineListener) {
        self.listener = listener
        super.init()
        guard url.scheme?.lowercased() == "wss" else {
            Task { @MainActor [weak self] in self?.finish() }
            return
        }
        let config = URLSessionConfiguration.ephemeral
        // No request timeout of its own: on URLSession it's an idle limit for the whole task, so it would end an open call
        // after a quiet stretch. A socket that never opens is ended by the call's 30 s to open (`connectWithin`).
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        let session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
        self.session = session
        let task = session.webSocketTask(with: url)
        self.task = task
        task.resume()
        receiving = Task { @MainActor [weak self] in
            while true {
                let message: URLSessionWebSocketTask.Message
                do {
                    message = try await task.receive()
                } catch {
                    // The status, whether it opened, and the ms since dialling: numbers only, as Android's line.
                    let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
                    let opened = self?.didOpen ?? false
                    let after = Int((Date().timeIntervalSince(self?.dialledAt ?? Date())) * 1000)
                    Self.log.notice("voice_socket_failed status=\(status, privacy: .public) opened=\(opened, privacy: .public) after_ms=\(after, privacy: .public)")
                    self?.finish()
                    return
                }
                guard let self, !self.gone else { return }
                switch message {
                case .string(let text): self.listener?.lineText(text)
                case .data(let data): self.listener?.lineAudio(data)
                @unknown default: break
                }
            }
        }
    }

    func text(_ message: String, failed: (@MainActor @Sendable () -> Void)?) {
        task?.send(.string(message)) { error in
            guard error != nil, let failed else { return }
            Task { @MainActor in failed() }
        }
    }
    /// Frames handed to the socket, and sends it reported failed: logged once at close, numbers only.
    private let sends = VoiceSendCounts()
    func audio(_ pcm: Data) {
        guard let task else { return }
        sends.sent()
        let sends = sends
        task.send(.data(pcm)) { error in if error != nil { sends.failed() } }
    }

    func sendCounts() -> (sent: Int, failed: Int) { sends.line }

    func close() {
        let c = sends.line
        Self.log.notice("voice_audio_out frames=\(c.sent, privacy: .public) failed=\(c.failed, privacy: .public)")
        gone = true
        receiving?.cancel()
        task?.cancel(with: .normalClosure, reason: nil)
        task = nil
        session?.invalidateAndCancel()
        session = nil
    }

    private func finish() {
        guard !gone else { return }
        gone = true
        listener?.lineGone()
    }

    nonisolated func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        Task { @MainActor [weak self] in
            guard let self, !self.gone else { return }
            self.didOpen = true
            self.listener?.lineOpened()
        }
    }

    nonisolated func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask,
                                didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        Task { @MainActor [weak self] in self?.finish() }
    }

    // The relay's address is the start's, as tafs cloud sent it: never followed anywhere else.
    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                                newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// One call, from the start's answer to its end (docs/voice.md): the socket opens on the relay's address, the hello
/// goes first with the ticket and the session, then the microphone streams and the voice plays. What the relay says is
/// kept in `state` as it says it. A text the contract doesn't name ends the call; an audio frame that isn't whole 16-bit
/// PCM of at most 16 KB is dropped. Every end closes the socket, stops the microphone and the speaker, and lets go of
/// the ticket and session. It all runs on the main actor, so an end can never fall between the open and the microphone.
@MainActor
final class VoiceSession: VoiceLineListener {
    private(set) var state: VoiceCallState { didSet { onChange?(state) } }
    var onChange: ((VoiceCallState) -> Void)?

    private var start: VoiceStart?
    private let dialer: VoiceDialer
    private let audio: VoiceAudio
    private var line: VoiceLine?
    private var helloTimer: Task<Void, Never>?
    private var opened = false
    /// The relay's address, for the one redial a socket that fails before it opens gets (a relay waking from zero).
    private var dialing: URL?
    private var redialed = false
    private var redial: Task<Void, Never>?
    private(set) var over = false
    /// Mute, from the call bar or the call screen: the microphone's frames go as silence while it's on.
    private(set) var muted = false
    /// The `mic` message's timer, while the call is open; tests make it quicker.
    private var micTimer: Task<Void, Never>?
    var micEvery = VoiceRelay.micEvery

    init(start: VoiceStart, dialer: VoiceDialer, audio: VoiceAudio) {
        self.start = start
        self.dialer = dialer
        self.audio = audio
        self.state = .of(start)
    }

    /// Dials the relay; a start that isn't whole is never opened. A socket that hasn't opened within the connect limit
    /// ends the call; the hello's own 5 s count from the open, as the relay counts them.
    func open() {
        guard let call = start, call.openable, let url = URL(string: call.url) else { return end() }
        dialing = url
        helloTimer = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(VoiceRelay.connectWithin * 1_000_000_000))
            guard let self, !Task.isCancelled, !self.opened else { return }
            self.end()
        }
        line = dialer.dial(url, listener: self)
    }

    /// The person's tap: cancels a send in its window, or stops the run.
    func stop() {
        guard !over else { return }
        line?.text(VoiceRelay.stop, failed: nil)
    }

    /// Mutes or unmutes the microphone: silence frames while muted, and the relay told each time it changes, once the hello
    /// has gone. The relay reads its first frame as the hello and ends the call on anything else, so a mute made while the
    /// call connects is told right after the hello (`lineOpened`), never before it.
    func mute(_ on: Bool) {
        guard !over, muted != on else { return }
        muted = on
        if opened { line?.text(VoiceRelay.mute(on), failed: nil) }
    }

    /// The nudge answered on screen: Keep going (the call goes on), or no more nudges this call.
    func keepGoing() {
        guard !over, opened else { return }
        line?.text(VoiceRelay.keepGoing, failed: nil)
        state.nudging = false
    }

    func remindersOff() {
        guard !over, opened else { return }
        line?.text(VoiceRelay.remindersOff, failed: nil)
        state.nudging = false
        state.remindersOff = true
    }

    /// The person's hang-up, or anything else on the phone that ends the call (Account's switch, sign-out, leaving).
    func hangUp() {
        guard !over else { return }
        line?.text(VoiceRelay.hangup, failed: nil)
        end()
    }

    func lineOpened() {
        guard let call = start, !over else { return }
        // A hello that doesn't go ends the call (Android's onOpen does the same): the microphone never runs without it.
        line?.text(VoiceRelay.hello(call), failed: { [weak self] in self?.end() })
        guard !over else { return }
        opened = true
        helloTimer?.cancel()
        if muted { line?.text(VoiceRelay.mute(true), failed: nil) }
        let mic = audio.startMic { [weak self] pcm in
            Task { @MainActor [weak self] in self?.recorded(pcm) }
        }
        if over {
            // Ended while the microphone was starting: it never stays on.
            audio.stop()
        } else if mic {
            countMic()
        } else {
            state.phase = .micRefused
            line?.text(VoiceRelay.hangup, failed: nil)
            end()
        }
    }

    /// The microphone's sound, in the socket's frames, while the call is open: silence of the same length while muted, and
    /// while the voice is still heard from the loudspeaker on a microphone with no echo cancelling (`echoHeard`).
    func recorded(_ pcm: Data) {
        guard !over, opened else { return }
        let sent = muted || echoHeard ? Data(count: pcm.count) : pcm
        // `mic.peak` is what went to the relay, never what the microphone heard while muted (as Android's).
        sentPeak = max(sentPeak, VoiceMicCounts.peak(sent))
        for frame in VoiceRelay.frames(sent) { line?.audio(frame) }
    }

    /// The loudest sample sent to the relay so far: zeros while muted, whatever the microphone heard.
    private var sentPeak = 0

    /// Until when the voice queued so far is still playing: each frame starts where the last ends, at
    /// `VoiceRelay.sampleRate`, and a flush stops it now.
    private var playsUntil = Date.distantPast
    /// The room's echo and the speaker's own delay after the last sample plays.
    static let echoTail: TimeInterval = 0.3
    /// The clock the voice's playing is counted on; tests set it.
    var now: () -> Date = Date.init
    /// The voice can reach a microphone with no echo cancelling (`VoiceAudio.echoUnguarded`, `processed` 3): until it's
    /// played and its tail is over, the microphone goes as silence, so the taf never hears its own answer as a new turn
    /// (the owner's 6689 call: slow turns, then the answer again). Then the person speaks as before.
    private var echoHeard: Bool { audio.echoUnguarded && now() < playsUntil.addingTimeInterval(Self.echoTail) }

    /// A text the contract doesn't name ends the call (the socket's terms): the app never acts on a message it can't
    /// read.
    func lineText(_ message: String) {
        guard !over else { return }
        // A type this build doesn't know yet (a message the relay added later) is read and left alone, never a hang-up;
        // a text that isn't the contract's at all still ends the call.
        guard let event = VoiceRelay.read(message) else { return VoiceRelay.isNewType(message) ? () : end() }
        if case .state(let next, _) = event { cues(from: state.state, to: next) }
        if event == .flush {
            audio.flush()
            playsUntil = min(playsUntil, now())
        }
        state = state.on(event)
        if case .ended = event { end() }
    }

    func lineAudio(_ pcm: Data) {
        guard !over else { return }
        // A frame that isn't whole 16-bit PCM of at most 16 KB isn't played, and is counted as not played (`play_dropped`).
        guard VoiceRelay.playable(pcm) else {
            unplayable += 1
            return
        }
        // The taps stop before the voice's first word.
        working(false)
        audio.play(pcm)
        playsUntil = max(playsUntil, now()).addingTimeInterval(Double(pcm.count / 2) / Double(VoiceRelay.sampleRate))
    }

    /// The call's sounds as its state changes (`VoiceCue`): the tone each time it turns to listening, the taps while the
    /// taf works. On a microphone with no echo cancelling there are no taps, which it would hear through the whole wait,
    /// and the tone counts as voice for the echo's silence.
    private func cues(from old: String, to next: String) {
        if next == "listening", old != "listening" {
            audio.cue(.listening)
            if audio.echoUnguarded {
                playsUntil = max(playsUntil, now()).addingTimeInterval(VoiceCues.listeningSeconds)
            }
        }
        working(next == "working" && !audio.echoUnguarded)
    }

    /// Whether the taps are on: changed only when it changes.
    private(set) var tapping = false
    private func working(_ on: Bool) {
        guard on != tapping else { return }
        tapping = on
        audio.cue(.working(on))
    }

    /// The relay's frames this call couldn't play, counted beside the speaker's own (`play_dropped`).
    private(set) var unplayable = 0

    /// The socket went. Before it ever opened, it's dialled once more within the same connect limit, so a relay waking
    /// from zero still takes the call, and the screen goes on saying it's connecting. After that, or once open, it ends.
    func lineGone() {
        guard !over else { return }
        if !opened, !redialed, let url = dialing {
            redialed = true
            line?.close()
            line = nil
            // One redial, a second after the failure, as Android's: still inside the 30 s to open.
            redial = Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: VoiceRelay.redialAfter)
                guard let self, !Task.isCancelled, !self.over else { return }
                self.line = self.dialer.dial(url, listener: self)
            }
            return
        }
        end()
    }

    /// While the call is open, the microphone's and the socket's counts go to the relay every `micEvery` (`mic`).
    private func countMic() {
        micTimer = Task { @MainActor [weak self] in
            while true {
                guard let every = self?.micEvery else { return }
                try? await Task.sleep(nanoseconds: every)
                guard let self, !Task.isCancelled, !self.over else { return }
                self.line?.text(VoiceRelay.mic(self.counted()), failed: nil)
            }
        }
    }

    /// The microphone's counts with the socket's sends.
    func counted() -> VoiceRelay.MicCounts {
        var counts = audio.micCounts()
        counts.peak = sentPeak
        counts.playDropped += unplayable
        let sends = line?.sendCounts() ?? (sent: 0, failed: 0)
        counts.sent = sends.sent
        counts.sendFailed = sends.failed
        return counts
    }

    /// Ends once: a call already ended, or refused the microphone, keeps that; anything else is ended here.
    private func end() {
        guard !over else { return }
        over = true
        micTimer?.cancel()
        helloTimer?.cancel()
        redial?.cancel()
        audio.stop()
        line?.close()
        line = nil
        start = nil
        if !state.over { state.phase = .ended }
    }
}

/// What a call's microphone did, as numbers only (no audio, no words): the buffers it heard, how many became the wire's
/// PCM and how many the converter couldn't turn, and the input's channels and rate. A call that listens and hears
/// nothing says, from these, whether the sound never came, never converted, or went and wasn't heard (the relay
/// counts what arrives). Thread-safe: the audio thread counts, the main actor reads.
final class VoiceMicCounts: @unchecked Sendable {
    private let lock = NSLock()
    private var heard = 0
    private var turned = 0
    private var bytes = 0
    private var missed = 0
    private(set) var channels = 0
    private(set) var rate = 0
    /// The loudest sample heard, as the wire's 16-bit magnitude: 0 means every buffer was exact silence.
    private var loudest = 0

    func input(channels: Int, rate: Double) {
        lock.lock(); defer { lock.unlock() }
        self.channels = channels
        self.rate = Int(rate)
    }

    /// One buffer the tap heard, and what it became: its wire bytes, or nil when the converter gave nothing.
    func buffer(_ converted: Data?) {
        lock.lock(); defer { lock.unlock() }
        heard += 1
        if let converted { turned += 1; bytes += converted.count } else { missed += 1 }
        if let converted { loudest = max(loudest, Self.peak(converted)) }
    }

    /// The loudest 16-bit little-endian sample's magnitude in `pcm`.
    static func peak(_ pcm: Data) -> Int {
        pcm.withUnsafeBytes { raw in
            var top = 0
            for i in 0..<(raw.count / 2) {
                top = max(top, abs(Int(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self)))))
            }
            return top
        }
    }

    /// The loudest sample sent so far (`peak` in `mic`).
    var peak: Int {
        lock.lock(); defer { lock.unlock() }
        return loudest
    }

    /// Nothing reached the tap to send: no buffer at all, or none the converter turned. Exact zeros aren't nothing: with
    /// voice processing on, its noise suppression hands a quiet room's mic over as exact silence while the person
    /// listens, and falling back on that left every call of the owner's 6407 test on the raw mic, with no gain (`processed`
    /// 0, `peak` under 1,000).
    var heardNothing: Bool {
        lock.lock(); defer { lock.unlock() }
        return turned == 0
    }

    /// Buffers came, but every one was exact silence: under voice processing, a quiet room for a while, so it counts only
    /// after `zerosFor` (`watchForNothing`); for that long, a tap that hears nothing.
    var onlyZeros: Bool {
        lock.lock(); defer { lock.unlock() }
        return turned > 0 && loudest == 0
    }

    /// buffers, converted, failed, wire bytes, channels, rate.
    var line: (buffers: Int, converted: Int, failed: Int, bytes: Int, channels: Int, rate: Int) {
        lock.lock(); defer { lock.unlock() }
        return (heard, turned, missed, bytes, channels, rate)
    }
}

/// A socket's audio sends, counted from URLSession's own callbacks (any thread).
final class VoiceSendCounts: @unchecked Sendable {
    private let lock = NSLock()
    private var out = 0
    private var bad = 0
    func sent() { lock.lock(); out += 1; lock.unlock() }
    func failed() { lock.lock(); bad += 1; lock.unlock() }
    var line: (sent: Int, failed: Int) { lock.lock(); defer { lock.unlock() }; return (out, bad) }
}

/// The phone's microphone and speaker for a call (docs/voice.md): 16-bit PCM, mono, 24 kHz both ways, in the video-chat
/// mode with the phone's echo cancelling and noise suppression, on the loudspeaker unless a headset is connected.
/// Nothing is kept.
@MainActor
final class PhoneVoiceAudio: VoiceAudio {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    /// The call's own sounds (`VoiceCue`), beside the voice: never through its loudness, never up the microphone.
    private let cuePlayer = AVAudioPlayerNode()
    /// What the relay sends and takes: 16-bit integers, mono, 24 kHz, interleaved.
    private let wire = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: VoiceRelay.sampleRate, channels: 1, interleaved: true)!
    /// What the player plays: the same rate, as floats, which the mixer takes.
    private let playFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: VoiceRelay.sampleRate, channels: 1, interleaved: false)!
    private var running = false
    private static let log = Logger(subsystem: "dev.kiff.tafs", category: "voice")
    /// This call's microphone, counted; logged once when it stops.
    private(set) var counts = VoiceMicCounts()

    func micCounts() -> VoiceRelay.MicCounts {
        let c = counts.line
        return VoiceRelay.MicCounts(buffers: c.buffers, converted: c.converted, failed: c.failed, bytes: c.bytes,
                                    channels: c.channels, rate: c.rate, processed: processed ? 1 : (echoCancelled ? 2 : (fellBack ? 3 : 0)), peak: counts.peak,
                                    played: played, playDropped: unplayed, voiceRMS: loudness.voiceRMS,
                                    voicePeak: loudness.voicePeak, loudRMS: loudness.loudRMS, loudPeak: loudness.loudPeak,
                                    padEC: padEC, inPort: Self.portCode(AVAudioSession.sharedInstance().currentRoute.inputs.first?.portType),
                                    routeChanges: routeChanges)
    }

    /// Which input the call's microphone is on, for the `mic` message's `in_port`: 0 the phone's own, 1 Bluetooth hands-free,
    /// 2 the car (CarPlay), 3 another, 4 none. A car call that heard nothing (13 Dec, `buffers` 0) said nothing of its input.
    /// By the ports' own names (`AVAudioSession.Port`'s raw values), which every platform this file builds for reads.
    nonisolated static func portCode(_ port: AVAudioSession.Port?) -> Int {
        guard let port else { return 4 }
        switch port.rawValue {
        case "MicrophoneBuiltIn": return 0
        case "BluetoothHFP": return 1
        case "CarAudio": return 2
        default: return 3
        }
    }

    /// The input a car call takes: the car's own, else its Bluetooth hands-free; nil when neither is there.
    nonisolated static func carInput(_ inputs: [AVAudioSessionPortDescription]) -> AVAudioSessionPortDescription? {
        inputs.first { $0.portType.rawValue == "CarAudio" } ?? inputs.first { $0.portType.rawValue == "BluetoothHFP" }
    }

    /// A car call (`inCar`), and how many times the route changed during the call (`route_changes`).
    private var car = false
    private var routeChanges = 0
    /// The input the tap is on, by its port's id: a route notification that leaves it the same (the app's own
    /// `setCategory` or `setPreferredInput`, an output change) neither counts nor restarts anything.
    private var tappedInput: String?
    func inCar(_ on: Bool) { car = on }

    /// Whether the microphone may be used, asking the person the first time.
    nonisolated static func microphoneAllowed() async -> Bool {
        await withCheckedContinuation { done in
            AVAudioSession.sharedInstance().requestRecordPermission { done.resume(returning: $0) }
        }
    }

    /// The microphone's way into the engine's graph, muted: input that's part of no graph isn't pulled on every device
    /// with voice processing on, and its tap then hears nothing (the iPad's calls of 10 Dec, where no speech ever came).
    private let sink = AVAudioMixerNode()
    /// This call's recorded sound goes here.
    private var onPCM: (@Sendable (Data) -> Void)?
    /// Whether the phone's voice processing (echo cancelling, noise suppression) is on for this capture.
    private(set) var processed = true
    /// The iPad's path: the system's echo-cancelled input, no voice processing. Sent as `processed` 2, so 0 still means only
    /// a processed tap that heard nothing and fell back.
    private(set) var echoCancelled = false
    /// Voice processing heard only silence, so the raw microphone took over (`watchForNothing`): the relay's logs tell it (3).
    private(set) var fellBack = false
    /// The raw microphone is the only path with no echo cancelling: the wrist's voice-call mode cancels its own.
    var echoUnguarded: Bool { fellBack }
    private var watch: Task<Void, Never>?
    /// How long the microphone may hear nothing at all before the capture starts again without voice processing.
    static let silentFor: UInt64 = 3_000_000_000
    /// How long the microphone may hand over only exact zeros before the capture starts again without voice processing:
    /// long enough that a quiet room while the person listens to the taf's first words never counts (the owner's 6407
    /// calls all fell back at 3 s), short enough that a device whose processed tap is only silence still gets a mic.
    static let zerosFor: UInt64 = 10_000_000_000

    /// On an iPad with iPadOS 18.2 or later: the session set to the plain mode with the system's echo-cancelled input, which
    /// keeps the loudspeaker's echo out of the microphone without voice processing's quieter output. False, with nothing
    /// asked of the system, anywhere else (the iPhone, the Mac, an older iPad, or a route where the system can't cancel the
    /// echo), and the call takes voice processing as before.
    static func echoCancelledOnPad(_ session: AVAudioSession) -> Bool { padEchoCancel(session) == 0 }

    /// The same, saying why not (the `mic` message's `pad_ec`): nil off an iPad, 0 taken, 1 an iPadOS before 18.2, 2 not
    /// available on this iPad and route, 3 the session refused it. The owner's iPad took the raw microphone (`processed` 3)
    /// on 13 Dec, and nothing said which of these kept it off the echo-cancelled input.
    static func padEchoCancel(_ session: AVAudioSession) -> Int? {
        #if os(iOS) && !targetEnvironment(macCatalyst)
        guard UIDevice.current.userInterfaceIdiom == .pad else { return nil }
        guard #available(iOS 18.2, *) else { return 1 }
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
            guard session.isEchoCancelledInputAvailable else { return 2 }
            try session.setPrefersEchoCancelledInput(true)
            return 0
        } catch {
            return 3
        }
        #else
        return nil
        #endif
    }

    /// Why this call's iPad isn't on its echo-cancelled input, as `padEchoCancel` said at the start; nil off an iPad.
    private(set) var padEC: Int?

    func startMic(_ onPCM: @escaping @Sendable (Data) -> Void) -> Bool {
        guard AVAudioSession.sharedInstance().recordPermission == .granted else { return false }
        let session = AVAudioSession.sharedInstance()
        do {
            // `.videoChat`, not `.voiceChat`: the same echo cancelling and noise suppression, made for the loudspeaker. The
            // owner's iPad played the voice at about 4 where YouTube is 10 at full volume (11 Dec).
            #if os(watchOS)
            // The wrist (Talk from the watch): a voice call's mode, routed by the system to the watch or its earbuds.
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: [])
            processed = false
            #else
            if car {
                // The car (CarPlay): a voice call's mode with no loudspeaker override, so the car's microphone and speakers
                // carry it, and other audio lowered while it runs (Spotify, a podcast), back at the end
                // (`.notifyOthersOnDeactivation` in `stop`). The car's own input is asked for by name, so the phone's mic
                // never stays on while the car's hands-free holds the route.
                try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .duckOthers])
                try session.setActive(true)
                if let port = Self.carInput(session.availableInputs ?? []) { try? session.setPreferredInput(port) }
                processed = true
            } else {
            padEC = Self.padEchoCancel(session)
            echoCancelled = padEC == 0
            if echoCancelled {
                // The iPad: the system's echo-cancelled input in the plain mode, so the voice plays on the media volume, heard
                // at every step. Voice processing's own output was heard on the owner's iPad only from step 11 of 16, with the
                // voice leaving the app at its target level (12 Dec, about −15 dBFS RMS).
                processed = false
            } else {
                try session.setCategory(.playAndRecord, mode: .videoChat, options: [.defaultToSpeaker, .allowBluetooth])
                processed = true
            }
            }
            #endif
            try session.setActive(true)
            self.onPCM = onPCM
            counts = VoiceMicCounts()
            fellBack = false
            #if os(iOS) && !targetEnvironment(macCatalyst)
            // The iPad's speaker plays a voice quieter at the same step: a louder speech level, under the same limiter.
            if UIDevice.current.userInterfaceIdiom == .pad { loudness.aim = VoiceLoudness.padTarget }
            #endif
            engine.attach(player)
            engine.attach(cuePlayer)
            guard capture(processed: processed) else {
                stop()
                return false
            }
            running = true
            tappedInput = session.currentRoute.inputs.first?.uid
            engine.prepare()
            try engine.start()
            player.play()
            cuePlayer.play()
            watchForNothing()
            watchInterruptions()
            return true
        } catch {
            stop()
            return false
        }
    }

    /// Taps the microphone, with voice processing on or off: the speaker's side joined after the switch, its format read
    /// after the switch, the input joined to the graph through the muted sink, and each buffer converted to the wire.
    private func capture(processed: Bool) -> Bool {
        let input = engine.inputNode
        #if os(iOS)
        try? input.setVoiceProcessingEnabled(processed)
        // The voice unit turns other apps' audio down while the mic hears: kept at its least. The taf's own voice plays
        // through the voice unit's output, which this doesn't change.
        if processed, #available(iOS 17.0, *) {
            input.voiceProcessingOtherAudioDuckingConfiguration = .init(enableAdvancedDucking: false, duckingLevel: .min)
        }
        #endif
        // The switch changes the output's format too, so the speaker's side is joined only now, never before it: a player
        // joined before voice processing went on played nothing on an iPad (1.3's calls of 11 Dec, the taf never heard).
        let output = engine.outputNode.inputFormat(forBus: 0)
        engine.connect(engine.mainMixerNode, to: engine.outputNode, format: output.channelCount > 0 ? output : nil)
        engine.connect(player, to: engine.mainMixerNode, format: playFormat)
        engine.connect(cuePlayer, to: engine.mainMixerNode, format: playFormat)
        let inFormat = input.outputFormat(forBus: 0)
        counts.input(channels: Int(inFormat.channelCount), rate: inFormat.sampleRate)
        guard inFormat.sampleRate > 0, inFormat.channelCount > 0, let converter = Self.micConverter(from: inFormat, to: wire),
              let onPCM else { return false }
        if sink.engine == nil { engine.attach(sink) }
        sink.outputVolume = 0
        engine.connect(input, to: sink, format: inFormat)
        engine.connect(sink, to: engine.mainMixerNode, format: nil)
        input.installTap(onBus: 0, bufferSize: 2048, format: inFormat, block: Self.recording(converter, to: wire, counts: counts, onPCM: onPCM))
        return true
    }

    /// A microphone that has heard nothing at all a few seconds in, with voice processing on, is captured again with it
    /// off: some devices hand the tap nothing, or only silence, once processing is on. Without processing the voice
    /// may hear itself on the loudspeaker; a headset avoids that.
    private func watchForNothing() {
        watch = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: Self.silentFor)
            guard let self, !Task.isCancelled, self.running, self.processed else { return }
            if !self.counts.heardNothing {
                // Buffers came: only exact zeros for longer than a quiet room's listening is a mic that hears nothing.
                try? await Task.sleep(nanoseconds: Self.zerosFor - Self.silentFor)
                guard !Task.isCancelled, self.running, self.processed, self.counts.onlyZeros else { return }
            }
            self.engine.inputNode.removeTap(onBus: 0)
            self.engine.stop()
            self.processed = false
            self.fellBack = true
            // The raw microphone hears the loudspeaker: the iPad's voice back at −16 dBFS, as a phone's, so its echo is quieter.
            self.loudness.aim = VoiceLoudness.target
            Self.log.notice("voice_mic_unprocessed buffers=\(self.counts.line.buffers, privacy: .public)")
            #if os(iOS)
            // With voice processing off there's no echo cancelling to keep, so the voice-call mode goes too: in it an iPad
            // plays the voice on the call's quiet volume (the owner's iPad, 13 Dec: processed 0, heard only up close). The
            // plain mode plays on the media volume, as the iPad's own echo-cancelled path does. The speaker and Bluetooth stay.
            try? AVAudioSession.sharedInstance().setMode(.default)
            #endif
            guard self.capture(processed: false) else { return self.stop() }
            self.engine.prepare()
            do { try self.engine.start() } catch { return self.stop() }
            self.player.play()
            // The raw microphone would hear the taps: any still scheduled are dropped (the session plays none from now on).
            self.cuePlayer.stop()
            self.cuePlayer.play()
        }
    }

    func cue(_ cue: VoiceCue) {
        guard running else { return }
        switch cue {
        case .listening:
            guard let buffer = Self.buffer(VoiceCues.listening(rate: VoiceRelay.sampleRate), format: playFormat) else { return }
            cuePlayer.scheduleBuffer(buffer, completionHandler: nil)
        case .working(true):
            guard let buffer = Self.buffer(VoiceCues.working(rate: VoiceRelay.sampleRate), format: playFormat) else { return }
            cuePlayer.scheduleBuffer(buffer, at: nil, options: [.loops, .interrupts], completionHandler: nil)
        case .working(false):
            // Drops the loop (and a tone still playing), then ready for the next.
            cuePlayer.stop()
        }
        if !cuePlayer.isPlaying { cuePlayer.play() }
    }

    nonisolated static func buffer(_ samples: [Float], format: AVAudioFormat) -> AVAudioPCMBuffer? {
        guard !samples.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
              let out = buffer.floatChannelData else { return nil }
        for (i, s) in samples.enumerated() { out[0][i] = s }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        return buffer
    }

    /// The taf's sound this call was given and scheduled to play; logged once when it stops.
    private(set) var played = 0
    private(set) var unplayed = 0
    /// The taf's voice raised to a speaker's level, this call's own (docs/voice.md).
    private(set) var loudness = VoiceLoudness()

    func play(_ pcm: Data) {
        guard running, let buffer = Self.floats(pcm, format: playFormat), let samples = buffer.floatChannelData else {
            unplayed += 1
            return
        }
        loudness.apply(samples[0], count: Int(buffer.frameLength))
        played += 1
        player.scheduleBuffer(buffer, completionHandler: nil)
    }

    func flush() {
        guard running else { return }
        player.stop()
        player.play()
    }

    /// A call now lives outside the app, through a phone call, an alarm or a route change: when one ends, the call's audio
    /// starts again (`resume`), so the call isn't left open with its engine stopped.
    private var resumers: [NSObjectProtocol] = []

    private func watchInterruptions() {
        let center = NotificationCenter.default
        resumers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard raw.flatMap(AVAudioSession.InterruptionType.init(rawValue:)) == .ended else { return }
            Task { @MainActor in self?.resume() }
        })
        resumers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.resume() }
        })
        // The route changed during the call (the car's audio joined, headphones came or went): counted, and the microphone
        // captured again on the input now in use, even if the engine kept running. A running engine's old tap can sit on the
        // input that left and hear nothing, as the car's call did on 13 Dec (`buffers` 0, processed and raw).
        resumers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.routeChanged() }
        })
    }

    /// The call's audio after an interruption or a route change: the session active again, and, where the engine stopped,
    /// the microphone captured again from scratch, as the silent-tap fallback does (a mode or route change can change the
    /// input's format, so the old tap and its converter don't carry over), then the engine and the player started again.
    /// Nothing once the call has stopped; a capture that can't be made again ends the call.
    func routeChanged() {
        guard running else { return }
        #if os(iOS)
        // On a car call, the car's input asked for again first: it can come after the call started.
        if car, let port = Self.carInput(AVAudioSession.sharedInstance().availableInputs ?? []),
           AVAudioSession.sharedInstance().currentRoute.inputs.first?.portType != port.portType {
            try? AVAudioSession.sharedInstance().setPreferredInput(port)
        }
        #endif
        // Only a change of the input itself: one real change is one count and one restart, whatever notifications it posts.
        let now = AVAudioSession.sharedInstance().currentRoute.inputs.first?.uid
        guard now != tappedInput else { return }
        tappedInput = now
        routeChanges += 1
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        guard capture(processed: processed) else { return stop() }
        engine.prepare()
        do { try engine.start() } catch { return stop() }
        player.play()
        cuePlayer.play()
    }

    func resume() {
        guard running else { return }
        try? AVAudioSession.sharedInstance().setActive(true)
        if !engine.isRunning {
            engine.inputNode.removeTap(onBus: 0)
            // The input it's tapped on now, so the route notification of the same change doesn't restart it a second time.
            tappedInput = AVAudioSession.sharedInstance().currentRoute.inputs.first?.uid
            guard capture(processed: processed) else { return stop() }
            engine.prepare()
            do { try engine.start() } catch { return stop() }
        }
        if !player.isPlaying { player.play() }
        if !cuePlayer.isPlaying { cuePlayer.play() }
        Self.log.notice("voice_resumed=\(self.engine.isRunning, privacy: .public)")
    }

    func stop() {
        watch?.cancel()
        watch = nil
        resumers.forEach { NotificationCenter.default.removeObserver($0) }
        resumers = []
        if running {
            engine.inputNode.removeTap(onBus: 0)
            let c = counts.line
            Self.log.notice("voice_mic buffers=\(c.buffers, privacy: .public) converted=\(c.converted, privacy: .public) failed=\(c.failed, privacy: .public) bytes=\(c.bytes, privacy: .public) channels=\(c.channels, privacy: .public) rate=\(c.rate, privacy: .public)")
        }
        if played + unplayed > 0 {
            Self.log.notice("voice_play buffers=\(self.played, privacy: .public) dropped=\(self.unplayed, privacy: .public) playing=\(self.player.isPlaying, privacy: .public) engine=\(self.engine.isRunning, privacy: .public)")
        }
        running = false
        player.stop()
        cuePlayer.stop()
        if engine.isRunning { engine.stop() }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// The microphone's sound as the wire takes it, on the audio thread: 16-bit integers, mono, 24 kHz.
    /// The microphone's converter to the wire. Voice processing can hand the tap several channels (an iPad gave 3 at
    /// 48 kHz): the processed voice is on the first, and a converter left to itself turns such a discrete layout into
    /// silence, so the first channel is mapped to the mono wire explicitly.
    nonisolated static func micConverter(from input: AVAudioFormat, to wire: AVAudioFormat) -> AVAudioConverter? {
        guard let converter = AVAudioConverter(from: input, to: wire) else { return nil }
        if input.channelCount > 1 { converter.channelMap = [0] }
        return converter
    }

    nonisolated static func recording(_ converter: AVAudioConverter, to wire: AVAudioFormat, counts: VoiceMicCounts,
                                              onPCM: @escaping @Sendable (Data) -> Void) -> AVAudioNodeTapBlock {
        nonisolated(unsafe) let converter = converter
        nonisolated(unsafe) let wire = wire
        return { buffer, _ in
            if let data = heard(buffer, with: converter, to: wire, counts: counts) { onPCM(data) }
        }
    }

    /// One buffer from the tap: converted to the wire's PCM and counted, converted or not.
    nonisolated static func heard(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to wire: AVAudioFormat,
                                  counts: VoiceMicCounts) -> Data? {
        let data = convert(buffer, with: converter, to: wire)
        counts.buffer(data)
        return data
    }

    nonisolated static func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter, to wire: AVAudioFormat) -> Data? {
        // An empty buffer is nothing heard: never fed, so the resampler's held tail doesn't pass as sound.
        guard buffer.frameLength > 0 else { return nil }
        let ratio = wire.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: wire, frameCapacity: capacity) else { return nil }
        nonisolated(unsafe) var fed = false
        nonisolated(unsafe) let input = buffer
        var error: NSError?
        let status = converter.convert(to: out, error: &error) { _, inputStatus in
            if fed {
                inputStatus.pointee = .noDataNow
                return nil
            }
            fed = true
            inputStatus.pointee = .haveData
            return input
        }
        guard status != .error, error == nil, out.frameLength > 0, let samples = out.int16ChannelData else { return nil }
        return Data(bytes: samples[0], count: Int(out.frameLength) * MemoryLayout<Int16>.size)
    }

    /// The relay's 16-bit little-endian samples as floats the player takes.
    nonisolated static func floats(_ pcm: Data, format: AVAudioFormat) -> AVAudioPCMBuffer? {
        let count = pcm.count / MemoryLayout<Int16>.size
        guard count > 0, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)),
              let out = buffer.floatChannelData else { return nil }
        pcm.withUnsafeBytes { raw in
            for i in 0..<count {
                let sample = Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))
                out[0][i] = Float(sample) / 32768
            }
        }
        buffer.frameLength = AVAudioFrameCount(count)
        return buffer
    }
}

/// The taf's voice made loud enough on a phone's or tablet's speaker (the owner's iPad, 11 Dec: "it is still low"). Voice
/// Live's level comes as it is (the relay never scales it), so this is the chain's only gain: raised toward a speech level
/// of −16 dBFS RMS (about −16 LUFS for speech) by at most +12 dB, never lowered, and held under −1 dBFS by a soft limiter
/// above −3 dBFS, so it never clips. The gain follows the voice slowly, from frames that carry speech only, so a pause
/// never pumps it up, and ramps across each frame, so it never steps. It counts the voice as it came and as it was played, while it spoke, for the call's `mic` message.
struct VoiceLoudness {
    /// −16 dBFS: the speech level the voice is raised toward.
    static let target: Float = 0.1585
    /// −13 dBFS on an iPad, whose speaker plays a voice quieter than a phone's at the same step:
    /// the same limiter holds its peaks under −1 dBFS.
    static let padTarget: Float = 0.2239
    /// This call's speech level: `target`, or `padTarget` on an iPad until the raw microphone takes over (`target` again).
    var aim: Float = VoiceLoudness.target
    /// +12 dB: the most it's raised.
    static let maxGain: Float = 3.981
    /// −3 dBFS: below it the limiter changes nothing.
    static let knee: Float = 0.7079
    /// −1 dBFS: the limiter's ceiling, never passed.
    static let ceiling: Float = 0.8913
    /// −50 dBFS RMS: a quieter frame is a pause, which neither moves the gain nor counts toward the levels.
    static let speech: Float = 0.003162
    /// Each speech frame moves the voice's level this part of the way toward its own.
    static let follow: Float = 0.2

    /// The voice's running RMS, from speech frames; none before the first.
    private(set) var level: Float?
    /// The gain the last frame ended at: each frame ramps from it to its own, so a step never clicks.
    private var lastGain: Float = 1
    private var voiceSquares = 0.0, loudSquares = 0.0, speechSamples = 0
    private var voiceTop: Float = 0, loudTop: Float = 0

    /// What the next frame is multiplied by, from 1 (0 dB) to `maxGain`.
    var gain: Float {
        guard let level, level > 0 else { return 1 }
        return min(max(aim / level, 1), Self.maxGain)
    }

    mutating func apply(_ samples: UnsafeMutablePointer<Float>, count: Int) {
        guard count > 0 else { return }
        var squares = 0.0
        var top: Float = 0
        for i in 0..<count {
            squares += Double(samples[i] * samples[i])
            top = max(top, abs(samples[i]))
        }
        let rms = Float((squares / Double(count)).squareRoot())
        let spoken = rms >= Self.speech
        if spoken { level = level.map { $0 + (rms - $0) * Self.follow } ?? rms }
        let from = lastGain, to = gain
        lastGain = to
        var loud = 0.0
        for i in 0..<count {
            let v = Self.limit(samples[i] * (from + (to - from) * Float(i + 1) / Float(count)))
            samples[i] = v
            loud += Double(v * v)
            if spoken { loudTop = max(loudTop, abs(v)) }
        }
        guard spoken else { return }
        voiceTop = max(voiceTop, top)
        voiceSquares += squares
        loudSquares += loud
        speechSamples += count
    }

    /// A sample through the soft limiter: unchanged up to `knee`, then bent toward `ceiling`, which it never passes.
    static func limit(_ v: Float) -> Float {
        let a = abs(v)
        guard a > knee else { return v }
        let room = ceiling - knee
        let bent = knee + room * Float(tanh(Double((a - knee) / room)))
        return v < 0 ? -bent : bent
    }

    private static func whole(_ v: Float) -> Int { Int((min(max(v, 0), 1) * 32768).rounded()) }
    private func rms(_ squares: Double) -> Float { speechSamples > 0 ? Float((squares / Double(speechSamples)).squareRoot()) : 0 }
    var voiceRMS: Int { Self.whole(rms(voiceSquares)) }
    var voicePeak: Int { Self.whole(voiceTop) }
    var loudRMS: Int { Self.whole(rms(loudSquares)) }
    var loudPeak: Int { Self.whole(loudTop) }
}
