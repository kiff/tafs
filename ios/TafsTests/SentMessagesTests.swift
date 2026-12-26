import XCTest
@testable import Tafs

/// The one rule both chats keep what the owner sent by (kiff/tafs#138, item 48).
@MainActor
final class SentMessagesTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)

    private func owner(_ text: String, _ at: Date, _ session: String = "pending") -> TafsCloud.ChatMessage {
        TafsCloud.ChatMessage(at: at, from: .owner, text: text, session: session)
    }

    func testASentMessageWaitsUntilTheThreadHasIt() {
        let sent = [owner("Refund pi_1", t0)]
        let before = SentMessages.merge([], sent: sent, now: t0.addingTimeInterval(5))
        XCTAssertEqual(before.messages.map(\.text), ["Refund pi_1"])
        XCTAssertEqual(before.waiting.count, 1)

        let after = SentMessages.merge([owner("Refund pi_1", t0.addingTimeInterval(1), "s1")], sent: sent, now: t0.addingTimeInterval(6))
        XCTAssertEqual(after.messages.map(\.session), ["s1"], "the thread's copy, once")
        XCTAssertTrue(after.waiting.isEmpty)
    }

    func testTwoIdenticalStayTwoUntilTheThreadHasBoth() {
        let sent = [owner("Sí", t0), owner("Sí", t0.addingTimeInterval(1))]
        let one = SentMessages.merge([owner("Sí", t0.addingTimeInterval(2), "s1")], sent: sent, now: t0.addingTimeInterval(3))
        XCTAssertEqual(one.messages.filter { $0.text == "Sí" }.count, 2)
        XCTAssertEqual(one.waiting.count, 1)
    }

    /// Written while a card waits, a message comes back as the run's steering and not among the messages: the chat draws it
    /// there, so the app's own copy goes, never shown twice; one steering doesn't hold stays, as before.
    func testAMessageTheRunKeepsAsSteeringStandsOnce() {
        let sent = [owner("Also the March ones", t0), owner("Thanks", t0.addingTimeInterval(1))]
        let steering = TafsCloud.Steering(run: "run_2", status: "PAUSED", untaken: [.init(text: "Also the March ones", at: t0.addingTimeInterval(1))])
        let merged = SentMessages.merge([], sent: sent, steering: steering, now: t0.addingTimeInterval(5))
        XCTAssertEqual(merged.waiting.map(\.text), ["Thanks"], "the steered one is had; the other still waits")
        XCTAssertEqual(merged.messages.map(\.text), ["Thanks"])
        let held = TafsCloud.Steering(run: "run_2", status: "RUNNING", untaken: [], held: .init(text: "Thanks", at: t0.addingTimeInterval(2)))
        XCTAssertTrue(SentMessages.merge([], sent: [sent[1]], steering: held, now: t0.addingTimeInterval(5)).waiting.isEmpty, "held to go next: had")
        XCTAssertEqual(SentMessages.merge([], sent: [sent[1]], steering: steering, now: t0.addingTimeInterval(5)).waiting.count, 1,
                       "steering with other words: still waits")
    }

    /// With the app's copy gone, what keeps both chats read while the run holds the message is the steering itself: held to
    /// go next, or unread while the run goes on; never once the run is over.
    func testSteeringThatHoldsAMessageKeepsTheChatRead() throws {
        let m = TafsCloud.Steering.Message(text: "Also the March ones", at: t0)
        XCTAssertTrue(TafsCloud.Steering(run: "r", status: "PAUSED", untaken: [m]).waits)
        XCTAssertTrue(TafsCloud.Steering(run: "r", status: "COMPLETED", untaken: [], held: m).waits, "held to go next")
        XCTAssertFalse(TafsCloud.Steering(run: "r", status: "COMPLETED", untaken: [m]).waits, "over: it never will be read")
        XCTAssertFalse(TafsCloud.Steering(run: "r", status: "RUNNING", untaken: []).waits)
        let model = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("guard mode == .kiff, awaitingReply(tafID) || chatThinking(tafID) || resultToCome(tafID) || steered else {"),
                      "a taf's chat is followed while its steering waits")
        XCTAssertTrue(model.contains("guard elapsed < chatFollowLimit else {"), "bounded: past the follow's limit, nothing more is read")
        XCTAssertFalse(model.contains("chatFollowLimit || steered"), "a held message never reads past the limit")
    }

    /// The "…" after a message ends once the run holds it unread, in both chats: its own row says it'll be read, so the dots
    /// never wait two minutes beside it; and as before at work, on an answer, or after two minutes.
    func testTheDotsEndOnceTheRunHoldsTheMessage() throws {
        let now = t0.addingTimeInterval(5)
        XCTAssertTrue(AppModel.awaitEnds(working: false, answered: false, steered: true, since: t0, now: now))
        XCTAssertFalse(AppModel.awaitEnds(working: false, answered: false, steered: false, since: t0, now: now), "no sign yet: the dots stay")
        XCTAssertTrue(AppModel.awaitEnds(working: true, answered: false, steered: false, since: t0, now: now))
        XCTAssertTrue(AppModel.awaitEnds(working: false, answered: true, steered: false, since: t0, now: now))
        XCTAssertTrue(AppModel.awaitEnds(working: false, answered: false, steered: false, since: t0, now: t0.addingTimeInterval(121)))
        let model = try String(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/App/AppModel.swift"), encoding: .utf8)
        XCTAssertTrue(model.contains("steered: chatStates[tafID]?.steering?.waits == true, since: since, now: clock())"), "a taf's chat")
        XCTAssertTrue(model.contains("steered: setupThread.steering?.waits == true,"), "Coach's")
    }

    func testAMessageTheThreadNeverGetsGoesAfterAWhile() {
        let gone = SentMessages.merge([], sent: [owner("Hola", t0)], now: t0.addingTimeInterval(SentMessages.kept + 1))
        XCTAssertTrue(gone.messages.isEmpty)
        XCTAssertTrue(gone.waiting.isEmpty)
    }

    func testASentMessageIsStampedAfterTheThreadsLatest() {
        let ahead = t0.addingTimeInterval(60)
        XCTAssertGreaterThan(SentMessages.stamp(after: ahead, now: t0), ahead)
        XCTAssertEqual(SentMessages.stamp(after: nil, now: t0), t0)
        XCTAssertEqual(SentMessages.stamp(after: t0.addingTimeInterval(-5), now: t0), t0)
    }

    /// A taf's message keeps its id while its words grow, so it isn't shown as a new one
    /// and revealed again; an owner's two identical messages keep two ids.
    func testATafsMessageKeepsItsIdAsItGrows() {
        let first = TafsCloud.ChatMessage(at: t0, from: .taf, text: "I'd lower the limit to 40 €.", session: "s1")
        let grown = TafsCloud.ChatMessage(at: t0, from: .taf, text: "I'd lower the limit to 40 €. I'll set the new version up as soon as you say yes.", session: "s1")
        XCTAssertEqual(first.id, grown.id)
        XCTAssertNotEqual(owner("Sí", t0, "s1").id, owner("No", t0, "s1").id)
    }

    /// With tafs cloud's id for it, a sent message is found by that id alone: an earlier "Sí"
    /// in the thread, under another id, isn't it; its own copy is, whatever words came back.
    func testASentMessageWithTafsCloudsIdIsFoundByItsIdNeverByItsWords() {
        var sent = owner("Sí", t0)
        sent.serverID = "run_2.in"
        var earlier = owner("Sí", t0.addingTimeInterval(1), "s1")
        earlier.serverID = "run_1.in"
        let waits = SentMessages.merge([earlier], sent: [sent], now: t0.addingTimeInterval(5))
        XCTAssertEqual(waits.waiting, [sent], "the other Sí isn't it")
        XCTAssertEqual(waits.messages.count, 2)
        var own = owner("Sí, gracias", t0.addingTimeInterval(2), "s1")
        own.serverID = "run_2.in"
        XCTAssertTrue(SentMessages.merge([earlier, own], sent: [sent], now: t0.addingTimeInterval(5)).waiting.isEmpty)
    }

    /// The thread's messages, the send's answer and the stream's first event carry tafs cloud's id.
    func testTheIdsReadAsTafsCloudSendsThem() throws {
        let m = try KIFFClient.decoder.decode(TafsCloud.ChatMessage.self, from: Data(#"{"id":"run_2.in","at":"2026-10-28T09:00:00Z","from":"owner","text":"Use live","session":"s1","answers":"limits"}"#.utf8))
        XCTAssertEqual(m.serverID, "run_2.in")
        XCTAssertEqual(m.answers, "limits")
        let sent = try KIFFClient.decoder.decode(TafsCloud.Sent.self, from: Data(#"{"session":"s1","new_session":false,"run":"run_2","message":{"id":"run_2.in","at":"2026-10-28T09:00:00Z"}}"#.utf8))
        XCTAssertEqual(sent.message?.id, "run_2.in")
        let older = try KIFFClient.decoder.decode(TafsCloud.Sent.self, from: Data(#"{"session":"s1","new_session":false}"#.utf8))
        XCTAssertNil(older.message)
    }
}
