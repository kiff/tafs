import LocalAuthentication

/// Whether this device can approve: the approval key signs only after Face ID or Touch ID, so
/// approving needs one set up and working. Each state has its own words, never one "not set
/// up" for all of them (kiff/tafs#423, "Set up approvals on this device").
enum ApprovalReadiness: Equatable {
    case ready
    /// No face or fingerprint enrolled: the person adds one.
    case noneEnrolled
    /// No passcode on the device, which Face ID and Touch ID need first.
    case noPasscode
    /// Face ID or Touch ID is there but turned off for tafs: its own settings turn it on.
    case offForTafs
    /// Working but not right now: locked out after tries, a Touch ID keyboard not connected.
    case unavailable(lockedOut: Bool)
    /// No Face ID or Touch ID on this device: approvals need another one.
    case unsupported

    static var title: String { Words.Approval.title }

    /// The state, from what `canEvaluatePolicy` said: no error is ready. `mac` is the Mac
    /// build (docs/mac-app.md).
    static func from(_ code: LAError.Code?, biometry: LABiometryType, mac: Bool = ThisDevice.isMac) -> ApprovalReadiness {
        guard let code else { return .ready }
        switch code {
        case .biometryNotEnrolled:
            return .noneEnrolled
        case .passcodeNotSet:
            return .noPasscode
        case .biometryNotAvailable:
            // The same code for a device without it and for tafs not allowed to use it. A Mac
            // has no switch for one app: its Touch ID is there but out of reach, with the lid
            // closed on another display or the Touch ID keyboard not connected.
            if biometry == .none { return .unsupported }
            return mac ? .unavailable(lockedOut: false) : .offForTafs
        case .biometryLockout:
            return .unavailable(lockedOut: true)
        default:
            return .unavailable(lockedOut: false)
        }
    }

    /// This device, now. The Simulator has nothing enrolled, and the signer lets its demo
    /// through, so it is ready there too.
    static func current() -> ApprovalReadiness {
        #if targetEnvironment(simulator)
        return .ready
        #else
        let context = LAContext()
        var error: NSError?
        let ok = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
        return from(ok ? nil : error.map { LAError.Code(rawValue: $0.code) ?? .biometryNotAvailable } ?? .biometryNotAvailable,
                    biometry: context.biometryType)
        #endif
    }

    var isReady: Bool { self == .ready }

    /// The setup screen's words for the state, `device` "iPhone" or "iPad", `kind` "Face ID"
    /// or "Touch ID" (nil when the device doesn't say).
    func words(device: String, kind: String?) -> String {
        let either = kind ?? Words.Approval.faceIdTouchId
        switch self {
        case .ready:
            return Words.Approval.readyApprove(device: "\(device)", either: "\(either)")
        case .noneEnrolled:
            return Words.Approval.approvingAsksNoneSetUp(either: "\(either)", device: "\(device)", kind: "\(Self.path(kind))")
        case .noPasscode:
            return Words.Approval.hasNoPasscodeNeedsOne(device: "\(device)", either: "\(either)", kind: "\(Self.path(kind))", either2: "\(either)")
        case .offForTafs:
            return Words.Approval.turnedOffTafsOpenSettings(either: "\(either)", either2: "\(either)")
        case .unavailable(lockedOut: true):
            return Words.Approval.lockedAfterTooManyTries(either: "\(either)", device: "\(device)")
        case .unavailable(lockedOut: false):
            return Words.Approval.canNotUsedRightTry(either: "\(either)")
        case .unsupported:
            return Words.Approval.hasNoFaceIdTouch(device: "\(device)")
        }
    }

