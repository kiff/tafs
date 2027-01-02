import CryptoKit
import Foundation
import os

/// The KIFF API as the iPhone uses it: device sign-in (RFC 034-B), held calls
/// (`/v1/me/card-exceptions`), revoking a Card, and what starting a taf needs: the
/// gateway's connected tools, a new agent, its Cards and its key. The Cards themselves
/// reach the app through tafs cloud's list (`TafsCloud.home`).
///
/// tafs is a KIFF customer like any other: it only uses the public API.
@MainActor
final class KIFFClient {
    enum KIFFError: Error, Equatable, LocalizedError {
        case authorizationPending
        case slowDown
        case expired
        case unauthorized
        /// reason is KIFF's machine-readable why, when it gives one ("card_revised").
        case server(status: Int, message: String, reason: String? = nil)
        /// KIFF takes this act only signed by the session's approval key, and this phone
        /// doesn't hold it (kiff/tafs#233): approving waits for a new sign-in.
        case approvalKeyRequired
        /// The session has an approval key already: KIFF's fingerprint of it.
        case approvalKeyExists(fingerprint: String?)
        /// Refused inside an approval window (kiff/tafs#494): `code` is KIFF's, `critical_key_required`
        /// (the act takes the approval key every time) or `window_required` (the window has ended).
        /// Thrown only where no approval key can sign it again.
        case windowRefused(code: String)
        /// The terms changed between the welcome's tick and the sign-in: the tick is asked for again.
        case termsOutdated
        /// A new sign-in from where KIFF isn't offered (`region_unsupported`): KIFF's own words, in the app's language,
        /// shown as sent. Nothing the person can change from the app, so nothing says to try again.
        case regionUnsupported(words: String)
        /// Signing in inside the app isn't on for this app or account (`unsupported_client` on `/v1/auth/app/…`): KIFF's
        /// own words when it sends them, else the app's plain line. Never "didn't understand each other": they did.
        case signInNotOn(words: String?)

