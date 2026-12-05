import Foundation
import UserNotifications

/// Approve and Refuse on a hold's notification (kiff/tafs#210, part 2). Both need the device
/// unlocked, and both are the owner's signed answer.
///
/// - Refuse is signed and sent from the notification, as Halt all is from the app: it only
///   takes authority away, so it asks for no Face ID. If it can't be sent from there, a
///   notification says so, and tapping it opens tafs on that hold with Refuse chosen.
/// - Approve is never sent from the notification: it opens tafs on that hold with Approve
///   chosen, and is signed only once Face ID confirms it there.
enum AlertAnswers {
    static let holdCategory = "hold"
    static let haltCategory = "halt"
    static let approve = "approve"
    static let refuse = "refuse"
    /// The credits warning's one action (docs/accounts.md › Warnings): "Add a pack" on Solo, "Raise the limit" on
    /// Company, by the category tafs cloud sends. It only opens Plan & usage: nothing is bought or raised from the alert.
    static let creditsPackCategory = "credits_pack"
    static let creditsLimitCategory = "credits_limit"
    static let creditsAction = "credits_open"

    /// The actions on tafs' notifications, registered at launch.
    static func categories() -> Set<UNNotificationCategory> {
        let approve = UNNotificationAction(identifier: approve, title: Words.Alert.approveOnce, options: [.authenticationRequired, .foreground])
        let refuse = UNNotificationAction(identifier: refuse, title: Words.NeedsYou.refuse, options: [.authenticationRequired, .destructive])
        let hold = UNNotificationCategory(identifier: holdCategory, actions: [approve, refuse], intentIdentifiers: [],
                                          hiddenPreviewsBodyPlaceholder: Words.Alert.needsYou, options: [])
        // A held purchase: Refuse only (HoldNotification.refuseOnlyCategory); it's approved from its own card.
        let refuseOnly = UNNotificationCategory(identifier: HoldNotification.refuseOnlyCategory, actions: [refuse], intentIdentifiers: [],
                                                hiddenPreviewsBodyPlaceholder: Words.Alert.needsYou, options: [])
        let halt = UNNotificationCategory(identifier: haltCategory, actions: [], intentIdentifiers: [], options: [])
        let pack = UNNotificationCategory(identifier: creditsPackCategory,
            actions: [UNNotificationAction(identifier: creditsAction, title: Words.Push.addPack, options: [.foreground])],
            intentIdentifiers: [], options: [])
        let limit = UNNotificationCategory(identifier: creditsLimitCategory,
            actions: [UNNotificationAction(identifier: creditsAction, title: Words.Usage.raiseLimitButton, options: [.foreground])],
            intentIdentifiers: [], options: [])
        return [hold, refuseOnly, halt, pack, limit, WatchSignInAsk.category()]
    }

    /// Where a hold's notification opens: that hold, with the answer chosen on it if any.
    static func destination(hold: String, answer: String? = nil) -> String {
        "hold:\(hold)" + (answer.map { ":\($0)" } ?? "")
    }

    /// A hold and the answer chosen on its notification, from `destination(hold:answer:)`.
    static func request(from destination: String) -> AppModel.HoldRequest? {
        let parts = destination.split(separator: ":", omittingEmptySubsequences: false).map(String.init)
        guard parts.count >= 2, parts[0] == "hold", !parts[1].isEmpty else { return nil }
        let answer = parts.count > 2 && (parts[2] == approve || parts[2] == refuse) ? parts[2] : nil
        return AppModel.HoldRequest(kiffID: parts[1], answer: answer)
    }
}

/// Refuse, sent from a hold's notification with the session and key the app keeps.
@MainActor
enum NotificationRefuse {
    enum Outcome: Equatable {
        /// Refused; `left` is how many other calls still wait for the owner.
        case refused(left: Int)
        /// No longer held: answered elsewhere, or expired.
        case gone
        /// It couldn't be sent from the notification: why, for the notification that opens tafs.
        case needsApp(String)
    }

    static func refuse(hold: String, kiff: KIFFClient, signer: ApprovalSigning, tenant: String?, keyed: Bool, now: Date) async -> Outcome {
        guard kiff.token != nil, let tenant, keyed, kiff.serverVerifiesSignatures else {
            return .needsApp(Words.Alert.openTafsAnswerPhoneCan)
        }
        let held: [KIFFClient.CardException]
        do { held = try await kiff.heldCalls() } catch {
            return .needsApp(Words.Alert.tafsCouldNotReachKiff)
        }
        guard let call = held.first(where: { $0.id == hold }) else { return .gone }
        guard let version = call.accountingVersion else {
            return .needsApp(Words.Alert.openTafsAnswerKiffDid)
        }
        // KIFF's message, as the app signs it: this hold, refused, the version shown, now.
        let signedAt = ISO8601DateFormatter().string(from: now)
        // A held purchase's refusal binds its case too; one whose case can't be signed as sent is answered in the app.
        if call.purchaseBlock != nil, call.purchaseBlock?.binding == nil {
            return .needsApp(Words.Alert.openTafsAnswerKiffDid)
        }
        let message = KIFFClient.answerMessage(tenant: tenant, exceptionID: hold, answer: "reject", nextStep: nil,
                                               accountingVersion: version, signedAt: signedAt, purchase: call.purchaseBlock?.binding)
        do {
            let value = try signer.signConfirmed(message)
            try await kiff.reject(hold, signature: KIFFClient.AnswerSignature(signedAt: signedAt, value: value))
        } catch {
            return .needsApp(Words.Alert.kiffDidNotTakeRefusal)
        }
        return .refused(left: held.count - 1)
    }

    /// Refuses from the notification with what the app keeps, then puts the lock screen in
    /// step: the hold's alerts go, and the Live Activity ends once nothing else waits.
    static func refuseKept(hold: String) async {
        let kiff = KIFFClient()
        kiff.token = Keychain.load(AppModel.tokenAccount)
        let outcome = await refuse(hold: hold, kiff: kiff, signer: ApprovalSigner(),
                                   tenant: Keychain.load(AppModel.tenantAccount),
                                   keyed: Keychain.load(AppModel.keyedAccount) == "1", now: Date())
        switch outcome {
        case .refused(let left):
            PushDelegate.removeAlerts(forHold: hold)
            if left == 0 { await LockScreen.endActivities() }
        case .gone:
            PushDelegate.removeAlerts(forHold: hold)
        case .needsApp(let why):
            let content = UNMutableNotificationContent()
            content.title = Words.Alert.notRefused
            content.body = why
            content.categoryIdentifier = AlertAnswers.holdCategory
            content.interruptionLevel = .timeSensitive
            content.userInfo = ["open": AlertAnswers.destination(hold: hold, answer: AlertAnswers.refuse), "hold_id": hold]
            try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "refuse-\(hold)", content: content, trigger: nil))
        }
    }
}
