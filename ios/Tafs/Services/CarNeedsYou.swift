import Foundation

/// A taf that needs the person while they drive (design/carplay-redesign-mockup, frame 3): the car says it once per hold, as
/// an alert also spoken, with "Remind me after the drive" and "Not now". Nothing is approved or answered in the car, and
/// neither button sends anything: Remind me only keeps the hold for a reminder on the phone when CarPlay disconnects.
enum CarNeedsYou {
    /// The holds new on this drive, soonest to lapse first: those not yet said since the car connected.
    static func new(_ held: [HeldCall], seen: Set<UUID>) -> [HeldCall] {
        held.filter { !seen.contains($0.id) }.sorted { $0.expiresAt < $1.expiresAt }
    }

    /// What the car says now, and what's then said: the soonest hold not yet said, only when the car is free (no call, no
    /// other alert), and only that one is marked said. The rest wait for the next turn (a dismissed alert, a call that
    /// ended, a refresh), so each hold that comes while the car is connected is said, one at a time.
    static func step(_ held: [HeldCall], seen: Set<UUID>, free: Bool) -> (say: HeldCall?, seen: Set<UUID>) {
        guard free, let hold = new(held, seen: seen).first else { return (nil, seen) }
        return (hold, seen.union([hold.id]))
    }

    /// A reminder the phone shows once the drive is over, for a hold the person asked to be reminded of.
    struct Reminder: Equatable {
        let hold: UUID
        let taf: UUID
        let action: String
        /// Still open: it says to approve it on the phone. Past `expires_at`: it says it expired, never "approve".
        let open: Bool
    }

    /// The reminders at disconnect: each picked hold still held, open or past its `expires_at`. One no longer held (answered
    /// on the phone, refused, gone) gets none.
    static func reminders(picked: Set<UUID>, held: [HeldCall], now: Date) -> [Reminder] {
        held.filter { picked.contains($0.id) }.sorted { $0.expiresAt < $1.expiresAt }.map {
            Reminder(hold: $0.id, taf: $0.tafID, action: $0.proposed.action, open: $0.expiresAt > now)
        }
    }
}
