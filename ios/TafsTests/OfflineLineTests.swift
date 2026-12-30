import XCTest
@testable import Tafs

/// With no internet (design/no-internet-mockup): what's written waits in memory, in order, for its own chat and account;
/// Don't send gives it back; Approve waits; signing out with something waiting asks first.
@MainActor
final class OfflineLineTests: XCTestCase {
    func testWhatsWrittenWaitsInOrderInItsOwnChatAndDontSendGivesItBackAheadOfWhatsTyped() {
        let model = AppModel()
        let taf = UUID(), other = UUID()
        let first = UUID(), second = UUID()
        XCTAssertTrue(model.waitForInternet("Book Friday", to: taf, messageID: first))
        XCTAssertTrue(model.waitForInternet("And Saturday", to: taf, messageID: second))
        XCTAssertTrue(model.waitForInternet("Elsewhere", to: other, messageID: UUID()))
        XCTAssertEqual(model.waiting(in: taf).map(\.text), ["Book Friday", "And Saturday"])
        XCTAssertEqual(model.waiting(in: taf).map(\.id), [first, second])
        XCTAssertTrue(model.anyWaiting)
        model.setTafDraft("typed since", for: taf)
        model.dontSend(first)
        XCTAssertEqual(model.waiting(in: taf).map(\.text), ["And Saturday"])
        XCTAssertEqual(model.tafDraft(taf), "Book Friday\ntyped since")
    }

    func testNothingEmptyOrTooLongWaitsAndTooLongSaysSo() {
        let model = AppModel()
        let taf = UUID()
        XCTAssertFalse(model.waitForInternet("", to: taf, messageID: UUID()))
        XCTAssertFalse(model.waitForInternet(String(repeating: "a", count: AppModel.chatLimit + 1), to: taf, messageID: UUID()))
        XCTAssertNotNil(model.chatErrors[taf])
        XCTAssertTrue(model.waiting(in: taf).isEmpty)
        XCTAssertFalse(model.anyWaiting)
    }

    func testGoingOfflineSaysSoOnceAndAgainIsNothing() {
        let model = AppModel()
        XCTAssertFalse(model.offline)
        model.networkChanged(false)
        XCTAssertTrue(model.offline)
        model.networkChanged(false)
        XCTAssertTrue(model.offline)
    }

    func testApproveWaitsOfflineAndSigningOutWithSomethingWaitingAsksStaySignedInFirst() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Tafs")
        func source(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }
        let gate = try source("Views/ApprovalSetupView.swift")
        XCTAssertTrue(gate.contains("} else if model.offline {"))
        XCTAssertTrue(gate.contains("button().disabled(true)\n                Text(Words.Chat.Offline.approve)"))
        let components = try source("Design/Components.swift")
        XCTAssertTrue(components.contains("if waiting {\n                Button(Words.Chat.Offline.staySignedIn, role: .cancel) {}"))
        XCTAssertTrue(components.contains(".confirmingSignOut($confirming, waiting: model.anyWaiting)"))
        XCTAssertTrue(try source("Views/SignInView.swift").contains(".confirmingSignOut($confirming, waiting: model.anyWaiting)"))
        // Coach's queue goes one loop at a time, as a taf chat's does, so a quick drop and return can't send out of order.
        let model = try source("App/AppModel.swift")
        // A launch with a kept session watches the network as a fresh sign-in does, so the chats learn they're offline after
        // every launch, not the first alone.
        let resume = model[model.range(of: "func resumeSession(")!.lowerBound...].prefix(800)
        XCTAssertTrue(resume.contains("watchNetwork()"), "a resumed session watches the network")
        // Too long with no internet says so in Coach's chat too.
        XCTAssertTrue(model.contains("guard text.count <= Self.chatLimit else { setupError = Words.Chat.tooLong(count: Self.chatLimit); return false }"))
        XCTAssertTrue(model.contains("guard !sendingWaitingCoach else { return }\n        sendingWaitingCoach = true\n        defer { sendingWaitingCoach = false }"))
        // Coach's chat holds what's written offline in its own conversation, as a taf's chat does.
        XCTAssertTrue(try source("App/AppModel.swift").contains("waitingCoach.append(WaitingCoachMessage(id: messageID, text: text, box: setupBoxKey, target: setupTarget, account: accountGeneration))"))
    }
}
