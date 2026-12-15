import UIKit
import UserNotifications

/// Apple push for held calls: iOS gives the phone's token here, wakes the app here when a
/// held call was answered elsewhere so its alert goes, and says here which alert was
/// tapped. tafs cloud sends the pushes (from KIFF's alerts); `AppModel` hands it the token.
@MainActor
final class PushDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var onToken: (@MainActor (Data) -> Void)?
    /// A held call changed elsewhere: reload what needs the owner.
    var onHeldChanged: (@MainActor () async -> Void)?
    /// Something on the account changed (docs/approvals.md, "Live updates"): its kind
    /// (`change`) and tafs cloud's id for the taf, read again with the phone's own session.
    var onChange: (@MainActor (String, String?) async -> Void)?
    /// A brief's alert, or an urgent one (Missions design v2.1, `brief_kind`), showed with tafs open: read the
    /// brief again.
    var onBrief: (@MainActor () async -> Void)?
    /// A hold's alert showed with tafs open: reload until Needs you has that hold.
    var onHoldAlert: (@MainActor (String) async -> Void)?
    /// Opens a screen ("needs-you"). A tap that launched the app waits here until it is set.
    var onOpen: (@MainActor (String) -> Void)? {
        didSet { if let onOpen, let waiting = pendingOpen { pendingOpen = nil; onOpen(waiting) } }
    }
    private(set) var pendingOpen: String?
    /// The app's own delegate, once launched: SwiftUI's adaptor keeps it, and `UIApplication.shared.delegate` is SwiftUI's,
    /// not this one. View on phone (`WatchOpen`) opens a chat through it while tafs is in front.
    static weak var current: PushDelegate?

    #if targetEnvironment(macCatalyst)
    /// The Mac's menu bar has no document items (Duplicate, Move, Rename, Export): tafs has no
    /// documents. Close and the rest of File stay (docs/mac-app.md, "The menu bar").
    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard builder.system == .main else { return }
        builder.remove(menu: .document)
    }
    #endif

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        Self.current = self
        // Set before launch ends, so a tap that launched the app is delivered here.
        UNUserNotificationCenter.current().delegate = self
        // Approve and Refuse on a hold's notification (kiff/tafs#210).
        UNUserNotificationCenter.current().setNotificationCategories(AlertAnswers.categories())
        #if canImport(WatchConnectivity) && !targetEnvironment(macCatalyst)
        // The watch's requests (docs/watch-app.md): answered even when its message launched tafs.
        WatchLink.shared.start()
        #endif
        return true
    }

    /// The owner tapped an alert: open where it points, now or once the app is ready.
    func open(_ destination: String) {
        if let onOpen { onOpen(destination) } else { pendingOpen = destination }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        // A watch's Ask your phone to sign this watch in: Allow (only once the phone is unlocked) or Deny, by the watch's id.
        if response.notification.request.content.categoryIdentifier == WatchSignInAsk.categoryID {
            let id = info[WatchSignInAsk.idKey] as? String ?? ""
            let action = response.actionIdentifier
            completionHandler()
            Task { @MainActor in WatchSignInAsk.respond(action: action, id: id) }
            return
        }
        let destination = info["open"] as? String
        let hold = info["hold_id"] as? String
        let action = response.actionIdentifier
        // Refuse is sent from the notification, iOS waiting until it's done (kiff/tafs#210).
        if let hold, action == AlertAnswers.refuse {
            let done = Done(completionHandler)
            Task { @MainActor in
                await NotificationRefuse.refuseKept(hold: hold)
                await self.onHeldChanged?()
                done.call()
            }
            return
        }
        completionHandler()
        // A hold opens itself, not the home screen; Approve opens it with Approve chosen.
        let target: String?
        if let hold, action == AlertAnswers.approve {
            target = AlertAnswers.destination(hold: hold, answer: AlertAnswers.approve)
        } else if let hold, destination == "needs-you" {
            target = AlertAnswers.destination(hold: hold)
        } else if destination == nil, let brief = Self.briefDestination(info) {
            // The brief's alert, or an urgent one: the brief, whose urgent card leads it.
            target = brief
        } else if action == AlertAnswers.creditsAction {
            // The credits warning's Add a pack or Raise the limit: Plan & usage, where both are done.
            target = "usage"
        } else if let handoff = info["handoff"] as? String, !handoff.isEmpty {
            // A step a taf handed its owner (docs/api.md › Your step): where it's answered.
            target = "step:" + handoff
        } else {
            target = destination
        }
        guard let target else { return }
        Task { @MainActor in self.open(target) }
    }

    /// Where a brief's alert or an urgent one opens (`brief_kind: brief|urgent`, Missions design v2.1, as
    /// tafs cloud sends it): the brief, in Needs you's place. It isn't `kind`, which already names an
    /// alert's other sorts. Anything else is nil, and the alert opens as it says.
    nonisolated static func briefDestination(_ info: [AnyHashable: Any]) -> String? {
        guard let kind = info["brief_kind"] as? String, kind == "brief" || kind == "urgent" else { return nil }
        return "needs-you"
    }

    /// iOS's completion handler, handed to the main actor once the answer is sent.
    private struct Done: @unchecked Sendable {
        let call: () -> Void
        init(_ call: @escaping () -> Void) { self.call = call }
    }

    /// With tafs open, an alert still shows, and the app reloads what needs the owner. A halt
    /// or a quiet line only goes in the list: the screen already shows it.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let content = notification.request.content
        completionHandler(content.categoryIdentifier == AlertAnswers.haltCategory || content.interruptionLevel == .passive
                          ? [.list] : [.banner, .list, .sound])
        let hold = content.userInfo["hold_id"] as? String
        let brief = Self.briefDestination(content.userInfo) != nil
        Task { @MainActor in
            DriveWaits.emit("notification_shown")
            if brief { await self.onBrief?() }
            // The alert can come before KIFF's list of held calls has the hold: Needs you then
            // said "Nothing is waiting" under it (the 755 retest). It reads again until it's there.
            if let hold, let onHoldAlert = self.onHoldAlert { await onHoldAlert(hold) } else { await self.onHeldChanged?() }
            // The watch's Inbox and Needs you take the held call in at once (`WatchPushRelay.needsYou`).
            if hold != nil { await WatchPushRelay.holds() }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        onToken?(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // No token, no alerts while tafs is closed; the app still finds held calls when open.
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any],
                     fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        // A computer's ask ended (answered here or elsewhere, declined, cancelled, expired): its alert goes, and no other.
        if let ask = Self.endedComputerAsk(userInfo) {
            Self.removeAlerts(forComputerAsk: ask)
            Task {
                await onChange?("computer_ask", nil)
                completionHandler(.newData)
            }
            return
        }
        if let change = userInfo["change"] as? String {
            let taf = userInfo["taf_id"] as? String
            // A watch request changed (row 11): its id alone. It's read with the session the app keeps, so it works with
            // tafs not open, and only for a request this iPhone sent for its watch (`WatchAskPush`).
            let ask = change == "watch_ask" ? userInfo["ask_id"] as? String : nil
            Task {
                if let ask {
                    await WatchAskPush.run(ask)
                } else {
                    // The watch's Inbox and its taf chats stay in step too (docs/watch-app.md, "Kept and pushed").
                    await WatchPushRelay.run(change: change, taf: taf)
                    await onChange?(change, taf)
                }
                completionHandler(.newData)
            }
            return
        }
        guard let hold = userInfo["hold_id"] as? String else { completionHandler(.noData); return }
        if userInfo["answered"] as? Bool == true { Self.removeAlerts(forHold: hold) }
        Task {
            await onHeldChanged?()
            // A hold came, or was answered on any device: the watch is told with no ask of its own.
            await WatchPushRelay.holds()
            completionHandler(.newData)
        }
    }

    /// Asks iOS for the push token, once the owner has allowed notifications: a token
    /// handed to tafs cloud before that would only get silent pushes.
    static func registerIfAllowed() {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let allowed = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
            guard allowed else { return }
            Task { @MainActor in UIApplication.shared.registerForRemoteNotifications() }
        }
    }

    static func register() {
        UIApplication.shared.registerForRemoteNotifications()
    }

    /// Asks the owner to allow alerts. True when they are allowed.
    static func askPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
    }

    /// The computer's ask a push says has ended (tafs cloud's `{"answered":true,"computer_ask":"<id>"}`), else nil. The
    /// visible alert for an ask carries the same `computer_ask` with `open: "needs-you"` and no `answered`, and opens Needs
    /// you, where the ask is drawn.
    nonisolated static func endedComputerAsk(_ info: [AnyHashable: Any]) -> String? {
        guard info["answered"] as? Bool == true, let ask = info["computer_ask"] as? String, !ask.isEmpty else { return nil }
        return ask
    }

    /// Takes away the alert shown for one computer's ask.
    static func removeAlerts(forComputerAsk ask: String) {
        UNUserNotificationCenter.current().getDeliveredNotifications { delivered in
            let ids = delivered.filter { $0.request.content.userInfo["computer_ask"] as? String == ask }.map(\.request.identifier)
            UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ids)
        }
    }

    /// Takes away the alerts shown for a held call that was answered.
    static func removeAlerts(forHold hold: String) {
        UNUserNotificationCenter.current().getDeliveredNotifications { delivered in
            let ids = delivered.filter { $0.request.content.userInfo["hold_id"] as? String == hold }.map(\.request.identifier)
            UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ids)
        }
    }
}
