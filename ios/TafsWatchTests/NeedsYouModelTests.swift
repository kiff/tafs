import XCTest
@testable import TafsWatch

/// Needs you on the wrist (docs/watch-app.md): read from the phone, kept in memory only, and
/// never "nothing is waiting" when the phone didn't say so.
@MainActor
final class NeedsYouModelTests: XCTestCase {
    private let now = Date(timeIntervalSinceReferenceDate: 813_667_500)

    private final class Phone: PhoneAsking {
        var reply: WatchReply?
        var asked: [WatchRequest] = []
        init(_ reply: WatchReply?) { self.reply = reply }
        func ask(_ request: WatchRequest) async -> WatchReply? {
            asked.append(request)
            return reply
        }
    }

    private var page: WatchNeedsYou {
        WatchNeedsYou(count: 3, calls: [.init(id: "ce_1", taf: "Rae", what: "Refund order 4502, €480.00",
                                              reason: "Over €150.00 each", answerBy: "10:51")], at: now)
    }

    func testItAsksForNeedsYouMadeNow() async {
        let phone = Phone(WatchReply(.ok, needsYou: page))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        XCTAssertEqual(model.state, .loading)
        await model.load()
        XCTAssertEqual(phone.asked, [WatchRequest(.needsYou, made: now)])
        XCTAssertEqual(model.state, .loaded(page))
    }

    /// Approve on your phone: the phone is asked to open the held call, by its id alone (with the account mark, as the person's
    /// act); nothing is signed or answered, and nothing on the watch changes.
    func testApproveOnYourPhoneSendsTheHoldsIDAlone() async {
        let phone = Phone(WatchReply(.ok, needsYou: page))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        await model.load()
        phone.reply = WatchReply(.ok)
        await model.approveOnPhone("ce_1")
        XCTAssertEqual(phone.asked.last, WatchRequest(.openOnPhone, made: now, hold: "ce_1"))
        XCTAssertTrue(WatchRequest.Kind.openOnPhone.carriesMark)
        XCTAssertTrue(WatchRequest(.openOnPhone, made: now, hold: "ce_1").isComplete)
        XCTAssertFalse(WatchRequest(.openOnPhone, made: now, hold: "ce_1", taf: "taf-1").isComplete, "a call or a chat, not both")
        XCTAssertFalse(WatchRequest(.openOnPhone, made: now, hold: "not an id").isComplete)
        let sent = String(decoding: WatchMessage.encode(phone.asked.last!), as: UTF8.self)
        XCTAssertFalse(sent.contains("€") || sent.contains("480") || sent.contains("approve"), sent)
        XCTAssertEqual(model.state, .loaded(page), "nothing on the watch changes")
        XCTAssertEqual(model.answers, [:])
    }

    /// The phone's push of its held calls: a call on screen it no longer lists goes at once, with its Refuse; a new one is read
    /// live, amount and all; an older push, or one with the app put away, changes nothing and reads nothing.
    func testThePhonesPushTakesAnAnsweredCallOffTheScreen() async {
        let two = WatchNeedsYou(count: 3, calls: [
            .init(id: "ce_1", taf: "Rae", what: "Refund order 4502, €480.00", reason: "Over €150.00 each", answerBy: "10:51"),
            .init(id: "ce_2", taf: "Rae", what: "Refund order 4503, €90.00", reason: "Over €50.00 each", answerBy: "10:55"),
        ], at: now)
        let phone = Phone(WatchReply(.ok, needsYou: two))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        await model.load()
        let one = WatchNeedsYou(count: 2, calls: [two.calls[0]], at: now + 5)
        WatchPushes.shared.deliver(WatchPush(.needsYou, holds: WatchHolds(WatchNeedsYou(count: 2, calls: [two.calls[1]], at: now - 5)), at: now - 5))
        XCTAssertEqual(model.state, .loaded(two), "an older push changes nothing")
        WatchPushes.shared.deliver(WatchPush(.needsYou, holds: WatchHolds(one), at: now + 5))
        XCTAssertEqual(model.state, .loaded(one))
        XCTAssertEqual(phone.asked.count, 1, "nothing read for a call that went")
        let three = WatchNeedsYou(count: 3, calls: [two.calls[0], .init(id: "ce_3", taf: "Rae", what: "Refund order 4510, €75.00",
                                                                          reason: "Over €50.00 each", answerBy: "11:02")], at: now + 9)
        phone.reply = WatchReply(.ok, needsYou: three)
        WatchPushes.shared.deliver(WatchPush(.needsYou, holds: WatchHolds(three), at: now + 9))
        for _ in 0..<100 where phone.asked.count < 2 { await Task.yield() }
        XCTAssertEqual(phone.asked.count, 2, "a new call is read live")
        for _ in 0..<100 where model.state != .loaded(three) { await Task.yield() }
        XCTAssertEqual(model.state, .loaded(three))
        model.leave()
        WatchPushes.shared.deliver(WatchPush(.needsYou, holds: WatchHolds(two), at: now + 20))
        XCTAssertEqual(model.state, .loading)
        XCTAssertEqual(phone.asked.count, 2, "put away: nothing read")
    }

