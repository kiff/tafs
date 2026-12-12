import XCTest
@testable import TafsWatch

/// Talk from the wrist, phone near (`design/watch-talk-mockup`): the phone starts the call and hands over that call's
/// ticket only; the watch asks for the microphone after the phone said yes, dials the relay itself, and End tells the
/// relay and keeps nothing. A phone that says no, or isn't in reach, starts nothing and records nothing.
@MainActor
final class WatchTalkTests: XCTestCase {
    private let now = Date(timeIntervalSinceReferenceDate: 813_667_500)

    private final class Phone: PhoneAsking {
        var replies: [WatchReply?]
        var asked: [WatchRequest] = []
        init(_ replies: WatchReply?...) { self.replies = replies }
        func ask(_ request: WatchRequest) async -> WatchReply? {
            asked.append(request)
            return replies.isEmpty ? nil : replies.removeFirst()
        }
    }

    private final class Line: VoiceLine {
        var texts: [String] = []
        var closed = false
        func text(_ message: String, failed: (@MainActor @Sendable () -> Void)?) { texts.append(message) }
        func audio(_ pcm: Data) {}
        func close() { closed = true }
    }

    private final class Dialer: VoiceDialer {
        var dialed: [URL] = []
        var listener: VoiceLineListener?
        let line = Line()
        func dial(_ url: URL, listener: VoiceLineListener) -> VoiceLine {
            dialed.append(url)
            self.listener = listener
            return line
        }
    }

    private final class Sound: VoiceAudio {
        var mic = false
        func startMic(_ onPCM: @escaping @Sendable (Data) -> Void) -> Bool { mic = true; return true }
        func play(_ pcm: Data) {}
        func flush() {}
        func stop() { mic = false }
    }

    private let call = WatchVoiceCall(call: "call_1", url: "wss://voice.test/v1/call", ticket: "tk", voiceSession: "vs",
                                      maxSeconds: 600)

    private func made(_ phone: Phone, dialer: Dialer, sound: Sound = Sound(), asked: Counter = Counter(),
                      mic: Bool = true) -> WatchTalk {
        WatchTalk(phone: phone, clock: { self.now }, dialer: { dialer }, audio: { sound },
                  microphone: { asked.count += 1; return mic })
    }

    private final class Counter { var count = 0 }

    /// A phone whose answer waits until the test releases it: the ask is still out while the test acts.
    private final class HeldPhone: PhoneAsking {
        var asked: [WatchRequest] = []
        var answer: CheckedContinuation<WatchReply?, Never>?
        func ask(_ request: WatchRequest) async -> WatchReply? {
            asked.append(request)
            return await withCheckedContinuation { answer = $0 }
        }
    }

    func testThePhoneStartsTheCallThenTheMicThenTheWatchDialsTheRelay() async {
        let phone = Phone(WatchReply(.ok, voiceCall: call))
        let dialer = Dialer(), asked = Counter()
        let talk = made(phone, dialer: dialer, asked: asked)
        await talk.talk(taf: "taf_cloud_1")
        XCTAssertEqual(phone.asked.map(\.kind), [.voiceStart])
        XCTAssertEqual(phone.asked.first?.taf, "taf_cloud_1")
        XCTAssertEqual(asked.count, 1, "the microphone after the phone's yes")
        XCTAssertEqual(dialer.dialed, [URL(string: "wss://voice.test/v1/call")!], "the watch dials the relay itself")
        guard case .call = talk.stage else { return XCTFail("\(talk.stage)") }
        XCTAssertTrue(talk.busy)
        talk.end()
        XCTAssertEqual(talk.stage, .idle)
        XCTAssertTrue(dialer.line.texts.contains(VoiceRelay.hangup), "End tells the relay")
        XCTAssertFalse(talk.busy)
    }

