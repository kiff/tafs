import Foundation

/// What the owner sent that tafs cloud's thread doesn't have yet (kiff/tafs#82), kept by one
/// rule in both chats, Coach mode's and a taf's (kiff/tafs#138, item 48): a reload while the
/// answer is on its way must never take the owner's message off the screen.
///
/// A sent message goes once the thread has it, or after `kept`, when it either has it or the
/// send says why not. The thread's copy is found by tafs cloud's id for it, which the send
/// answered (`serverID`): an earlier message with the same words is never it. Only a send
/// with no id (a steer, or an older tafs cloud) is matched by its words, written about when
/// it was sent. One copy takes the place of one sent message, oldest first: two "Sí" sent
/// close together stay two until the thread has both.
enum SentMessages {
    static let kept: TimeInterval = 120

    /// The thread's messages with the sent ones it doesn't have yet, and those still waiting.
    /// `steering` is the thread's own: a message written while a card waits, or while the run is at work, can come back
    /// there (untaken, held, or not sent) and not among the messages; the chat draws it there, so it's had too, never shown
    /// twice. tafs cloud gives those no id, so they're found by their words, written about when it was sent.
    static func merge(_ messages: [TafsCloud.ChatMessage], sent: [TafsCloud.ChatMessage], steering: TafsCloud.Steering? = nil, now: Date)
        -> (messages: [TafsCloud.ChatMessage], waiting: [TafsCloud.ChatMessage]) {
        var taken = Set<Int>()
        var steered = (steering?.untaken ?? []) + (steering?.held.map { [$0] } ?? []) + (steering?.notSent.map(\.message) ?? [])
        let waiting = sent.filter { s in
            if now.timeIntervalSince(s.at) > kept { return false }
            let copy = messages.indices.first { i in
                let m = messages[i]
                guard !taken.contains(i), m.from == .owner else { return false }
                if let id = s.serverID { return m.serverID == id }
                return m.text == s.text && m.at >= s.at.addingTimeInterval(-kept)
            }
            if let copy {
                taken.insert(copy)
                return false
            }
            guard let held = steered.firstIndex(where: { $0.text == s.text && $0.at >= s.at.addingTimeInterval(-kept) }) else { return true }
            steered.remove(at: held)
            return false
        }
        return (messages + waiting, waiting)
    }

    /// When a message being sent is stamped: now, but never before the thread's latest, so a
    /// phone clock a little behind tafs cloud's doesn't place it above the answer it follows.
    static func stamp(after latest: Date?, now: Date) -> Date {
        guard let latest else { return now }
        return max(now, latest.addingTimeInterval(0.001))
    }
}