        var errorDescription: String? {
            switch self {
            case .authorizationPending: return Words.Error.signInPending
            case .slowDown: return Words.Error.slowDown
            case .expired: return Words.Error.signInCodeExpired
            case .unauthorized: return Words.Error.signedOut
            // KIFF's reason is for the code and the diagnostics; the person reads a plain line.
            case .server(let status, _, _): return PlainError.words(status: status)
            case .approvalKeyRequired: return KIFFClient.approvalKeyLost
            case .approvalKeyExists: return Words.Error.approvalKeyExists
            // The app's own words: KIFF's `detail` is for the log, never the person.
            case .windowRefused(let code): return code == KIFFClient.windowRequired ? Words.Error.approvalWindowEnded : Words.Error.needsConfirmationFirst
            case .termsOutdated: return Words.Onboarding.termsChanged
            case .regionUnsupported(let words): return words
            case .signInNotOn(let words): return words.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } ?? Words.SignIn.inAppNotOn
            }
        }
    }

    // MARK: The approval window

    /// An approval window as KIFF answers it (kiff/tafs#494): one Face ID opened it, and inside it a
    /// routine approval is a tap, signed by the device key with the window's id. KIFF alone says
    /// whether it is open; `words` are KIFF's for the next tap. Read leniently: a field of another
    /// shape is none (a window with no id isn't one).
    struct ApprovalWindow: Decodable, Equatable {
        let id: String
        var expires = ""
        var cap = ""
        var open = false
        var words: String?
        enum CodingKeys: String, CodingKey { case id, expires, cap, open, words }
        init(id: String, expires: String = "", cap: String = "", open: Bool = false, words: String? = nil) {
            self.id = id; self.expires = expires; self.cap = cap; self.open = open; self.words = words
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            expires = ((try? c.decodeIfPresent(String.self, forKey: .expires)) ?? nil) ?? ""
            cap = ((try? c.decodeIfPresent(String.self, forKey: .cap)) ?? nil) ?? ""
            open = ((try? c.decodeIfPresent(Bool.self, forKey: .open)) ?? nil) ?? false
            words = (try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil
        }
    }

    /// `GET /v1/me/window`: the open window, if any, and KIFF's words for the next approval.
    struct WindowRead: Decodable, Equatable {
        var window: ApprovalWindow?
        var words: String?
        enum CodingKeys: String, CodingKey { case window, words }
        init(window: ApprovalWindow? = nil, words: String? = nil) { self.window = window; self.words = words }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            window = (try? c.decodeIfPresent(ApprovalWindow.self, forKey: .window)) ?? nil
            words = (try? c.decodeIfPresent(String.self, forKey: .words)) ?? nil
        }
    }

    /// KIFF's approval window (kiff/tafs#494): read, opened with the approval key, closed with the device key.
    nonisolated static let windowPath = "/v1/me/window"
    /// What opening a window signs, as its body's `message`.
    nonisolated static let windowMessage = "kiff.window.v1"
    /// KIFF's refusals inside a window: the act takes the approval key every time, or the window has ended.
    nonisolated static let criticalKeyRequired = "critical_key_required"
    /// KIFF's code for a new sign-in from where it isn't offered.
    nonisolated static let regionUnsupported = "region_unsupported"
    /// KIFF's code when signing in inside the app isn't on for this app or account, and where that sign-in lives.
    nonisolated static let unsupportedClient = "unsupported_client"
    nonisolated static let appSignInPath = "/v1/auth/app/"
    nonisolated static let windowRequired = "window_required"
    /// KIFF's refusal of a window-signed act for another taf than the one whose step opened the window:
    /// the approval key signs it, behind Face ID, as for `critical_key_required`. The window stays.
    nonisolated static let windowScope = "window_scope"
    /// KIFF's refusals of a call signed inside a window that the approval key signs again, once, behind a new Face ID
    /// (contracts/flows/approval.json: after `critical_key_required` a phone signs again with its fingerprint).
    nonisolated static let signedAgainWithApprovalKey: Set<String> = [criticalKeyRequired, windowRequired, windowScope]

    /// What the device key signs inside an approval window: `kiff.request.v1`'s lines under
    /// `kiff.request.v2`, with the window's id last, so the signature can't be moved to another
    /// window (KIFF's `RequestMessageWindow`).
    nonisolated static func requestMessageWindow(tenant: String, method: String, uri: String, body: Data, signedAt: String, window: String) -> Data {
        let bodyHash = SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined()
        return Data(["kiff.request.v2", tenant, method, uri, bodyHash, signedAt, window].joined(separator: "\n").utf8)
    }

    /// The approval window this phone holds at KIFF (kiff/tafs#494), as KIFF last answered it.
    /// While it is held and `signsInWindow` is on, a call the approval key would sign goes with the
    /// device key and the window's id, a tap; KIFF decides whether it takes it. A refusal drops back
    /// to the approval key, and `window_required` forgets the window.
    var window: ApprovalWindow?
    /// On only while the approval step that took the window runs: its calls go as a tap. Off, the
    /// approval key signs as before.
    var signsInWindow = false
    /// Asks for Face ID again, so the approval key can sign a call KIFF refused inside the window.
    /// Set with `signsInWindow`; without it, or without an approval key, the refusal is thrown.
    var windowReconfirm: (@MainActor () async throws -> Void)?

    /// The open window, if any, with KIFF's words for the next approval.
    func readWindow() async throws -> WindowRead {
        try await send("GET", Self.windowPath)
    }

    /// The opening, signed whole. `agent` is the taf whose step opens it (its KIFF agent): KIFF holds the window to that
    /// taf, and refuses a window-signed Card change for any other (`window_scope`). Left out for a window no taf opens.
    private struct WindowOpenBody: Encodable { let message: String; let expires: String; let nonce: String; let agent: String? }

    /// Opens an approval window with the approval key, under the Face ID this step just took:
    /// KIFF's `kiff.window.v1`, to `expires` at most five minutes ahead, with a fresh `nonce`; KIFF
    /// takes the signer's own session and device. The window is held once KIFF answers it. Set
    /// `setupSigner` first.
    func openWindow(expires: String, nonce: String, agent: String? = nil) async throws -> ApprovalWindow {
        let read: WindowRead = try await send("POST", Self.windowPath, body: WindowOpenBody(message: Self.windowMessage, expires: expires, nonce: nonce, agent: agent))
        guard let opened = read.window else { throw KIFFError.server(status: 0, message: Words.Error.kiffOpenedNoWindow) }
        window = opened
        return opened
    }

    /// The person is using the app: KIFF slides the window this phone holds to five minutes from now
    /// (`POST /v1/me/window/{id}/renew`, device-signed, no body). A window KIFF says has ended or isn't this session's (409),
    /// or doesn't know (404), is forgotten here: the next approval asks for Face ID. So is one a 200 answers closed, or as
    /// another window. Any other failure leaves it as it was. Answers KIFF's words for the window still held, as it said them.
    @discardableResult
    func renewWindow(signedBy sign: @escaping @MainActor (Data) throws -> String) async -> String? {
        guard let held = window else { return nil }
        do {
            let read: WindowRead = try await send("POST", "\(Self.windowPath)/\(escaped(held.id))/renew", body: [String: String](), signedBy: sign)
            guard window?.id == held.id else { return nil }
            guard let now = read.window, now.id == held.id, now.open else {
                window = nil
                return nil
            }
            window = now
            return now.words
        } catch KIFFError.server(let status, _, _) where status == 404 || status == 409 {
            if window?.id == held.id { window = nil }
        } catch KIFFError.windowRefused {
            if window?.id == held.id { window = nil }
        } catch {}
        return nil
    }

    /// Closes the held window, signed by the device key (`signedBy`): the screen locked, a step that takes its own Face ID
    /// is next (a new connection, another taf's step, a drive's start), or a routine or connect call ended. Forgotten here
    /// either way.
    func closeWindow(signedBy sign: @escaping @MainActor (Data) throws -> String) async throws {
        guard let held = window else { return }
        window = nil
        let _: Empty = try await send("POST", "\(Self.windowPath)/\(escaped(held.id))/close", body: [String: String](), signedBy: sign)
    }

    let baseURL: URL
    /// Where a person answers in KIFF's own app.
    let webURL: URL
    /// KIFF's MCP gateway, which lists the account's connected tools.
    let gatewayURL: URL
    var token: String?
    /// Whether KIFF checks the phone's signature on an answer. Without
    /// it the phone does not answer KIFF's held calls: an answer that KIFF accepts on the
    /// session alone would not prove this iPhone's owner gave it.
    let serverVerifiesSignatures: Bool
    private let session: URLSession
    /// The account the phone signed in to, for signed setup calls.
    var tenant: String?
    /// Signs a setup call for a phone session bound to its key: set
    /// while a start the owner confirmed with Face ID runs, nil otherwise.
    var setupSigner: (@MainActor (Data) throws -> String)?
    /// Signs, with the approval key, a call that grants authority (`grantsAuthority`), for
    /// a session that registered one (kiff/tafs#233); nil otherwise, and the setup signer
    /// signs it as before.
    var approvalSigner: (@MainActor (Data) throws -> String)?
    /// The calls KIFF takes from a phone's session only with its signature: the draft that
    /// starts a taf, the alert target that tells tafs cloud when a call is held, the connector
    /// key planque keeps, the account's time zone, deleting the account (kiff/tafs#185), and
    /// raising the spend limit (docs/accounts.md › The balance).
    static let signedSetupPaths: Set<String> = ["/v1/me/agent-drafts", "/v1/me/alert-targets", "/v1/keys", "/v1/me/time-zone", "/v1/me/delete",
                                                      "/v1/me/usage/limit"]

    /// Whether KIFF takes `path` from a phone only with its signature: the paths above,
    /// confirming a draft someone else submitted (`/v1/me/agent-drafts/{id}/confirm`),
    /// resuming a halt (`/v1/agents/{id}/resume`, `/v1/resume`), and declining a request for
    /// a raise or a pack (`/v1/me/pack-requests/{id}/decline`).
    static func signsSetup(_ path: String) -> Bool {
        if signedSetupPaths.contains(path) { return true }
        // Opening an approval window, and closing it (kiff/tafs#494).
        if path == windowPath || (path.hasPrefix(windowPath + "/") && (path.hasSuffix("/close") || path.hasSuffix("/renew"))) { return true }
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        // Groups and sharing: each change is the person's act behind Face ID.
        // A group, renamed or deleted (/v1/groups/{id}), or its people
        // (/v1/groups/{id}/members/{subject}); who a taf is shared with
        // (/v1/agents/{id}/grants, with ?group= or ?subject= on a removal).
        if path == "/v1/groups" { return true }
        if path.hasPrefix("/v1/groups/") && (parts.count == 4 || (parts.count == 6 && parts[4] == "members")) && !parts[3].isEmpty { return true }
        let bare = path.split(separator: "?", maxSplits: 1).first.map(String.init) ?? path
        let bareParts = bare.split(separator: "/", omittingEmptySubsequences: false)
        if bareParts.count == 5 && bare.hasPrefix("/v1/agents/") && bareParts[4] == "grants" && !bareParts[3].isEmpty { return true }
        if parts.count == 6 && path.hasPrefix("/v1/me/pack-requests/") && parts[5] == "decline" && !parts[4].isEmpty { return true }
        // Declining a computer's ask: the phone's answer, signed (design/add-this-mac.md).
        if Asks.isDecline(path) { return true }
        // The owner's answer to "Did this happen?": "No" gives a Card its room back.
        if Self.answersHappened(path) { return true }
        // Resuming a halted agent, or the whole account: it gives authority back.
        if path == "/v1/resume" || (parts.count == 5 && path.hasPrefix("/v1/agents/") && parts[4] == "resume" && !parts[3].isEmpty) { return true }
        // Confirming a draft, and ending its trial (kiff/tafs#247): KIFF takes both from a
        // phone only signed.
        return parts.count == 6 && path.hasPrefix("/v1/me/agent-drafts/") && (parts[5] == "confirm" || parts[5] == "trial") && !parts[4].isEmpty
    }

    /// Whether KIFF takes `method` on `path` only signed by the approval key, once the
    /// session has one (kiff/tafs#233): submitting a draft (from a phone it is confirmed at
    /// once, so it issues Cards: Coach's, and Setup's with none), confirming one, plain or as
    /// a trial, and resuming a halt; and adding someone to a group, or changing their role in it
    /// (group changes B: KIFF takes the member `PUT` signed by either key, and records which).
    /// Ending a trial, and taking someone out of a group, take authority away: the current key.
    static func grantsAuthority(_ method: String, _ path: String) -> Bool {
        if addsGroupMember(method, path) { return true }
        guard method == "POST" else { return false }
        // Opening an approval window stands for a Face ID: only the approval key opens one (kiff/tafs#494).
        if path == windowPath { return true }
        if path == "/v1/me/agent-drafts" || answersHappened(path) { return true }
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        // Sharing a taf gives people its use. Taking it away is the current key.
        if parts.count == 5 && path.hasPrefix("/v1/agents/") && parts[4] == "grants" && !parts[3].isEmpty { return true }
        if path == "/v1/resume" || (parts.count == 5 && path.hasPrefix("/v1/agents/") && parts[4] == "resume" && !parts[3].isEmpty) { return true }
        return parts.count == 6 && path.hasPrefix("/v1/me/agent-drafts/") && parts[5] == "confirm" && !parts[4].isEmpty
    }

    /// Adding someone to a group, or changing their role in it: `PUT /v1/groups/{group}/members/{subject}`,
    /// exactly six parts with both ids set. Always the approval key's, never a tap in an approval window: KIFF
    /// takes a window-named signature on this route as the device key's, so in a window it would count as a
    /// device-key add (group changes B).
    static func addsGroupMember(_ method: String, _ path: String) -> Bool {
        guard method == "PUT" else { return false }
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        return parts.count == 6 && path.hasPrefix("/v1/groups/") && parts[4] == "members" && !parts[3].isEmpty && !parts[5].isEmpty
    }

    init(baseURL: URL = URL(string: "https://api.kiff.dev")!,
         webURL: URL = URL(string: "https://app.kiff.dev")!,
         gatewayURL: URL = URL(string: "https://mcp.kiff.dev")!,
         token: String? = nil,
         serverVerifiesSignatures: Bool = true,
         session: URLSession = .shared) {
        self.baseURL = baseURL
        self.webURL = webURL
        self.gatewayURL = gatewayURL
        self.token = token
        self.serverVerifiesSignatures = serverVerifiesSignatures
        self.session = session
    }

    /// The held call's page in KIFF, where it can be answered today, in the language the app's
    /// lines resolved to (`lang`); the browser's is KIFF's fallback.
    func answerPage(for exceptionID: String, language: String = KIFFClient.appLanguage) -> URL {
        webURL.appendingPathComponent("needs-you").appendingPathComponent(exceptionID)
            .appending(queryItems: [URLQueryItem(name: "lang", value: language)])
    }

    // MARK: Device sign-in

    struct DeviceStart: Decodable, Equatable {
        let deviceCode: String
        let userCode: String
        let verificationURI: String
        let verificationURIComplete: String
        let expiresIn: Int
        let interval: Int

        enum CodingKeys: String, CodingKey {
            case deviceCode = "device_code", userCode = "user_code"
            case verificationURI = "verification_uri", verificationURIComplete = "verification_uri_complete"
            case expiresIn = "expires_in", interval
        }

        /// The approval page's link in the language the app's lines resolved to (`lang`), so
        /// KIFF's page speaks the app's language whatever the browser's; a link that already
        /// names one keeps it.
        func inAppLanguage(_ language: String = KIFFClient.appLanguage) -> DeviceStart {
            let link = verificationURIComplete
            guard !link.isEmpty, link.range(of: "[?&]lang=", options: .regularExpression) == nil else { return self }
            return DeviceStart(deviceCode: deviceCode, userCode: userCode, verificationURI: verificationURI,
                               verificationURIComplete: link + (link.contains("?") ? "&" : "?") + "lang=" + language,
                               expiresIn: expiresIn, interval: interval)
        }
    }

    struct DeviceToken: Decodable, Equatable {
        let accessToken: String
        let expiresIn: Int
        let tenant: String
        let subject: String
        /// What the session may do: "key" approves with its approval key, "view" approves nothing
        /// (a computer signed in through the browser on an account that already has a device that
        /// approves: it approves only once paired from a phone).
        /// Absent from an older KIFF.
        var approvalMode: String? = nil

        var viewOnly: Bool { approvalMode == "view" }

        enum CodingKeys: String, CodingKey {
            case accessToken = "access_token", expiresIn = "expires_in", tenant, subject, approvalMode = "approval_mode"
        }
    }

    /// What the person reads when this device can't approve until they approve it again, named
    /// by what it asks for ("Your Face ID changed…"), never "Face ID or fingerprints".
    nonisolated static var approvalKeyLost: String {
        Words.Approval.keyGoneBiometry(biometry: Biometry.kind ?? Words.Approval.faceIdTouchId)
    }
    /// What they read when an approval's prompt closed unrecognized while the key is still good.
    nonisolated static var notRecognized: String {
        Words.Approval.notRecognizedBiometry(biometry: Biometry.kind ?? Words.Approval.faceIdTouchId)
    }

    /// A key's fingerprint as KIFF shows it: the first 8 bytes of the SHA-256 of its SPKI
    /// DER, in hex, in groups of four ("ab12 cd34 ef56 7890").
    nonisolated static func fingerprint(_ der: Data) -> String {
        let hex = SHA256.hash(data: der).prefix(8).map { String(format: "%02x", $0) }.joined()
        return stride(from: 0, to: hex.count, by: 4).map { i in
            String(hex[hex.index(hex.startIndex, offsetBy: i)..<hex.index(hex.startIndex, offsetBy: i + 4)])
        }.joined(separator: " ")
    }

    /// Whether `fingerprint`, as KIFF wrote it, is `der`'s.
    nonisolated static func sameKey(_ fingerprint: String?, _ der: Data) -> Bool {
        guard let fingerprint else { return false }
        return fingerprint.lowercased().filter(\.isHexDigit) == Self.fingerprint(der).filter(\.isHexDigit)
    }

    private struct Fingerprint: Decodable { let fingerprint: String? }

    /// Registers the approval key for a session that signed in without one (kiff/tafs#233),
    /// signed by the current key with `signer`, and answers KIFF's fingerprint of the key it
    /// now holds. KIFF takes one per session: a session that has one throws
    /// `approvalKeyExists` with its fingerprint, and replacing it means signing in again.
    func registerApprovalKey(_ publicKey: Data, signer: @escaping @MainActor (Data) throws -> String) async throws -> String? {
        let out: Fingerprint = try await send("POST", "/v1/me/device/approval-key", body: ["public_key": publicKey.base64EncodedString()],
                                              signedBy: signer)
        return out.fingerprint
    }

    /// What a re-link's new key signs, under its biometric prompt, so KIFF knows it works
    /// before it replaces the old one (kiff/tafs#233, case 2): one field per line, the
    /// session named by its device key.
    nonisolated static func relinkMessage(tenant: String, deviceKey: Data, newKey: Data, signedAt: String) -> Data {
        let hex = { (d: Data) in SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }
        return Data(["kiff.approval-key-relink.v1", tenant, hex(deviceKey), hex(newKey), signedAt].joined(separator: "\n").utf8)
    }

    /// Asks KIFF to let this phone approve again with `approvalPublicKey`, after its faces or
    /// fingerprints changed: signed by the device key with `signer`, and by the new key itself
    /// (`signature` over `relinkMessage`). The person approves it in their browser, as for a
    /// sign-in, and the session goes on. A KIFF without it answers 404.
    func startRelink(approvalPublicKey: Data, signedAt: String, signature: String,
                     signer: @escaping @MainActor (Data) throws -> String) async throws -> DeviceStart {
        let start: DeviceStart = try await send("POST", "/v1/me/device/relink",
                       body: ["approval_public_key": approvalPublicKey.base64EncodedString(), "signed_at": signedAt, "signature": signature],
                       signedBy: signer)
        return start.inAppLanguage()
    }

    /// One poll of a re-link: the fingerprint of the key KIFF now holds, once approved.
    /// Throws `.authorizationPending` until the person approves, `.slowDown` and `.expired` as the device flow does.
    func pollRelink(deviceCode: String) async throws -> String? {
        struct Relinked: Decodable { let status: String; let fingerprint: String? }
        do {
            let out: Relinked = try await send("POST", "/v1/auth/device/token", body: ["device_code": deviceCode], authorized: false)
            // A token here would be a KIFF bug: a re-link never signs in.
            guard out.status == "relinked" else { throw KIFFError.server(status: 200, message: "not a re-link") }
            return out.fingerprint
        } catch KIFFError.server(400, let message, _) {
            switch message {
            case "authorization_pending": throw KIFFError.authorizationPending
            case "slow_down": throw KIFFError.slowDown
            case "expired_token": throw KIFFError.expired
            default: throw KIFFError.server(status: 400, message: message)
            }
        }
    }

    /// Called when KIFF answers that an act needs the approval key this phone doesn't hold.
    var approvalKeyRequired: (@MainActor () -> Void)?

    /// The terms version in force, which the welcome's tick agrees to (`AppSignIn`): sent with the token request, so
    /// KIFF records the consent in the same step that makes the session.
    func appTermsVersion() async throws -> String {
        struct Terms: Decodable { let termsVersion: String; enum CodingKeys: String, CodingKey { case termsVersion = "terms_version" } }
        let terms: Terms = try await send("GET", "/v1/auth/app/terms", authorized: false)
        return terms.termsVersion
    }

    /// Exchanges the in-app sign-in's code (`AppSignIn`) for the device flow's own session, binding this device's
    /// keys. Throws `.termsOutdated` when the terms changed since the tick.
    func appToken(code: String, verifier: String, termsVersion: String, publicKey: Data? = nil, approvalPublicKey: Data? = nil,
                  deviceName: String? = nil, platform: String? = nil, kind: String? = nil) async throws -> DeviceToken {
        var body: [String: String] = ["client_id": AppSignIn.clientID, "code": code, "code_verifier": verifier,
                                      "redirect_uri": AppSignIn.redirectURI, "terms_version": termsVersion]
        if let publicKey { body["public_key"] = publicKey.base64EncodedString() }
        if let approvalPublicKey { body["approval_public_key"] = approvalPublicKey.base64EncodedString() }
        if let deviceName { body["device_name"] = deviceName }
        if let platform { body["platform"] = platform }
        if let kind { body["kind"] = kind }
        do {
            return try await send("POST", "/v1/auth/app/token", body: body, authorized: false)
        } catch KIFFError.server(409, "terms_outdated", _) {
            throw KIFFError.termsOutdated
        }
    }

    /// The new device's side of pairing (KIFF's pairing contract §5.4): with no session, it claims the
    /// session the other phone approved, proving it holds the device key. Until the approval, KIFF
    /// answers as the device sign-in does: pending, slow down, or expired.
    /// `termsVersion` is required: the version the welcome's tick agreed to (`Onboarding`), recorded by KIFF in the
    /// same step as the session, for this device, so no claim can be made without it. KIFF answers `terms_outdated`
    /// before claiming anything when it's an old one.
    func claimPairing(nonce: String, pub: String, proof: String, termsVersion: String) async throws -> DeviceToken {
        let body = ["nonce": nonce, "pub": pub, "proof": proof, "terms_version": termsVersion]
        do {
            return try await send("POST", "/v1/pair/claim", body: body, authorized: false)
        } catch KIFFError.server(409, "terms_outdated", _) {
            throw KIFFError.termsOutdated
        } catch KIFFError.server(400, let message, _) {
            switch message {
            case "authorization_pending": throw KIFFError.authorizationPending
            case "slow_down": throw KIFFError.slowDown
            case "expired_token": throw KIFFError.expired
            default: throw KIFFError.server(status: 400, message: message)
            }
        }
    }

    func signOut() async throws {
        let _: Empty = try await send("POST", "/v1/auth/device/logout", body: [String: String]())
    }

    /// Ends a session this device was handed but won't keep (the person stopped that way of signing in),
    /// with that session's own token, whatever this client holds.
    func signOut(bearer: String) async throws {
        let _: Empty = try await send("POST", "/v1/auth/device/logout", body: [String: String](), bearer: bearer)
    }

    /// This device's id in KIFF (`dev_…`), from the person's device list:
    /// planque asks KIFF about the device by it (kiff/planque#10). Nil when KIFF lists
    /// this session without a device yet.
    func thisDeviceID() async throws -> String? {
        struct Device: Decodable {
            let id: String
            let thisDevice: Bool?
            enum CodingKeys: String, CodingKey { case id, thisDevice = "this_device" }
        }
        struct Response: Decodable { let devices: [Device] }
        let r: Response = try await send("GET", "/v1/me/devices")
        return r.devices.first { $0.thisDevice == true && $0.id.hasPrefix("dev_") }?.id
    }

    /// A device signed in as this person on the account (Settings, Devices).
    struct Device: Decodable, Identifiable, Equatable {
        let id: String
        let name: String?
        /// When it last reached KIFF; nil before its first use.
        let lastUsed: Date?
        let thisDevice: Bool

        enum CodingKeys: String, CodingKey { case id, name, displayName = "display_name", lastUsedAt = "last_used_at", lastSeenAt = "last_seen_at", thisDevice = "this_device" }

        init(id: String, name: String?, lastUsed: Date?, thisDevice: Bool) {
            self.id = id; self.name = name; self.lastUsed = lastUsed; self.thisDevice = thisDevice
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            // KIFF's name for it in the app's language; the name it gave at sign-in from a KIFF without one.
            name = try c.decodeIfPresent(String.self, forKey: .displayName) ?? c.decodeIfPresent(String.self, forKey: .name)
            // A device says when it was last used; a session from before devices, when last seen.
            lastUsed = try c.decodeIfPresent(Date.self, forKey: .lastUsedAt) ?? c.decodeIfPresent(Date.self, forKey: .lastSeenAt)
            thisDevice = try c.decodeIfPresent(Bool.self, forKey: .thisDevice) ?? false
        }
    }

    /// The devices signed in as this person on the account.
    func devices() async throws -> [Device] {
        struct Response: Decodable { let devices: [Device] }
        let r: Response = try await send("GET", "/v1/me/devices")
        return r.devices
    }

    /// Signs a device out of the account: it no longer approves, and its sessions are over.
    static func devicePath(_ id: String) -> String {
        "/v1/me/devices/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)"
    }

    /// Signing another device out, built to be signed by the approval key: removing a device that holds
    /// an approval key or a passkey is an approval (KIFF's pairing contract), `kiff.request.v1` over the
    /// DELETE, its path and the empty body, never inside a window.
    func prepareRemoveDevice(_ id: String, signedAt: String) throws -> Prepared {
        try prepare(method: "DELETE", path: Self.devicePath(id), body: Data(), gateway: false, signedAt: signedAt)
    }

    static let pairingsPath = "/v1/me/pairings"

    /// KIFF's answer to the phone's pairing approval (KIFF's pairing contract §5.3): the code KIFF worked out,
    /// which the phone shows once more beside the one the person checked.
    struct Pairing: Decodable, Equatable {
        let id: String
        let code: String
    }

    /// A computer's pairing, built to be signed by the approval key: `kiff.request.v1` over
    /// `POST /v1/me/pairings` and the QR's fields, which the body carries as read.
    func preparePairing(_ request: PairingRequest, signedAt: String) throws -> Prepared {
        try prepare(method: "POST", path: Self.pairingsPath, body: request.body, gateway: false, signedAt: signedAt)
    }

    /// Sends the pairing, prepared and signed. Never inside an approval window: it's presigned.
    func approvePairing(_ prepared: Prepared, signatureHeader: String) async throws -> Pairing {
        struct Answer: Decodable { let pairing: Pairing }
        let answer: Answer = try await send(prepared.method, prepared.path, body: RawJSON(data: prepared.body), presigned: signatureHeader)
        return answer.pairing
    }

    /// Sends a device's removal, prepared and signed.
    func removeDevice(_ prepared: Prepared, signatureHeader: String) async throws {
        let _: Empty = try await send("DELETE", prepared.path, body: Optional<RawJSON>.none, presigned: signatureHeader)
    }

    // MARK: Passkeys

    static let passkeysPath = "/v1/me/passkeys"

    /// A passkey of the account's, as KIFF lists it (KIFF's pairing contract, "Registering one"): the
    /// person's own, with its id, or a computer's own (`device_id`, no id), which goes with its device and
    /// is never removed on its own. `synced` stays unknown until the passkey's first approval.
    struct Passkey: Decodable, Equatable {
        var passkeyID: String? = nil
        var name: String? = nil
        var synced: Bool? = nil
        var createdAt: Date? = nil
        var deviceID: String? = nil

        /// Only a passkey of its own can be removed: a computer's goes with the computer.
        var removable: Bool { passkeyID != nil && deviceID == nil }

        /// The same passkey: by KIFF's id, or for a computer's own (no id) by its device; never by its name.
        func isSamePasskey(as other: Passkey) -> Bool {
            if let passkeyID { return passkeyID == other.passkeyID }
            if let deviceID { return other.passkeyID == nil && deviceID == other.deviceID }
            return self == other
        }

        enum CodingKeys: String, CodingKey {
            case passkeyID = "id", name, synced, createdAt = "created_at", deviceID = "device_id"
        }
    }

    /// The account's passkeys. Read unsigned, as Devices is.
    func passkeys() async throws -> [Passkey] {
        struct Response: Decodable { let passkeys: [Passkey]? }
        let r: Response = try await send("GET", Self.passkeysPath)
        return r.passkeys ?? []
    }

    /// Registering a passkey, built to be signed by the approval key: `kiff.request.v1` over
    /// `POST /v1/me/passkeys` and its body, never inside a window. KIFF takes it only from an approval
    /// device, an owner's or an admin's.
    func preparePasskeyRegistration(_ body: PasskeyRegistration.Body, signedAt: String) throws -> Prepared {
        try prepare(method: "POST", path: Self.passkeysPath, body: try JSONEncoder().encode(body), gateway: false, signedAt: signedAt)
    }

    /// Sends a passkey's registration, prepared and signed. `409 passkey_registered` is the same passkey
    /// registered already: the caller takes it as done.
    func registerPasskey(_ prepared: Prepared, signatureHeader: String) async throws -> Passkey {
        struct Answer: Decodable { let passkey: Passkey }
        let answer: Answer = try await send(prepared.method, prepared.path, body: RawJSON(data: prepared.body), presigned: signatureHeader)
        return answer.passkey
    }

    static func passkeyPath(_ id: String) -> String {
        "\(passkeysPath)/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? id)"
    }

    /// Removing a passkey, built to be signed by the approval key, never by the device key alone.
    func preparePasskeyRemoval(_ id: String, signedAt: String) throws -> Prepared {
        try prepare(method: "DELETE", path: Self.passkeyPath(id), body: Data(), gateway: false, signedAt: signedAt)
    }

    /// Sends a passkey's removal, prepared and signed.
    func removePasskey(_ prepared: Prepared, signatureHeader: String) async throws {
        let _: Empty = try await send("DELETE", prepared.path, body: Optional<RawJSON>.none, presigned: signatureHeader)
    }

    // MARK: Held calls

    struct CardException: Decodable, Equatable {
        struct Breach: Decodable, Equatable {
            let outcome: String
            let reason: String?
            let limit: Int64?
            let quantity: String?
            /// What the summed amount means, when KIFF could say.
            let unit: String?
            let scale: Int?
            let unitUnavailable: Bool?
            let unitAmbiguous: Bool?
            /// For a total: what it had used, what this call carries, and its window.
            var used: Int64? = nil
            var draw: Int64? = nil
            var window: String? = nil
            /// For a total for each item apart: the argument it counts by, and the item this
            /// call was on ("invoice_id", "in_42").
            var per: String? = nil
            var value: String? = nil

            enum CodingKeys: String, CodingKey {
                case outcome, reason, limit, quantity, unit, scale, used, draw, window, per, value
                case unitUnavailable = "unit_unavailable", unitAmbiguous = "unit_ambiguous"
            }
        }

        /// One argument of a held call, as text: a string as it is, a number or a flag
        /// written out, anything else left as "…".
        struct ArgumentText: Decodable, Equatable {
            let text: String
            init(from decoder: Decoder) throws {
                let c = try decoder.singleValueContainer()
                if let s = try? c.decode(String.self) { text = s }
                else if let i = try? c.decode(Int64.self) { text = String(i) }
                else if let d = try? c.decode(Double.self) { text = Self.plain(d) }
                else if let b = try? c.decode(Bool.self) { text = b ? "true" : "false" }
                else { text = "…" }
            }

            /// A decimal written out plainly, as sent: "0.000015", never "1.5e-05".
            static func plain(_ d: Double) -> String {
                let f = NumberFormatter()
                f.locale = Locale(identifier: "en_US_POSIX")
                f.numberStyle = .decimal
                f.usesGroupingSeparator = false
                f.usesSignificantDigits = true
                f.maximumSignificantDigits = 15
                return f.string(from: NSNumber(value: d)) ?? String(d)
            }
        }

        /// One argument of a held call as KIFF keeps it: a plain value written out (a decimal plainly, as
        /// `ArgumentText`), or a list or object kept whole, so Details writes every item and field
        /// (contracts/held-arguments.json), never "…".
        indirect enum Argument: Decodable, Equatable, Sendable {
            case text(String), number(String), flag(Bool), null
            case list([Argument]), object([String: Argument])

            init(from decoder: Decoder) throws {
                let c = try decoder.singleValueContainer()
                if c.decodeNil() { self = .null }
                else if let s = try? c.decode(String.self) { self = .text(s) }
                else if let b = try? c.decode(Bool.self) { self = .flag(b) }
                // An integer exactly as sent, past 2^53 too; a decimal plainly ("0.000015", never "1.5e-05").
                else if let i = try? c.decode(Int64.self) { self = .number(String(i)) }
                else if let d = try? c.decode(Double.self) { self = .number(ArgumentText.plain(d)) }
                else if let l = try? c.decode([Argument].self) { self = .list(l) }
                else if let o = try? c.decode([String: Argument].self) { self = .object(o) }
                else { self = .null }
            }

            /// A plain value as text, as `ArgumentText` writes it; "" for a list, an object or a null, which only
            /// Details writes, in full.
            var text: String {
                switch self {
                case .text(let t): return t
                case .number(let n): return HeldArgumentsReader.plainLiteral(n)
                case .flag(let b): return b ? "true" : "false"
                case .null, .list, .object: return ""
                }
            }
        }

        /// A parameter's declared unit and decimal places ("EUR", 2).
        struct ParameterUnit: Decodable, Equatable {
            let unit: String
            let scale: Int
        }

        let id: String
        let subject: String
        let action: String
        let entityID: String
        let status: String
        let breaches: [Breach]
        /// KIFF's word on whether "Allow this from now on" is offered (`allowable`), read leniently: a value that isn't a
        /// Boolean is none, never the held call unread. KIFF decides it by its one rule; this phone keeps no copy of it.
        let allowable: Served?
        struct Served: Decodable, Equatable {
            let value: Bool?
            init(from decoder: Decoder) throws { value = try? decoder.singleValueContainer().decode(Bool.self) }
        }
        let parameters: [String: Int64]?
        let reason: String?
        /// The units the held action declares for its parameters; absent for a bare number.
        let parameterUnits: [String: ParameterUnit]?
        /// KIFF could not read the units: amounts are not bare, just unknown.
        let unitsUnavailable: Bool?
        let nextSteps: [String]?
        let createdAt: Date
        let expiresAt: Date?
        /// The hold's accounting version: part of what the phone signs, so an answer
        /// counts only for the hold as it stood when the owner saw it.
        let accountingVersion: Int?

        /// The held call's tool, as KIFF names it for people.
        var title: String? = nil
        /// What a held gateway call asks, as KIFF keeps it (its arguments), each whole: what the call is on,
        /// which the tool-call id it's filed under doesn't say, and every step of a call that has them.
        var arguments: [String: Argument]? = nil
        /// The proposal KIFF held: what its activity files the call under, so the owner's
        /// answer and KIFF's outcome are one line (kiff/tafs#138, item 51).
        var proposalID: String? = nil
        /// Why it's held, in KIFF's own words for people: shown as it comes, so the apps never
        /// word a hold apart. Absent from an older KIFF.
        var reasonText: String? = nil
        /// KIFF's answer to whether approving once can pass this call (kiff/tafs#138, item 49).
        /// Absent from an older response: then the app offers it, as before.
        var canApproveOnce: Bool? = nil
        var kind: String? = nil
        var count: Int? = nil
        var lastAt: Date? = nil
        /// What the call is on and why, in the taf's own words, kept by KIFF with the hold
        /// (`taf_about`, a business reference such as "Order 1042"; `taf_reason`, the customer's
        /// reason). Unsigned, never used to decide anything, and possibly from a customer's
        /// text: the apps draw them as the taf's words, plain, and nothing else is taken from
        /// them. One that isn't text is left out, never the hold.
        var tafAboutText: LenientItem<String>? = nil
        var tafReasonText: LenientItem<String>? = nil
        /// A held mail send's parts (`mail`), read whole or not at all: one that doesn't read is none, never the hold.
        var mailBlock: LenientItem<MailBlock>? = nil
        var mail: HeldMail? { mailBlock?.value?.mail }
        var tafAbout: String? { tafAboutText?.value }
        var tafReason: String? { tafReasonText?.value }
        /// A held browser step's card (docs/chrome.md, "The approval card"): the site, planque's words for the act,
        /// the masked page's context, the basket's lines when it's a checkout, and which paired Chrome. KIFF keeps it
        /// on the hold only for a browser step; one that can't be read is left out, never the hold. The taf's reason
        /// and the total are KIFF's own `taf_reason` and amount, as for any hold.
        var browserBlock: BrowserBlock? = nil
        var browser: BrowserStep? { browserBlock?.step }
        /// A held purchase (Thune, contracts/purchase.json): the case and KIFF's words for it, read without ever failing
        /// the hold. Its case is signed into every answer (`answerMessage`'s purchase line).
        var purchaseBlock: PurchaseBlock? = nil
        /// The held step is a sign-in fill (`browser.sealed_fill`, or a plain `browser.fill`): allowing it takes a
        /// release from this phone's approval key (docs/chrome.md, "never an allowing answer without its release"),
        /// which iPhone and iPad can't make yet. Read apart from the step card, so a fill is known even when its card
        /// can't be drawn.
        var needsRelease: Bool { browserBlock?.needsRelease ?? false }
        /// KIFF's own words for what the owner must see before saying yes (`withHeldWords`): its line for the call, the
        /// amount and its text, and every argument written out. The app draws its own from the call, but one KIFF sent that
        /// doesn't read means the call isn't read whole (`partlyRead`).
        var summaryField: LenientItem<String>? = nil
        var amountField: LenientItem<HeldAmount>? = nil
        var amountTextField: LenientItem<String>? = nil
        var detailsField: LenientItem<[String]>? = nil
        /// KIFF couldn't read the held gateway call's arguments: nobody can see what it would send.
        var argumentsUnavailableField: LenientItem<Bool>? = nil
        /// What a held money call moves, as KIFF read it (`moves`, cloud#736): read apart, never failing the hold.
        var movesField: HeldMovesItem? = nil
        /// KIFF sent `arguments` that aren't an object, so the app has none to write out (`HeldArgumentsReader.apart`).
        var argumentsUnread = false

        /// KIFF's amount as it sends it: the minor units, their unit (none for a bare number) and decimal places.
        struct HeldAmount: Decodable, Equatable {
            let minor: Int64
            let unit: String?
            let scale: Int
        }

        /// Whether something the owner must see before saying yes was sent but can't be read or drawn here: then the call is
        /// shown with Refuse only (`needs_you.held_unreadable`), never Approve, Extra room, a next step or Allow. The same
        /// field list on every app: KIFF's line, amount, every argument (where a send's recipient is), the mail, and the
        /// reason; `taf_about` and `taf_reason` are the taf's words and count neither way. A hold KIFF sent no words for
        /// why it's held (`kiffReason`) isn't read whole either: the app words no breach itself, so it's never approved on
        /// words of the app's.
        var partlyRead: Bool {
            func unread<T>(_ field: LenientItem<T>?) -> Bool { field != nil && field?.value == nil }
            return unread(summaryField) || unread(amountField) || unread(amountTextField) || unread(detailsField)
                || unread(mailBlock) || unread(argumentsUnavailableField) || argumentsUnavailableField?.value == true
                || argumentsUnread || (detailsField?.value?.isEmpty == false && arguments == nil) || kiffReason == nil
        }

        /// Why the call is held, in KIFF's own words for the owner: its `reason_text`, in the reader's language. Never the
        /// breach's or the hold's `reason`, KIFF's words for machines. Nil when KIFF sent none, or nothing that shows once drawn
        /// (blank, or only direction marks and control characters, which `visible` takes out): the hold then shows its
        /// outcome's label and is Refuse only (`partlyRead`), as on every app. Decided on the text as drawn, never the raw one;
        /// KIFF's text itself is returned, so its readers draw it (`visible`, or `visibleLines`, which keeps its line breaks).
        var kiffReason: String? {
            guard let reasonText, !KIFFMapping.showsNothing(reasonText) else { return nil }
            return reasonText
        }

        /// The hold's `browser` block, read without ever failing the hold: the step card when it can be drawn, and
        /// whether the step is a fill that needs a release.
        struct BrowserBlock: Decodable, Equatable {
            var step: BrowserStep? = nil
            var needsRelease = false
            private struct Key: CodingKey {
                var stringValue: String; var intValue: Int? { nil }
                init(stringValue: String) { self.stringValue = stringValue }
                init?(intValue: Int) { nil }
            }
            init(step: BrowserStep? = nil, needsRelease: Bool = false) { self.step = step; self.needsRelease = needsRelease }
            init(from decoder: Decoder) throws {
                step = try? BrowserStep(from: decoder)
                // A block that isn't an object can't be read: it's never allowed on a guess, so it counts as a fill
                // (as on every other app). JSON null is no block at all (the hold's own field is nil then).
                guard let c = try? decoder.container(keyedBy: Key.self) else { needsRelease = true; return }
                needsRelease = ["sealed_fill", "fill"].contains { k in
                    c.contains(Key(stringValue: k)) && !((try? c.decodeNil(forKey: Key(stringValue: k))) ?? true)
                }
            }
        }

        /// What a held browser step shows, as planque words it: the apps only draw it.
        struct BrowserStep: Decodable, Equatable {
            struct Context: Decodable, Equatable {
                var title: String? = nil
                var text: String? = nil
            }
            /// One line of the basket as planque reads it from the page (`browser.Checkout`): the item, how many, and its
            /// price as the page shows it ("12.50").
            struct Line: Decodable, Equatable {
                var item: String? = nil
                var quantity: Int? = nil
                var price: ArgumentText? = nil

                enum CodingKeys: String, CodingKey { case item, quantity, price }
                /// Each part on its own: one that isn't what it should be is left out, never the line.
                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    item = try? c.decodeIfPresent(String.self, forKey: .item)
                    quantity = try? c.decodeIfPresent(Int.self, forKey: .quantity)
                    price = try? c.decodeIfPresent(ArgumentText.self, forKey: .price)
                }
            }
            struct Checkout: Decodable, Equatable {
                var lines: [LenientItem<Line>]? = nil
            }
            struct Chrome: Decodable, Equatable {
                var id: String? = nil
                var name: String? = nil
            }
            let site: String
            var origin: String? = nil
            let actionWords: String
            var context: LenientItem<Context>? = nil
            var checkout: LenientItem<Checkout>? = nil
            var chrome: LenientItem<Chrome>? = nil

            enum CodingKeys: String, CodingKey {
                case site, origin, context, checkout, chrome
                case actionWords = "action_words"
            }
        }

        enum CodingKeys: String, CodingKey {
            case proposalID = "proposal_id", canApproveOnce = "can_approve_once", reasonText = "reason_text"
            case tafAboutText = "taf_about", tafReasonText = "taf_reason", mailBlock = "mail"
            case browserBlock = "browser"
            case purchaseBlock = "purchase"
            case id, subject, action, title, arguments, status, breaches, parameters, reason, kind, count
            case entityID = "entity_id", nextSteps = "next_steps", accountingVersion = "accounting_version"
            case parameterUnits = "parameter_units", unitsUnavailable = "units_unavailable"
            case createdAt = "created_at", expiresAt = "expires_at"
            case lastAt = "last_at"
            case summaryField = "summary", amountField = "amount", amountTextField = "amount_text", detailsField = "details"
            case argumentsUnavailableField = "arguments_unavailable", allowable
            case movesField = "moves"
        }
    }

    /// KIFF's `mail` on a held call, read strictly: a To is required, every address, the subject and the body are text, and
    /// each file has a name. Anything else and the whole block reads as none, so the card draws the reason as before.
    struct MailBlock: Decodable, Equatable {
        let mail: HeldMail
        /// A file as KIFF names it: `name` (the taf's label), `s3key` (the file the mail app attaches), `size` as KIFF writes
        /// it (a string of digits, or a number). Both `name` and `s3key` are required: a file whose sent file isn't named leaves
        /// no `mail`. `mimetype` is left out: it's the taf's word too, and the file it sends is what the card names.
        private struct File: Decodable {
            let name: String
            let s3key: String
            let size: Int?
            enum CodingKeys: String, CodingKey { case name, s3key, size }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                name = try c.decode(String.self, forKey: .name)
                s3key = try c.decode(String.self, forKey: .s3key)
                // Never negative, whichever form KIFF writes it in.
                let count: Int?
                if let n = try? c.decodeIfPresent(Int.self, forKey: .size) { count = n }
                else if let s = try c.decodeIfPresent(String.self, forKey: .size) { count = Int(s) ?? -1 }
                else { count = nil }
                if let count, count < 0 { throw DecodingError.dataCorruptedError(forKey: .size, in: c, debugDescription: "a size that isn't a count") }
                size = count
            }
        }
        enum CodingKeys: String, CodingKey { case to, cc, bcc, from, subject, body, format, attachments, reply, draft, signature }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            func shown(_ s: String) -> String { KIFFMapping.shownText(s) }
            func list(_ k: CodingKeys) throws -> [String] { try (c.decodeIfPresent([String].self, forKey: k) ?? []).map(shown) }
            var m = HeldMail()
            m.to = try list(.to)
            guard !m.to.isEmpty, !m.to.contains(where: \.isEmpty) else {
                throw DecodingError.dataCorruptedError(forKey: .to, in: c, debugDescription: "a mail with no To")
            }
            m.cc = try list(.cc)
            m.bcc = try list(.bcc)
            m.from = try c.decodeIfPresent(String.self, forKey: .from).map(shown)
            // One line: its breaks become spaces before anything else is taken out.
            m.subject = try c.decodeIfPresent(String.self, forKey: .subject).map {
                shown($0.replacingOccurrences(of: "\r\n", with: " ").replacingOccurrences(of: "\n", with: " ").replacingOccurrences(of: "\r", with: " "))
            }
            // The body keeps its line breaks; only direction marks go.
            m.body = KIFFMapping.visibleLines(try c.decode(String.self, forKey: .body))
            m.html = try c.decodeIfPresent(String.self, forKey: .format) == "html"
            m.attachments = try (c.decodeIfPresent([File].self, forKey: .attachments) ?? []).map {
                guard !shown($0.name).isEmpty, !shown($0.s3key).isEmpty else {
                    throw DecodingError.dataCorruptedError(forKey: .attachments, in: c, debugDescription: "a file with no name, or no file")
                }
                return HeldMail.Attachment(name: shown($0.name), file: shown($0.s3key), size: $0.size)
            }
            m.reply = try c.decodeIfPresent(Bool.self, forKey: .reply) ?? false
            m.draft = try c.decodeIfPresent(Bool.self, forKey: .draft) ?? false
            m.signature = try c.decodeIfPresent(Bool.self, forKey: .signature) ?? false
            mail = m
        }
    }

    /// The KIFF account this sign-in is in (kiff/tafs#73): its name and slug, and the
    /// person's email when KIFF says it.
    struct Account: Decodable, Equatable {
        let tenantID: String
        let slug: String
        let displayName: String?
        let email: String?
        /// The account's time zone, which ends a Card's day.
        var timeZone: String? = nil
        /// What this person may do on the account, as KIFF says ("cards.manage", …); nil
        /// from a KIFF that doesn't say.
        var capabilities: [String]? = nil
        /// How this session approves, as KIFF says (`approval_mode`): `view` approves nothing, since the person
        /// approves on another device. Nil from a KIFF that doesn't say.
        var approvalMode: String? = nil
        var viewOnly: Bool { approvalMode == "view" }

        enum CodingKeys: String, CodingKey {
            case tenantID = "tenant_id", slug = "tenant_slug", displayName = "tenant_display_name", email
            case timeZone = "time_zone", capabilities, approvalMode = "approval_mode"
        }

        /// The account as the owner knows it: its name, else its slug.
        var name: String { displayName.flatMap { $0.isEmpty ? nil : $0 } ?? slug }
    }

    func me() async throws -> Account {
        try await send("GET", "/v1/me")
    }

    /// KIFF's usage read, as the apps still read it once credits are the balance (pricing phase
    /// 2): what the store sells, who bills the plan, and members' requests. The balance and its
    /// words are tafs cloud's (`TafsCloud.Balance`). Lenient: the tasks parts a KIFF from before
    /// still sends are left unread, and a part that can't be read is left out, never the read.
    struct Usage: Decodable, Equatable {
        /// Who bills the plan: "apple", "google", "stripe" (KIFF), "contract", or "" when none
        /// does; and where it's managed, for a plan Apple bills.
        struct Billing: Decodable, Equatable {
            var source: String = ""
            var manageURL: URL? = nil
            /// The account moved from Solo in the App Store to Company, which KIFF bills now,
            /// and Solo still renews with Apple on this date unless it's cancelled there.
            var appleSoloUntil: Date? = nil
            enum CodingKeys: String, CodingKey { case source, manageURL = "manage_url", appleSoloUntil = "apple_solo_until" }
        }
        /// What the app sells: the account's token for purchases, Solo, and the packs of
        /// credits. The prices are the App Store's.
        struct Store: Decodable, Equatable {
            struct Pack: Decodable, Equatable, Identifiable {
                let id: String
                let name: String
                /// KIFF's line for it, shown as it is.
                let line: String
                /// The pack's credits, from a KIFF that says.
                var credits: Int? = nil
                let appleProduct: String
                /// The First month pack: bought once per account. KIFF drops it once bought.
                var once = false
                enum CodingKeys: String, CodingKey { case id, name, line, credits, appleProduct = "apple_product", once }

                init(id: String, name: String, line: String, credits: Int? = nil, appleProduct: String, once: Bool = false) {
                    self.id = id; self.name = name; self.line = line; self.credits = credits; self.appleProduct = appleProduct; self.once = once
                }

                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    id = try c.decode(String.self, forKey: .id)
                    name = try c.decode(String.self, forKey: .name)
                    line = try c.decode(String.self, forKey: .line)
                    credits = (try? c.decodeIfPresent(Int.self, forKey: .credits)) ?? nil
                    appleProduct = try c.decode(String.self, forKey: .appleProduct)
                    once = ((try? c.decodeIfPresent(Bool.self, forKey: .once)) ?? nil) ?? false
                }
            }
            /// One of the Solo plans KIFF lists (contracts/kiff-usage-plans.json, copied from KIFF's own test): Solo,
            /// Solo Plus, Solo Max, in KIFF's order and words. A plan is bought only first-hand, from no plan, through the
            /// App Store product KIFF names (`appleProduct`, `Store.offered`); a change between plans is Apple's own page.
            /// The change and Google's replacement mode aren't read, and the plan the account is on is only ever KIFF's.
            struct Plan: Decodable, Equatable, Identifiable {
                let id: String
                /// "Solo Plus", as KIFF names it.
                let name: String
                /// KIFF's line for it ("3,000 credits a month"), in the person's language.
                let line: String
                /// The plan the account is on, as KIFF marks it: never the app's own reading.
                var current = false
                /// What changing to it does, in KIFF's words ("Your new monthly credits start now, in place of what's left of your current ones. Packs stay."); none for the current.
                var changeNote: String? = nil
                /// The App Store product KIFF sells it as; none where KIFF names none.
                var appleProduct: String? = nil
                enum CodingKeys: String, CodingKey { case id, name, line, current, changeNote = "change_note", appleProduct = "apple_product" }

                init(id: String, name: String, line: String, current: Bool = false, changeNote: String? = nil, appleProduct: String? = nil) {
                    self.id = id; self.name = name; self.line = line; self.current = current; self.changeNote = changeNote
                    self.appleProduct = appleProduct
                }

                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    id = try c.decode(String.self, forKey: .id)
                    // A plan with nothing visible to name it or say what it gives is no row: left out, never drawn blank.
                    guard let name = Self.words(try c.decode(String.self, forKey: .name)), let line = Self.words(try c.decode(String.self, forKey: .line)) else {
                        throw DecodingError.dataCorrupted(.init(codingPath: c.codingPath, debugDescription: "a plan with a blank name or line"))
                    }
                    self.name = name
                    self.line = line
                    current = ((try? c.decodeIfPresent(Bool.self, forKey: .current)) ?? nil) ?? false
                    changeNote = Self.words((try? c.decodeIfPresent(String.self, forKey: .changeNote)) ?? nil)
                    appleProduct = ((try? c.decodeIfPresent(String.self, forKey: .appleProduct)) ?? nil)
                        .flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
                }

                /// A line of KIFF's as drawn: no direction character, and none at all when nothing visible is left.
                static func words(_ value: String?) -> String? {
                    guard let value, !KIFFMapping.showsNothing(value) else { return nil }
                    return KIFFMapping.visible(value)
                }
            }

            /// KIFF's lines beside the plans: that unused monthly credits end with the month, and, for a plan another
            /// store bills, where it's changed.
            struct PlansWords: Decodable, Equatable {
                var noRollover: String? = nil
                var billedElsewhere: String? = nil
                enum CodingKeys: String, CodingKey { case noRollover = "no_rollover", billedElsewhere = "billed_elsewhere" }

                init(noRollover: String? = nil, billedElsewhere: String? = nil) {
                    self.noRollover = noRollover; self.billedElsewhere = billedElsewhere
                }

                init(from decoder: Decoder) throws {
                    let c = try decoder.container(keyedBy: CodingKeys.self)
                    noRollover = Plan.words((try? c.decodeIfPresent(String.self, forKey: .noRollover)) ?? nil)
                    billedElsewhere = Plan.words((try? c.decodeIfPresent(String.self, forKey: .billedElsewhere)) ?? nil)
                }
            }

            var appAccountToken: UUID? = nil
            let soloProduct: String
            var packs: [Pack] = []
            /// The Solo plans, read leniently: a row that doesn't read is left out, never the store. While KIFF's tiers
            /// are off, Solo alone or nothing, and Plan & usage shows no plans (`tiers`).
            var plans: [Plan] = []
            var plansWords: PlansWords? = nil
            enum CodingKeys: String, CodingKey {
                case appAccountToken = "app_account_token", soloProduct = "solo_product", packs, plans, plansWords = "plans_words"
            }

            init(appAccountToken: UUID? = nil, soloProduct: String, packs: [Pack] = [], plans: [Plan] = [], plansWords: PlansWords? = nil) {
                self.appAccountToken = appAccountToken; self.soloProduct = soloProduct; self.packs = packs
                self.plans = plans; self.plansWords = plansWords
            }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                appAccountToken = (try? c.decodeIfPresent(UUID.self, forKey: .appAccountToken)) ?? nil
                soloProduct = try c.decode(String.self, forKey: .soloProduct)
                packs = ((try? c.decodeIfPresent([LenientItem<Pack>].self, forKey: .packs)) ?? nil)?.compactMap(\.value) ?? []
                plans = ((try? c.decodeIfPresent([LenientItem<Plan>].self, forKey: .plans)) ?? nil)?.compactMap(\.value) ?? []
                plansWords = (try? c.decodeIfPresent(PlansWords.self, forKey: .plansWords)) ?? nil
            }

            /// The plans Plan & usage shows: only when KIFF lists more than Solo (its tiers are on) and marks exactly one
            /// as the account's, each id once; otherwise none, and Plan & usage reads as it did before tiers.
            var tiers: [Plan] {
                guard plans.count > 1, plans.filter(\.current).count == 1, Set(plans.map(\.id)).count == plans.count else { return [] }
                return plans
            }

            /// Every product the App Store is asked for: Solo's, the packs', and each plan's KIFF names, once each.
            var products: [String] {
                var all = [soloProduct] + packs.map(\.appleProduct)
                for product in plans.compactMap(\.appleProduct) where !all.contains(product) { all.append(product) }
                return all
            }

            /// The plans this phone offers first-hand, from no plan: only when KIFF lists more than Solo (its tiers are
            /// on), marks none as the account's, names each once, and names an App Store product for each. Otherwise none,
            /// and Solo is offered alone, as before tiers. An account already on a plan changes it on Apple's own page.
            var offered: [Plan] {
                guard plans.count > 1, !plans.contains(where: \.current), Set(plans.map(\.id)).count == plans.count,
                      plans.allSatisfy({ $0.appleProduct != nil }) else { return [] }
                return plans
            }

            /// The packs the app lists (docs/accounts.md): the First month pack first, and only
            /// while tafs cloud says it can be bought (`firstMonth`); then the packs that can be
            /// bought again. Never the First month pack alone or greyed.
            func offered(firstMonth: Bool) -> [Pack] {
                var listed: [Pack] = []
                if firstMonth, let first = packs.first(where: \.once) { listed.append(first) }
                listed.append(contentsOf: packs.filter { !$0.once })
                return listed
            }
        }
        /// KIFF's plan: "solo", "team" (Company), "company" (an agreement), "internal", or none.
        var plan: String? = nil
        var billing: Billing? = nil
        var store: Store? = nil
        /// Members' requests for a raise or a pack: every open one for someone who manages
        /// billing, this person's own otherwise.
        var requests: [PackRequest]? = nil

        enum CodingKeys: String, CodingKey { case plan, billing, store, requests }

        init(plan: String? = nil, billing: Billing? = nil, store: Store? = nil, requests: [PackRequest]? = nil) {
            self.plan = plan; self.billing = billing; self.store = store; self.requests = requests
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            plan = (try? c.decodeIfPresent(String.self, forKey: .plan)) ?? nil
            billing = (try? c.decodeIfPresent(Billing.self, forKey: .billing)) ?? nil
            store = (try? c.decodeIfPresent(Store.self, forKey: .store)) ?? nil
            requests = ((try? c.decodeIfPresent([LenientItem<PackRequest>].self, forKey: .requests)) ?? nil)?.compactMap(\.value)
        }
    }

    /// A member's request to the account's admins: a raise of the spend limit (`kind: "raise"`)
    /// or a pack of credits (`kind: "pack"`, naming the pack).
    struct PackRequest: Decodable, Equatable, Identifiable {
        let id: String
        let askedBy: String
        /// "raise" or "pack"; a request from a KIFF that doesn't say is for a pack.
        var kind: String = "pack"
        var pack: String? = nil
        var reason: String = ""
        /// open, approved, declined, withdrawn or expired.
        let status: String
        let createdAt: Date
        let expiresAt: Date
        var note: String? = nil
        enum CodingKeys: String, CodingKey { case id, askedBy = "asked_by", kind, pack, reason, status, createdAt = "created_at", expiresAt = "expires_at", note }

        init(id: String, askedBy: String, kind: String = "pack", pack: String? = nil, reason: String = "", status: String, createdAt: Date, expiresAt: Date,
             note: String? = nil) {
            self.id = id; self.askedBy = askedBy; self.kind = kind; self.pack = pack; self.reason = reason; self.status = status
            self.createdAt = createdAt; self.expiresAt = expiresAt; self.note = note
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            askedBy = try c.decode(String.self, forKey: .askedBy)
            kind = ((try? c.decodeIfPresent(String.self, forKey: .kind)) ?? nil) ?? "pack"
            pack = (try? c.decodeIfPresent(String.self, forKey: .pack)) ?? nil
            reason = try c.decodeIfPresent(String.self, forKey: .reason) ?? ""
            status = try c.decode(String.self, forKey: .status)
            createdAt = try c.decode(Date.self, forKey: .createdAt)
            expiresAt = try c.decode(Date.self, forKey: .expiresAt)
            note = try c.decodeIfPresent(String.self, forKey: .note)
        }
    }

    /// Sends a purchase the App Store reported, as Apple signed it, to KIFF: a plan or a pack
    /// for this account, with the member's request it answers. The app finishes the purchase
    /// only once this returns.
    func recordPurchase(signedTransaction: String, requestID: String? = nil) async throws {
        var body = ["signed_transaction": signedTransaction]
        if let requestID { body["request_id"] = requestID }
        let _: Empty = try await send("POST", "/v1/me/billing/apple/transactions", body: body)
    }

    /// Asks the account's admins, with a reason: for a raise (`{"kind": "raise", "reason"}`,
    /// no pack), or for a pack as before (`{"pack", "reason"}`, where no `kind` means a pack).
    func askAdmin(raise: Bool, pack: String?, reason: String) async throws -> PackRequest {
        var body = ["reason": reason]
        if raise { body["kind"] = "raise" } else if let pack { body["pack"] = pack }
        return try await send("POST", "/v1/me/pack-requests", body: body)
    }

    /// Takes back this person's request.
    func withdrawRequest(_ id: String) async throws -> PackRequest {
        try await send("POST", "/v1/me/pack-requests/\(escaped(id))/withdraw", body: [String: String]())
    }

    /// Raises the spend limit one step from `fromCents`, the limit the balance read gave
    /// (docs/accounts.md › The balance): the act of someone who manages billing, a signed call
    /// from a phone. The signature covers the body, so it names the limit it raises from: a
    /// replayed one is refused, and so is a raise from a limit that changed meanwhile (409
    /// `limit_changed`). The answer's new limit isn't read: the balance is read again after.
    func raiseLimit(from fromCents: Int) async throws {
        struct Raise: Encodable {
            let raise = true
            let from_cents: Int
        }
        let _: Empty = try await send("PUT", "/v1/me/usage/limit", body: Raise(from_cents: fromCents))
    }

    /// Declines a member's request, with a note: a signed call from a phone.
    func declineRequest(_ id: String, note: String) async throws -> PackRequest {
        try await send("POST", "/v1/me/pack-requests/\(escaped(id))/decline", body: ["note": note])
    }

    func usage() async throws -> Usage {
        try await send("GET", "/v1/me/usage")
    }

    /// What's on sale on the App Store for this account (`GET /v1/offering?channel=apple`), in the reader's language. The
    /// country is the App Store account's (`StorefrontCountry.current()`), never the phone's region, since the storefront
    /// sets the price KIFF words "VAT included" or not for; sent only as two capital letters, else not at all, and KIFF
    /// answers with its words for no country. Read it again when the storefront changes (`Storefront.updates`).
    func offering(country: String?) async throws -> Offering {
        var path = "/v1/offering?channel=apple"
        if let country, country.range(of: #"\A[A-Z]{2}\z"#, options: .regularExpression) != nil { path += "&country=\(country)" }
        return try await send("GET", path)
    }

    /// Sets the account's time zone (an IANA name): a signed setup call from a phone, which
    /// only the account's owner or an admin may make.
    func setTimeZone(_ zone: String) async throws -> String {
        struct Saved: Decodable { let timeZone: String; enum CodingKeys: String, CodingKey { case timeZone = "time_zone" } }
        let saved: Saved = try await send("PUT", "/v1/me/time-zone", body: ["time_zone": zone])
        return saved.timeZone
    }

    /// The person's own sign-in setting (kiff/cloud `GET`/`PUT /v1/me/sign-in`): whether they sign in with a code sent by
    /// email. Off for everyone until they turn it on; `available` is false when KIFF can't send codes.
    struct CodeSignIn: Decodable, Equatable {
        let emailCode: Bool
        let available: Bool
        enum CodingKeys: String, CodingKey { case emailCode = "email_code", available }
    }

    func codeSignIn() async throws -> CodeSignIn {
        try await send("GET", "/v1/me/sign-in")
    }

    /// Turns code sign-in off, straight from the app. Turning it on needs a recent sign-in, which a device session never
    /// passes, so the app opens KIFF's own page for that (`AppModel.turnCodeSignInOn`).
    func turnCodeSignInOff() async throws -> CodeSignIn {
        try await send("PUT", "/v1/me/sign-in", body: ["email_code": false])
    }

    /// One call of the account's, as KIFF's activity records it: what a
    /// taf did, newest first, with the tool's title for people.
    struct ActivityCall: Decodable, Equatable {
        /// How the call ended at the tool, as KIFF's activity says: done, refused_by_tool,
        /// not_sent, sending, unknown or not_recorded, with the tool's or gateway's message.
        struct ToolOutcome: Decodable, Equatable {
            let status: String
            var message: String?
            var refusedBy: String? = nil
            var code: String? = nil
            /// false when no Card total kept the call: the tool did nothing (planque's `effect:none`) and the total
            /// counts what's carried out, so the draw was given back. Absent from an older KIFF: today's lines.
            var counted: Bool? = nil
            enum CodingKeys: String, CodingKey { case status, message, code, counted, refusedBy = "refused_by" }
        }
        let proposalID: String
        let actionName: String
        var title: String?
        var actorID: String?
        let outcome: String
        let createdAt: Date
        let held: Bool
        var toolOutcome: ToolOutcome?
        /// What the Record says of a call (kiff/tafs#167). Each is absent when it doesn't apply.
        /// The money it moves, as a decimal string and its unit ("150.00", "EUR"). A gateway
        /// call's integer amount has no unit (KIFF writes it with omitempty).
        struct Amount: Equatable, Hashable, Codable {
            let value: String
            var unit: String?
        }
        var amount: Amount?
        var readOnly: Bool?
        /// KIFF's key for the call (the gateway's "tc-…"), what tafs' call_ref names it by.
        var entityID: String?
        /// What it acted on, as KIFF signs it: "sha256:<hex>" of the value, and the name of
        /// the argument it came from ("payment"). KIFF keeps no argument but numbers.
        var onHash: String?
        var onArg: String?
        /// The owner's answer to a held call: approved once or refused, signed on which device.
        struct Answer: Equatable, Hashable, Codable {
            let decision: String
            /// The answerer's role ("admin"), not who they are.
            var by: String?
            /// The person reading answered it themselves (KIFF knows; a role can't say).
            var you: Bool?
            var signed: Bool?
            var device: String?
            var at: Date?
        }
        var answer: Answer?
        /// Its KIFF receipt: signed, or pending until KIFF's next sweep (about 30 s).
        struct Receipt: Equatable, Hashable, Codable {
            let traceID: String
            let status: String
            enum CodingKeys: String, CodingKey { case status; case traceID = "trace_id" }
        }
        var receipt: Receipt?
        /// KIFF's reasons for its decision ("over the €100.00 limit for one refund").
        var reasons: [String]?
        /// When the call was made: its first decision. createdAt is its latest, so a held call
        /// answered later keeps its place by this (kiff/tafs#138).
        var madeAt: Date?
        /// Why it wasn't sent, in KIFF's words, in the app's language.
        var reason: String?
        var detail: String? = nil
        /// KIFF: the call's tool moves money (by its owner-approved profile) and the call was sent. Only then did money
        /// move: an amount alone (an invoice written, a transfer requested) moved nothing.
        var payment: Bool? = nil
        /// A purchase's line: the case its signed receipt is read by (`GET /v1/me/purchases/{case_id}/receipt`).
        var caseID: String? = nil
        enum CodingKeys: String, CodingKey {
            case caseID = "case_id"
            case title, outcome, held, amount, answer, receipt, reasons, detail, payment
            case proposalID = "proposal_id", actionName = "action_name", actorID = "actor_id"
            case createdAt = "created_at", toolOutcome = "tool_outcome"
            case readOnly = "read_only", entityID = "entity_id", onHash = "on_hash", onArg = "on_arg"
            case madeAt = "made_at", reason
        }
    }

    /// A receipt as KIFF wrote it (kiff/tafs#167): its bytes, since its signed chain is
    /// checked as written, never decoded and written again.
    func receipt(traceID: String) async throws -> Data {
        let raw: RawBody = try await send("GET", "/v1/receipts/\(escaped(traceID))")
        return raw.data
    }

    /// KIFF's signed receipt for a purchase case, once the case has ended (404 before), as KIFF wrote it: its bytes are
    /// what `PurchaseReceipt` reads and checks (contracts/purchase.json, `receipt.value`).
    func purchaseReceipt(caseID: String) async throws -> Data {
        let raw: RawBody = try await send("GET", "/v1/me/purchases/\(escaped(caseID))/receipt")
        return raw.data
    }

    /// The account's latest calls, for Activity and Record.
    func activity(limit: Int = 100) async throws -> [ActivityCall] {
        struct Response: Decodable { let calls: [ActivityCall] }
        let r: Response = try await send("GET", "/v1/me/activity?limit=\(limit)")
        return r.calls ?? []
    }

    func heldCalls() async throws -> [CardException] { try await heldCallsRead().calls }

    /// KIFF's held calls and how many of them didn't read, which Needs you says (`needs_you.held_unread`).
    func heldCallsRead() async throws -> (calls: [CardException], unread: Int) {
        let raw: RawBody = try await send("GET", "/v1/me/card-exceptions?status=held")
        let read = try Self.heldRead(raw.data)
        // A held call this app can't read is never silent: its count goes to the device's log, with no call content.
        if read.unread > 0 { Self.heldLog.notice("held calls left out, unread: \(read.unread, privacy: .public)") }
        return read
    }

    private static let heldLog = Logger(subsystem: "bot.tafs.app", category: "held")

    /// The held list as KIFF sends it, and how many of its calls didn't read (`unread`), so a call left out can be counted.
    /// Each call's arguments are read from KIFF's own bytes (`HeldArgumentsReader`), so a number keeps every digit sent; a
    /// call whose bytes don't read keeps what `JSONDecoder` read. Each held call is read on its own: one of a shape this app
    /// doesn't read is left out, never the others, so Needs you never loses every call KIFF holds (nor the whole refresh)
    /// to one. Only a body that isn't KIFF's list throws.
    static func heldRead(_ data: Data) throws -> (calls: [CardException], unread: Int) {
        struct Response: Decodable { let exceptions: [LenientItem<CardException>] }
        let (rest, byID, unreadArguments) = HeldArgumentsReader.apart(data)
        let items = try decoder.decode(Response.self, from: rest).exceptions
        var list = items.compactMap(\.value)
        for i in list.indices {
            if let arguments = byID[list[i].id] { list[i].arguments = arguments }
            list[i].argumentsUnread = unreadArguments.contains(list[i].id)
        }
        return (list, items.count - list.count)
    }

    func cardException(_ id: String) async throws -> CardException {
        let raw: RawBody = try await send("GET", "/v1/me/card-exceptions/\(escaped(id))")
        let (rest, byID, unreadArguments) = HeldArgumentsReader.apart(raw.data)
        var held = try Self.decoder.decode(CardException.self, from: rest)
        if let arguments = byID[held.id] { held.arguments = arguments }
        held.argumentsUnread = unreadArguments.contains(held.id)
        return held
    }

    /// The phone's signature on an answer, as KIFF checks it.
    struct AnswerSignature: Encodable, Equatable {
        let signedAt: String
        let value: String

        enum CodingKeys: String, CodingKey { case signedAt = "signed_at", value }
    }

    private struct AnswerBody: Encodable {
        var nextStep: String?
        /// The person's own words with a refusal (Change), signed by their hash.
        var note: String?
        var signature: AnswerSignature?

        enum CodingKeys: String, CodingKey { case nextStep = "next_step", note, signature }
    }

    /// What the phone signs to answer a held call: KIFF's signed answer message,
    /// `kiff.answer.v1`, one field per line.
    /// A held purchase's answer ends with its case's line (`purchase:<case_id>:<version>:<digest>`, contracts/purchase.json),
    /// so it counts only for the case the owner saw; any other hold's answer is as before.
    static func answerMessage(tenant: String, exceptionID: String, answer: String, nextStep: String?,
                              note: String? = nil, accountingVersion: Int, signedAt: String, purchase: Purchase.Binding? = nil) -> Data {
        let noteHash = note.flatMap { $0.isEmpty ? nil : $0 }
            .map { SHA256.hash(data: Data($0.utf8)).map { String(format: "%02x", $0) }.joined() } ?? ""
        var lines = ["kiff.answer.v1", tenant, exceptionID, answer, nextStep ?? "", noteHash,
                     String(accountingVersion), signedAt]
        if let purchase { lines.append(purchase.signedLine) }
        return Data(lines.joined(separator: "\n").utf8)
    }

    /// What the phone signs to answer a step a taf handed its owner (docs/api.md › Your step):
    /// KIFF's `kiff.handoff.v1`, one field per line. `answer` is "done" or "skipped"; `version` is
    /// the hand-off's shape, 1 until it changes. Pinned by KIFF's vector (YourStepTests).
    static func handoffMessage(tenant: String, handoffID: String, answer: String, version: Int = 1, signedAt: String) -> Data {
        Data(["kiff.handoff.v1", tenant, handoffID, answer, String(version), signedAt].joined(separator: "\n").utf8)
    }

    /// A step a taf handed its owner, as KIFF keeps it: its `version` is what the phone signs, and a
    /// `status` other than "waiting" means it was answered or has ended.
    struct Handoff: Decodable, Equatable {
        let id: String
        var version = 1
        var status = ""
        enum CodingKeys: String, CodingKey { case id, version, status }
        init(id: String, version: Int = 1, status: String = "") { self.id = id; self.version = version; self.status = status }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            version = (try? c.decodeIfPresent(Int.self, forKey: .version)) ?? 1
            status = (try? c.decodeIfPresent(String.self, forKey: .status)) ?? ""
        }
    }

    func handoff(_ id: String) async throws -> Handoff {
        try await send("GET", "/v1/me/handoffs/\(escaped(id))")
    }

    private struct HandoffAnswerBody: Encodable {
        let answer: String
        let signature: AnswerSignature
    }

    /// Answers a step handed to the owner, "done" or "skipped", signed with the device key.
    /// It grants nothing, so the approval key isn't asked for; KIFF answers it once.
    func answerHandoff(_ id: String, answer: String, signature: AnswerSignature) async throws {
        let _: Empty = try await send("POST", "/v1/me/handoffs/\(escaped(id))/answer",
                                      body: HandoffAnswerBody(answer: answer, signature: signature))
    }

    /// What the phone signs for a setup call: KIFF's signed request message,
    /// `kiff.request.v1`.
    static func requestMessage(tenant: String, method: String, uri: String, body: Data, signedAt: String) -> Data {
        let bodyHash = SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined()
        return Data(["kiff.request.v1", tenant, method, uri, bodyHash, signedAt].joined(separator: "\n").utf8)
    }

    /// `ask`: the computer's ask this answers (`Kiff-Ask`), when the phone approves a hold a computer asked for.
    func approveOnce(_ id: String, signature: AnswerSignature? = nil, ask: String? = nil) async throws {
        let _: Empty = try await send("POST", "/v1/me/card-exceptions/\(escaped(id))/approve-once",
                                      body: AnswerBody(signature: signature), ask: ask)
    }

    /// Refuses a held call; `nextStep` is one of the Card's next steps ("return first"); `note` is the person's own words for
    /// the taf (Change), at most `noteLimit` characters, signed with the answer.
    func reject(_ id: String, nextStep: String? = nil, note: String? = nil, signature: AnswerSignature? = nil) async throws {
        let _: Empty = try await send("POST", "/v1/me/card-exceptions/\(escaped(id))/reject",
                                      body: AnswerBody(nextStep: nextStep, note: note, signature: signature))
    }

    /// The longest note KIFF takes with a refusal.
    static let noteLimit = 280

    /// The person's words for Change, as both apps take them: control characters (Cc) dropped but a newline; the bidi
    /// embeddings, overrides and isolates dropped, since they can show the text in another order than the one signed; the
    /// tag characters dropped, since they draw as nothing but read as letters; every other character kept, ZWNJ, ZWJ, LRM
    /// and RLM among them. Trimmed, and at most `noteLimit` code points. This exact string is shown back, counted, signed
    /// and sent. Nil when nothing's left, or it's too long: nothing is signed or sent then.
    static func changeNote(_ typed: String) -> String? {
        func dropped(_ s: Unicode.Scalar) -> Bool {
            let v = s.value
            if s == "\n" { return false }
            if s.properties.generalCategory == .control { return true }
            return (0x202A...0x202E).contains(v) || (0x2066...0x2069).contains(v) || (0xE0000...0xE007F).contains(v)
        }
        let kept = String(String.UnicodeScalarView(typed.unicodeScalars.filter { !dropped($0) }))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        // Counted as KIFF counts them, by code point: an emoji of several never slips past the limit.
        guard !kept.isEmpty, kept.unicodeScalars.count <= noteLimit else { return nil }
        return kept
    }

    /// Gives the held call's Card the extra room this call needs, until that total resets,
    /// and lets the call go on (kiff/tafs#211, 6.13): KIFF's change-card, signed as an
    /// answer. Only for a call over a total kept across calls; it needs Card management.
    func changeCard(_ id: String, signature: AnswerSignature? = nil) async throws {
        let _: Empty = try await send("POST", "/v1/me/card-exceptions/\(escaped(id))/change-card",
                                      body: AnswerBody(signature: signature))
    }

    // MARK: Cards

    func revoke(cardID: String) async throws {
        let _: Empty = try await send("POST", "/v1/me/mandates/\(escaped(cardID))/revoke", body: [String: String]())
    }

    /// Every Card in force that `agent` holds, from KIFF's own list (`GET /v1/me/mandates`, held by `subject` or among
    /// `subjects`), each as its lines in KIFF's own words, read beside the account's other Cards as a call is decided. In force is
    /// KIFF's word for it (`active`), never this app's: a Card past its end or revoked isn't there, and one of the agent's that
    /// doesn't say makes the whole read one that can't be trusted (`CardsUnread`). One KIFF gives no lines for is there with
    /// none, so nothing stands in for it. As Android's `cardLinesInForce`.
    func cardLinesInForce(agent: String) async throws -> [[String]] {
        let list: CardsInForce = try await send("GET", "/v1/me/mandates")
        let theirs = list.mandates.filter { $0.holders.contains(agent) }
        guard !theirs.contains(where: { $0.active == nil }) else { throw CardsUnread() }
        return theirs.filter { $0.active == true }.map { card in
            card.lines.map(KIFFMapping.shownText).filter { !$0.isEmpty }
        }
    }

    /// A Card of the agent's whose being in force KIFF didn't say (`active`): nothing of the list is drawn as staying.
    struct CardsUnread: Error {}

    /// KIFF's list of Cards, as `cardLinesInForce` reads it: each read on its own, one that isn't an object left out.
    private struct CardsInForce: Decodable {
        let mandates: [Card]
        struct Card: Decodable {
            let holders: [String]
            let lines: [String]
            /// KIFF's own word that it's in force now (`mandateView`'s `active`); nil where it didn't say.
            let active: Bool?
            enum CodingKeys: String, CodingKey { case subject, subjects, lines, active }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                let one = (try? c.decodeIfPresent(String.self, forKey: .subject)) ?? nil
                let many = (try? c.decodeIfPresent([String].self, forKey: .subjects)) ?? nil
                holders = [one].compactMap { $0 } + (many ?? [])
                lines = ((try? c.decodeIfPresent([String].self, forKey: .lines)) ?? nil) ?? []
                active = (try? c.decodeIfPresent(Bool.self, forKey: .active)) ?? nil
            }
        }
        enum CodingKeys: String, CodingKey { case mandates }
        struct One: Decodable { let card: Card?; init(from decoder: Decoder) throws { card = try? Card(from: decoder) } }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            mandates = try c.decode([One].self, forKey: .mandates).compactMap(\.card)
        }
    }

    // MARK: Drafts

    /// A new agent and its Cards, submitted as one draft. Submitted
    /// by someone who may issue Cards and give keys, from their phone and signed, it is
    /// confirmed at once: KIFF issues the Cards. Its key is minted only when the
    /// `claimSecret` is claimed, which tafs cloud does, so the key never reaches the phone.
    struct AgentDraft: Decodable, Equatable {
        let id: String
        let agentID: String
        /// draft (waits for someone who may confirm it), confirming, confirmed, rolling_back,
        /// failed, discarding, discarded, claimed.
        let status: String
        let version: String
        /// Shown once, in the answer to the submit.
        let claimSecret: String?
        let cardIDs: [String]?
        let reason: String?
        /// The Cards it would issue, as the owner reads them before confirming. Read
        /// leniently: a field KIFF adds later doesn't stop the draft being shown.
        var cards: [DraftCard]?
        /// An agent that holds no tools: Setup.
        var noTools: Bool?
        /// The name it was submitted with, such as the taf's ("Refunds assistant").
        var label: String?
        /// The agent's Cards confirming it revokes: going back to a version that didn't hold
        /// them (kiff/tafs#107), so its tools and limits go back together. Each with its terms
        /// now, for the owner to read before confirming; the draft's version names them.
        var retires: [Retired]?
        /// The held call a draft was made from (KIFF's allow-draft), when KIFF says.
        var fromHold: String?
        /// Its Cards exactly as KIFF sent them, every key, so a no-app check knows they were all read (`noAppApprovable`):
        /// set by `draft(id:)` from the same answer, never decoded leniently.
        var rawCards: [JSONValue]? = nil
        /// What its owner reads, by category (KIFF's `category_lines`, design/card-lines.md, cloud#733): each line's group,
        /// category and served words. Nil from a draft with none, or none that reads: KIFF's own lines for each Card are
        /// drawn instead (`DraftCard.lines`). Only that key, as tafs-windows#556 and tafs-linux#319: KIFF no longer serves a
        /// draft's top-level `lines`.
        var mayDo: MayDoLines? = nil
        /// KIFF's own title for it, in the reader's words (`card_title`: the taf's Card by its name, or KIFF's word for a taf's
        /// Card): what heads a computer's request for it, never a look in this phone's own list.
        var kiffCardTitle: String? = nil
        /// What its one approval also connects, as KIFF serves it (`connections`): read for whether there's any, never drawn.
        var connects: [JSONValue]? = nil
        /// The taf's job as its person said it (`job`, design/the-job-on-the-card.md): part of what's signed, and drawn only
        /// inside KIFF's own title, quoted under KIFF's label, never by this app.
        var job: String? = nil
        enum CodingKeys: String, CodingKey {
            case id, status, version, reason, cards, label, retires, job
            case agentID = "agent_id", claimSecret = "claim_secret", cardIDs = "card_ids", noTools = "no_tools", fromHold = "from_hold"
            case mayDo = "category_lines", kiffCardTitle = "card_title", connects = "connections"
        }

        /// A draft's lines, read whole or not at all: if one line has a group KIFF doesn't name, no category or no words, none
        /// is kept, and the approval draws KIFF's lines for each Card instead, so no permission is ever left unread. The draft
        /// still reads. Groups come in the order the approval draws them (design/card-lines-apple-mockup).
        struct MayDoLines: Decodable, Equatable {
            enum Group: String, CaseIterable { case goesAhead = "goes_ahead", asksFirst = "asks_first", handsToYou = "hands_to_you", cant }
            /// One term of a line that buys, as KIFF sends it beside the line (kiff/cloud#1028): its kind, its words, and whether it
            /// goes under Details. The line is always the join of exactly these words.
            struct Term: Equatable { let kind: String; let words: String; var folded = false }
            /// A line, and what KIFF says of it: `folded` puts it under Details on the same card (the owner's shorter card,
            /// design/card-before-the-yes); `terms` lets a line that buys be drawn term by term.
            /// `groupWords`: KIFF's own heading for the line's group (`group_words`), drawn in place of the shared words where it came.
            struct Line: Equatable {
                let group: Group; let category: String; let words: String; var folded = false; var terms: [Term] = []
                var groupWords: String? = nil
            }
            /// A term as KIFF sends it, before it's read (`terms(_:joinedAs:)`).
            struct RawTermShape: Decodable { let kind: String?; let words: String?; let folded: Bool? }
            var lines: [Line] = []

            init(_ lines: [Line]) { self.lines = lines }
            init(from decoder: Decoder) throws {
                struct Raw: Decodable {
                    let group: String?; let category: String?; let words: String?; let folded: Bool?
                    let terms: [RawTermShape]?
                    let groupWords: String?
                    enum CodingKeys: String, CodingKey { case group, category, words, folded, terms, groupWords = "group_words" }
                    init(from decoder: Decoder) throws {
                        let c = try decoder.container(keyedBy: CodingKeys.self)
                        group = try c.decodeIfPresent(String.self, forKey: .group)
                        category = try c.decodeIfPresent(String.self, forKey: .category)
                        words = try c.decodeIfPresent(String.self, forKey: .words)
                        // Anything but true keeps a line on top; terms of another shape are no terms, and the line is drawn whole.
                        folded = (try? c.decodeIfPresent(Bool.self, forKey: .folded)) ?? nil
                        terms = (try? c.decodeIfPresent([RawTermShape].self, forKey: .terms)) ?? nil
                        // KIFF's heading for the group, where it sent one: of another shape, or showing nothing, it's none, and the
                        // shared words stand.
                        groupWords = ((try? c.decodeIfPresent(String.self, forKey: .groupWords)) ?? nil).map(KIFFMapping.shownText).flatMap { $0.isEmpty ? nil : $0 }
                    }
                }
                struct Lenient: Decodable {
                    let raw: Raw?
                    init(from decoder: Decoder) throws { raw = try? Raw(from: decoder) }
                }
                let all = (try? [Lenient](from: decoder)) ?? []
                let read: [Line?] = all.map { item in
                    guard let raw = item.raw, let group = raw.group.flatMap(Group.init(rawValue:)),
                          let category = raw.category?.trimmingCharacters(in: .whitespaces), !KIFFMapping.showsNothing(category),
                          let words = raw.words?.trimmingCharacters(in: .whitespacesAndNewlines), !KIFFMapping.showsNothing(words) else { return nil }
                    return Line(group: group, category: category, words: words, folded: raw.folded == true,
                                terms: Self.terms(raw.terms, joinedAs: words), groupWords: raw.groupWords)
                }
                // One line that doesn't read and none are kept: never a list with a permission missing.
                lines = read.contains { $0 == nil } ? [] : read.compactMap { $0 }
            }

            /// A line's terms, only where every one reads and their words joined with " · " are exactly the line's: else none, and
            /// the line is drawn whole, so a term is never drawn that the signed line doesn't say.
            static func terms(_ raw: [RawTermShape]?, joinedAs line: String) -> [Term] {
                guard let raw, !raw.isEmpty else { return [] }
                let read: [Term?] = raw.map { t in
                    guard let kind = t.kind?.trimmingCharacters(in: .whitespaces), !kind.isEmpty,
                          let words = t.words, !KIFFMapping.showsNothing(words) else { return nil }
                    return Term(kind: kind, words: words, folded: t.folded == true)
                }
                guard !read.contains(where: { $0 == nil }) else { return [] }
                let terms = read.compactMap { $0 }
                return terms.map(\.words).joined(separator: " · ") == line ? terms : []
            }

            /// The groups that have a line, in the approval's order, each with its lines as served.
            var groups: [(Group, [Line])] { Group.allCases.compactMap { g in
                let ls = lines.filter { $0.group == g }
                return ls.isEmpty ? nil : (g, ls)
            } }
            var isEmpty: Bool { lines.isEmpty }

            /// A row the card draws on top: a line's words, or one term of a line that buys.
            struct Row: Equatable { let words: String; let category: String }
            /// The categories whose name says more than their line does, as Linux has them; "unclear" and "closed" only repeat
            /// their line, and an id KIFF adds later has no name.
            static let namedCategories = ["read", "search", "change", "send", "identity", "data_out", "money"]
            /// The one kind of term that may go under Details: how it buys (design/card-before-the-yes, B7). A figure, a total, a
            /// way to pay, the shops, the address, whom the order names and what asks stay on top whatever their mark, so a fault
            /// that folds a sum away never reaches the screen; a kind KIFF adds later stays on top too.
            static let foldableTerms: Set<String> = ["fills_in"]

            /// What the card draws before the yes (the owner's shorter card, design/card-before-the-yes): on top, by group, each
            /// line that isn't folded, a line that buys term by term with its folded terms left out; under Details, on the same
            /// card and word for word, every folded line and term, then the names of the categories drawn on top, once each and
            /// none of what it can't do. Were every line folded, none is; a line whose every term is folded is drawn whole.
            func layout() -> (top: [(Group, [Row])], folded: [String], categories: [String]) {
                let fold = lines.contains { !$0.folded }
                var folded: [String] = [], categories: [String] = []
                let top: [(Group, [Row])] = Group.allCases.compactMap { g in
                    var rows: [Row] = []
                    for l in lines where l.group == g {
                        if fold && l.folded { folded.append(l.words); continue }
                        let folds = { (t: Term) in t.folded && Self.foldableTerms.contains(t.kind) }
                        let terms = l.terms.contains { !folds($0) } ? l.terms : []
                        if terms.isEmpty {
                            rows.append(Row(words: l.words, category: l.category))
                        } else {
                            for t in terms {
                                if folds(t) { folded.append(t.words) } else { rows.append(Row(words: t.words, category: l.category)) }
                            }
                        }
                        if g != .cant, Self.namedCategories.contains(l.category), !categories.contains(l.category) { categories.append(l.category) }
                    }
                    return rows.isEmpty ? nil : (g, rows)
                }
                return (top, folded, categories)
            }
        }
        struct Retired: Decodable, Equatable {
            let id: String
            var current: DraftCard.Terms?
        }
        var confirmed: Bool { status == "confirmed" }
        /// KIFF took the owner's signature for it: confirmed, or confirmed and its key claimed since.
        var signed: Bool { status == "confirmed" || status == "claimed" }
        /// Each Card's lines, as the owner reads them together before one Face ID confirms them all: only KIFF's own words
        /// for each Card (`DraftCard.lines`), none for a Card KIFF sent none for. Every place that shows a draft's Cards
        /// reads them from here.
        var cardLines: [[String]] { (cards ?? []).map(\.lines) }
        /// Every Card's lines in one list (`cardLines`).
        var lines: [String] { cardLines.flatMap { $0 } }
        /// A version's sheet draws KIFF's lines by category, as the approval card does, when the draft carries them: what
        /// goes away and what stays as before are KIFF's to say. Each Card's own lines only where it carries none.
        /// Each connection its one yes makes has its own line of KIFF's (`category: "connection"`), as a computer's ask holds
        /// it (`ComputerAskCard.connectionsNamed`): with fewer, a version's sheet would sign a connection it never showed, since
        /// each Card's own lines don't say what's connected. A draft that connects nothing needs none.
        var connectionsNamed: Bool {
            let count = connects?.count ?? 0
            return count == 0 || (mayDo?.lines.filter { $0.category == "connection" }.count ?? 0) >= count
        }
        var versionSheetUsesKIFFLines: Bool { !(mayDo?.isEmpty ?? true) }
        /// What a version's sheet gives a yes over: its Cards read, something drawn, and a Card it takes away said in
        /// KIFF's lines (the sheet draws no panel of its own for one, so with none of KIFF's lines it would show nothing
        /// of what goes). As the Mac's `installable`, Android's and Windows' version sheets.
        var versionInstallable: Bool {
            guard cards != nil, connectionsNamed else { return false }
            if versionSheetUsesKIFFLines { return true }
            guard (retires ?? []).isEmpty else { return false }
            return !lines.isEmpty
        }
        /// A Card the owner reads isn't in KIFF's words: one of its Cards opens a category KIFF didn't word
        /// (`DraftCard.opensUnworded`), or has terms and no line of KIFF's (`DraftCard.termsUnworded`), whatever the draft's
        /// `category_lines` (every screen that shows a Card draws its own lines); or the Card in force one revises, read as
        /// "now", or a Card it retires has terms and no line of KIFF's. The app words no Card itself, so drawn as it is the owner would sign terms they never read. As
        /// Android's `card_words_missing`.
        var opensUnworded: Bool {
            (cards ?? []).contains { $0.opensUnworded || $0.termsUnworded || $0.current?.termsUnworded == true }
                || (retires ?? []).contains { $0.current?.termsUnworded == true }
        }
        /// A draft not yet signed with a Card the owner can't read in KIFF's words (`opensUnworded`): it's never drawn or
        /// signed. One already signed is read as it is (its status, its Cards issued): nothing is signed from it again. As
        /// Android's.
        var refusedUnworded: Bool { opensUnworded && !signed }

        /// "Refunds assistant's Card": the name it was submitted with, never its agent id
        /// (kiff/tafs#94).
        var cardTitle: String {
            let name = (label ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            // "Stripe refunds' Card", not "Stripe refunds's" (kiff/tafs#138, item 54).
            return name.isEmpty ? Words.Card.theTafsCard : Words.Coach.cardOf(owner: name)
        }

        /// KIFF's own title where it draws (`card_title`), which carries the job quoted: nil where KIFF sent none, or none that
        /// shows.
        var kiffTitleShown: String? {
            kiffCardTitle.map(KIFFMapping.visible).flatMap { KIFFMapping.showsNothing($0) ? nil : $0 }
        }

        /// The job's own words as they draw, quoted: nil where there's no job, or none that shows.
        private var jobShown: String? {
            job.map { KIFFMapping.visible($0).trimmingCharacters(in: .whitespacesAndNewlines) }
                .flatMap { $0.isEmpty || KIFFMapping.showsNothing($0) ? nil : "\u{201C}\($0)\u{201D}" }
        }

        /// What heads a card with Approve, never in capitals: KIFF's own title, which quotes the job; where it doesn't read, the
        /// job alone, quoted (as Android); before KIFF served either, the Card by its name.
        var shownTitle: String { titleWithJob ?? jobShown ?? kiffTitleShown ?? cardTitle }

        /// Whether what heads this draft names no taf: KIFF sent no title that shows, it carries no job that draws, and it has no
        /// label, so it reads "The taf's Card". A yes under it is a yes to nobody its person can tell: no Approve (the rule on every
        /// phone, as the last screen before Face ID).
        var namesNoTaf: Bool { titleWithJob == nil && jobShown == nil && kiffTitleShown == nil && (label ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

        /// KIFF's title where it draws and holds the job's own words, or where there's no job: a title that leaves a signed job
        /// out heads nothing over it (as Windows).
        private var titleWithJob: String? {
            guard let title = kiffTitleShown else { return nil }
            guard let job = job?.trimmingCharacters(in: .whitespacesAndNewlines), !job.isEmpty else { return title }
            return title.contains(job) ? title : nil
        }

        /// The heading that carries the job, for a screen that heads the draft its own way ("Its Card", "A new Card", a taf with
        /// no app): nil where there's no job, or none that draws (`jobUnshown` says so then).
        var jobHeading: String? {
            guard let job = job?.trimmingCharacters(in: .whitespacesAndNewlines), !job.isEmpty else { return nil }
            return titleWithJob ?? jobShown
        }

        /// A job is signed with this draft and neither KIFF's title nor the job itself can be put before its person: no Approve,
        /// since nobody signs words they couldn't read (design/the-job-on-the-card.md).
        var jobUnshown: Bool {
            !(job ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && titleWithJob == nil && jobShown == nil
        }
    }

    /// One Card of a draft, as the owner reads it: each action and its limits.
    struct DraftCard: Decodable, Equatable {
        struct Grant: Decodable, Equatable {
            /// `unit` and `scale` when the tool declares them.
            struct PerAction: Decodable, Equatable { let quantity: String; let max: Int64; var unit: String?; var scale: Int? }
            /// What a grant may act on: only these values of one parameter.
            struct Resources: Decodable, Equatable { let parameter: String; var values: [String]? }
            let action: String
            var title: String?
            let perActionMax: [PerAction]?
            /// The grant's other terms, read so a draft can be compared with the Card in force
            /// (`HoldAllow`): its scope, the states it applies in, and the owner's other answers.
            var resources: Resources?
            var entityStates: [String]?
            var nextSteps: [String]?
            /// The categories of call the grant opens (KIFF's `opens`: irreversible, delete or money), each refused
            /// until opened. Read only to know a Card opens something: the app never words an opening itself, so a
            /// Card that opens one is shown, and signed, only in KIFF's own words (`DraftCard.opensUnworded`).
            var opens: [Opening]?
            /// A purchase rule on the grant (KIFF's `purchase`: what it may buy, how often, asking each time or not). Read only
            /// to know it's there: the app never words a purchase rule itself, so a Card with one is shown, and signed, only
            /// in KIFF's own words, as an opening is (`DraftCard.opensUnworded`).
            var purchase: Present?
            /// A term read only for being there: any value but null.
            struct Present: Decodable, Equatable {
                init() {}
                init(from decoder: Decoder) throws {}
            }
            /// One opening: its class, and when set, only for calls whose `argument` is `value`.
            struct Opening: Decodable, Equatable {
                let kind: String
                var argument: String?
                var value: String?
                enum CodingKeys: String, CodingKey { case kind = "class", argument, value }
            }
            /// The tool's kind as the Card signs it, the tool's class as KIFF's tables say, and the lowest kind a Card may give
            /// it (`kind`, `tool_class`, `kind_floor`: docs/k4-universal-classes.md). Each read leniently: one of another
            /// shape is none, never the draft with it.
            var kindText: Loose?
            var toolClassText: Loose?
            var kindFloorText: Loose?
            /// Whether review says what the tool does (`kind_known`: a reviewed row or profile, a control-host tool, the app's
            /// destructive mark). Only `true` is known; anything else, or nothing, isn't.
            var kindKnownFlag: LooseBool?
            var kindKnown: Bool { kindKnownFlag?.value == true }
            /// KIFF's own word that no rule knows this tool (`kind_unknown`, a JSON `true` only): drawn "not known", on any
            /// floor, and counted.
            var kindUnknownFlag: LooseBool?
            var kindUnknown: Bool { kindUnknownFlag?.value == true }
            /// The kinds KIFF lets the person sign this grant as (`kind_choices`, kiff/cloud `kindChoices`), least strict first.
            /// KIFF's own list, never worked out here: on a `read` floor it never offers `write`, which KIFF won't issue. Read
            /// leniently (`LooseList`): a value that isn't a list of words is none, and so no change is offered.
            var kindChoicesList: LooseList?
            var kindChoices: [String]? { kindChoicesList?.values }
            /// What KIFF does with the grant's calls on its Card (`gate`: none, closed, asks, limits, open or unknown), served by
            /// KIFF (kiff/cloud handlers/card_gate.go) and never worked out here; with, for an access gate (`gate_why: access`),
            /// what the tool's other calls get (`gate_else`), the values an opening holds for in KIFF's words (`gate_when`), and
            /// whether the only count `limits` rests on is KIFF's daily safety limit (`gate_limit: guard`). Each read leniently.
            var gateText: Loose?
            var gateWhyText: Loose?
            var gateElseText: Loose?
            var gateWhenText: Loose?
            var gateLimitText: Loose?
            /// Where a `limits` gate's read comes from (`gate_from: person_read`): the Card signs this tool a read the person
            /// said, and KIFF counts it. KIFF's mark, drawn "you said it only reads"; never worked out here.
            var gateFromText: Loose?
            var gate: String? { gateText?.value }
            var gateWhy: String? { gateWhyText?.value }
            var gateElse: String? { gateElseText?.value }
            var gateWhen: String? { gateWhenText?.value }
            var gateLimit: String? { gateLimitText?.value }
            var gateFrom: String? { gateFromText?.value }
            /// A boolean, or nothing when it's of another shape.
            struct LooseBool: Decodable, Equatable {
                let value: Bool?
                init(_ value: Bool?) { self.value = value }
                init(from decoder: Decoder) throws { value = try? decoder.singleValueContainer().decode(Bool.self) }
            }
            var kind: String? { kindText?.value }
            var toolClass: String? { toolClassText?.value }
            var kindFloor: String? { kindFloorText?.value }
            /// A string, or nothing when it's of another shape.
            /// A list of words, read without ever failing the grant: anything but a list of strings is none.
            struct LooseList: Decodable, Equatable {
                let values: [String]?
                init(_ values: [String]?) { self.values = values }
                init(from decoder: Decoder) throws { values = try? decoder.singleValueContainer().decode([String].self) }
            }
            struct Loose: Decodable, Equatable {
                let value: String?
                init(_ value: String?) { self.value = value }
                init(from decoder: Decoder) throws {
                    let text = (try? decoder.singleValueContainer().decode(String.self))?.trimmingCharacters(in: .whitespacesAndNewlines)
                    value = (text?.isEmpty ?? true) ? nil : text
                }
            }
            enum CodingKeys: String, CodingKey {
                case action, title, perActionMax = "per_action_max", resources, entityStates = "entity_states", nextSteps = "next_steps", opens, purchase
                case kindText = "kind", toolClassText = "tool_class", kindFloorText = "kind_floor", kindKnownFlag = "kind_known", kindUnknownFlag = "kind_unknown", kindChoicesList = "kind_choices"
                case gateText = "gate", gateWhyText = "gate_why", gateElseText = "gate_else", gateWhenText = "gate_when", gateLimitText = "gate_limit", gateFromText = "gate_from"
            }
        }
        struct Aggregate: Decodable, Equatable {
            let quantity: String; let limit: Int64; let window: String; var unit: String?; var scale: Int?
            /// What the total counts (attempts or effects; KIFF's default when a draft leaves it
            /// out), and the parameter it's kept for each value of, when it's per item.
            var measure: String?
            var per: String?
        }
        let grants: [Grant]?
        let aggregates: [Aggregate]?
        /// A revision draft's Card for one the agent holds: that Card's id,
        /// and its terms as they are now, so the owner reads now → after.
        var revises: String?
        var current: Terms?
        /// KIFF says a Card the draft revises keeps its full terms (kiff/tafs#138): its grants,
        /// caps, scopes and states, totals, policy, expiry and holder. Only KIFF holds both, so
        /// the app never works it out from the lines it shows: those leave terms out. Without
        /// it, the Card reads now → after.
        var unchanged: Bool?
        var isUnchanged: Bool { unchanged == true && current != nil }
        /// What KIFF does with a call past a limit: "owner" holds it for the owner, "refuse"
        /// refuses it; nil from a KIFF that doesn't say.
        var onExceed: String?
        /// KIFF's own words for the Card, shown as they come: the app never words a Card itself, so the apps and KIFF
        /// never word a Card apart.
        var kiffLines: [String]?
        /// The Card's other terms, as a draft's body carries them, read so the draft can be
        /// compared with the Card in force (`HoldAllow`): who holds it, where it applies, and
        /// when it starts and ends, as KIFF writes them. `holdExpiry` and `revokedAt` are a
        /// draft's alone: left out, the Card in force keeps its own.
        var subject: String?
        var subjects: [String]?
        var domain: String?
        var environment: String?
        var location: String?
        var validFrom: String?
        var validUntil: String?
        var holdExpiry: String?
        var revokedAt: String?
        /// The Card's id in the draft, and, on a preview with the person's picks, the digest of its "You said…" lines that the
        /// confirm is held to (`kinds_said`, kiff/cloud k4 › the setup's one approval).
        var id: String? = nil
        var kindsSaid: String? = nil
        enum CodingKeys: String, CodingKey {
            case grants, aggregates, revises, current, unchanged, onExceed = "on_exceed", kiffLines = "lines"
            case subject, subjects, domain, environment, location, validFrom = "valid_from", validUntil = "valid_until"
            case holdExpiry = "hold_expiry", revokedAt = "revoked_at", id, kindsSaid = "kinds_said"
        }

        /// A Card's terms alone: what `current` holds.
        struct Terms: Decodable, Equatable {
            /// The Card in force's own id, when KIFF names it: it must be the Card the draft `revises`
            /// (`HoldAllow.matches`). None from a KIFF that doesn't send it, checked as before.
            var id: String?
            let grants: [Grant]?
            let aggregates: [Aggregate]?
            var onExceed: String?
            var kiffLines: [String]?
            /// The Card in force's other terms (see `DraftCard`).
            var subject: String?
            var subjects: [String]?
            var domain: String?
            var environment: String?
            var location: String?
            var validFrom: String?
            var validUntil: String?
            enum CodingKeys: String, CodingKey {
                case id, grants, aggregates, onExceed = "on_exceed", kiffLines = "lines"
                case subject, subjects, domain, environment, location, validFrom = "valid_from", validUntil = "valid_until"
            }
            var lines: [String] { DraftCard(grants: grants, aggregates: aggregates, onExceed: onExceed, kiffLines: kiffLines).lines }
            /// These terms have an action or a total and no line of KIFF's (`DraftCard.termsUnworded`).
            var termsUnworded: Bool { DraftCard(grants: grants, aggregates: aggregates, onExceed: onExceed, kiffLines: kiffLines).termsUnworded }
        }

        /// The Card opens a category of call (irreversible, delete or money), limits an action to some values
        /// (`resources`: the recipients a mail may go to), or carries a purchase rule, and KIFF sent no words for it. The app
        /// never words a Card itself, so the owner would sign what can't be undone, what moves money, or who a taf may write
        /// to, without reading it. Such a draft is never shown or signed (`KIFFClient.draft`).
        var opensUnworded: Bool {
            lines.isEmpty && (grants ?? []).contains { !($0.opens ?? []).isEmpty || $0.resources != nil || $0.purchase != nil }
        }

        /// The Card has terms (an action or a total) and KIFF sent no line for it: drawn, it would show nothing of what's
        /// signed. A draft with such a Card is refused (`AgentDraft.opensUnworded`), even worded by category: the version,
        /// Allow and ask screens draw only a Card's own lines.
        var termsUnworded: Bool { lines.isEmpty && !((grants ?? []).isEmpty && (aggregates ?? []).isEmpty) }

        /// The lines the owner approves: KIFF's own `lines` for the Card, as the signing screens draw them, `visible` (no
        /// direction character, so a name in a line can't reorder how an amount beside it looks; any other control
        /// character a space), and a line left blank dropped. None when KIFF sent none, or only blank ones: the app never
        /// words a Card's actions or limits from its figures.
        var lines: [String] {
            (kiffLines ?? []).filter { !KIFFMapping.showsNothing($0) }.map(KIFFMapping.visible)
        }
    }

    /// A draft for Setup, an agent that holds no tools. From the phone,
    /// signed, it is confirmed at once; tafs cloud then claims its key.
    func submitNoToolsDraft(agentID: String, label: String) async throws -> AgentDraft {
        struct Body: Encodable {
            let agentID: String
            let label: String
            let noTools = true
            enum CodingKeys: String, CodingKey { case label, agentID = "agent_id", noTools = "no_tools" }
        }
        return try await send("POST", "/v1/me/agent-drafts", body: Body(agentID: agentID, label: label))
    }

    /// A draft as it is now: has someone confirmed it since it was submitted? One with a Card the owner can't read in
    /// KIFF's words (`AgentDraft.opensUnworded`) is refused here (`CardWordsMissing`), so no path draws or signs it:
    /// Coach's setup, a version's switch, a trial, or allow from now on. As Android's and the Mac's.
    /// The person's kinds on a setup approval, sent with its confirm: each pick, by action, and each previewed Card's
    /// digest of the lines it was shown (`kinds` and `kinds_said`, kiff/cloud k4 › the setup's one approval).
    struct KindPicks: Equatable {
        let kinds: [String: String]
        let kindsSaid: [String: String]
    }

    /// The confirm's body: `version`, and the person's kinds when there are any. With none, the confirm it always was.
    struct ConfirmBody: Encodable {
        let version: String
        var kinds: [String: String]? = nil
        var kindsSaid: [String: String]? = nil
        init(version: String, picks: KindPicks? = nil) {
            self.version = version
            if let picks, !picks.kinds.isEmpty { kinds = picks.kinds; kindsSaid = picks.kindsSaid }
        }
        enum CodingKeys: String, CodingKey { case version, kinds, kindsSaid = "kinds_said" }
        /// Its exact bytes: sorted keys, so what's signed is what's sent, whatever the dictionaries' order.
        func encoded() throws -> Data {
            let e = JSONEncoder()
            e.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
            return try e.encode(self)
        }
    }

    /// The draft as KIFF shows it with the person's picks written into its Cards (`?kind=<action>:<kind>`, once each, in
    /// order): its "You said…" lines and each Card's `kinds_said`. With no picks, the draft as it is.
    func draft(id: String, kinds: [String: String]) async throws -> AgentDraft {
        let query = kinds.keys.sorted().map { "kind=" + escapedQuery("\($0):\(kinds[$0] ?? "")") }.joined(separator: "&")
        return try await draft(path: "/v1/me/agent-drafts/\(escaped(id))" + (query.isEmpty ? "" : "?" + query))
    }

    func draft(id: String) async throws -> AgentDraft {
        try await draft(path: "/v1/me/agent-drafts/\(escaped(id))")
    }

    /// The key prefix of a re-ask's Setup read Card, read as a draft: `reask:<grant>`.
    nonisolated static let reaskPrefix = "reask:"

    /// The path of KIFF's preview of Setup's read Card for planque's re-ask of `grant`: the grant, every tool asked (sorted)
    /// and the person's picks (`kind=<action>:<kind>`, sorted). KIFF issues nothing for it.
    func setupReadsPreviewPath(grant: String, tools: [String], kinds: [String: String]) -> String {
        let query = ["grant=" + escapedQuery(grant)] + tools.sorted().map { "tool=" + escapedQuery($0) }
            + kinds.keys.sorted().map { "kind=" + escapedQuery("\($0):\(kinds[$0] ?? "")") }
        return "/v1/me/setup-reads/preview?" + query.joined(separator: "&")
    }

    /// Setup's read Card for planque's re-ask of `grant`'s reads, as KIFF would issue it on the owner's approve, with
    /// `kinds` (the person's "It only reads") written in: `GET /v1/me/setup-reads/preview`. Read as a one-Card draft keyed
    /// `reask:<grant>` at the re-ask's digest, so a new re-ask is a new key and asks again, as Android's.
    func setupReadsPreview(grant: String, ask: PlanqueClient.Grant.SetupReadsAsk, kinds: [String: String] = [:]) async throws -> AgentDraft {
        let raw: RawBody = try await send("GET", setupReadsPreviewPath(grant: grant, tools: ask.tools, kinds: kinds))
        return try Self.reaskDraft(grant: grant, digest: ask.digest, card: raw.data)
    }

    /// KIFF's preview answer (one Card) as the draft the approval draws and the picks key on.
    static func reaskDraft(grant: String, digest: String, card: Data) throws -> AgentDraft {
        let object = (try? JSONSerialization.jsonObject(with: card)) as? [String: Any] ?? [:]
        let wrapped: [String: Any] = ["id": reaskPrefix + grant, "agent_id": "", "status": "draft", "version": digest, "cards": [object]]
        let data = try JSONSerialization.data(withJSONObject: wrapped)
        var draft = try decoder.decode(AgentDraft.self, from: data)
        if draft.refusedUnworded { throw CardWordsMissing() }
        struct Cards: Decodable { let cards: [JSONValue]? }
        draft.rawCards = (try? decoder.decode(Cards.self, from: data))?.cards
        return draft
    }

    private func draft(path: String) async throws -> AgentDraft {
        let raw: RawBody = try await send("GET", path)
        var draft = try Self.decoder.decode(AgentDraft.self, from: raw.data)
        if draft.refusedUnworded { throw CardWordsMissing() }
        // Its Cards as KIFF sent them, for the no-app check that knows each was read (`noAppApprovable`).
        struct Cards: Decodable { let cards: [JSONValue]? }
        draft.rawCards = (try? Self.decoder.decode(Cards.self, from: raw.data))?.cards
        return draft
    }

    /// Coach's own Cards, as tafs cloud built the draft's body (`{"cards": […]}`), against the lines of KIFF's preview of
    /// them that the step drew, Card for Card: fewer Cards drawn with lines than the body holds, or a Card that opens a
    /// category or is scoped (`resources`) with none of KIFF's lines drawn for it, is never signed. A body that doesn't read
    /// is never signed either.
    /// These Cards go to KIFF without being read back through `draft(id:)`, so they're checked here before the Face ID,
    /// as the drafts the phone reads are (`opensUnworded`), and as Android's and the Mac's.
    nonisolated static func cardsUnworded(body: Data, drawn: [[String]]) -> Bool {
        guard let object = try? JSONSerialization.jsonObject(with: body) as? [String: Any] else { return true }
        guard let raw = object["cards"] else { return false }
        guard let cards = raw as? [[String: Any]] else { return true }
        // A preview drops a Card it can't word, so its Cards would no longer line up with the body's: fewer Cards drawn
        // with lines than the body holds is refused whatever they grant, since the owner would sign Cards they didn't read.
        // A line counts only if it shows something once drawn (`KIFFMapping.showsNothing`: not blank, not only direction marks
        // or characters that draw nothing), here and for each Card below.
        let readable = drawn.filter { lines in lines.contains { !KIFFMapping.showsNothing($0) } }
        if readable.count < cards.count { return true }
        for (i, card) in cards.enumerated() {
            // Grants that aren't a list of objects aren't a Card KIFF drafted: never read as no grants, so never a Card
            // that needs no words.
            var grants: [[String: Any]] = []
            if let listed = card["grants"], !(listed is NSNull) {
                guard let objects = listed as? [[String: Any]] else { return true }
                grants = objects
            }
            // An opening that isn't a list isn't a Card KIFF drafted: nothing is signed.
            if grants.contains(where: { g in g["opens"].map { !($0 is NSNull) && !($0 is [Any]) } ?? false }) { return true }
            let worded = grants.allSatisfy { grant in
                let opens = (grant["opens"] as? [Any]).map { !$0.isEmpty } ?? false
                let scoped = grant["resources"].map { !($0 is NSNull) } ?? false
                return !opens && !scoped
            }
            if worded { continue }
            if i >= drawn.count || drawn[i].allSatisfy(KIFFMapping.showsNothing) { return true }
        }
        return false
    }

    /// A draft refused because a Card opens a category KIFF sent no words for: its reason, in the owner's words,
    /// is what the card or the version says after "couldn't be read". Nothing was approved.
    struct CardWordsMissing: LocalizedError, Equatable {
        var errorDescription: String? { Words.Approval.cardWordsMissing }
    }

    /// A draft and its bytes as KIFF sent them, for the check that reads every key of its Cards before the phone signs it
    /// (`HoldAllow.keysKnown`, docs/allow-from-now-on.md).
    func draftRaw(id: String) async throws -> (draft: AgentDraft, raw: Data) {
        let raw: RawBody = try await send("GET", "/v1/me/agent-drafts/\(escaped(id))")
        let draft = try Self.decoder.decode(AgentDraft.self, from: raw.data)
        if draft.refusedUnworded { throw CardWordsMissing() }
        return (draft, raw.data)
    }

    /// Confirms a draft another agent submitted, exactly the version the owner was shown:
    /// KIFF issues its Cards. A signed setup call.
    func confirmDraft(id: String, version: String, kinds: KindPicks? = nil) async throws -> AgentDraft {
        try await send("POST", "/v1/me/agent-drafts/\(escaped(id))/confirm", body: RawJSON(data: try ConfirmBody(version: version, picks: kinds).encoded()))
    }

    /// A request built in full before it's signed, so its message can be signed together with
    /// another request's (`RequestsTogether`): its body's exact bytes, its `signed_at`, and the
    /// `kiff.request.v1` message KIFF rebuilds from them.
    struct Prepared: Equatable {
        let method: String
        let path: String
        let body: Data
        let signedAt: String
        let message: Data
        /// For KIFF's gateway, not its API.
        var gateway = false
    }

    /// The confirm of a draft, at exactly `version`, built to be signed together with another request.
    func prepareConfirmDraft(id: String, version: String, signedAt: String, kinds: KindPicks? = nil) throws -> Prepared {
        guard let tenant else { throw KIFFError.unauthorized }
        let path = "/v1/me/agent-drafts/\(escaped(id))/confirm"
        guard let url = URL(string: path, relativeTo: baseURL) else { throw KIFFError.server(status: 0, message: Words.Error.badPath) }
        let body = try ConfirmBody(version: version, picks: kinds).encoded()
        let uri = url.path + (url.query.map { "?" + $0 } ?? "")
        return Prepared(method: "POST", path: path, body: body, signedAt: signedAt,
                        message: Self.requestMessage(tenant: tenant, method: "POST", uri: uri, body: body, signedAt: signedAt))
    }

    /// A request tafs cloud built, to KIFF's API or its gateway, ready to be signed together with
    /// another (Coach's first start): `body` is sent as these bytes, which its message covers.
    func prepare(method: String, path: String, body: Data, gateway: Bool, signedAt: String) throws -> Prepared {
        guard let tenant else { throw KIFFError.unauthorized }
        guard let url = URL(string: path, relativeTo: gateway ? gatewayURL : baseURL) else { throw KIFFError.server(status: 0, message: Words.Error.badPath) }
        let uri = url.path + (url.query.map { "?" + $0 } ?? "")
        return Prepared(method: method, path: path, body: body, signedAt: signedAt,
                        message: Self.requestMessage(tenant: tenant, method: method, uri: uri, body: body, signedAt: signedAt), gateway: gateway)
    }

    /// Sends Coach's tools batch, prepared and signed together with its draft; naming `ask` when it answers a computer's.
    func connectBatch(_ prepared: Prepared, signatureHeader: String, ask: String? = nil) async throws {
        let _: Empty = try await send(prepared.method, prepared.path, body: RawJSON(data: prepared.body), base: gatewayURL, presigned: signatureHeader,
                                      ask: ask)
    }

    /// Sends Coach's draft, prepared and signed together with its batch: KIFF answers the draft,
    /// confirmed, with the claim secret tafs cloud takes Coach's key with.
    func submitDraft(_ prepared: Prepared, signatureHeader: String) async throws -> AgentDraft {
        try await send(prepared.method, prepared.path, body: RawJSON(data: prepared.body), presigned: signatureHeader)
    }

    /// Submits a draft exactly as tafs cloud sent it, signed as any setup call, and answers it.
    func submitDraftAnswered(_ body: Data) async throws -> AgentDraft {
        try await send("POST", "/v1/me/agent-drafts", body: RawJSON(data: body))
    }

    /// Sends a prepared confirm with the signature header made for it: the bytes that were signed, unchanged.
    func confirmDraft(_ prepared: Prepared, signatureHeader: String) async throws -> AgentDraft {
        try await send(prepared.method, prepared.path, body: RawJSON(data: prepared.body), presigned: signatureHeader)
    }

    /// As `confirmDraft`, naming the held call the draft answers: KIFF lets that call go once
    /// under the same signature, so one Face ID covers the Card and the call
    /// (docs/allow-from-now-on.md).
    func confirmDraft(id: String, version: String, hold: String, accountingVersion: Int) async throws -> AgentDraft {
        struct Body: Encodable {
            struct Hold: Encodable {
                let id: String
                let accountingVersion: Int
                enum CodingKeys: String, CodingKey { case id, accountingVersion = "accounting_version" }
            }
            let version: String
            let hold: Hold
        }
        return try await send("POST", "/v1/me/agent-drafts/\(escaped(id))/confirm",
                              body: Body(version: version, hold: .init(id: hold, accountingVersion: accountingVersion)))
    }

    /// Confirms a version's draft as a **trial** (kiff/tafs#173): KIFF issues its Cards as
    /// trial Cards of their own, with their own counters, and the live Cards stay as they
    /// are. The draft's status becomes "trying". A signed setup call, as any confirm.
    func confirmDraftAsTrial(id: String, version: String) async throws -> AgentDraft {
        try await send("POST", "/v1/me/agent-drafts/\(escaped(id))/confirm", body: ["version": version, "as": "trial"])
    }

    /// Go back (kiff/tafs#247): KIFF ends the draft's trial, so its Cards stop at once. A
    /// signed setup call: it takes authority away, so it needs no Face ID. A trial that had
    /// ended already answers 404 or 409, which counts as ended.
    func endTrial(draft id: String) async throws {
        do {
            let _: Empty = try await send("DELETE", "/v1/me/agent-drafts/\(escaped(id))/trial")
        } catch KIFFError.server(let status, _, _) where status == 404 || status == 409 {}
    }

    // MARK: Coach's tools (kiff/tafs#206)

    /// Gives Coach's tools their connections: tafs cloud's batch (`tools.connect.body`), sent
    /// to the gateway as these bytes and signed. The phone builds none of it (docs/coach.md).
    func connectBatch(_ body: Data, ask: String? = nil) async throws {
        let _: Empty = try await send("POST", "/v1/connections/batch", body: RawJSON(data: body), base: gatewayURL, ask: ask)
    }

    /// KIFF's own words for a draft as `draft`'s exact bytes would submit it, storing nothing
    /// (`POST /v1/me/agent-drafts/preview`, as Android's `previewDraft`): its Cards with their lines and its digests, which
    /// the shown = signed check holds those same bytes to before the phone signs them. Read with this phone's own session,
    /// never signed: it grants nothing.
    func previewDraft(_ draft: Data) async throws -> Data {
        let answer: RawBody = try await send("POST", "/v1/me/agent-drafts/preview", body: RawJSON(data: draft))
        return answer.data
    }

    /// KIFF's own words for `draft` as it would read once `connections` are connected, connecting and storing nothing
    /// (`POST /v1/connections/batch/preview` on the gateway, `{connections, draft}`, as Android's `previewBatch`): a first
    /// start's Cards over the tools the same signature connects. The preview's body isn't signed, so it's built here from the
    /// two bodies' own values; the bytes signed are sent apart.
    func previewBatch(connections: Data, draft: Data) async throws -> Data {
        guard case .object(let batch)? = try? JCS.parse(connections), let list = batch["connections"],
              case .object(let draftKeys)? = try? JCS.parse(draft) else {
            throw KIFFError.server(status: 0, message: Words.Error.badPath)
        }
        let body = try JCS.canonical(.object(["connections": list, "draft": .object(draftKeys)]))
        let answer: RawBody = try await send("POST", "/v1/connections/batch/preview", body: RawJSON(data: body), base: gatewayURL)
        return answer.data
    }

    /// Submits a draft exactly as tafs cloud sent it (Coach's Cards, `tools.card.body`): from
    /// the phone, signed by the approval key, it is issued at once.
    func submitDraft(_ body: Data) async throws {
        let _: Empty = try await send("POST", "/v1/me/agent-drafts", body: RawJSON(data: body))
    }

    // MARK: Alerts

    /// Where KIFF sends the account's held calls, as a phone registers it:
    /// only to an app backend KIFF lists, for held calls and their answers only. The signing
    /// secret is shown this once.
    struct AlertTarget: Codable, Equatable {
        let id: String
        let signingSecret: String
        enum CodingKeys: String, CodingKey { case id, signingSecret = "signing_secret" }
    }

    /// Points the account's held-call alerts at `url`, replacing the target there before.
    /// A signed setup call: the owner confirms it with Face ID first.
    func registerAlertTarget(url: URL) async throws -> AlertTarget {
        try await send("POST", "/v1/me/alert-targets", body: ["url": url.absoluteString])
    }

    // MARK: Connector key

    /// The key planque keeps to register a taf's tools in KIFF: it
    /// connects tools and does nothing else. Minted from the phone with a signed setup call;
    /// the plaintext is shown this once and goes straight to planque, never to storage.
    func mintConnectorKey() async throws -> String {
        struct Minted: Decodable { let plaintext: String }
        struct Body: Encodable { let label: String; let roles: [String] }
        let minted: Minted = try await send("POST", "/v1/keys", body: Body(label: "planque", roles: ["connector"]))
        return minted.plaintext
    }

    /// Resumes a halted agent in KIFF, or with none the whole account.
    /// KIFF takes it only signed by this phone, after Face ID: set `setupSigner` first.
    func resume(agent: String?) async throws {
        let _: Empty = try await send("POST", agent.map { "/v1/agents/\(escaped($0))/resume" } ?? "/v1/resume", body: [String: String]())
    }

    /// Deletes the account in KIFF (kiff/tafs#185): its keys stop at once, and KIFF erases its
    /// data after its grace window. KIFF takes it only signed by this phone, after Face ID: set
    /// `setupSigner` first. It ends this phone's session too, so it comes last.
    func deleteAccount() async throws {
        let _: Empty = try await send("POST", "/v1/me/delete", body: [String: String]())
    }

    // MARK: Groups and sharing

    /// A group of the account's people: its manager sees the group's work on the tafs it
    /// uses; its members use them. Everyone is the group KIFF made of the account's people
    /// when groups arrived, so no one lost a taf.
    struct Group: Decodable, Identifiable, Equatable, Hashable {
        let id: String
        let name: String
        var everyone: Bool? = nil
        var members: [GroupMember] = []
        /// The KIFF agents the group is shared.
        var agents: [String] = []

        /// The name as the person reads it: KIFF's default group (`everyone`) in the person's
        /// language ("Tout le monde"), since KIFF keeps it as "Everyone"; any other group as it
        /// was named. As Android's `Group.shownName`.
        var shownName: String { everyone == true ? Words.People.everyoneGroup : name }
    }

    struct GroupMember: Codable, Equatable, Hashable {
        let subject: String
        /// manager or member.
        let role: String
        var isManager: Bool { role == "manager" }
    }

    /// One of the account's people, as KIFF lists them. KIFF names them by email.
    struct Person: Decodable, Identifiable, Equatable, Hashable {
        let subject: String
        let role: String
        let status: String
        var email: String? = nil
        var you: Bool? = nil
        var id: String { subject }
        var active: Bool { status == "active" }
        /// What the app shows: their email, else KIFF's id for them.
        var label: String { email.flatMap { $0.isEmpty ? nil : $0 } ?? subject }
    }

    /// Who a taf is shared with: a group, or one person.
    struct Share: Codable, Equatable, Hashable {
        var group: String? = nil
        var subject: String? = nil
    }

    /// What a person may do with a taf, as KIFF answers it: use it, see everyone's work with
    /// it, change it.
    struct Access: Decodable, Equatable {
        var use = false
        var oversee = false
        var manage = false
        var groups: [String]? = nil
    }

    func groups() async throws -> [Group] {
        struct List: Decodable { let groups: [Group] }
        let list: List = try await send("GET", "/v1/groups")
        return list.groups
    }

    func people() async throws -> [Person] {
        struct List: Decodable { let members: [Person] }
        let list: List = try await send("GET", "/v1/tenant/members")
        return list.members
    }

    @discardableResult
    func createGroup(name: String) async throws -> Group {
        try await send("POST", "/v1/groups", body: ["name": name])
    }

    func renameGroup(_ id: String, to name: String) async throws {
        let _: Empty = try await send("PATCH", "/v1/groups/\(escaped(id))", body: ["name": name])
    }

    func deleteGroup(_ id: String) async throws {
        let _: Empty = try await send("DELETE", "/v1/groups/\(escaped(id))", body: [String: String]())
    }

    /// Adds someone to a group, or changes their role in it: manager or member.
    func setGroupMember(_ group: String, subject: String, role: String) async throws {
        let _: Empty = try await send("PUT", "/v1/groups/\(escaped(group))/members/\(escaped(subject))", body: ["role": role])
    }

    func removeGroupMember(_ group: String, subject: String) async throws {
        let _: Empty = try await send("DELETE", "/v1/groups/\(escaped(group))/members/\(escaped(subject))", body: [String: String]())
    }

    /// Who a taf's KIFF agent is shared with.
    func shares(agent: String) async throws -> [Share] {
        struct List: Decodable { let grants: [Share] }
        let list: List = try await send("GET", "/v1/agents/\(escaped(agent))/grants")
        return list.grants
    }

    func share(agent: String, with share: Share) async throws {
        let _: Empty = try await send("POST", "/v1/agents/\(escaped(agent))/grants", body: share)
    }

    func unshare(agent: String, from share: Share) async throws {
        let query = share.group.map { "group=\(escapedQuery($0))" } ?? share.subject.map { "subject=\(escapedQuery($0))" } ?? ""
        let _: Empty = try await send("DELETE", "/v1/agents/\(escaped(agent))/grants?\(query)", body: [String: String]())
    }

    /// What this person may do with each of the account's agents, by KIFF agent.
    func myAccess() async throws -> [String: Access] {
        struct Answer: Decodable { let agents: [String: Access] }
        let answer: Answer = try await send("GET", "/v1/me/access")
        return answer.agents
    }

    // MARK: Transport

    private struct Empty: Decodable {}

    private func escapedQuery(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? s
    }

    private func escaped(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? s
    }

    /// The languages the app's own screens are written in, most preferred first: what it asks
    /// KIFF and tafs cloud for, so their words (a held call's reason, a Record line, a run's
    /// line) match the screen's (docs/languages.md, kiff/tafs#75). The language the screens
    /// resolved to comes first, then the phone's other languages the app ships, at most four;
    /// `acceptLanguage` adds English last.
    nonisolated static var screenLanguages: [String] {
        // The lines' own language first: the one picked in the app, else the system's pick for it.
        screenLanguages(resolved: Words.locale.identifier, preferred: Locale.preferredLanguages, shipped: Words.languages)
    }

    /// The one language the app's own screens resolved to: what KIFF's pages and kiff.dev's are
    /// opened in. Not the main actor's: a link is built wherever it is shown.
    nonisolated static var appLanguage: String { screenLanguages.first ?? "en" }

    /// Each language by its code as the app ships it ("pt-BR" is "pt"), once, and only one the
    /// app ships: a language only Siri's phrases are in never counts.
    nonisolated static func screenLanguages(resolved: String?, preferred: [String], shipped: [String]) -> [String] {
        var out: [String] = []
        for tag in [resolved].compactMap({ $0 }) + preferred {
            let parts = tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).map(String.init)
            let code = parts.first?.lowercased() ?? ""
            // Traditional Chinese ships as "zh-Hant" and is served under its language ("zh"), as pt-BR's pages are pt's.
            // Serbian ships in Latin script ("sr-Latn") and is served under "sr": a Cyrillic tag isn't the language the app ships.
            let shippedCode = shipped.contains(code) ? code : ((code == "zh" && shipped.contains("zh-Hant") && isTraditionalChinese(parts)) || (code == "sr" && shipped.contains("sr-Latn") && isLatinScript(parts)) ? code : "")
            if !shippedCode.isEmpty, !out.contains(shippedCode) { out.append(shippedCode) }
            if out.count == 4 { break }
        }
        return out.isEmpty ? ["en"] : out
    }

    /// Whether a Chinese tag (its subtags, "zh-Hant-TW", "zh-TW") is Traditional: the script says it, or no script and a region that writes it.
    nonisolated static func isTraditionalChinese(_ parts: [String]) -> Bool {
        let rest = parts.dropFirst()
        if let script = rest.first(where: { $0.count == 4 }) { return script.lowercased() == "hant" }
        guard let region = rest.first(where: { $0.count == 2 }) else { return false }
        return ["TW", "HK", "MO"].contains(region.uppercased())
    }

    /// Whether a tag (its subtags, "sr-Latn-RS") names the Latin script: Serbian is written in either, and the app ships the Latin one.
    nonisolated static func isLatinScript(_ parts: [String]) -> Bool {
        parts.dropFirst().contains { $0.count == 4 && $0.lowercased() == "latn" }
    }

    /// What every call to KIFF, tafs cloud and planque sends as `Accept-Language`: the screens' languages, with the
    /// app's regional variant first where its lines are one (pt-BR, then pt), as Android sends it. The services read the
    /// language today and can tell Brazil apart once they have its words.
    nonisolated static var acceptLanguageHeader: String {
        acceptLanguage(withVariant(Words.locale.identifier, screenLanguages))
    }

    /// `languages` with `variant` first when it's a shipped regional variant of their first (pt-BR before pt).
    nonisolated static func withVariant(_ variant: String, _ languages: [String], shipped: [String] = Words.languages) -> [String] {
        let tag = variant.replacingOccurrences(of: "_", with: "-")
        guard tag.contains("-"), shipped.contains(tag), let base = tag.split(separator: "-").first.map(String.init),
              languages.first == base else { return languages }
        return [tag] + languages
    }

    nonisolated static func acceptLanguage(_ preferred: [String]) -> String {
        var tags = preferred.prefix(4).map { $0.replacingOccurrences(of: "_", with: "-") }
        if !tags.contains(where: { $0 == "en" || $0.hasPrefix("en-") }) { tags.append("en") }
        return tags.enumerated().map { i, tag in
            i == 0 ? tag : "\(tag);q=\(String(format: "%.1f", max(0.1, 1.0 - Double(i) * 0.1)))"
        }.joined(separator: ", ")
    }

    private func send<T: Decodable>(_ method: String, _ path: String, base: URL? = nil, authorized: Bool = true) async throws -> T {
        try await send(method, path, body: Optional<[String: String]>.none, base: base, authorized: authorized)
    }

    /// `signedBy` signs this one request, whatever `setupSigner` holds.
    /// `presigned` is the whole signature header of a request built and signed beforehand
    /// (`prepareConfirmDraft`): sent as it is, and nothing here signs.
    /// `inWindow` false signs it outside any approval window: KIFF refused it inside one.
    private func send<T: Decodable, B: Encodable>(_ method: String, _ path: String, body: B?, base: URL? = nil, authorized: Bool = true,
                                                   signedBy: (@MainActor (Data) throws -> String)? = nil, presigned: String? = nil,
                                                   inWindow: Bool = true, bearer: String? = nil, ask: String? = nil,
                                                   answered: ((HTTPURLResponse) -> Void)? = nil) async throws -> T {
        guard let url = URL(string: path, relativeTo: base ?? baseURL) else { throw KIFFError.server(status: 0, message: Words.Error.badPath) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("tafs-ios", forHTTPHeaderField: "User-Agent")
        // The language the app shows, not the device's list: an English app on a Spanish iPad
        // read KIFF's reasons in Spanish (kiff/tafs#138, 21 Oct). When the app is translated,
        // KIFF follows it.
        request.setValue(Self.acceptLanguageHeader, forHTTPHeaderField: "Accept-Language")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try (body as? RawJSON)?.data ?? JSONEncoder().encode(body)
        }
        // The gateway takes a control-server connection from a phone only signed (kiff/tafs#206).
        // A computer's ask is answered signed, whatever its route: the phone's signature is what grants (design/add-this-mac.md).
        let signed = ask != nil || (base == nil ? (Self.signsSetup(path) || path == "/v1/me/device/approval-key" || path == "/v1/me/device/relink")
            : (base == gatewayURL && (path == "/v1/connections" || path == "/v1/connections/batch")))
        if let ask { request.setValue(ask, forHTTPHeaderField: Asks.header) }
        // What grants authority is signed by the approval key, once the session has one,
        // within a step the owner confirmed; KIFF picks the key by route, so the header is
        // the same (kiff/tafs#233).
        let authority = signedBy == nil && setupSigner != nil && base == nil && Self.grantsAuthority(method, path)
        // Inside a held approval window, for the approval step that took it, what the approval key would
        // sign goes with the device key and the window's id: a tap (kiff/tafs#494). Opening a window is
        // never signed in one.
        let held = inWindow && signsInWindow && authority && presigned == nil && path != Self.windowPath
            && !Self.addsGroupMember(method, path) ? window?.id : nil
        let signer = signedBy ?? setupSigner.map { current in
            authority && held == nil ? (approvalSigner ?? current) : current
        }
        if let presigned {
            request.setValue(presigned, forHTTPHeaderField: "KIFF-Device-Signature")
        } else if ["POST", "PUT", "PATCH", "DELETE"].contains(method), signed, let signer, let tenant {
            let signedAt = SigningTime.next()
            let uri = url.path + (url.query.map { "?" + $0 } ?? "")
            if let held {
                let message = Self.requestMessageWindow(tenant: tenant, method: method, uri: uri, body: request.httpBody ?? Data(), signedAt: signedAt, window: held)
                request.setValue("t=\(signedAt),v2=\(try signer(message)),w=\(held)", forHTTPHeaderField: "KIFF-Device-Signature")
            } else {
                let message = Self.requestMessage(tenant: tenant, method: method, uri: uri, body: request.httpBody ?? Data(), signedAt: signedAt)
                request.setValue("t=\(signedAt),v1=\(try signer(message))", forHTTPHeaderField: "KIFF-Device-Signature")
            }
        }
        if authorized {
            guard let token = bearer ?? token else { throw KIFFError.unauthorized }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if let answered, let http = response as? HTTPURLResponse, (200..<300).contains(status) { answered(http) }
        // A failed request, by its route and status only, for a drive's diagnostics (docs/drive.md).
        if !(200..<300).contains(status) { DriveDiagnostics.shared.failed(method: method, path: path, status: status) }
        if status == 401 { throw KIFFError.unauthorized }
        guard (200..<300).contains(status) else {
            // The refusal's string fields: a body with a number in it too (a raise's `limit_cents`)
            // still gives its `error` and `reason`.
            let fields = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?.compactMapValues { $0 as? String }
            // Refused in the window: the act takes the approval key every time, or the window ended. The
            // approval key signs it again, once, behind a new Face ID; an ended window is forgotten.
            if status == 403, let held, let refused = fields?["error"], Self.signedAgainWithApprovalKey.contains(refused) {
                if refused == Self.windowRequired, window?.id == held { window = nil }
                guard approvalSigner != nil, let reconfirm = windowReconfirm else { throw KIFFError.windowRefused(code: refused) }
                try await reconfirm()
                return try await send(method, path, body: body, base: base, authorized: authorized, signedBy: signedBy, presigned: presigned, inWindow: false)
            }
            if status == 403, fields?["error"] == "approval_key_required" || fields?["reason"] == "approval_key_required" {
                approvalKeyRequired?()
                throw KIFFError.approvalKeyRequired
            }
            if status == 409, base == nil, path == "/v1/me/device/approval-key" {
                throw KIFFError.approvalKeyExists(fingerprint: fields?["fingerprint"])
            }
            // Where KIFF isn't offered: its words, by its stable code, never "You're not allowed" over them.
            if status == 403, fields?["code"] == Self.regionUnsupported, let words = fields?["message"], !words.isEmpty {
                throw KIFFError.regionUnsupported(words: words)
            }
            // Signing in inside the app isn't on (row 39's switch, off for everyone but K5): said plainly, in KIFF's
            // words when it sends them, never as a misunderstanding.
            if status == 400, path.hasPrefix(Self.appSignInPath), fields?["error"] == Self.unsupportedClient {
                throw KIFFError.signInNotOn(words: fields?["words"])
            }
            // A pairing's refusal: KIFF's own words for the person, with its code as the reason.
            if path == Self.pairingsPath, let code = fields?["error"] {
                throw KIFFError.server(status: status, message: fields?["words"] ?? code, reason: code)
            }
            throw KIFFError.server(status: status, message: fields?["error"] ?? Words.Error.kiffAnswered(status: "\(status)"), reason: fields?["reason"])
        }
        if T.self == RawBody.self, let raw = RawBody(data: data) as? T { return raw }
        if T.self == Empty.self || data.isEmpty { return try JSONDecoder().decode(T.self, from: Data("{}".utf8)) }
        return try Self.decoder.decode(T.self, from: data)
    }

    // MARK: A computer's asks (design/add-this-mac.md)

    /// The asks waiting on this phone (`GET /v1/me/asks?for=me`), each read on its own. What the phone draws of one is
    /// `Asks.act`'s, never the ask's own words.
    func asksForMe() async throws -> [Ask] {
        let list: Ask.List = try await send("GET", Asks.forMePath)
        return list.asks
    }

    /// Declines `id` (`POST /v1/me/asks/{id}/decline`): the phone's answer, signed by `signedBy` (the approval key, behind
    /// Face ID), never in an approval window.
    func declineAsk(_ id: String, signedBy: @escaping @MainActor (Data) throws -> String) async throws {
        let _: Empty = try await send("POST", Asks.declinePath(id), body: [String: String](), signedBy: signedBy, inWindow: false)
    }

    /// "This wasn't me" on an unpaired computer's ask: its decline with `{"reason": "not_me"}`, signed the same way, which KIFF
    /// follows by signing that computer out. Whether it did (`signed_out`), read from its answer; one that doesn't say is no.
    func declineAskNotMe(_ id: String, signedBy: @escaping @MainActor (Data) throws -> String) async throws -> Bool {
        let answer: NotMeAnswer = try await send("POST", Asks.declinePath(id), body: ["reason": "not_me"], signedBy: signedBy, inWindow: false)
        return answer.signedOut
    }

    private struct NotMeAnswer: Decodable {
        let signedOut: Bool
        enum CodingKeys: String, CodingKey { case signedOut = "signed_out" }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            signedOut = ((try? c.decodeIfPresent(Bool.self, forKey: .signedOut)) ?? nil) ?? false
        }
    }

    /// Answers a computer's ask on KIFF's own route (`path`, from `Asks.act`): the stored request sent by this phone, its
    /// body byte for byte as KIFF stored it, signed by `signedBy` behind Face ID, never in an approval window, and naming the
    /// ask (`Kiff-Ask`). What KIFF says of the ask (`Kiff-Ask-Status`: "changed" when the request didn't match the stored
    /// one, so it ran as signed and the ask stays open), or nil when it said nothing.
    func answerAsk(path: String, body: Data, ask: String, signedBy: @escaping @MainActor (Data) throws -> String) async throws -> String? {
        var said: String?
        let _: Empty = try await send("POST", path, body: RawJSON(data: body), signedBy: signedBy, inWindow: false, ask: ask,
                                      answered: { said = $0.value(forHTTPHeaderField: Asks.statusHeader) })
        return said
    }

    /// `/v1/me/did-this-happen/{proposal}`: an answer to "Did this happen?".
    static func answersHappened(_ path: String) -> Bool {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        return parts.count == 5 && path.hasPrefix("/v1/me/did-this-happen/") && !parts[4].isEmpty
    }

    /// A money call whose outcome KIFF can't prove: its answer was lost, or the vendor refused
    /// it with nothing proving no effect. The owner says whether it happened.
    struct Unproven: Decodable, Equatable, Identifiable {
        let proposal: String
        var agent: String?
        var tool: String?
        var title: String
        /// unknown, refused_by_tool, or probation (the first outcomes of an untried money operation).
        var status: String
        /// In minor units of `unit`, at `scale`.
        var amount: Int64?
        var unit: String?
        var scale: Int?
        var at: String?
        /// KIFF's sentence for the call ("Refund a payment: 40.00 EUR."), shown as it is.
        var words: String?
        /// Why KIFF asks, in its words: the answer was lost, the tool refused it, or probation.
        var statusWords: String?
        var id: String { proposal }
        var money: Money? { amount.map { Money(minor: $0, currency: unit, scale: scale ?? 2) } }
        enum CodingKeys: String, CodingKey { case proposal, agent, tool, title, status, amount, unit, scale, at, words, statusWords = "status_words" }
        init(proposal: String, agent: String? = nil, tool: String? = nil, title: String, status: String,
             amount: Int64? = nil, unit: String? = nil, scale: Int? = nil, at: String? = nil, words: String? = nil, statusWords: String? = nil) {
            self.proposal = proposal; self.agent = agent; self.tool = tool; self.title = title; self.status = status
            self.amount = amount; self.unit = unit; self.scale = scale; self.at = at; self.words = words; self.statusWords = statusWords
        }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            proposal = try c.decode(String.self, forKey: .proposal)
            agent = try c.decodeIfPresent(String.self, forKey: .agent)
            tool = try c.decodeIfPresent(String.self, forKey: .tool)
            title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
            status = try c.decodeIfPresent(String.self, forKey: .status) ?? "unknown"
            amount = try c.decodeIfPresent(Int64.self, forKey: .amount)
            unit = try c.decodeIfPresent(String.self, forKey: .unit)
            scale = try c.decodeIfPresent(Int.self, forKey: .scale)
            at = try c.decodeIfPresent(String.self, forKey: .at)
            words = try c.decodeIfPresent(String.self, forKey: .words)
            statusWords = try c.decodeIfPresent(String.self, forKey: .statusWords)
        }
    }

    /// "Did this happen?": the money calls waiting for the owner to say, newest first.
    func didThisHappen() async throws -> [Unproven] {
        struct Response: Decodable { var calls: [Unproven]? }
        let r: Response = try await send("GET", "/v1/me/did-this-happen")
        return r.calls ?? []
    }

    /// The owner's answer, signed on the phone like an approval: "No" gives the Card its room
    /// back, "Yes" keeps it counted. The first answer stands.
    func answerHappened(_ proposal: String, happened: Bool) async throws {
        let _: Empty = try await send("POST", "/v1/me/did-this-happen/\(escaped(proposal))", body: ["happened": happened])
    }

    /// A request body sent as these bytes, untouched.
    struct RawJSON: Encodable {
        let data: Data
        func encode(to encoder: Encoder) throws {}
    }

    /// KIFF's words for `profile`, the `kiff.profile.v1` in a grant's request (v2 asked for, v1 or v2 taken), read with the
    /// person's own session: it reads nothing of the account and changes
    /// nothing. Checked against the profile before they're returned (`ProfileWords.checked`).
    func profileWords(for profile: JCS.Value) async throws -> ProfileWords {
        let answer: RawBody = try await send("POST", "/v1/profiles/words?v=2", body: RawJSON(data: try JCS.canonical(profile)))
        return try ProfileWords.checked(answer.data, profile: profile)
    }

    /// A response's bytes, untouched.
    struct RawBody: Decodable {
        let data: Data
        init(data: Data) { self.data = data }
        init(from decoder: Decoder) throws { data = Data() }
    }

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let raw = try decoder.singleValueContainer().decode(String.self)
            let precise = ISO8601DateFormatter()
            precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let date = precise.date(from: raw) ?? ISO8601DateFormatter().date(from: raw) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Bad date \(raw)"))
        }
        return d
    }()
}

