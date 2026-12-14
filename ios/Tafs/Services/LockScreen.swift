#if !targetEnvironment(macCatalyst)
import ActivityKit
#endif
import Foundation
import UserNotifications

/// Keeps the lock screen in step with what needs the owner: a notification for
/// each newly held call, and one Live Activity counting down the first one.
///
/// Notifications here are local, posted by the app while it runs. Once tafs cloud
/// pushes the account's held calls (`PushDelegate`), those alerts come from there,
/// and this posts none of its own.
@MainActor
final class LockScreen {
    private var notified: Set<UUID> = []
    private var askedPermission = false

    /// `names` names holders no taf is, such as Coach.
    func update(held: [HeldCall], tafs: [Taf], names: [UUID: String] = [:], notify: Bool = true) {
        self.names = names
        if notify { notifyNew(held, tafs) } else { notified = Set(held.map(\.id)) }
        // The Mac has no Live Activity (docs/mac-app.md): its notifications are enough.
        #if !targetEnvironment(macCatalyst)
        if #available(iOS 16.1, *) { updateActivity(held, tafs) }
        #endif
    }
    private var names: [UUID: String] = [:]

    // MARK: Notifications

    private func notifyNew(_ held: [HeldCall], _ tafs: [Taf]) {
        let fresh = held.filter { !notified.contains($0.id) }
        notified = Set(held.map(\.id))
        guard !fresh.isEmpty else { return }
        Task {
            let center = UNUserNotificationCenter.current()
            if !askedPermission {
                askedPermission = true
                _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
            }
            for call in fresh {
                let content = UNMutableNotificationContent()
                let name = tafs.first { $0.id == call.tafID }?.name ?? names[call.tafID] ?? Words.NeedsYou.aTaf
                content.title = Words.Alert.tafNeedsYou(taf: "\(name)")
                content.body = [call.proposed.amount?.formatted, call.proposed.summary, "·", call.reason]
                    .compactMap { $0 }.joined(separator: " ")
                content.sound = .default
                // As tafs cloud's (kiff/tafs#210): Time Sensitive, and a hold from KIFF opens
                // itself and is answered from the notification.
                content.interruptionLevel = .timeSensitive
                if let kiffID = call.kiffID {
                    content.userInfo = ["open": "needs-you", "hold_id": kiffID]
                    // A purchase is approved only from its own card, and a held install only by its version going live: their
                    // notifications offer Refuse only.
                    content.categoryIdentifier = call.purchase != nil || call.purchaseUnreadable == true || call.partlyRead == true
                        || call.heldInstall == true
                        ? HoldNotification.refuseOnlyCategory : AlertAnswers.holdCategory
                } else {
                    content.userInfo = ["open": "needs-you"]
                }
                let request = UNNotificationRequest(identifier: call.id.uuidString, content: content, trigger: nil)
                try? await center.add(request)
            }
        }
    }

    // MARK: Live Activity

    /// Ends the Live Activity, once nothing is held any more. Nothing to end on the Mac.
    nonisolated static func endActivities() async {
        #if !targetEnvironment(macCatalyst)
        if #available(iOS 16.1, *) {
            for activity in Activity<HeldActivityAttributes>.activities { await activity.end(dismissalPolicy: .immediate) }
        }
        #endif
    }

    #if !targetEnvironment(macCatalyst)
    @available(iOS 16.1, *)
    private func updateActivity(_ held: [HeldCall], _ tafs: [Taf]) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        guard let first = held.sorted(by: { $0.expiresAt < $1.expiresAt }).first else {
            Task {
                for activity in Activity<HeldActivityAttributes>.activities {
                    await activity.end(dismissalPolicy: .immediate)
                }
            }
            return
        }
        let taf = tafs.first { $0.id == first.tafID }
        let name = taf?.name ?? names[first.tafID] ?? Words.NeedsYou.aTaf
        let state = HeldActivityAttributes.ContentState(
            tafName: name,
            tafInitial: taf?.initial ?? "t",
            summary: first.proposed.summary,
            amount: first.proposed.amount?.formatted,
            reason: first.reason,
            expiresAt: first.expiresAt,
            waiting: held.count,
            title: Words.Alert.tafNeedsYou(taf: name),
            lockedTitle: Words.Alert.needsYou,
            waitingLine: held.count > 1 ? Words.NeedsYou.moreNeedYou(count: held.count - 1) : nil
        )
        if Activity<HeldActivityAttributes>.activities.isEmpty {
            _ = try? Activity.request(attributes: HeldActivityAttributes(), contentState: state)
        } else {
            Task {
                for activity in Activity<HeldActivityAttributes>.activities {
                    await activity.update(using: state)
                }
            }
        }
    }
#endif
}
