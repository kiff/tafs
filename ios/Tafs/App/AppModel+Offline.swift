import Foundation
import Network

/// A message written with no internet (design/no-internet-mockup): in its chat, marked as waiting, with Don't send. Held in
/// memory only, never on the disk: tafs ended by iOS ends it, unsent, and it's never sent later. It goes once, in order, under
/// its own id, as soon as the phone is back online while tafs runs.
struct WaitingMessage: Identifiable, Equatable {
    /// The id it goes under (`client_message_id`), so tafs cloud takes it once.
    let id: UUID
    let tafID: UUID
    let text: String
    /// The account that wrote it (`accountGeneration`): never sent for another.
    let account: Int
}

extension AppModel {
    /// Whether anything written with no internet still waits on this account, in a taf's chat or Coach's: signing out loses
    /// it, so it asks first. A language change keeps it, so it asks nothing.
    var anyWaiting: Bool {
        waitingMessages.contains { $0.account == accountGeneration } || waitingCoach.contains { $0.account == accountGeneration }
    }

    /// Off in the tests, which call `networkChanged` themselves.
    static var watchesNetwork = true

    /// The phone's own word on whether it's online: one watch for the app, its first answer included.
    func watchNetwork() {
        guard Self.watchesNetwork, networkWatch == nil else { return }
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            let online = path.status == .satisfied
            Task { @MainActor in self?.networkChanged(online) }
        }
        monitor.start(queue: .global(qos: .utility))
        networkWatch = monitor
    }

    /// The network came or went: no internet, and the chat says so; back, and what waits goes, in order.
    func networkChanged(_ online: Bool) {
        guard offline == online else { return }
        offline = !online
        if online { Task { await sendWaiting(); await sendWaitingCoach() } }
    }

    /// `submitChat` with no internet: a message too long says so and stays in the composer, as a send would; any other
    /// waits. True once it waits.
    func waitForInternet(_ text: String, to tafID: UUID, messageID: UUID) -> Bool {
        guard !text.isEmpty else { return false }
        guard text.count <= Self.chatLimit else {
            chatErrors[tafID] = Words.Chat.tooLong(count: Self.chatLimit)
            return false
        }
        chatErrors[tafID] = nil
        waitingMessages.append(WaitingMessage(id: messageID, tafID: tafID, text: text, account: accountGeneration))
        return true
    }

    /// What waits in this chat, in the order it was written.
    func waiting(in tafID: UUID) -> [WaitingMessage] { waitingMessages.filter { $0.tafID == tafID && $0.account == accountGeneration } }

    /// Don't send, under a message that waits: it leaves the chat and its words go back in its box, before what's there now.
    /// Nothing is sent.
    func dontSend(_ id: UUID) {
        guard let i = waitingMessages.firstIndex(where: { $0.id == id }) else { return }
        let w = waitingMessages.remove(at: i)
        if w.account == accountGeneration { giveBackTafDraft(w.text, to: w.tafID) }
    }

    /// What waits goes, once each, in the order it was written, while the phone stays online, through the composer's own
    /// Send. Refused, it's Not sent in its chat, as any message is. One that found no internet again, with no answer, waits
    /// on, first, under its own id (the Windows way).
    func sendWaiting() async {
        guard !sendingWaiting else { return }
        sendingWaiting = true
        defer { sendingWaiting = false }
        while !offline, let w = waitingMessages.first {
            waitingMessages.removeFirst()
            guard w.account == accountGeneration else { continue }
            let taken = await submitChat(w.text, to: w.tafID, messageID: w.id)
            guard w.account == accountGeneration else { return }
            if offline, takeBackUnsent(w.tafID, messageID: w.id, text: w.text) {
                // Not reached, and the phone is offline again: not Not sent but waiting, as it was.
                waitingMessages.insert(w, at: 0)
                return
            }
            if !taken { giveBackTafDraft(w.text, to: w.tafID) }
        }
    }
}

/// A message written to Coach with no internet: as `WaitingMessage`, with the conversation it was written in, so it goes there
/// whichever conversation is open when the internet is back.
struct WaitingCoachMessage: Identifiable, Equatable {
    let id: UUID
    let text: String
    /// The conversation's box when it was written (`setupBoxKey`), followed through its moves, and where it goes (`setupTarget`).
    let box: String
    let target: TafsCloud.ChatTarget
    let account: Int
}
