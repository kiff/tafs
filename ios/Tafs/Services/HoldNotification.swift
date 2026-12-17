import Foundation
import UserNotifications

/// A hold's notification, filled in on the phone (kiff/tafs#210, part 2). KIFF's alert never
/// carries a call's parameters, so tafs cloud's push says only that a taf needs the owner.
/// The notification service extension reads the hold from KIFF with the session the app
/// keeps, and shows the taf, what it asks (the amount and on what) and when it lapses, in
/// the account's time zone, worded as the app words it. Whatever it can't read leaves the
/// push as tafs cloud sent it. The lock screen's "Show Previews" setting applies as usual.
@MainActor
enum HoldNotification {
    /// A hold answered from its notification with Refuse only: a held purchase, approved only from its own card, where
    /// every line and where it's delivered are read first (Thune). Registered with the app's categories (AlertAnswers).
    nonisolated static let refuseOnlyCategory = "hold_refuse"

    /// The Keychain item holding the KIFF session, as the app keeps it (`AppModel.tokenAccount`).
    static let sessionAccount = "kiff.session"

    struct Lines: Equatable {
        let title: String
        let body: String
    }

    /// "Rae needs you" / "Refund order 42, €150.00 · Over €50 each. Answer by 14:05. Nothing is
    /// sent until you approve."
    static func words(_ hold: KIFFClient.CardException, taf: String?, zone: TimeZone, now: Date = Date()) -> Lines {
        let call = KIFFMapping.held(hold, tafID: UUID())
        let what = [call.proposed.summary, call.proposed.amount?.formatted].compactMap { $0 }.joined(separator: ", ")
        return Lines(title: taf.map { Words.Alert.tafNeedsYou(taf: $0) } ?? Words.Alert.needsYou,
                     body: Words.Alert.answerNothingSentUntilYou(what: "\(what)", why: "\(call.reason)", zone: "\(time(call.expiresAt, in: zone, now: now))"))
    }

    /// A deadline in the account's zone, in the device's 12- or 24-hour clock as the app's other times are
    /// (`ChatTime.time`, kiff/tafs#2195): the time alone on that zone's today, with its day on another
    /// (`ChatTime.deadline`), and the zone's short name when its clock isn't this device's at that moment
    /// ("14:05 CET", "Sat, Dec 19, 2:05 PM CET").
    static func time(_ date: Date, in zone: TimeZone, now: Date = Date(), twentyFour: Bool = ChatTime.deviceUses24Hour()) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let named = zone.secondsFromGMT(for: date) != TimeZone.current.secondsFromGMT(for: date)
        return ChatTime.deadline(date, now: now, calendar: calendar, twentyFour: twentyFour)
            + (named ? zone.abbreviation(for: date).map { " " + $0 } ?? "" : "")
    }

    /// Fills in `content` for the hold it names: the hold from KIFF, its taf from tafs cloud,
    /// the account's zone from KIFF, read at once. Unchanged when the hold isn't readable.
    static func fill(_ content: UNMutableNotificationContent, kiff: KIFFClient, cloud: TafsCloud, now: Date = Date()) async {
        guard let id = content.userInfo["hold_id"] as? String, kiff.token != nil else { return }
        async let held = try? kiff.heldCalls()
        async let tafs = try? cloud.tafs()
        async let account = try? kiff.me()
        guard let hold = await held?.first(where: { $0.id == id }) else { return }
        // Coach's own agent is "setup" (AppModel.setupAgent): its holds are named Coach.
        let taf = await tafs?.first { $0.kiffAgent == hold.subject }?.name ?? (hold.subject == "setup" ? Words.Coach.title : nil)
        let zone = await account?.timeZone.flatMap(TimeZone.init(identifier:)) ?? TimeZone(identifier: "UTC")!
        let words = words(hold, taf: taf, zone: zone, now: now)
        content.title = words.title
        content.body = words.body
        // A purchase is never approved from its notification, nor a held install (only its version going live answers
        // it): Refuse only, and a tap opens its card.
        if hold.purchaseBlock != nil || hold.partlyRead || hold.action == "version_install", content.categoryIdentifier == "hold" {
            content.categoryIdentifier = refuseOnlyCategory
        }
    }

    /// `fill` with the session the app keeps in the Keychain, shared with the extension.
    static func fillKept(_ content: UNMutableNotificationContent) async {
        let token = Keychain.load(sessionAccount)
        let kiff = KIFFClient()
        kiff.token = token
        await fill(content, kiff: kiff, cloud: TafsCloud(token: token))
    }
}