    /// Row 28: once the phone answers that it opened the held call, "Opened on your phone" shows on that call for a moment;
    /// not reached, nothing is said and the button stays.
    func testApproveOnYourPhoneSaysItOpened() async {
        WatchOpenedNotice.shared.reset()
        defer { WatchOpenedNotice.shared.reset() }
        let phone = Phone(nil)
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        await model.approveOnPhone("ce_1")
        XCTAssertNil(WatchOpenedNotice.shared.key, "not reached: nothing said")
        phone.reply = WatchReply(.notYet)
        await model.approveOnPhone("ce_1")
        XCTAssertNil(WatchOpenedNotice.shared.key, "an older phone: nothing said")
        phone.reply = WatchReply(.ok)
        await model.approveOnPhone("ce_1")
        XCTAssertEqual(WatchOpenedNotice.shared.key, "ce_1", "on that call")
    }

    /// Needs you as shown leaves out a held call past its end on the watch's own clock, and its count, as the Inbox does,
    /// before the phone's next push or read. A call with no end from an older phone stays.
    func testAHeldCallPastItsEndIsntShownOrCounted() {
        let page = WatchNeedsYou(count: 4, calls: [
            .init(id: "ce_1", taf: "Rae", what: "Refund order 4502, €480.00", reason: "Over €150.00 each", answerBy: "10:51", ends: now + 300),
            .init(id: "ce_2", taf: "Rae", what: "Refund order 4503, €90.00", reason: "Over €50.00 each", answerBy: "10:55", ends: now + 600),
            .init(id: "ce_3", taf: "Rae", what: "Refund order 4504, €70.00", reason: "Over €50.00 each", answerBy: "11:00"),
        ], at: now)
        XCTAssertEqual(NeedsYouModel.shown(page, now: now), page)
        let later = NeedsYouModel.shown(page, now: now + 301)
        XCTAssertEqual(later.calls.map(\.id), ["ce_2", "ce_3"])
        XCTAssertEqual(later.count, 3)
        XCTAssertEqual(NeedsYouModel.shown(page, now: now + 601).count, 2)
    }

    /// The ended hold leaves the model itself, so everything that reads it agrees: the list and Coach's home count
    /// (`WatchPage.unread`). The watch's clock, stepped past the end, drops it.
    func testAnEndedHoldLeavesTheListAndTheCountToo() async {
        final class Clock { var now = Date(timeIntervalSinceReferenceDate: 813_667_500) }
        let clock = Clock()
        let start = clock.now
        let page = WatchNeedsYou(count: 3, calls: [
            .init(id: "ce_1", taf: "Rae", what: "Refund order 4502, €480.00", reason: "Over €150.00 each", answerBy: "10:51",
                  ends: start + 300),
            .init(id: "ce_2", taf: "Rae", what: "Refund order 4503, €90.00", reason: "Over €50.00 each", answerBy: "10:55",
                  ends: start + 600),
        ], at: start)
        final class Phone: PhoneAsking {
            let page: WatchNeedsYou
            init(_ page: WatchNeedsYou) { self.page = page }
            func ask(_ request: WatchRequest) async -> WatchReply? { WatchReply(.ok, needsYou: page) }
        }
        // The real wait is an hour here: the test steps the clock and drops the ended hold itself.
        let model = NeedsYouModel(phone: Phone(page), clock: { clock.now }, lock: Unlocked(),
                                  sleep: { _ in try? await Task.sleep(nanoseconds: 3_600_000_000_000) })
        await model.load()
        XCTAssertEqual(WatchPage.unread(model.state), 2)
        clock.now = start + 301
        model.dropEnded()
        XCTAssertEqual(WatchPage.unread(model.state), 1)
        guard case .loaded(let shown) = model.state else { return XCTFail() }
        XCTAssertEqual(shown.calls.map(\.id), ["ce_2"])
        XCTAssertEqual(shown.count, 2)
    }