    /// The phone signs out (or another account comes) during a call: the account's wipe ends it, the relay is told, and the
    /// ticket and session go, as at End; a call asked for when the wipe came opens nothing after it.
    func testTheAccountsWipeEndsTheCallOnTheWrist() async {
        let dialer = Dialer()
        let talk = made(Phone(WatchReply(.ok, voiceCall: call)), dialer: dialer)
        await talk.talk(taf: "taf_cloud_1")
        XCTAssertTrue(talk.busy)
        WatchTalk.endOpen()
        XCTAssertEqual(talk.stage, .idle)
        XCTAssertTrue(dialer.line.texts.contains(VoiceRelay.hangup), "the relay is told")
        XCTAssertFalse(talk.busy)
        // Nothing left open: a second wipe does nothing (the ask still out is the next test's).
        WatchTalk.endOpen()
        XCTAssertEqual(talk.stage, .idle)
        // And the app's wipe calls it first.
        let app = try? String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("TafsWatch/TafsWatchApp.swift"), encoding: .utf8)
        XCTAssertTrue(app?.contains("WatchAccountMark.shared.onWipe {\n            // A call on the wrist ends first: its ticket and session were the account's that's gone.\n            WatchTalk.endOpen()") ?? false)
    }

    /// The wipe comes while the phone is still being asked: the phone's yes that lands after it opens nothing. No microphone
    /// is asked for, nothing is dialled, and the call's ticket is never taken in.
    func testAWipeWhileThePhoneIsAskedOpensNothingWhenItsYesLands() async {
        let phone = HeldPhone(), dialer = Dialer(), asked = Counter()
        let talk = WatchTalk(phone: phone, clock: { self.now }, dialer: { dialer }, audio: { Sound() },
                             microphone: { asked.count += 1; return true })
        let started = Task { await talk.talk(taf: "taf_cloud_1") }
        while phone.answer == nil { await Task.yield() }
        XCTAssertEqual(talk.stage, .asking)
        WatchTalk.endOpen()
        XCTAssertEqual(talk.stage, .idle)
        phone.answer?.resume(returning: WatchReply(.ok, voiceCall: call))
        await started.value
        XCTAssertEqual(talk.stage, .idle, "the yes that landed after the wipe opens nothing")
        XCTAssertFalse(talk.busy)
        XCTAssertEqual(asked.count, 0, "no microphone asked for")
        XCTAssertTrue(dialer.dialed.isEmpty, "nothing dialled, so the ticket was never used or kept")
    }

    func testAPhoneThatSaysNoStartsNothingAndSaysWhy() async {
        let phone = Phone(WatchReply(.failed, line: "No voice minutes or credits left for a call."))
        let dialer = Dialer(), asked = Counter()
        let talk = made(phone, dialer: dialer, asked: asked)
        await talk.talk(taf: "taf_cloud_1")
        XCTAssertEqual(talk.stage, .refused("No voice minutes or credits left for a call."), "the phone's words (frame 10)")
        XCTAssertEqual(asked.count, 0, "no microphone without the phone's yes")
        XCTAssertTrue(dialer.dialed.isEmpty)
    }

    func testNoPhoneInReachRecordsNothing() async {
        let phone = Phone()
        let dialer = Dialer(), asked = Counter()
        let talk = made(phone, dialer: dialer, asked: asked)
        await talk.talk(taf: "taf_cloud_1")
        XCTAssertEqual(talk.stage, .refused(PhoneFailure.notReachable.waiting))
        XCTAssertEqual(asked.count, 0)
        XCTAssertTrue(dialer.dialed.isEmpty)
    }

    func testAPhoneFromBeforeTalkOnTheWristSaysToUpdateIt() async {
        let talk = made(Phone(WatchReply(.notYet)), dialer: Dialer())
        await talk.talk(taf: "taf_cloud_1")
        XCTAssertEqual(talk.stage, .refused(Words.Watch.updatePhone))
    }

    func testAStartThatCantBeDialledOrARefusedMicStartsNothing() async {
        let bad = WatchVoiceCall(call: "c", url: "https://voice.test", ticket: "t", voiceSession: "v", maxSeconds: 600)
        let dialer = Dialer()
        let first = made(Phone(WatchReply(.ok, voiceCall: bad)), dialer: dialer)
        await first.talk(taf: "taf_cloud_1")
        guard case .refused = first.stage else { return XCTFail("\(first.stage)") }
        let second = made(Phone(WatchReply(.ok, voiceCall: call)), dialer: dialer, mic: false)
        await second.talk(taf: "taf_cloud_1")
        XCTAssertEqual(second.stage, .refused(Words.Voice.Call.micRefused))
        XCTAssertTrue(dialer.dialed.isEmpty)
    }

    /// The ticket lives in memory for this call only: nothing of it is written where the watch keeps things.
    func testTheTicketIsNeverWrittenDown() throws {
        let source = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("TafsWatch/WatchTalk.swift"), encoding: .utf8)
        for kept in ["UserDefaults", "WatchCache", "FileManager", "Logger", "print(", "NSLog"] {
            XCTAssertFalse(source.contains(kept), kept)
        }
    }
}