    /// A line for an approval's place when it can't be made here.
    func short(kind: String?) -> String {
        let either = kind ?? Words.Approval.faceIdTouchId
        switch self {
        case .ready: return ""
        case .noneEnrolled: return Words.Approval.approvingNeedsNoneSetUp(either: "\(either)", kind: "\(Self.path(kind))")
        case .noPasscode: return Words.Approval.approvingNeedsPasscodeSetPasscode(either: "\(either)", kind: "\(Self.path(kind))", either2: "\(either)")
        case .offForTafs: return Words.Approval.turnedOffTafsTurnTafs(either: "\(either)")
        case .unavailable(lockedOut: true): return Words.Approval.lockedUnlockDevice(either: "\(either)")
        case .unavailable(lockedOut: false): return Words.Approval.canNotUsedRightTry(either: "\(either)")
        case .unsupported: return Words.Approval.deviceCanNotApproveApprove
        }
    }

    /// Where the person sets it up, in words: Open Settings opens tafs' own settings, never
    /// this page, so the path is said instead.
    static func path(_ kind: String?, mac: Bool = ThisDevice.isMac) -> String {
        // A Mac's Touch ID is set up in System Settings, and a Mac has no Face ID.
        if mac { return Words.Approval.SettingsPath.macTouchId }
        switch kind {
        case "Touch ID": return Words.Approval.SettingsPath.touchId
        case "Face ID": return Words.Approval.SettingsPath.faceId
        default: return Words.Approval.settingsFaceIdPasscodeTouch
        }
    }

    /// Open Settings helps only here: it opens tafs' own settings, which hold its Face ID
    /// switch. Adding a face, a fingerprint or a passcode isn't there, so those states give
    /// the path in words and no button that can't help.
    var opensSettings: Bool { self == .offForTafs }

    /// Said on the setup screen: a new face or fingerprint ends the approval key.
    static var newBiometricsNote: String { Words.Approval.addingFaceFingerprintLaterEnds }

    /// The words for a prompt the person closed, nil for any other error.
    static func cancelled(_ error: Error) -> String? {
        switch (error as? LAError)?.code {
        case .userCancel?, .systemCancel?, .appCancel?, .userFallback?:
            return Words.Approval.cancelledNothingApprovedRequestKept
        default:
            return nil
        }
    }

    /// A prompt the person closed, or a face or finger not recognised: nothing was confirmed.
    static func unconfirmed(_ error: Error) -> Bool {
        cancelled(error) != nil || (error as? LAError)?.code == .authenticationFailed
    }

    /// What a destructive action says when its prompt didn't confirm it, never silence: not confirmed,
    /// in `unconfirmed`'s words (a closed prompt, a face or finger not recognised), else why.
    static func notDone(_ error: Error, what: String, unconfirmedWords: String? = nil) -> String {
        unconfirmed(error) ? unconfirmedWords ?? Words.Common.didntGoThroughUnconfirmed(what: "\(what)")
                           : Words.Common.didntGoThrough(what: "\(what)", why: "\(error.localizedDescription)")
    }

    /// Why an approval didn't go through, from the prompt's error: cancelled, not recognised,
    /// or the device's state. The request is kept.
    static func notApproved(_ error: Error, kind: String?) -> String {
        if let words = cancelled(error) { return words }
        let either = kind ?? Words.Approval.faceIdTouchId
        switch (error as? LAError)?.code {
        case .authenticationFailed?:
            return Words.Approval.didNotRecogniseYouNothing(either: "\(either)")
        default:
            // The device couldn't ask (locked, turned off, none enrolled): the state says why.
            let now = current()
            return now.isReady ? Words.Approval.nothingApprovedRequestKeptApprove
                               : now.short(kind: kind) + Words.Approval.requestKept
        }
    }
}

/// The reason Face ID or Touch ID shows. A Mac's Touch ID prompt puts it after its own "‹app› is trying
/// to" ("tafs is trying to connect your apps"), so a Mac takes its own line (a `*_mac` key, a verb phrase
/// that continues that sentence); an iPhone or iPad shows the reason alone, as a sentence.
enum PromptReason {
    static func pick(_ phone: String, mac: String, isMac: Bool = ThisDevice.isMac) -> String { isMac ? mac : phone }
}