    func testThePhoneOutOfReachIsSaidAsSuch() async {
        let model = NeedsYouModel(phone: Phone(nil), clock: { self.now }, lock: Unlocked())
        await model.load()
        XCTAssertEqual(model.state, .unreachable(.notReachable))
    }

    func testSignedOutShowsNothingOfTheAccount() async {
        let phone = Phone(WatchReply(.ok, needsYou: page))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        await model.load()
        phone.reply = WatchReply(.signedOut)
        await model.load()
        XCTAssertEqual(model.state, .signedOut, "what was read goes with the sign-out")
    }

    func testAFailureIsThePhonesWords() async {
        let model = NeedsYouModel(phone: Phone(WatchReply(.failed, line: "tafs couldn't reach KIFF.")), clock: { self.now }, lock: Unlocked())
        await model.load()
        XCTAssertEqual(model.state, .failed("tafs couldn't reach KIFF."))
    }

    func testWhatWasReadGoesWhenTheAppLeavesTheScreen() async {
        let model = NeedsYouModel(phone: Phone(WatchReply(.ok, needsYou: page)), clock: { self.now }, lock: Unlocked())
        await model.load()
        model.leave()
        XCTAssertEqual(model.state, .loading)
    }

    func testRefusedShowsOnlyOnceThePhoneSaysSo() async {
        let phone = Phone(WatchReply(.ok, needsYou: page))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        await model.load()
        phone.reply = WatchReply(.ok, line: "Refused. Nothing was sent.")
        await model.refuse("ce_1")
        XCTAssertEqual(phone.asked.last, WatchRequest(.refuse, made: now, hold: "ce_1"))
        XCTAssertEqual(model.answers["ce_1"], .done("Refused. Nothing was sent."))
    }

    func testARefuseThatDidntGoSaysNotRefusedAndWhy() async {
        let phone = Phone(WatchReply(.failed, line: "KIFF didn't take the refusal."))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: Unlocked())
        await model.refuse("ce_1")
        XCTAssertEqual(model.answers["ce_1"], .failed(Words.Alert.notRefused + "\nKIFF didn't take the refusal."))
        phone.reply = nil
        await model.refuse("ce_1")
        XCTAssertEqual(model.answers["ce_1"], .failed(Words.Alert.notRefused + "\n" + Words.Watch.phoneNotReachable))
    }

    func testAlreadyAnsweredIsSaid() async {
        let model = NeedsYouModel(phone: Phone(WatchReply(.answered, line: "Already answered, or it ended.")), clock: { self.now }, lock: Unlocked())
        await model.refuse("ce_1")
        XCTAssertEqual(model.answers["ce_1"], .done("Already answered, or it ended."))
    }

    func testTheWatchNeverAsksToApprove() {
        // The contract has no approval to ask for: only these six kinds decode on either side.
        let kinds = ["needs_you", "tafs", "refuse", "halt", "halt_all", "coach"]
        for kind in kinds {
            XCTAssertNotNil(WatchRequest.Kind(rawValue: kind), kind)
        }
        for kind in ["approve", "approve_once", "extra_room", "install"] {
            XCTAssertNil(WatchRequest.Kind(rawValue: kind), kind)
        }
    }

    /// A watch with no passcode can be anyone's wrist: Refuse asks nothing of the phone and says
    /// to set a screen lock, as on Wear OS.
    func testWithNoPasscodeRefuseSendsNothing() async {
        let phone = Phone(WatchReply(.ok, line: "Refused. Nothing was sent."))
        let model = NeedsYouModel(phone: phone, clock: { self.now }, lock: NoPasscode())
        await model.refuse("ce_1")
        XCTAssertTrue(phone.asked.isEmpty, "nothing reaches the phone")
        XCTAssertEqual(model.answers["ce_1"], .failed(Words.Watch.needsLock))
    }
}