/// tafs cloud's Activity (`GET /v1/tafs/{id}/activity`, `contracts/taf-activity.json`) sends each entry's call without
/// `held`, which only KIFF's own read sends: absent, it reads as not held, and the page loads. Written out in an
/// extension so the memberwise initializer stays.
extension KIFFClient.ActivityCall {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        proposalID = try c.decode(String.self, forKey: .proposalID)
        actionName = try c.decode(String.self, forKey: .actionName)
        title = try c.decodeIfPresent(String.self, forKey: .title)
        actorID = try c.decodeIfPresent(String.self, forKey: .actorID)
        outcome = try c.decode(String.self, forKey: .outcome)
        createdAt = try c.decode(Date.self, forKey: .createdAt)
        held = try c.decodeIfPresent(Bool.self, forKey: .held) ?? false
        toolOutcome = try c.decodeIfPresent(ToolOutcome.self, forKey: .toolOutcome)
        amount = try c.decodeIfPresent(Amount.self, forKey: .amount)
        // A case id that's blank, or not one the apps take, reads as none: no purchase receipt is asked for.
        caseID = (try? c.decodeIfPresent(String.self, forKey: .caseID)).flatMap { $0 }.flatMap { Purchase.isCaseID($0) ? $0 : nil }
        readOnly = try c.decodeIfPresent(Bool.self, forKey: .readOnly)
        entityID = try c.decodeIfPresent(String.self, forKey: .entityID)
        onHash = try c.decodeIfPresent(String.self, forKey: .onHash)
        onArg = try c.decodeIfPresent(String.self, forKey: .onArg)
        answer = try c.decodeIfPresent(Answer.self, forKey: .answer)
        receipt = try c.decodeIfPresent(Receipt.self, forKey: .receipt)
        reasons = try c.decodeIfPresent([String].self, forKey: .reasons)
        madeAt = try c.decodeIfPresent(Date.self, forKey: .madeAt)
        reason = try c.decodeIfPresent(String.self, forKey: .reason)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        payment = try c.decodeIfPresent(Bool.self, forKey: .payment)
    }
}

