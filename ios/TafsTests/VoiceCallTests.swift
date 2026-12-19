import AVFoundation
import SwiftUI
import UIKit
import XCTest
@testable import Tafs

/// Talking to a taf on the iPhone and iPad (docs/voice.md, contracts/voice-call.json and voice-call-socket.json): consent
/// A drawn only whole and given for the words drawn, the call started with tafs cloud's id for the taf (never the KIFF
/// agent: a call on the agent's id was refused `not_your_taf` on a real phone), a refusal said in tafs cloud's words, and
/// the socket's rules (the hello first, an unknown message ends the call, audio only in whole frames).
@MainActor
final class VoiceCallTests: XCTestCase {
    private static let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    private func contract(_ name: String) throws -> [String: Any] {
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: Self.repo.appendingPathComponent("contracts/\(name).json"))) as? [String: Any]
        return try XCTUnwrap(root?["answer"] as? [String: Any])
    }

    /// One answer of a contract, unwrapped, as JSON text.
    private func part(_ name: String, _ key: String) throws -> String {
        try json(try XCTUnwrap(try contract(name)[key]))
    }

    private func json(_ object: Any) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: object), as: UTF8.self)
    }

    private func stubbedCloud() -> TafsCloud {
        StubProtocol.responses = [:]
        StubProtocol.sent = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TafsCloud(baseURL: URL(string: "https://cloud.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
    }

    @MainActor private final class Line: VoiceLine {
        var texts: [String] = []
        var frames: [Data] = []
        var closed = false
        /// Sends that fail, by their message: the line answers `failed` for them, as a socket whose send errored.
        var failing: Set<String> = []
        func text(_ message: String, failed: (@MainActor @Sendable () -> Void)?) {
            texts.append(message)
            if failing.contains(where: { message.contains($0) }) { failed?() }
        }
        func audio(_ pcm: Data) { frames.append(pcm) }
        func close() { closed = true }
        func sendCounts() -> (sent: Int, failed: Int) { (frames.count, 1) }
    }

    @MainActor private final class Dialer: VoiceDialer {
        let line = Line()
        var dialed: [URL] = []
        weak var listener: VoiceLineListener?
        func dial(_ url: URL, listener: VoiceLineListener) -> VoiceLine {
            dialed.append(url)
            self.listener = listener
            return line
        }
    }

    @MainActor private final class Sound: VoiceAudio {
        var micAllowed = true
        var micOn = false
        var played: [Data] = []
        var flushed = 0
        var stopped = 0
        func startMic(_ onPCM: @escaping @Sendable (Data) -> Void) -> Bool { micOn = micAllowed; return micAllowed }
        func play(_ pcm: Data) { played.append(pcm) }
        func flush() { flushed += 1 }
        func stop() { micOn = false; stopped += 1 }
        var counts = VoiceRelay.MicCounts()
        func micCounts() -> VoiceRelay.MicCounts { counts }
        var echoUnguarded = false
        var cues: [VoiceCue] = []
        func cue(_ cue: VoiceCue) { cues.append(cue) }
    }

    private var start: VoiceStart {
        VoiceStart(call: "call_1", url: "wss://voice.test/v1/call", ticket: "tkt_secret", voiceSession: "vs_secret", maxSeconds: 600,
                   dayLeftSeconds: 1800, includedSecondsLeft: 600, creditsPerMinute: 20)
    }

    // MARK: Consent A

    func testConsentAFromTheContractIsDrawnWholeAndAnyChangedWordIsNot() throws {
        let read = try JSONDecoder().decode(VoiceConsentRead.self, from: Data(try part("voice-call", "consent_read").utf8))
        XCTAssertTrue(read.on)
        XCTAssertFalse(read.given)
        XCTAssertTrue(read.drawable, "the contract's words hash to their own sha256")
        var changed = read
        changed.words.body += " "
        XCTAssertFalse(changed.drawable, "words that aren't the hashed ones are never drawn")
        var unseen = read
        unseen.words.title = "\u{200B}"
        unseen.words.sha256 = unseen.words.drawnSHA256
        XCTAssertFalse(unseen.drawable, "a title that draws nothing, even hashed: no Allow")
        var older = read
        older.words.version = "2026-01-01"
        XCTAssertFalse(older.drawable, "words for another version than the one in force are never drawn")
        let given = try JSONDecoder().decode(VoiceConsentRead.self, from: Data(try part("voice-call", "consent_given").utf8))
        XCTAssertTrue(given.given)
    }

    func testAllowSendsTheVersionAndHashOfTheWordsDrawnThenStartsTheCall() async throws {
        let cloud = stubbedCloud()
        let read = try contract("voice-call")
        StubProtocol.responses["GET /v1/me/voice"] = (200, try json(try XCTUnwrap(read["consent_read"])))
        StubProtocol.responses["POST /v1/me/voice/consent"] = (200, try json(try XCTUnwrap(read["consent_given"])))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        await voice.load()
        XCTAssertTrue(voice.talkable)
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        XCTAssertEqual(voice.asking, .taf(cloudID: "taf_1", name: "Day assistant"), "consent A first, not a call")
        XCTAssertTrue(StubProtocol.sent.filter { $0.url?.path.hasSuffix("/voice/session") == true }.isEmpty)
        await voice.allow()
        let yes = try XCTUnwrap(StubProtocol.sent.first { $0.httpMethod == "POST" && $0.url?.path == "/v1/me/voice/consent" })
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(yes.httpBody)) as? [String: String])
        let words = try XCTUnwrap(read["consent_read"] as? [String: Any])["words"] as? [String: Any]
        XCTAssertEqual(body["version"], words?["version"] as? String)
        XCTAssertEqual(body["sha256"], words?["sha256"] as? String)
        XCTAssertNil(voice.asking)
        XCTAssertEqual(dialer.dialed, [URL(string: "wss://voice.test/v1/call")!], "once given, the taf asked for is called")
    }

    // MARK: The start

    /// The app keys a taf by its KIFF agent; tafs cloud's routes take its own id. A call on the agent's id was refused
    /// `not_your_taf` on a real phone (Android's 1.79 and 1.80), so the call starts with tafs cloud's id.
    func testTheCallStartsWithTafsCloudsIdForTheTafNeverItsAgent() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let voice = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        let starts = StubProtocol.sent.filter { $0.httpMethod == "POST" && $0.url?.path.hasSuffix("/voice/session") == true }
        XCTAssertEqual(starts.map { $0.url?.path }, ["/v1/tafs/taf_1/voice/session"])
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(starts.first?.httpBody)) as? [String: String])
        XCTAssertEqual(body, ["lang": "fr"])

        // And the chat hands Talk tafs cloud's id for the taf, as its reads send it, never the agent.
        let chat = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/TafChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("model.mode == .kiff ? model.cloudTaf(for: tafID)?.id"))
        XCTAssertTrue(chat.contains("TalkButton(voice: model.voice, cloudID: cloudID, name:"))
        XCTAssertFalse(chat.contains("kiffAgent"), "the chat never hands Talk the KIFF agent")
        // Coach's chat has no Talk: Coach isn't on voice calls.
        let coach = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/SetupChatView.swift"), encoding: .utf8)
        XCTAssertFalse(coach.contains("TalkButton"))
    }

    /// A tap before anything read Talk's state (the car opens the app, and its tap comes before any chat on the phone read
    /// it) reads it first and calls, once: never a tap that does nothing. A read that fails starts nothing and leaves it unread.
    func testATapBeforeTalksStateWasReadReadsItFirstAndCalls() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let voice = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        XCTAssertNil(voice.read, "nothing read it yet")
        await voice.talk(cloudID: "taf_1", name: "Day assistant", car: VoiceCar(unlocked: true))
        XCTAssertNotNil(voice.read)
        XCTAssertEqual(StubProtocol.sent.filter { $0.httpMethod == "GET" && $0.url?.path == "/v1/me/voice" }.count, 1, "read once")
        XCTAssertEqual(StubProtocol.sent.filter { $0.httpMethod == "POST" && $0.url?.path == "/v1/tafs/taf_1/voice/session" }.count, 1, "and called")
        // Unreadable: no call, and still unread, so the car says it didn't reach the server.
        let off = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (503, "")
        let unread = VoiceCalls(cloud: { off }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        await unread.talk(cloudID: "taf_1", name: "Day assistant", car: VoiceCar(unlocked: true))
        XCTAssertNil(unread.read)
        XCTAssertNil(unread.call)
        XCTAssertFalse(StubProtocol.sent.contains { $0.url?.path.hasSuffix("/voice/session") == true })
        // The car says why on every tap that didn't call.
        let scene = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/CarPlay/CarScene.swift"), encoding: .utf8)
        for line in ["guard let cloudID = model.cloudTaf(for: taf.id)?.id else { return say(Words.Car.cantTakeCalls) }",
                     "if let error = model.voice.error { return say(error) }",
                     "guard let read = model.voice.read else { return say(Words.Error.offline) }",
                     "if !read.on { return say(Words.Car.talkOff) }",
                     "if model.voice.asking != nil { say(Words.Car.allowVoiceFirst) }"] {
            XCTAssertTrue(scene.contains(line), line)
        }
    }

    /// End reaches tafs cloud whatever the relay heard (`POST /v1/me/voice/end`), beside the relay's `hangup`, for a call this
    /// process holds. With none (a stale Live Activity after a relaunch), nothing is sent: tafs cloud's End names no call
    /// yet, so it could end the person's live call on another device. Its answer is read leniently: none ended is fine.
    func testEndEndsThisProcesssCallOnTafsCloudAndNoOtherOne() async throws {
        _ = stubbedCloud()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://end.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        func ends() -> Int { StubProtocol.sent.filter { $0.url?.host == "end.test" && $0.url?.path == "/v1/me/voice/end" }.count }
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        StubProtocol.responses["POST /v1/me/voice/end"] = (200, #"{"ended":true}"#)
        let voice = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        voice.hangUp()
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(ends(), 0, "no call here: nothing is ended on tafs cloud")
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        XCTAssertNotNil(voice.call)
        voice.hangUp()
        for _ in 0..<50 where ends() == 0 { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(ends(), 1, "this process's call is ended on tafs cloud")
        // By name: the id the start answered, so a late End can't end another call open by then.
        let end = try XCTUnwrap(StubProtocol.sent.last { $0.url?.host == "end.test" && $0.url?.path == "/v1/me/voice/end" })
        XCTAssertEqual(try JSONSerialization.jsonObject(with: try XCTUnwrap(end.httpBody)) as? [String: String], ["call": "c1"])
        XCTAssertEqual(try JSONDecoder().decode(VoiceEnded.self, from: Data(#"{"ended":true}"#.utf8)), VoiceEnded(ended: true))
        XCTAssertEqual(try JSONDecoder().decode(VoiceEnded.self, from: Data("{}".utf8)), VoiceEnded(ended: false))
    }

    /// The window connected again while a call goes on (it keeps the process alive): the leftover check leaves the live call
    /// and its Live Activity alone. With no call in this process, a leftover Live Activity ends, and no End is sent.
    func testALeftoverCheckNeverEndsALiveCall() async throws {
        // Its own host: an End sent late by an earlier test's hang-up (to cloud.test) is never counted here.
        _ = stubbedCloud()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://leftover.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        func ends() -> Int { StubProtocol.sent.filter { $0.url?.host == "leftover.test" && $0.url?.path == "/v1/me/voice/end" }.count }
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        StubProtocol.responses["POST /v1/me/voice/end"] = (200, #"{"ended":true}"#)
        let voice = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        XCTAssertNotNil(voice.call, "a call is on")
        var checked = false
        await voice.endLeftovers { checked = true; return true }
        XCTAssertFalse(checked, "a live call's Live Activity is never looked at")
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(ends(), 0, "and the live call isn't ended")

        // No call in this process: the leftover Live Activity goes, and nothing is ended on tafs cloud (End names no call;
        // the relay ends a call whose app went quiet).
        let fresh = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        await fresh.endLeftovers { checked = true; return true }
        XCTAssertTrue(checked)
        try await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertEqual(ends(), 0)
    }

    /// tafs cloud's End names no call: hung up and called again at once, the End goes first, so it never closes the new call.
    func testTheNextCallStartsOnlyAfterTheLastEnd() async throws {
        _ = stubbedCloud()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        let cloud = TafsCloud(baseURL: URL(string: "https://order.test")!, token: "kiff_dev_x", session: URLSession(configuration: config))
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        StubProtocol.responses["POST /v1/me/voice/end"] = (200, #"{"ended":true}"#)
        let voice = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        voice.hangUp()
        for _ in 0..<50 where voice.call != nil { try await Task.sleep(nanoseconds: 20_000_000) }
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        let paths = StubProtocol.sent.filter { $0.url?.host == "order.test" }.compactMap { $0.url?.path }
        let end = try XCTUnwrap(paths.firstIndex(of: "/v1/me/voice/end"))
        let second = try XCTUnwrap(paths.lastIndex(of: "/v1/tafs/taf_1/voice/session"))
        XCTAssertEqual(paths.filter { $0 == "/v1/tafs/taf_1/voice/session" }.count, 2, "called twice")
        XCTAssertLessThan(end, second, "the End went before the next start")
    }

    /// Mute (docs/voice.md, the relay's terms): `{type: mute, on}` with a JSON boolean, never before the hello, since the
    /// relay reads the first frame as the hello and ends the call on anything else. A mute made while the call connects goes
    /// right after the hello. Muted, the microphone's frames go as silence of the same length, never as none; a mute that
    /// changes nothing sends nothing, and an ended call sends none.
    func testMuteTellsTheRelayOnlyAfterTheHelloAndSendsSilence() throws {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        session.mute(true)
        XCTAssertTrue(dialer.line.texts.isEmpty, "nothing before the hello")
        session.lineOpened()
        XCTAssertEqual(dialer.line.texts.count, 2)
        XCTAssertTrue(dialer.line.texts[0].contains(#""type":"hello""#), "the hello first")
        XCTAssertEqual(dialer.line.texts[1], #"{"on":true,"type":"mute"}"#, "then the mute made while it connected")
        let pcm = Data((0..<960).map { UInt8($0 % 251) })
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, Data(count: 960), "muted: silence of the same length")
        session.mute(true)
        XCTAssertEqual(dialer.line.texts.count, 2, "no change, nothing sent")
        session.mute(false)
        XCTAssertEqual(dialer.line.texts.last, #"{"on":false,"type":"mute"}"#)
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, pcm, "unmuted: the microphone again")
        session.hangUp()
        let afterEnd = dialer.line.texts.count
        session.mute(true)
        XCTAssertEqual(dialer.line.texts.count, afterEnd, "nothing once the call is over")
        XCTAssertEqual(VoiceRelay.mute(true), #"{"on":true,"type":"mute"}"#)
    }

    /// The raw microphone (`processed` 3, no echo cancelling) hears the loudspeaker: while the voice the app queued is still
    /// playing, and for `echoTail` after, its frames go as silence of the same length, so the relay never takes the taf's
    /// own answer as a turn (the owner's 6689 call). A flush stops it at once; once played, the person is heard again. With
    /// echo cancelling, the microphone always goes as it came.
    func testTheRawMicrophoneSendsSilenceWhileTheVoicePlays() throws {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        var clock = Date(timeIntervalSince1970: 1_000)
        session.now = { clock }
        session.open()
        session.lineOpened()
        let pcm = Data((0..<960).map { UInt8($0 % 251) })
        // 1 s of voice at 24 kHz, 16-bit, in frames the socket allows (16 KB at most): three of a third of a second.
        func playSecond() { for _ in 0..<3 { session.lineAudio(Data(count: 16_000)) } }
        // With echo cancelling: the microphone as it came, voice playing or not.
        playSecond()
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, pcm, "echo cancelled: the microphone while the voice plays")
        // The raw microphone, while two seconds of voice play.
        clock = clock.addingTimeInterval(2)
        sound.echoUnguarded = true
        playSecond()
        playSecond()
        clock = clock.addingTimeInterval(1.5)
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, Data(count: 960), "raw: silence of the same length while the voice plays")
        clock = clock.addingTimeInterval(0.7) // 2.2 s: inside the tail
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, Data(count: 960), "raw: silence for the echo's tail")
        clock = clock.addingTimeInterval(0.2) // 2.4 s: played, tail over
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, pcm, "raw: the person is heard once the voice has played")
        // A flush (the relay heard the person) stops the voice now: only its tail is left silent.
        playSecond()
        session.lineText(#"{"type":"flush"}"#)
        XCTAssertEqual(sound.flushed, 1)
        clock = clock.addingTimeInterval(0.31)
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, pcm, "raw: after a flush, heard once the tail is over")
    }

    /// The call's own sounds, as the voice test page's: the tone each time the relay turns to listening, the taps while the
    /// taf works, stopped at the voice's first frame. On the raw microphone there are no taps, and the tone counts toward
    /// the echo's silence.
    func testTheCallsSoundsFollowItsState() throws {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        var clock = Date(timeIntervalSince1970: 1_000)
        session.now = { clock }
        session.open()
        session.lineOpened()
        func state(_ s: String) { session.lineText(#"{"type":"state","state":""# + s + #""}"#) }
        state("listening")
        XCTAssertEqual(sound.cues, [.listening])
        state("listening")
        XCTAssertEqual(sound.cues, [.listening], "once per turn to listening")
        state("working")
        XCTAssertEqual(sound.cues.last, .working(true), "the taps while the taf works")
        state("working")
        XCTAssertEqual(sound.cues.count, 2, "the taps go on: nothing new")
        session.lineAudio(Data(count: 960))
        XCTAssertEqual(sound.cues.last, .working(false), "stopped at the voice's first frame")
        state("speaking")
        state("listening")
        XCTAssertEqual(sound.cues, [.listening, .working(true), .working(false), .listening])
        // The raw microphone: no taps, and the tone goes as silence with its tail.
        sound.echoUnguarded = true
        state("working")
        XCTAssertEqual(sound.cues.count, 4, "no taps the microphone would hear")
        clock = clock.addingTimeInterval(5)
        state("listening")
        XCTAssertEqual(sound.cues.last, .listening)
        let pcm = Data((0..<960).map { UInt8($0 % 251) })
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, Data(count: 960), "raw: the tone counts as voice")
        clock = clock.addingTimeInterval(VoiceCues.listeningSeconds + VoiceSession.echoTail + 0.01)
        session.recorded(pcm)
        XCTAssertEqual(dialer.line.frames.last, pcm, "raw: heard once the tone and its tail are over")
    }

    /// The cues are the test page's numbers: the tone 160 ms from nothing, at most 0.12, then
    /// quiet; the taps 1.6 s, the same every time, soft, with quiet between them.
    func testTheCuesAreTheTestPagesSounds() {
        let rate = VoiceRelay.sampleRate
        let tone = VoiceCues.listening(rate: rate)
        XCTAssertEqual(tone.count, 4_320, "160 ms of tone and 20 ms of quiet at 24 kHz")
        let peak = tone.map(abs).max() ?? 0
        XCTAssertGreaterThan(peak, 0.1)
        XCTAssertLessThanOrEqual(peak, 0.12)
        XCTAssertLessThan(abs(tone[0]), 0.001, "it starts from nothing")
        XCTAssertTrue(tone[3_840...].allSatisfy { $0 == 0 }, "quiet after 160 ms")
        let taps = VoiceCues.working(rate: rate)
        XCTAssertEqual(taps.count, 38_400, "1.6 s, looped")
        XCTAssertEqual(taps, VoiceCues.working(rate: rate), "the same taps every time")
        let tapPeak = taps.map(abs).max() ?? 0
        XCTAssertGreaterThan(tapPeak, 0.005)
        XCTAssertLessThan(tapPeak, 0.1, "soft")
        let gap = taps[2_400..<3_840].map(abs).max() ?? 1
        XCTAssertLessThan(gap, tapPeak / 20, "quiet between the taps at 0 and 0.17 s")
    }

    /// On an iPad, the `mic` message says why its echo-cancelled input wasn't taken, as a whole number (`pad_ec`), since the
    /// relay keeps only numbers. Off an iPad the key isn't sent at all.
    func testTheMicMessageSaysWhyAnIPadIsntOnItsEchoCancelledInput() throws {
        func read(_ c: VoiceRelay.MicCounts) throws -> [String: Any] {
            try XCTUnwrap(JSONSerialization.jsonObject(with: Data(VoiceRelay.mic(c).utf8)) as? [String: Any])
        }
        for code in 0...3 {
            XCTAssertEqual(try read(VoiceRelay.MicCounts(padEC: code))["pad_ec"] as? Int, code)
        }
        XCTAssertNil(try read(VoiceRelay.MicCounts())["pad_ec"], "off an iPad: no key")
        XCTAssertEqual(try read(VoiceRelay.MicCounts(padEC: -4))["pad_ec"] as? Int, 0, "a whole number from 0, as every count")
    }

    /// The `mic` message says which input the microphone was on (`in_port`) and how often the route changed (`route_changes`),
    /// so a car call that hears nothing names its input (13 Dec: `buffers` 0, processed and raw, with no input said).
    func testTheMicMessageSaysWhichInputAndHowOftenTheRouteChanged() throws {
        func read(_ c: VoiceRelay.MicCounts) throws -> [String: Any] {
            try XCTUnwrap(JSONSerialization.jsonObject(with: Data(VoiceRelay.mic(c).utf8)) as? [String: Any])
        }
        let said = try read(VoiceRelay.MicCounts(inPort: 2, routeChanges: 3))
        XCTAssertEqual(said["in_port"] as? Int, 2)
        XCTAssertEqual(said["route_changes"] as? Int, 3)
        let none = try read(VoiceRelay.MicCounts())
        XCTAssertNil(none["in_port"])
        XCTAssertNil(none["route_changes"])
        // The ports by their own names: the phone's mic, Bluetooth hands-free, the car, another, none.
        XCTAssertEqual(PhoneVoiceAudio.portCode(AVAudioSession.Port(rawValue: "MicrophoneBuiltIn")), 0)
        XCTAssertEqual(PhoneVoiceAudio.portCode(.builtInMic), 0)
        XCTAssertEqual(PhoneVoiceAudio.portCode(.bluetoothHFP), 1)
        XCTAssertEqual(PhoneVoiceAudio.portCode(.carAudio), 2)
        XCTAssertEqual(PhoneVoiceAudio.portCode(.headsetMic), 3)
        XCTAssertEqual(PhoneVoiceAudio.portCode(nil), 4)
        // A car call: the car's microphone and speakers (a voice call's mode, no loudspeaker override), other audio lowered,
        // the car's input asked for by name, and the tap made again on every route change.
        let audio = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/VoiceSession.swift"), encoding: .utf8)
        XCTAssertTrue(audio.contains("try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .duckOthers])"))
        XCTAssertTrue(audio.contains("if let port = Self.carInput(session.availableInputs ?? []) { try? session.setPreferredInput(port) }"))
        XCTAssertTrue(audio.contains("forName: AVAudioSession.routeChangeNotification"))
        // One real change, one restart: a notification that leaves the input the same (the app's own setCategory or
        // setPreferredInput) neither counts nor restarts.
        XCTAssertTrue(audio.contains("guard now != tappedInput else { return }"))
        let calls = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/VoiceCalls.swift"), encoding: .utf8)
        XCTAssertTrue(calls.contains("callAudio.inCar(car != nil)"))
        // A route change on audio that isn't running (before its start, or after `stop`) starts no tap and counts nothing.
        let idle = PhoneVoiceAudio()
        idle.routeChanged()
        idle.stop()
        idle.routeChanged()
        XCTAssertEqual(idle.micCounts().routeChanges, 0)
        // A simulator may have no input route, where an unguarded change would count 0 too: the guard itself is pinned.
        XCTAssertTrue(audio.contains("func routeChanged() {\n        guard running else { return }"), "no tap after stop or before start")
    }

    /// `mic.peak` is what went to the relay: a muted call's loud microphone never shows in it (as Android's).
    func testAMutedCallsPeakIsWhatWasSentNotWhatWasHeard() throws {
        func level(_ v: Int16) -> Data {
            var data = Data()
            for _ in 0..<480 { withUnsafeBytes(of: v.littleEndian) { data.append(contentsOf: $0) } }
            return data
        }
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        session.lineOpened()
        session.recorded(level(1_000))
        XCTAssertEqual(session.counted().peak, 1_000)
        session.mute(true)
        session.recorded(level(20_000))
        XCTAssertEqual(session.counted().peak, 1_000, "loud while muted: nothing of it was sent")
        session.mute(false)
        session.recorded(level(3_000))
        XCTAssertEqual(session.counted().peak, 3_000)
    }

    /// The call made small (`design/voice-f-mockup`, "During the call, made small"): the bar stands in for the call screen
    /// and the call goes on; Mute from it tells the relay; the bar's time counts from the call's first state; each message the
    /// call sends the taf reads the chat again, once; and the call's end clears all of it. An ended call is never made small.
    func testACallMadeSmallKeepsGoingMutesAndReadsTheChatAtEachSend() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        var sent: [String] = []
        voice.onSent = { sent.append($0) }
        voice.makeSmall(true)
        XCTAssertFalse(voice.small, "no call, nothing to make small")
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        let line = try XCTUnwrap(dialer.listener)
        line.lineOpened()
        XCTAssertNil(voice.openedAt, "not open until the relay says so")
        line.lineText(#"{"type":"state","state":"listening"}"#)
        XCTAssertNotNil(voice.openedAt)
        voice.makeSmall(true)
        XCTAssertTrue(voice.small)
        XCTAssertNotNil(voice.call, "made small, the call goes on")
        voice.mute(true)
        XCTAssertTrue(voice.muted)
        XCTAssertEqual(dialer.line.texts.last, #"{"on":true,"type":"mute"}"#)
        line.lineText(#"{"type":"sent","message":"m1","text":"Draft a reply to Acme"}"#)
        XCTAssertEqual(sent, ["taf_1"], "a message sent: the chat is read again")
        line.lineText(#"{"type":"state","state":"thinking"}"#)
        XCTAssertEqual(sent, ["taf_1"], "once per send")
        line.lineText(#"{"type":"sent","message":"m2","text":"And file the invoice"}"#)
        XCTAssertEqual(sent, ["taf_1", "taf_1"])
        voice.makeSmall(false)
        XCTAssertFalse(voice.small, "a tap on the bar opens the call screen again")
        voice.makeSmall(true)
        line.lineText(#"{"type":"ended","reason":"time"}"#)
        XCTAssertNil(voice.call)
        XCTAssertFalse(voice.small)
        XCTAssertFalse(voice.muted)
        XCTAssertNil(voice.openedAt)
        // The bar's time: minutes and seconds.
        let now = Date()
        XCTAssertEqual(VoiceCallBar.time(since: now.addingTimeInterval(-58), now: now), "0:58")
        XCTAssertEqual(VoiceCallBar.time(since: now.addingTimeInterval(-605), now: now), "10:05")
        XCTAssertEqual(VoiceCallBar.time(since: nil, now: now), "0:00")
        // The views: the cover is off while small and never hangs up for it; the bar sits at the top of the app, over every
        // screen; Talk is hidden and the composer's mic dimmed while a call is on; leaving the chat, picking another taf or
        // the background never ends a call.
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/VoiceViews.swift"), encoding: .utf8)
        XCTAssertTrue(views.contains("Binding(get: { voice.call != nil && !voice.small },"))
        XCTAssertTrue(views.contains("set: { shown in if !shown, !voice.small { voice.hangUp(); voice.close() } }"))
        XCTAssertTrue(views.contains(".safeAreaInset(edge: .top, spacing: 0) { VoiceCallBar(voice: voice) }"), "the bar at the app's top")
        XCTAssertTrue(views.contains("Text(VoiceCallBar.time(since: voice.openedAt, now: now.date)).monospacedDigit()\n                            .scaledFont(13, weight: .semibold).foregroundColor(VoiceCallBar.live)"), "the time under the name on the full screen")
        XCTAssertFalse(views.contains("scenePhase"), "the background never ends a call")
        XCTAssertTrue(views.contains("Button { voice.makeSmall(true) } label: {"), "the chevron")
        XCTAssertTrue(views.contains(".accessibilityLabel(Words.Voice.Call.minimize)"))
        XCTAssertTrue(views.contains(".accessibilityLabel(Words.Voice.Call.barLabel(taf: call.name))"))
        let chat = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/TafChatView.swift"), encoding: .utf8)
        // Each read where the calls are watched (`CallWatch`, `TalkButton`): the chat watches only the app's model, so the bar,
        // Talk and the mic follow a call's changes at once (the UI tests' made small and server's end).
        XCTAssertFalse(chat.contains("VoiceCallBar("), "the bar isn't the chat's: it's the app's")
        XCTAssertTrue(views.contains("if voice.talkable, voice.call == nil {"), "Talk hidden during a call")
        XCTAssertFalse(chat.contains("guard model.voice.call == nil"), "never read where the chat doesn't watch the calls")
        XCTAssertTrue(chat.contains(".disabled(voice.call != nil)"), "the composer's mic off during a call")
        XCTAssertTrue(chat.contains("struct CallWatch<Content: View>: View {\n    @ObservedObject var voice: VoiceCalls"))
        XCTAssertFalse(chat.contains("model.voice.hangUp()"), "the chat never ends a call: leaving it or picking another taf keeps it")
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("voice.onSent = { [weak self] cloudID in self?.callEnded(cloudID: cloudID) }"))
    }

    /// A call's words are its taf's chat messages: once the call is over (the relay ended it, or the person hung up), the
    /// app is told once, with tafs cloud's id for the taf, and reads that chat again then, as Windows, Linux and Android
    /// do, rather than at the chat's next read, which waits while nothing is at work.
    func testACallThatEndsTellsTheAppOnceWithItsTafsId() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "fr" })
        var ended: [String] = []
        voice.onEnded = { ended.append($0) }
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        let line = try XCTUnwrap(dialer.listener)
        line.lineOpened()
        line.lineText(#"{"type":"state","state":"listening"}"#)
        XCTAssertEqual(voice.call?.state.state, "listening")
        XCTAssertEqual(ended, [], "an open call that changes state isn't over")
        line.lineText(#"{"type":"ended","reason":"hangup"}"#)
        XCTAssertEqual(ended, ["taf_1"], "over: told once, with tafs cloud's id")
        // Ended by the relay: the screen closes by itself, and the chat says why above its box. Talk can be tapped again.
        XCTAssertNil(voice.call, "never left on a dead call")
        XCTAssertEqual(voice.error, Words.Voice.Call.ended)
        XCTAssertEqual(voice.errorTaf, "taf_1")
        voice.hangUp()
        line.lineText(#"{"type":"ended","reason":"time"}"#)
        XCTAssertEqual(ended, ["taf_1"], "and only once")

        // The app reads that taf's chat again then.
        let model = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("voice.onEnded = { [weak self] cloudID in self?.callEnded(cloudID: cloudID) }"))
        XCTAssertTrue(model.contains("guard mode == .kiff, let tafID = tafID(cloud: cloudID) else { return }\n        Task { await loadChat(tafID) }"))
    }

    /// Dates and times are said where the person is, never in UTC. A call's start, as every request to tafs cloud, carries this device's
    /// IANA zone (`X-Time-Zone`, as Android's): tafs cloud says dates and times there, else in the account's zone.
    func testTheCallsStartAndEveryRequestCarryThisDevicesTimeZone() async throws {
        let cloud = stubbedCloud()
        let before = TafsCloud.deviceTimeZone
        TafsCloud.deviceTimeZone = { "Pacific/Kiritimati" }
        defer { TafsCloud.deviceTimeZone = before }
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        _ = try await cloud.startVoice(cloudID: "taf_1", lang: "en")
        let start = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/taf_1/voice/session" })
        XCTAssertEqual(start.value(forHTTPHeaderField: "X-Time-Zone"), "Pacific/Kiritimati")
        XCTAssertEqual(start.value(forHTTPHeaderField: "X-Tafs-App"), TafsCloud.app(), "the app and its build")
        #if targetEnvironment(macCatalyst)
        XCTAssertTrue(TafsCloud.app().hasPrefix("maccatalyst/"), "the Mac App Store app says maccatalyst, never ios")
        #else
        XCTAssertTrue(TafsCloud.app().hasPrefix("ios/"), "an iPhone or iPad says ios")
        #endif

        // Every request built for tafs cloud, in any of its files (the plain one, the message and run streams, the cached
        // read, Drive's stream), sets the zone where it sets the language. KIFF's and planque's requests aren't tafs cloud's.
        let kiff = Self.repo.appendingPathComponent("ios/Tafs/KIFF")
        let files = try FileManager.default.contentsOfDirectory(atPath: kiff.path).filter { $0.hasPrefix("TafsCloud") && $0.hasSuffix(".swift") }
        XCTAssertTrue(files.contains("TafsCloud+Drive.swift"), "every TafsCloud file is read: \(files)")
        var language = 0, zone = 0
        for file in files {
            let source = try String(contentsOf: kiff.appendingPathComponent(file), encoding: .utf8)
            let here = source.components(separatedBy: "forHTTPHeaderField: \"Accept-Language\")").count - 1
            let zoned = source.components(separatedBy: "deviceTimeZone(), forHTTPHeaderField:").count - 1
            XCTAssertEqual(zoned, here, "\(file): each request with the language carries the zone")
            let built = source.components(separatedBy: ".app(), forHTTPHeaderField:").count - 1
            XCTAssertEqual(built, here, "\(file): each request with the language says the app and its build")
            language += here
            zone += zoned
        }
        XCTAssertGreaterThanOrEqual(language, 5)
        XCTAssertEqual(zone, language)
    }

    func testAPersonsHangUpTellsTheAppToo() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_2/voice/session"] = (200, #"{"call":"c2","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "en" })
        var ended: [String] = []
        voice.onEnded = { ended.append($0) }
        await voice.load()
        await voice.talk(cloudID: "taf_2", name: "Front desk")
        try XCTUnwrap(dialer.listener).lineOpened()
        voice.hangUp()
        XCTAssertEqual(ended, ["taf_2"])
        XCTAssertNil(voice.call, "the person's hang-up closes the screen")
        XCTAssertNil(voice.error, "with no line: they chose it")
        voice.close()
        XCTAssertEqual(ended, ["taf_2"], "closing the screen after isn't a second end")
    }

    /// A call's turns in the taf's chat (`contracts/voice-call-turns.json`): the person's spoken words are their own sender
    /// (`said`), never `owner`, and the voice's are `voice`, never `taf`, so nothing that reads the person's last typed message
    /// or the taf's answer takes one. The chat read asks for them (`?spoken_turns=1`). A sender tafs cloud adds later is
    /// left out, never a failed read; a message of a known sender that doesn't read still fails it.
    func testACallsTurnsReadAsTheirOwnSendersAndAnUnknownSenderIsLeftOut() async throws {
        let cloud = stubbedCloud()
        let turns = try contract("voice-call-turns")
        StubProtocol.responses["GET /v1/tafs/taf_1/conversation"] = (200, try json(["messages": (turns["messages"] as? [Any] ?? []) + [
            ["at": "2026-12-06T09:00:02.000Z", "from": "taf", "kind": "message", "text": "Done.", "session": "sess1"],
            ["at": "2026-12-06T09:00:03.000Z", "from": "owner", "kind": "message", "text": "Typed.", "session": "sess1"],
            ["at": "2026-12-06T09:00:04.000Z", "from": "someone_new", "kind": "message", "text": "?", "session": "sess1"],
        ]]))
        let thread = try await cloud.conversation("taf_1")
        XCTAssertEqual(thread.messages.map(\.from), [.said, .voice, .taf, .owner], "the contract's two turns, then the rest; the unknown one left out")
        XCTAssertEqual(StubProtocol.sent.last { $0.url?.path == "/v1/tafs/taf_1/conversation" }?.url?.query, "spoken_turns=1")
        StubProtocol.responses["GET /v1/tafs/taf_1/conversation"] = (200, #"{"messages":[{"from":"owner"}]}"#)
        do {
            _ = try await cloud.conversation("taf_1")
            XCTFail("a message of a known sender that doesn't read still fails the read")
        } catch {}
        // The watch shows the person's typed words and the taf's only: a call's turns stay on the phone.
        XCTAssertEqual(KeptWatchReading.chatLines(thread.messages).map(\.text), ["Done.", "Typed."])
        XCTAssertNil(KeptWatchReading.wholeLine(thread.messages, id: thread.messages[1].id), "the voice's words are never read as the taf's on the wrist")
        // Drawn as said, never as the taf's: the voice under its own name, each marked.
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/VoiceViews.swift"), encoding: .utf8)
        XCTAssertTrue(views.contains("Text(Words.Voice.Turn.voice + \" · \" + Words.Voice.Turn.saidInCall)"), "the voice is named, never the taf")
        XCTAssertTrue(views.contains("Words.Voice.Turn.saidInCall"))
        let chat = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/TafChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("case .message(let m) where m.from == .said || m.from == .voice:"))
    }

    /// A taf's chat read says whether Talk can be drawn on it (`voice.available`): false, or sent but unreadable, hides it
    /// (as on Android); absent reads as nil, which draws no Talk either (docs/voice.md).
    func testTheChatReadSaysWhetherTalkCanBeDrawn() async throws {
        let cloud = stubbedCloud()
        for (body, want) in [(#"{"messages":[],"voice":{"available":false,"why":"coach"}}"#, false as Bool?),
                             (#"{"messages":[],"voice":{"available":true}}"#, true),
                             (#"{"messages":[]}"#, nil),
                             (#"{"messages":[],"voice":"yes"}"#, false)] {
            StubProtocol.responses["GET /v1/tafs/taf_1/conversation"] = (200, body)
            let thread = try await cloud.conversation("taf_1")
            XCTAssertEqual(thread.voiceAvailable, want, body)
        }
        let chat = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/TafChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("model.chatStates[tafID]?.voiceAvailable == true || Screenshots.voice"),
                      "Talk is drawn only where the chat's read says yes; none, or not read yet, draws none")
        XCTAssertFalse(chat.contains("voiceAvailable != false"))
    }

    func testARefusedStartShowsTafsCloudsLineAndOpensNothing() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (402, #"{"error":"no voice credits","code":"voice_credits","line":"No voice minutes or credits left for a call. Add a pack, or wait for your plan to renew."}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "en" })
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        XCTAssertEqual(voice.error, "No voice minutes or credits left for a call. Add a pack, or wait for your plan to renew.")
        XCTAssertEqual(voice.errorTaf, "taf_1", "the line shows on that taf's chat only, never on the next taf's opened")
        XCTAssertNil(voice.call)
        XCTAssertTrue(dialer.dialed.isEmpty)
    }

    /// A start answered after a sign-out is never opened: the next person never gets the last one's call.
    func testAStartAnsweredAfterASignOutOpensNothing() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "en" })
        await voice.load()
        StubProtocol.holdOnce = "POST /v1/tafs/taf_1/voice/session"
        let talking = Task { await voice.talk(cloudID: "taf_1", name: "Day assistant") }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
        voice.signedOut()
        StubProtocol.release.signal()
        await talking.value
        XCTAssertTrue(dialer.dialed.isEmpty, "the old account's call is never dialled")
        XCTAssertNil(voice.call)
        XCTAssertNil(voice.read)
        XCTAssertFalse(voice.busy)
    }

    /// A start that lands while the app is off screen opens nothing: no socket, no microphone (Android's
    /// `aStartThatLandsOffScreenOpensNothing`).
    func testAStartThatLandsOffScreenOpensNothing() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { true }, language: { "en" })
        await voice.load()
        StubProtocol.holdOnce = "POST /v1/tafs/taf_1/voice/session"
        let talking = Task { await voice.talk(cloudID: "taf_1", name: "Day assistant") }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            DispatchQueue.global().async { StubProtocol.arrived.wait(); done.resume() }
        }
        voice.onScreen = false
        StubProtocol.release.signal()
        await talking.value
        XCTAssertTrue(dialer.dialed.isEmpty, "nothing dialled off screen")
        XCTAssertNil(voice.call)
        XCTAssertFalse(voice.busy)
        // The app sets it from its scene phase.
        let app = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/TafsApp.swift"), encoding: .utf8)
        XCTAssertTrue(app.contains("model.voice.onScreen = phase == .active"))
    }

    /// A call stays alive outside the app, like a phone call: iOS's background audio keeps the voice and
    /// the microphone, no scene phase ends it, and its Live Activity shows it with Mute and End.
    func testACallStaysAliveInTheBackground() throws {
        let project = try String(contentsOf: Self.repo.appendingPathComponent("ios/project.yml"), encoding: .utf8)
        XCTAssertTrue(project.contains("UIBackgroundModes: [remote-notification, audio]"), "background audio for an open call")
        let screen = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/VoiceViews.swift"), encoding: .utf8)
        XCTAssertFalse(screen.contains("scenePhase"), "the background, the lock and the app switcher never end it")
        let calls = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/VoiceCalls.swift"), encoding: .utf8)
        XCTAssertTrue(calls.contains("activity.show(self)"), "the Live Activity follows the call")
        // A force-quit or a crash leaves no call: its Live Activity ends at the next launch, and a frozen one reads stale
        // within 30 s while a live call's is sent again every 15 s.
        let app = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/App/TafsApp.swift"), encoding: .utf8)
        XCTAssertTrue(app.contains("await model.voice.endLeftovers()"), "ended at launch, on tafs cloud too, never a live call's")
        let live = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/CallLiveActivity.swift"), encoding: .utf8)
        XCTAssertTrue(live.contains("let left = Activity<CallActivityAttributes>.activities"))
        XCTAssertTrue(live.contains("for activity in left { await activity.end(nil, dismissalPolicy: .immediate) }"))
        XCTAssertTrue(live.contains("return !left.isEmpty"), "it says there was one, so its call ends on tafs cloud too")
        let now = Date()
        XCTAssertEqual(CallLiveActivity.staleDate(now: now), now.addingTimeInterval(30))
        XCTAssertTrue(live.contains("try? await Task.sleep(nanoseconds: 15_000_000_000)"), "a live call's state, sent again")
        // The earpiece: the voice-call mode with no `.defaultToSpeaker` (`.videoChat` plays on the speaker by itself).
        XCTAssertEqual(CallAudioRoute.earpieceOptions, [.allowBluetooth])
        let route = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/CallAudioRoute.swift"), encoding: .utf8)
        XCTAssertTrue(route.contains("try? session.setCategory(.playAndRecord, mode: .voiceChat, options: Self.earpieceOptions)"))
        // A stale Live Activity says the call ended, with no timer; a phone call or a route change starts the audio again.
        let widget = try String(contentsOf: Self.repo.appendingPathComponent("ios/TafsWidgets/TafsWidgets.swift"), encoding: .utf8)
        XCTAssertTrue(widget.contains("Text(context.attributes.endedLabel)"))
        XCTAssertTrue(widget.contains("if !stale(context) {\n            if #available(iOS 17.0, *) {"), "no Mute or End on a stale one")
        XCTAssertTrue(widget.contains("if #available(iOS 16.2, *) { return context.isStale }"))
        let session = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/VoiceSession.swift"), encoding: .utf8)
        XCTAssertTrue(session.contains("forName: AVAudioSession.interruptionNotification"))
        XCTAssertTrue(session.contains("forName: .AVAudioEngineConfigurationChange, object: engine"))
        XCTAssertTrue(session.contains("guard capture(processed: processed) else { return stop() }"), "the microphone captured again")
    }

    /// The nudge and credits drawn (`design/call-stays-alive-mockup`): "Still there?" with Keep going and Don't ask again on
    /// the call screen, "Still there?" in the bar and the Live Activity, and the low-credit line counting down whole minutes,
    /// rounded down as on Android, with its own line under a minute. Muted, the screen says the taf can't hear; with no output name, Audio.
    func testTheNudgeAndLowCreditAreDrawn() throws {
        let now = Date()
        XCTAssertEqual(VoiceCallBar.lowCredit(endsAt: now.addingTimeInterval(110), now: now), Words.Voice.Call.lowCreditBar(count: 1))
        XCTAssertEqual(VoiceCallBar.lowCredit(endsAt: now.addingTimeInterval(120), now: now), Words.Voice.Call.lowCreditBar(count: 2))
        XCTAssertEqual(VoiceCallBar.lowCredit(endsAt: now.addingTimeInterval(60), now: now), Words.Voice.Call.lowCreditBar(count: 1))
        XCTAssertEqual(VoiceCallBar.lowCredit(endsAt: now.addingTimeInterval(59), now: now), Words.Voice.Call.lowCreditLast)
        XCTAssertEqual(VoiceCallScreen.lowCredit(endsAt: now.addingTimeInterval(130), rate: 2, now: now),
                       Words.Voice.Call.lowCredit(count: 2, credits: Words.number(2)))
        XCTAssertEqual(VoiceCallScreen.lowCredit(endsAt: now.addingTimeInterval(110), rate: nil, now: now), Words.Voice.Call.lowCreditBar(count: 1), "rounded down, as Android: never more time than is left")
        XCTAssertEqual(VoiceCallScreen.lowCredit(endsAt: now.addingTimeInterval(10), rate: 2, now: now), Words.Voice.Call.lowCreditLast)
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/VoiceViews.swift"), encoding: .utf8)
        XCTAssertTrue(views.contains("if state.nudging, !state.over {"), "the nudge on the call screen")
        XCTAssertTrue(views.contains("Button { voice.keepGoing() } label: {"))
        XCTAssertTrue(views.contains("Button { voice.remindersOff() } label: {"))
        XCTAssertTrue(views.contains("let status = call.state.nudging ? Words.Voice.Call.stillThere : voice.muted ? Words.Voice.Call.muted : call.state.stateWords"))
        XCTAssertTrue(views.contains("Text(voice.muted && !state.over ? Words.Voice.Call.mutedCantHear : state.stateWords)"))
        XCTAssertTrue(views.contains("route.name.isEmpty ? Words.Voice.Call.audio : route.name"), "Audio when the system names no output")
        let live = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/CallLiveActivity.swift"), encoding: .utf8)
        XCTAssertTrue(live.contains("let words = call.state.nudging ? Words.Voice.Call.stillThere + \" · \" + Words.Voice.Call.tapToGoOn"))
    }

    /// The Audio button's icon follows the output's kind, and a tap lists the outputs unless an iPhone has only its own:
    /// then it switches earpiece and speaker, like a phone call. An iPad has no earpiece, so it always lists.
    func testTheAudioButtonShowsTheOutputAndListsThemWhenThereAreOthers() {
        XCTAssertEqual(CallAudioRoute.symbol(for: .builtInReceiver), "iphone")
        XCTAssertEqual(CallAudioRoute.symbol(for: .builtInSpeaker), "speaker.wave.2.fill")
        XCTAssertEqual(CallAudioRoute.symbol(for: .bluetoothA2DP), "headphones")
        XCTAssertEqual(CallAudioRoute.symbol(for: .headphones), "headphones")
        XCTAssertEqual(CallAudioRoute.symbol(for: .carAudio), "car.fill")
        XCTAssertEqual(CallAudioRoute.symbol(for: .airPlay), "airplayaudio")
        XCTAssertEqual(CallAudioRoute.symbol(for: nil), "speaker.wave.2.fill")
        XCTAssertFalse(CallAudioRoute.picks(multiple: false, output: .builtInSpeaker, pad: false), "an iPhone alone: a toggle")
        XCTAssertFalse(CallAudioRoute.picks(multiple: false, output: .builtInReceiver, pad: false))
        XCTAssertTrue(CallAudioRoute.picks(multiple: true, output: .builtInSpeaker, pad: false), "headphones near: the list")
        XCTAssertTrue(CallAudioRoute.picks(multiple: false, output: .bluetoothA2DP, pad: false), "on headphones: the list")
        XCTAssertFalse(CallAudioRoute.picks(multiple: false, output: .builtInSpeaker, pad: true), "an iPad alone: no empty list, the line instead")
        XCTAssertTrue(CallAudioRoute.picks(multiple: true, output: .builtInSpeaker, pad: true), "an iPad with AirPods near: the list")
        XCTAssertTrue(CallAudioRoute.picks(multiple: false, output: .bluetoothA2DP, pad: true), "an iPad on headphones: the list")
    }

    /// Consent A comes before the system's microphone prompt: a tap without the yes asks for nothing but consent A, Not now
    /// asks nothing and sends nothing, and only Allow's yes asks for the microphone, then calls.
    func testConsentAComesBeforeTheMicrophoneAndNotNowAsksNothing() async throws {
        let cloud = stubbedCloud()
        let read = try contract("voice-call")
        StubProtocol.responses["GET /v1/me/voice"] = (200, try json(try XCTUnwrap(read["consent_read"])))
        StubProtocol.responses["POST /v1/me/voice/consent"] = (200, try json(try XCTUnwrap(read["consent_given"])))
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        var asked = 0
        let dialer = Dialer()
        let voice = VoiceCalls(cloud: { cloud }, dialer: { dialer }, audio: { Sound() }, microphone: { asked += 1; return true }, language: { "en" })
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        XCTAssertEqual(voice.asking, .taf(cloudID: "taf_1", name: "Day assistant"))
        XCTAssertEqual(asked, 0, "no microphone prompt before consent A")
        voice.notNow()
        XCTAssertEqual(asked, 0, "Not now asks for nothing")
        XCTAssertTrue(StubProtocol.sent.filter { $0.httpMethod == "POST" }.isEmpty, "and sends nothing")
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        await voice.allow()
        XCTAssertEqual(asked, 1, "the microphone is asked for after the yes")
        XCTAssertEqual(dialer.dialed.count, 1)
    }

    func testAMicrophoneRefusedStartsNothing() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["GET /v1/me/voice"] = (200, try part("voice-call", "consent_given"))
        let voice = VoiceCalls(cloud: { cloud }, dialer: { Dialer() }, audio: { Sound() }, microphone: { false }, language: { "en" })
        await voice.load()
        await voice.talk(cloudID: "taf_1", name: "Day assistant")
        XCTAssertEqual(voice.error, Words.Voice.Call.micRefused)
        XCTAssertTrue(StubProtocol.sent.filter { $0.httpMethod == "POST" }.isEmpty)
    }

    func testTheContractsStartOpensAndItsCredentialsAreNeverPrinted() throws {
        let answer = try XCTUnwrap(try XCTUnwrap(try contract("voice-call")["start"] as? [String: Any])["answer"])
        var start = try JSONDecoder().decode(VoiceStart.self, from: Data(try json(answer).utf8))
        start.url = "wss://voice.example.test"
        XCTAssertTrue(start.openable)
        XCTAssertFalse(start.description.contains(start.ticket))
        XCTAssertFalse(start.description.contains(start.voiceSession))
        var plain = start
        plain.url = "ws://voice.example.test"
        XCTAssertFalse(plain.openable, "wss:// only")
        XCTAssertEqual(VoiceCallState.of(start).minutesLine, Words.Voice.Call.minutesLeft(minutes: "10"))
    }

    // MARK: The socket

    func testTheHelloGoesFirstThenTheMicrophoneAndANewTypeKeepsTheCall() {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        XCTAssertEqual(dialer.dialed.first?.absoluteString, "wss://voice.test/v1/call")
        XCTAssertFalse(sound.micOn, "no microphone before the socket opens")
        session.lineOpened()
        let hello = try? JSONSerialization.jsonObject(with: Data((dialer.line.texts.first ?? "").utf8)) as? [String: Any]
        XCTAssertEqual(hello?["type"] as? String, "hello")
        XCTAssertEqual(hello?["ticket"] as? String, "tkt_secret")
        XCTAssertEqual(hello?["voice_session"] as? String, "vs_secret")
        XCTAssertEqual(hello?["reads"] as? [String], ["nudge", "minutes", "low_credit"], "the types it reads, so the relay sends them")
        XCTAssertEqual(hello?.count, 4)
        XCTAssertTrue(sound.micOn)
        session.lineText(#"{"type":"state","state":"listening"}"#)
        XCTAssertEqual(session.state.phase, .open)
        // A type the relay added after this build (here a made-up one) is left alone: the call goes on.
        session.lineText(#"{"type":"surprise","left_seconds":30}"#)
        XCTAssertFalse(session.over, "a new type never ends the call")
        XCTAssertTrue(sound.micOn)
        XCTAssertEqual(session.state.phase, .open)
        XCTAssertTrue(VoiceRelay.isNewType(#"{"type":"renewal"}"#))
        XCTAssertFalse(VoiceRelay.isNewType(#"{"type":"minutes"}"#), "read since the hello asks for it")
        XCTAssertFalse(VoiceRelay.isNewType(#"{"type":"held"}"#), "a known type that's malformed isn't new")
        XCTAssertFalse(VoiceRelay.isNewType("not json"))
        XCTAssertFalse(VoiceRelay.isNewType(#"{"no_type":1}"#))
        // The relay's nudge, its answer on screen, the minutes and the credits running low.
        session.lineText(#"{"type":"nudge","on":true}"#)
        XCTAssertTrue(session.state.nudging)
        session.keepGoing()
        XCTAssertEqual(dialer.line.texts.last, #"{"type":"keep_going"}"#)
        XCTAssertFalse(session.state.nudging)
        session.lineText(#"{"type":"nudge","on":true}"#)
        session.remindersOff()
        XCTAssertEqual(dialer.line.texts.last, #"{"type":"reminders_off"}"#)
        XCTAssertTrue(session.state.remindersOff)
        session.lineText(#"{"type":"nudge","on":true}"#)
        XCTAssertFalse(session.state.nudging, "no nudge drawn once they're off")
        session.lineText(#"{"type":"minutes","included_seconds_left":540}"#)
        XCTAssertEqual(session.state.includedSecondsLeft, 540)
        session.lineText(#"{"type":"low_credit","left_seconds":110,"credits_per_minute":2}"#)
        XCTAssertEqual(session.state.creditsEndAt?.timeIntervalSinceNow ?? 0, 110, accuracy: 5)
        XCTAssertEqual(session.state.creditsPerMinute, 2, "the rate the low-credit line names")
        XCTAssertFalse(session.over)
        XCTAssertNil(VoiceRelay.read(#"{"type":"nudge"}"#), "a nudge without on isn't the contract's")
        // A text that isn't the contract's still ends it.
        session.lineText("not json")
        XCTAssertTrue(session.over)
        XCTAssertTrue(dialer.line.closed)
        XCTAssertFalse(sound.micOn)
    }

    /// A relay waking from zero: the socket fails before it opens, is dialled once more within the connect limit, and the
    /// call goes on connecting; a second failure before it opens ends it. Once open, a failure ends it at once.
    func testASocketThatFailsBeforeItOpensIsDialledOnceMore() async throws {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        XCTAssertEqual(dialer.dialed.count, 1)
        session.lineGone()
        XCTAssertFalse(session.over, "the relay may be waking: one redial")
        XCTAssertEqual(dialer.dialed.count, 1, "a second after the failure, not at once")
        try await Task.sleep(nanoseconds: VoiceRelay.redialAfter + 300_000_000)
        XCTAssertEqual(dialer.dialed.count, 2)
        session.lineGone()
        XCTAssertTrue(session.over, "a second failure before it opens ends it")
        XCTAssertEqual(dialer.dialed.count, 2)
        // Opened, then gone: no redial.
        let open = Dialer()
        let call = VoiceSession(start: start, dialer: open, audio: Sound())
        call.open()
        call.lineOpened()
        call.lineGone()
        XCTAssertTrue(call.over)
        XCTAssertEqual(open.dialed.count, 1)
        XCTAssertEqual(VoiceRelay.connectWithin, 30, "covers the relay's cold start")
        XCTAssertEqual(VoiceRelay.redialAfter, 1_000_000_000)
        let socket = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/VoiceSession.swift"), encoding: .utf8)
        XCTAssertFalse(socket.contains("timeoutIntervalForRequest"), "no idle limit that would end an open call in a quiet stretch")
        XCTAssertTrue(socket.contains("voice_socket_failed status="), "the failure's line: status, opened, after_ms")
    }

    func testAHelloThatDoesntGoEndsTheCallBeforeTheMicrophone() {
        let dialer = Dialer(), sound = Sound()
        dialer.line.failing = ["hello"]
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        session.lineOpened()
        XCTAssertTrue(session.over)
        XCTAssertFalse(sound.micOn, "no microphone without the hello")
        XCTAssertTrue(dialer.line.closed)
    }

    func testAMicrophoneThatWontStartHangsUpAndSaysSo() {
        let dialer = Dialer(), sound = Sound()
        sound.micAllowed = false
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        session.lineOpened()
        XCTAssertEqual(session.state.phase, .micRefused)
        XCTAssertEqual(dialer.line.texts.last, VoiceRelay.hangup)
        XCTAssertTrue(dialer.line.closed)
    }

    /// The voice's note on the call screen is labelled as its note, never shown bare where it could read as the person's
    /// words or as what was sent (the mockup's call frame, `voice.call.note_label`).
    func testTheVoicesNoteIsLabelledAsItsNoteNotSent() throws {
        XCTAssertEqual(Words.Voice.Call.noteLabel, Words.line("voice.call.note_label"))
        XCTAssertFalse(Words.Voice.Call.noteLabel.isEmpty)
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/VoiceViews.swift"), encoding: .utf8)
        let note = try XCTUnwrap(views.range(of: "if !state.note.isEmpty {"))
        let drawn = String(views[note.upperBound...].prefix(600))
        XCTAssertTrue(drawn.contains("Text(Words.Voice.Call.noteLabel)"), "the label is drawn with the note")
        XCTAssertTrue(drawn.contains("+ Text(state.note)"), "beside it, in the same line")
    }

    func testOnlyWholeFramesArePlayedAndAFlushStopsTheVoice() {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        session.lineOpened()
        session.lineAudio(Data(count: 3))
        session.lineAudio(Data(count: VoiceRelay.maxFrameBytes + 2))
        session.lineAudio(Data(count: 480))
        XCTAssertEqual(sound.played.map(\.count), [480])
        XCTAssertEqual(session.unplayable, 2, "the two frames it couldn't play are counted")
        XCTAssertEqual(session.counted().playDropped, 2, "and sent as not played")
        session.lineText(#"{"type":"flush"}"#)
        XCTAssertEqual(sound.flushed, 1)
    }

    /// The taf's voice on a speaker (the owner's iPad, 11 Dec: about 4 where YouTube is 10): quiet speech is raised toward
    /// −16 dBFS by at most +12 dB, a voice already loud enough is never lowered, nothing ever passes −1 dBFS, a pause
    /// doesn't move the gain, and the call's counts say the voice's level as it came and as it played.
    /// On an iPad the voice is raised toward −13 dBFS RMS, not −16, by the same +12 dB at most, under the same −1 dBFS limiter:
    /// a quiet voice comes out louder, and nothing passes the ceiling.
    func testAnIPadRaisesTheVoiceToALouderLevelUnderTheSameLimiter() {
        var phone = VoiceLoudness(), pad = VoiceLoudness()
        pad.aim = VoiceLoudness.padTarget
        var a = [Float](repeating: 0.05, count: 480), b = a
        for _ in 0..<40 {
            a = [Float](repeating: 0.05, count: 480); b = a
            a.withUnsafeMutableBufferPointer { phone.apply($0.baseAddress!, count: 480) }
            b.withUnsafeMutableBufferPointer { pad.apply($0.baseAddress!, count: 480) }
        }
        XCTAssertGreaterThan(pad.gain, phone.gain, "louder on the iPad")
        XCTAssertLessThanOrEqual(pad.gain, VoiceLoudness.maxGain)
        XCTAssertLessThanOrEqual(b.map(abs).max() ?? 0, VoiceLoudness.ceiling + 0.0001, "never past the ceiling")
    }

    func testTheVoiceIsRaisedToASpeakersLevelAndNeverClips() {
        func frame(_ amplitude: Float, _ n: Int = 2400) -> [Float] {
            (0..<n).map { amplitude * Float(sin(Double($0) * 2 * .pi * 220 / 24_000)) }
        }
        func rms(_ s: [Float]) -> Float { (s.map { $0 * $0 }.reduce(0, +) / Float(s.count)).squareRoot() }
        func db(_ v: Float) -> Float { 20 * log10(v) }
        func play(_ l: inout VoiceLoudness, _ s: [Float]) -> [Float] {
            var s = s
            s.withUnsafeMutableBufferPointer { l.apply($0.baseAddress!, count: $0.count) }
            return s
        }
        // Quiet speech, −30 dBFS RMS: raised by the most, +12 dB, to −18.
        var quiet = VoiceLoudness()
        var out: [Float] = []
        for _ in 0..<20 { out = play(&quiet, frame(0.0447)) }
        XCTAssertEqual(db(rms(out)), -18, accuracy: 0.3)
        // Speech at −22 dBFS: raised to the target, −16.
        var low = VoiceLoudness()
        for _ in 0..<40 { out = play(&low, frame(0.1125)) }
        XCTAssertEqual(db(rms(out)), -16, accuracy: 0.3)
        // Already loud, −9 dBFS RMS: never lowered, and the limiter holds its peaks under −1 dBFS.
        var loud = VoiceLoudness()
        for _ in 0..<10 { out = play(&loud, frame(0.5)) }
        XCTAssertEqual(loud.gain, 1)
        XCTAssertEqual(db(rms(out)), db(rms(frame(0.5))), accuracy: 0.01, "below the knee, unchanged")
        // Louder speech after quiet, with the gain still well above 1: its peaks go into the limiter, never past −1 dBFS.
        var hot = VoiceLoudness()
        for _ in 0..<20 { _ = play(&hot, frame(0.0447)) }
        out = play(&hot, frame(0.4))
        XCTAssertGreaterThan(hot.gain, 1.5, "raised")
        XCTAssertGreaterThan(out.map { abs($0) }.max()!, VoiceLoudness.knee, "the limiter is what holds it")
        XCTAssertLessThanOrEqual(out.map { abs($0) }.max()!, VoiceLoudness.ceiling)
        // The gain ramps across a frame from the last one's, so it never steps: the first frame of quiet speech starts near
        // 0 dB and ends at +12.
        var ramp = VoiceLoudness()
        let input = frame(0.0447)
        let ramped = play(&ramp, input)
        XCTAssertEqual(ramped[10] / input[10], 1, accuracy: 0.02)
        XCTAssertEqual(ramped[2390] / input[2390], VoiceLoudness.maxGain, accuracy: 0.02)
        XCTAssertLessThanOrEqual(VoiceLoudness.limit(100), VoiceLoudness.ceiling)
        XCTAssertEqual(VoiceLoudness.limit(-0.5), -0.5)
        // A pause doesn't move the gain, and isn't counted.
        let before = quiet.gain, counted = quiet.voiceRMS
        _ = play(&quiet, frame(0.001))
        XCTAssertEqual(quiet.gain, before)
        XCTAssertEqual(quiet.voiceRMS, counted)
        // The counts, 0 to 32768: −30 dBFS came, −18 played.
        XCTAssertEqual(Float(quiet.voiceRMS), Float(0.0447) / Float(2).squareRoot() * 32768, accuracy: 20)
        XCTAssertGreaterThan(quiet.loudRMS, quiet.voiceRMS * 3)
        XCTAssertEqual(VoiceLoudness().voiceRMS, 0, "nothing spoken, nothing counted")
        // The call's session: the loudspeaker's mode, with echo cancelling, on the speaker unless a headset is in.
        let audio = try? String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/VoiceSession.swift"), encoding: .utf8)
        XCTAssertTrue(audio?.contains("setCategory(.playAndRecord, mode: .videoChat, options: [.defaultToSpeaker, .allowBluetooth])") == true)
        // The iPad only, from iPadOS 18.2: the plain mode with the system's echo-cancelled input, so the voice is heard at every
        // volume step; voice processing stays for every other device, and for an iPad whose route can't cancel the echo.
        XCTAssertTrue(audio?.contains("guard UIDevice.current.userInterfaceIdiom == .pad else { return nil }") == true)
        XCTAssertTrue(audio?.contains("guard session.isEchoCancelledInputAvailable else { return 2 }") == true)
        XCTAssertTrue(audio?.contains("try session.setPrefersEchoCancelledInput(true)") == true)
        XCTAssertTrue(audio?.contains("padEC = Self.padEchoCancel(session)") == true)
        XCTAssertTrue(audio?.contains("echoCancelled = padEC == 0") == true)
        // The relay's logs tell the iPad's path (2), voice processing given up for the raw microphone (3), and plain (0).
        XCTAssertTrue(audio?.contains("processed: processed ? 1 : (echoCancelled ? 2 : (fellBack ? 3 : 0)),") == true)
        // Given up, the voice-call mode goes with it, so the voice plays on the media volume.
        XCTAssertTrue(audio?.contains("self.fellBack = true") == true)
        XCTAssertTrue(audio?.contains("try? AVAudioSession.sharedInstance().setMode(.default)") == true)
        XCTAssertTrue(audio?.contains("loudness.apply(samples[0], count: Int(buffer.frameLength))") == true, "every frame played goes through it")
    }

    /// The relay ends a call it hears nothing on by itself, so the app's own counts go to it while the call is open (`mic`,
    /// every 5 s): what the microphone heard, converted and sent, as whole numbers. They start with the microphone, and
    /// stop with the call.
    func testAnOpenCallSendsItsMicrophonesCountsUntilItEnds() async throws {
        let dialer = Dialer(), sound = Sound()
        sound.counts = VoiceRelay.MicCounts(buffers: 50, converted: 48, failed: 2, bytes: 98_304, channels: 3, rate: 48_000,
                                            processed: 0, peak: 9_999, played: 37, playDropped: 1,
                                            voiceRMS: 2_100, voicePeak: 9_000, loudRMS: 5_190, loudPeak: 23_000)
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.micEvery = 20_000_000
        session.open()
        try await Task.sleep(nanoseconds: 80_000_000)
        XCTAssertFalse(dialer.line.texts.contains { $0.contains(#""type":"mic""#) }, "nothing before the microphone runs")
        session.lineOpened()
        // One frame sent at 1,234: `peak` is what went to the relay, not the 9,999 the microphone's tap heard.
        var sent = Data()
        for _ in 0..<480 { withUnsafeBytes(of: Int16(1_234).littleEndian) { sent.append(contentsOf: $0) } }
        session.recorded(sent)
        dialer.line.frames = [Data(count: 960), Data(count: 960)]
        try await Task.sleep(nanoseconds: 120_000_000)
        let mic = try XCTUnwrap(dialer.line.texts.last { $0.contains(#""type":"mic""#) })
        let read = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(mic.utf8)) as? [String: Any])
        XCTAssertEqual(read["type"] as? String, "mic")
        XCTAssertEqual(read["buffers"] as? Int, 50)
        XCTAssertEqual(read["converted"] as? Int, 48)
        XCTAssertEqual(read["failed"] as? Int, 2)
        XCTAssertEqual(read["bytes"] as? Int, 98_304)
        XCTAssertEqual(read["channels"] as? Int, 3)
        XCTAssertEqual(read["rate"] as? Int, 48_000)
        XCTAssertEqual(read["sent"] as? Int, 2)
        XCTAssertEqual(read["send_failed"] as? Int, 1)
        XCTAssertEqual(read["processed"] as? Int, 0, "the capture went on without voice processing")
        XCTAssertEqual(read["peak"] as? Int, 1_234, "what was sent, never what the tap heard")
        XCTAssertEqual(read["played"] as? Int, 37, "the taf's sound given to the speaker")
        XCTAssertEqual(read["play_dropped"] as? Int, 1)
        XCTAssertEqual(read["voice_rms"] as? Int, 2_100, "the voice as the relay sent it")
        XCTAssertEqual(read["voice_peak"] as? Int, 9_000)
        XCTAssertEqual(read["loud_rms"] as? Int, 5_190, "the voice as the speaker was given it")
        XCTAssertEqual(read["loud_peak"] as? Int, 23_000)
        XCTAssertEqual(Set(read.keys), ["type", "buffers", "converted", "failed", "bytes", "channels", "rate", "sent", "send_failed",
                                        "processed", "peak", "played", "play_dropped", "voice_rms", "voice_peak", "loud_rms",
                                        "loud_peak"], "numbers only")
        session.lineText(#"{"type":"ended","reason":"quiet"}"#)
        let sentAtEnd = dialer.line.texts.count
        try await Task.sleep(nanoseconds: 80_000_000)
        XCTAssertEqual(dialer.line.texts.count, sentAtEnd, "nothing once the call is over")
        // Whole numbers from 0 to 2^31 − 1.
        let clamped = VoiceRelay.mic(VoiceRelay.MicCounts(buffers: -4, bytes: Int.max))
        XCTAssertTrue(clamped.contains(#""buffers":0"#) && clamped.contains(#""bytes":2147483647"#), clamped)
    }

    /// The iPad's calls sent the relay nothing it could hear. The microphone joins the engine's graph through a muted mixer,
    /// so its input is pulled with voice processing on; and a capture that has heard nothing at all a few seconds in (no
    /// buffer converted, or only exact zeros) starts again with voice processing off.
    /// The taf is heard: the speaker's side of the graph is joined only after voice processing is switched, in each
    /// capture, never in the call's start before it. A player joined before the switch played nothing on an iPad (1.3's calls
    /// of 11 Dec). What was played is counted and logged when the call stops.
    func testTheSpeakerIsJoinedOnlyAfterVoiceProcessingIsSwitched() throws {
        let source = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/VoiceSession.swift"), encoding: .utf8)
        func body(_ from: String, _ to: String) throws -> String {
            let start = try XCTUnwrap(source.range(of: from), from)
            let end = try XCTUnwrap(source.range(of: to, range: start.upperBound..<source.endIndex), to)
            return String(source[start.lowerBound..<end.lowerBound])
        }
        let joinPlayer = "engine.connect(player, to: engine.mainMixerNode, format: playFormat)"
        let joinOutput = "engine.connect(engine.mainMixerNode, to: engine.outputNode"
        let switched = "try? input.setVoiceProcessingEnabled(processed)"
        let start = try body("func startMic(_ onPCM: @escaping @Sendable (Data) -> Void) -> Bool {", "private func capture(")
        XCTAssertFalse(start.contains(joinPlayer), "the start joins no player before the switch")
        XCTAssertFalse(start.contains("mainMixerNode"), "nor the mixer, which joins the output as it's first read")
        let capture = try body("private func capture(", "private func watchForNothing(")
        let at = { (s: String) throws -> String.Index in try XCTUnwrap(capture.range(of: s), s).lowerBound }
        XCTAssertLessThan(try at(switched), try at(joinOutput), "the output joined after the switch")
        XCTAssertLessThan(try at(joinOutput), try at(joinPlayer), "then the player")
        XCTAssertEqual(source.components(separatedBy: joinPlayer).count - 1, 1, "joined in one place: each capture")
        XCTAssertTrue(source.contains("Self.log.notice(\"voice_play buffers="), "what was played is logged at the stop")
    }

    /// A call's start gives up well before the requests' 70 s: Talk is off while it waits, and a start sent over a line that
    /// dropped could hang that long (the iPad's call of 11 Dec).
    func testACallsStartGivesUpSoTalkComesBack() async throws {
        let cloud = stubbedCloud()
        StubProtocol.responses["POST /v1/tafs/taf_1/voice/session"] = (200, #"{"call":"c1","url":"wss://voice.test/v1/call","ticket":"t","voice_session":"vs","max_seconds":600,"day_left_seconds":1800}"#)
        _ = try await cloud.startVoice(cloudID: "taf_1", lang: "en")
        let start = try XCTUnwrap(StubProtocol.sent.first { $0.url?.path == "/v1/tafs/taf_1/voice/session" })
        XCTAssertEqual(start.timeoutInterval, 15)
        XCTAssertEqual(TafsCloud.voiceStartWait, 15)
    }

    func testAMicrophoneThatHearsNothingIsCapturedAgainWithoutProcessing() throws {
        func pcm(_ samples: [Int16]) -> Data { samples.withUnsafeBytes { Data($0) } }
        XCTAssertEqual(VoiceMicCounts.peak(pcm([0, 3, -120, 7])), 120)
        XCTAssertEqual(VoiceMicCounts.peak(pcm([.min])), 32768, "the loudest negative sample")
        XCTAssertEqual(VoiceMicCounts.peak(Data()), 0)

        let none = VoiceMicCounts()
        XCTAssertTrue(none.heardNothing, "no buffer at all")
        none.buffer(nil)
        XCTAssertTrue(none.heardNothing, "buffers the converter gave nothing for")
        let zeros = VoiceMicCounts()
        for _ in 0..<70 { zeros.buffer(pcm(Array(repeating: 0, count: 480))) }
        XCTAssertFalse(zeros.heardNothing, "seconds of exact zeros are a quiet room under noise suppression, not yet a dead mic")
        XCTAssertTrue(zeros.onlyZeros, "only zeros: a dead mic once it lasts past zerosFor")
        XCTAssertFalse(none.onlyZeros, "no buffer at all is heardNothing's, at 3 s")
        let room = VoiceMicCounts()
        room.buffer(pcm(Array(repeating: 0, count: 479) + [2]))
        XCTAssertFalse(room.heardNothing, "a room's faintest sound is something")
        XCTAssertEqual(room.peak, 2)
        XCTAssertEqual(zeros.peak, 0)
        XCTAssertEqual(VoiceRelay.MicCounts().processed, 1, "voice processing is on until the fallback")

        let source = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Services/VoiceSession.swift"), encoding: .utf8)
        XCTAssertTrue(source.contains("sink.outputVolume = 0"), "the sink is muted: nothing of the microphone is played")
        XCTAssertTrue(source.contains("engine.connect(input, to: sink, format: inFormat)"), "the input is in the graph")
        XCTAssertTrue(source.contains("guard let self, !Task.isCancelled, self.running, self.processed else { return }"))
        XCTAssertTrue(source.contains("if !self.counts.heardNothing {"), "buffers came: only zeros past zerosFor falls back")
        XCTAssertTrue(source.contains("guard self.capture(processed: false) else { return self.stop() }"))
        XCTAssertEqual(PhoneVoiceAudio.silentFor, 3_000_000_000)
        XCTAssertTrue(source.contains("return turned == 0\n"), "no buffers at all is a dead mic at 3 s")
        XCTAssertTrue(source.contains("return turned > 0 && loudest == 0"), "only zeros is one at 10 s")
        XCTAssertEqual(PhoneVoiceAudio.zerosFor, 10_000_000_000)
        XCTAssertTrue(source.contains("guard !Task.isCancelled, self.running, self.processed, self.counts.onlyZeros else { return }"))
        XCTAssertTrue(source.contains("duckingLevel: .min"), "the voice unit turns the taf down the least it can")
    }

    func testTheRelaysEndSaysWhyAndHangingUpSendsHangupOnce() {
        let dialer = Dialer(), sound = Sound()
        let session = VoiceSession(start: start, dialer: dialer, audio: sound)
        session.open()
        session.lineOpened()
        session.lineText(#"{"type":"ended","reason":"credits"}"#)
        XCTAssertEqual(session.state.phase, .ended)
        XCTAssertEqual(session.state.stateWords, Words.Voice.Call.endedCredits)
        session.hangUp()
        XCTAssertFalse(dialer.line.texts.contains(VoiceRelay.hangup), "a call the relay ended isn't hung up again")

        let other = Dialer()
        let open = VoiceSession(start: start, dialer: other, audio: Sound())
        open.open()
        open.lineOpened()
        open.hangUp()
        open.hangUp()
        XCTAssertEqual(other.line.texts.filter { $0 == VoiceRelay.hangup }.count, 1)
        XCTAssertEqual(open.state.stateWords, Words.Voice.Call.ended)
    }

    /// The iPad's call that listened and heard nothing (10 Dec, 6272): voice processing can hand the tap several channels
    /// at 48 kHz. The voice on the first channel still reaches the wire as 24 kHz mono, loud enough to be speech, and every
    /// buffer is counted: converted, or not (an empty one gives nothing and is counted as failed).
    func testAThreeChannelMicrophoneReachesTheWireAsMonoAndEveryBufferIsCounted() throws {
        let wire = try XCTUnwrap(AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: VoiceRelay.sampleRate, channels: 1, interleaved: true))
        let layout = try XCTUnwrap(AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | 3))
        let input = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, interleaved: false, channelLayout: layout)
        let converter = try XCTUnwrap(PhoneVoiceAudio.micConverter(from: input, to: wire))
        let counts = VoiceMicCounts()
        counts.input(channels: Int(input.channelCount), rate: input.sampleRate)

        // 100 ms of a 440 Hz tone on the first channel, silence on the others.
        let frames: AVAudioFrameCount = 4_800
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: input, frameCapacity: frames))
        buffer.frameLength = frames
        let channels = try XCTUnwrap(buffer.floatChannelData)
        for i in 0..<Int(frames) {
            channels[0][i] = 0.5 * Float(sin(2 * Double.pi * 440 * Double(i) / 48_000))
            channels[1][i] = 0
            channels[2][i] = 0
        }
        var sent = Data()
        for _ in 0..<3 { if let pcm = PhoneVoiceAudio.heard(buffer, with: converter, to: wire, counts: counts) { sent.append(pcm) } }
        XCTAssertGreaterThan(sent.count, 0, "the voice reaches the wire")
        let loudest = sent.withUnsafeBytes { raw in
            (0..<(raw.count / 2)).map { abs(Int(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)))) }.max() ?? 0
        }
        XCTAssertGreaterThan(loudest, 4_000, "the first channel's voice, not silence")

        let empty = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: input, frameCapacity: frames))
        XCTAssertNil(PhoneVoiceAudio.heard(empty, with: converter, to: wire, counts: counts))

        // Through the tap block itself, as the engine calls it: what it hands on is counted, and what it counts is sent.
        let tapped = VoiceMicCounts()
        let handed = HandedPCM()
        let tap = PhoneVoiceAudio.recording(try XCTUnwrap(PhoneVoiceAudio.micConverter(from: input, to: wire)), to: wire, counts: tapped) { pcm in
            handed.add(pcm)
        }
        for _ in 0..<3 { tap(buffer, AVAudioTime(sampleTime: 0, atRate: 48_000)) }
        XCTAssertEqual(tapped.line.buffers, 3)
        XCTAssertEqual(tapped.line.bytes, handed.bytes)
        XCTAssertGreaterThan(handed.bytes, 0)

        let c = counts.line
        XCTAssertEqual(c.buffers, 4)
        XCTAssertEqual(c.converted + c.failed, 4)
        XCTAssertGreaterThanOrEqual(c.failed, 1)
        XCTAssertEqual(c.bytes, sent.count)
        XCTAssertEqual(c.channels, 3)
        XCTAssertEqual(c.rate, 48_000)
    }

    func testRecordedSoundGoesInEvenFramesOfAtMost16KB() {
        let frames = VoiceRelay.frames(Data(count: VoiceRelay.maxFrameBytes * 2 + 3))
        XCTAssertEqual(frames.map(\.count), [VoiceRelay.maxFrameBytes, VoiceRelay.maxFrameBytes, 2])
        XCTAssertTrue(VoiceRelay.frames(Data(count: 1)).isEmpty)
    }

    func testEveryMessageTheContractNamesIsRead() throws {
        let socket = try contract("voice-call-socket")
        let fromRelay = try XCTUnwrap(socket["from_relay"] as? [[String: Any]])
        for message in fromRelay {
            XCTAssertNotNil(VoiceRelay.read(try json(message)), "\(message)")
        }
        XCTAssertEqual(VoiceRelay.read(#"{"type":"state","state":"sending","window_ms":2500}"#), .state("sending", windowMs: 2500))
        // `mute` carries `on` as a boolean, so the messages aren't all strings.
        let fromApp = try XCTUnwrap(socket["from_app"] as? [[String: Any]])
        // What this app sends is all in the contract, which also lists what a newer app may send (keep_going,
        // reminders_off, and a hello with `reads`).
        let types = Set(fromApp.compactMap { $0["type"] as? String })
        XCTAssertTrue(Set(["hello", "stop", "hangup", "mute", "keep_going", "reminders_off"]).isSubset(of: types), "\(types)")
        // The nudge's two answers, as this build sends them, and the hello's `reads` as the contract writes it.
        XCTAssertTrue(fromApp.contains { NSDictionary(dictionary: $0).isEqual(to: ["type": "keep_going"]) })
        XCTAssertEqual(VoiceRelay.keepGoing, #"{"type":"keep_going"}"#)
        XCTAssertEqual(VoiceRelay.remindersOff, #"{"type":"reminders_off"}"#)
        let reads = fromApp.compactMap { $0["reads"] as? [String] }.first
        XCTAssertEqual(reads, VoiceRelay.reads)
    }

    /// The mascot on Talk and on the call moves as the shared motion vector says (`vectors/mascot-motion.json`, the
    /// design's simple motion, the one Android's mascot reads too), number for number: a plant on any value fails here.
    func testTheMascotsMotionIsTheSharedVectors() throws {
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: Self.repo.appendingPathComponent("vectors/mascot-motion.json"))) as? [String: Any])
        func n(_ path: String) throws -> Double {
            var node: Any? = root
            for key in path.split(separator: ".") { node = (node as? [String: Any])?[String(key)] }
            return try XCTUnwrap((node as? NSNumber)?.doubleValue, path)
        }
        XCTAssertEqual(MascotTiming.floatPeriod * 1000, try n("all.float.period_ms"), accuracy: 0.5)
        XCTAssertEqual(Double(MascotTiming.floatPoints(MascotTiming.buttonFace)), try n("all.float.px_at_56"), accuracy: 0.001)
        XCTAssertEqual(Double(MascotTiming.floatPoints(MascotTiming.callFace)), try n("all.float.px_at_220"), accuracy: 0.001)
        XCTAssertEqual(Double(MascotTiming.idleSettleLoops), try n("all.float.idle_settle_loops"))
        XCTAssertEqual(Double(MascotTiming.breatheScale), try n("all.breathe.scale"), accuracy: 0.0001)
        XCTAssertEqual(Double(MascotTiming.ringFrom), try n("states.calling.ring_pulse.from_scale"), accuracy: 0.0001)
        XCTAssertEqual(Double(MascotTiming.ringTo), try n("states.calling.ring_pulse.to_scale"), accuracy: 0.0001)
        XCTAssertEqual(MascotTiming.ringOpacity, try n("states.calling.ring_pulse.from_opacity"), accuracy: 0.0001)
        XCTAssertEqual(MascotTiming.ringPeriod * 1000, try n("states.calling.ring_pulse.period_ms"), accuracy: 0.5)
        XCTAssertEqual(MascotTiming.ringStagger * 1000, try n("states.calling.ring_pulse.stagger_ms"), accuracy: 0.5)
        XCTAssertEqual(Double(MascotTiming.dots), try n("states.working.dots.count"))
        XCTAssertEqual(MascotTiming.dotsTurn * 1000, try n("states.working.dots.turn_ms"), accuracy: 0.5)
        XCTAssertEqual(Double(MascotTiming.dotsRadius), try n("states.working.dots.radius_ratio"), accuracy: 0.0001)
        XCTAssertEqual(Double(MascotTiming.dotPoints(MascotTiming.callFace)), try n("states.working.dots.dot_px_at_220"), accuracy: 0.001)
        XCTAssertEqual(MascotTiming.glowFrom, try n("states.needs_you.glow.from_opacity"), accuracy: 0.0001)
        XCTAssertEqual(MascotTiming.glowTo, try n("states.needs_you.glow.to_opacity"), accuracy: 0.0001)
        XCTAssertEqual(MascotTiming.glowPeriod * 1000, try n("states.needs_you.glow.period_ms"), accuracy: 0.5)
        XCTAssertEqual(MascotTiming.bounceDuration * 1000, try n("states.success.bounce.duration_ms"), accuracy: 0.5)
        XCTAssertEqual(Double(MascotTiming.bouncePoints(MascotTiming.callFace)), try n("states.success.bounce.px_at_220"), accuracy: 0.001)
        XCTAssertEqual(Double(MascotTiming.buttonFrame), try n("sizes.button_pt"))
        XCTAssertEqual(Double(MascotTiming.buttonFace), try n("sizes.button_face_pt"))
        XCTAssertEqual(Double(MascotTiming.callFrame), try n("sizes.call_frame_pt"))
        XCTAssertEqual(Double(MascotTiming.callFace), try n("sizes.call_drawn_pt"))
    }

    /// Talk floats over the chat's foot and its face is always the Calling still (`design/voice-f-mockup`'s chat frames,
    /// the owner's "it should float over the chat"): never in a band of its own over the box, never the taf's state, and no
    /// Success bounce or rings. The chat leaves room under its last message so the last line scrolls clear.
    func testTalkFloatsOverTheChatWithTheCallingFace() throws {
        let chat = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/TafChatView.swift"), encoding: .utf8)
        XCTAssertTrue(chat.contains("thread\n                .overlay(alignment: .bottom) {"), "Talk is over the chat")
        XCTAssertTrue(chat.contains("TalkButton(voice: model.voice, cloudID: cloudID, name: model.taf(tafID)?.name ?? Words.Chat.yourTaf)\n                        }\n                        .frame(maxWidth: Self.readable)"),
                      "in the messages' column, so on an iPad it's by the box")
        XCTAssertTrue(chat.contains("CallWatch(voice: model.voice) { voice in Color.clear.frame(height: voice.call == nil ? talkRoom : 0) }\n                        Color.clear.frame(height: 1).id(Self.bottom)"),
                      "the room is above the end the chat scrolls to, pinned or not, so at the newest it's on screen")
        XCTAssertFalse(chat.contains("HStack {\n                        Spacer()\n                        TalkButton("), "no band of its own")
        XCTAssertTrue(chat.contains(".padding(.bottom, pinned == nil ? 12 : 0)"), "no room below the end, where a scroll never shows it")
        XCTAssertEqual(TafChatView.talkRoom, 72, "the mockup's room")
        for gone in ["talkSuccess", "shownResults", "awayUntilRead", "TalkButton.face("] {
            XCTAssertFalse(chat.contains(gone), "no bounce or state face: \(gone)")
        }
        let views = try String(contentsOf: Self.repo.appendingPathComponent("ios/Tafs/Views/VoiceViews.swift"), encoding: .utf8)
        let talk = try XCTUnwrap(views.range(of: "struct TalkButton: View {"))
        let button = String(views[talk.upperBound...].prefix(2400))
        XCTAssertTrue(button.contains("Image(\"mascot-calling\")"), "the Calling still")
        XCTAssertFalse(button.contains("MascotView("), "not the moving mascot, whose Calling draws rings")
        XCTAssertFalse(button.contains("succeeded("))
        XCTAssertNotNil(UIImage(named: "mascot-calling"), "the still is in the app")
    }
}

/// What a tap block handed on, from the audio thread.
private final class HandedPCM: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    func add(_ pcm: Data) { lock.lock(); count += pcm.count; lock.unlock() }
    var bytes: Int { lock.lock(); defer { lock.unlock() }; return count }
}