/// What a held money call moves, as KIFF served it (`moves`, cloud#736): `read` with KIFF's own `text` ("€20.00"), or not read,
/// when KIFF couldn't read an amount in a currency. Read only in KIFF's shape, as Android's `HeldMoves`: anything else is none,
/// and the card is as before. The text is drawn without direction characters, as every line the person signs from.
struct HeldMoves: Codable, Hashable {
    let read: Bool
    let text: String?

    /// A `moves` KIFF sent: its reading, or "couldn't read" for any other shape; nil only when none was sent (or null).
    static func present(_ value: JSONValue?) -> HeldMoves? {
        guard let value, value != .null else { return nil }
        return read(value) ?? HeldMoves(read: false, text: nil)
    }

    /// KIFF's `moves` object, or nil for any other shape.
    static func read(_ value: JSONValue?) -> HeldMoves? {
        guard case .object(let o)? = value, case .bool(let read)? = o["read"] else { return nil }
        if !read { return HeldMoves(read: false, text: nil) }
        guard case .number(let minor)? = o["minor"], minor >= 0, minor == minor.rounded(),
              case .number(let scale)? = o["scale"], scale >= 0, scale == scale.rounded(),
              case .string(let currency)? = o["currency"], currency.range(of: "^[A-Z]{3}$", options: .regularExpression) != nil,
              case .string(let raw)? = o["text"] else { return nil }
        let text = KIFFMapping.shownText(raw)
        return text.isEmpty ? nil : HeldMoves(read: true, text: text)
    }
}

/// `moves` read apart, never failing the hold, and failing closed: a `moves` KIFF sent that doesn't read in its shape is
/// "couldn't read", so no figure worked out here is ever drawn for a money call. JSON null is no `moves`.
struct HeldMovesItem: Decodable, Equatable {
    let value: HeldMoves?
    init(from decoder: Decoder) throws { value = HeldMoves.present(try? JSONValue(from: decoder)) }
}

