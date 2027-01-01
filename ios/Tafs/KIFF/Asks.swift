import CryptoKit
import Foundation

/// An ask (design/add-this-mac.md): a computer the phone paired as `phone` can't approve, so it sends KIFF the exact request
/// it would send, and the phone decides. The phone reads its open asks (`GET /v1/me/asks?for=me`); approving sends `method`
/// on `url` with `body` itself, signed with its approval key behind Face ID, with the ask's id in `Kiff-Ask`; declining is
/// `POST /v1/me/asks/{id}/decline`, signed the same way. Only the computer's name is drawn beside the act, never its words.
/// As Android's `kiff/Asks.kt`, and every case of the shared `vectors/asks-act.json` (`AsksTests`).
struct Ask: Decodable, Equatable, Identifiable {
    let id: String
    var status = ""
    var computer = ""
    var computerName = ""
    var method = ""
    var url = ""
    var body = ""
    var bodySha256 = ""
    var expiresAt = ""
    /// When the asking computer signed in, for one this phone never let in (KIFF's `unpaired.since`): the card says a computer
    /// not paired with this phone asks, since when, and offers "This wasn't me". Empty for a computer this phone paired.
    var unpairedSince = ""

    enum CodingKeys: String, CodingKey {
        case id, status, computer, method, url, body, unpaired
        case computerName = "computer_name", bodySha256 = "body_sha256", expiresAt = "expires_at"
    }
    private enum UnpairedKeys: String, CodingKey { case since }

    init(id: String, status: String = "", computer: String = "", computerName: String = "", method: String = "", url: String = "",
         body: String = "", bodySha256: String = "", expiresAt: String = "") {
        self.id = id; self.status = status; self.computer = computer; self.computerName = computerName; self.method = method
        self.url = url; self.body = body; self.bodySha256 = bodySha256; self.expiresAt = expiresAt
    }

    /// Each field read on its own: one that isn't a string is empty, and an ask without an id isn't one.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ key: CodingKeys) -> String { ((try? c.decodeIfPresent(String.self, forKey: key)) ?? nil) ?? "" }
        id = try c.decode(String.self, forKey: .id)
        status = text(.status); computer = text(.computer); computerName = text(.computerName); method = text(.method)
        url = text(.url); body = text(.body); bodySha256 = text(.bodySha256); expiresAt = text(.expiresAt)
        // A computer nobody paired with this phone: its `since`, read on its own, and an `unpaired` that doesn't read is one
        // with no time, still said to be unpaired, never taken for a paired one.
        if let u = try? c.nestedContainer(keyedBy: UnpairedKeys.self, forKey: .unpaired) {
            unpairedSince = ((try? u.decodeIfPresent(String.self, forKey: .since)) ?? nil) ?? Self.unpairedNoTime
        } else if c.contains(.unpaired), (try? c.decodeNil(forKey: .unpaired)) == false {
            unpairedSince = Self.unpairedNoTime
        }
    }

    /// An unpaired computer whose sign-in time couldn't be read: said to be unpaired, with no time.
    static let unpairedNoTime = "-"
    /// Whether a computer this phone never let in asks.
    var unpaired: Bool { !unpairedSince.isEmpty }
    /// When it signed in; nil when KIFF's time couldn't be read. Drawn in the account's zone by its card (`Date.shown`, which
    /// the notification extension, that builds this file too, doesn't have).
    var signedInSince: Date? {
        let precise = ISO8601DateFormatter()
        precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return precise.date(from: unpairedSince) ?? ISO8601DateFormatter().date(from: unpairedSince)
    }

    /// The computer it comes from, as the person named it, else KIFF's id for it: the only words of the computer's drawn.
    /// Through `KIFFMapping.visible`, as every other served name: no direction mark or control character drawn.
    var from: String {
        let name = KIFFMapping.shownText(computerName)
        return name.isEmpty ? KIFFMapping.shownText(computer) : name
    }

    /// KIFF's list of the asks waiting on this phone, each read on its own: one that doesn't read is left out, never the list.
    struct List: Decodable {
        let asks: [Ask]
        enum CodingKeys: String, CodingKey { case asks }
        struct One: Decodable { let ask: Ask?; init(from decoder: Decoder) throws { ask = try? Ask(from: decoder) } }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            asks = (((try? c.decodeIfPresent([One].self, forKey: .asks)) ?? nil) ?? []).compactMap(\.ask)
        }
    }
}

/// The act an ask asks for, when the phone has an approval screen for it. Only these, on the host the phone already talks to
/// for each: KIFF's for a Card and its room, tafs cloud's for a version and a trial. Anything else is never drawn and never
/// signed, so a computer can't put a request in front of Face ID that the phone doesn't know how to show.
enum AskAct: Equatable {
    /// Confirming a Card Coach drafted (`POST /v1/me/agent-drafts/{id}/confirm`, KIFF).
    case confirmDraft(draft: String)
    /// A new Card (`POST /v1/me/mandates`, KIFF).
    case newCard
    /// More room on a Card for today (`POST /v1/me/mandates/{id}/extra-room`, KIFF).
    case extraRoom(card: String)
    /// Switching a taf to one of its versions (`POST /v1/tafs/{taf}/versions/{n}/switch`, tafs cloud).
    case switchTo(taf: String, version: Int)
    /// Making a version live (`POST /v1/tafs/{taf}/versions/{n}/live`, tafs cloud).
    case live(taf: String, version: Int)
    /// Installing a taf's trial (`POST /v1/tafs/{taf}/trial/install`, tafs cloud).
    case trialInstall(taf: String)
    /// Approving a held call once (`POST /v1/me/card-exceptions/{id}/approve-once`, KIFF), asked with no body: the phone
    /// reads the held call itself and signs its own answer (the design for approving from a computer, §1).
    case approveOnce(exception: String)
    /// Coach's tools step (`POST /v1/connections/batch`, KIFF's gateway): only the account's control server's tools, every
    /// connection `control: true` and no key named twice, as KIFF takes the ask. The phone draws the step from its own read of
    /// tafs cloud's start, never from the ask's body, and sends it with Coach's draft under one signature. As Android's
    /// `AskAct.CoachTools`.
    case coachTools
    /// A Coach connection's approve at planque (`POST /v1/accounts/{tenant}/grants/{id}/approve`), asked with the approve
    /// body the computer showed, hashes only, in JCS bytes. The phone reads the grant itself from planque, builds its own
    /// approve body, and signs only when its bytes are the ask's (3.1, the owner's P1). As Android's `AskAct.PlanqueGrant`.
    case planqueGrant(tenant: String, grant: String)
    /// A fresh sign-in of a connection that signed out, at planque (`…/grants/{id}/connect-fresh`): the approve body with
    /// `with_sha256`, the hash of the list of connections it brings back as the computer drew it. The phone reads the grant
    /// alone, draws its own list, and signs only when its own hash of that list is the ask's. As Android's
    /// `AskAct.PlanqueGrant(fresh = true)`.
    case planqueFresh(tenant: String, grant: String)
    /// The yes over the account a computer's new sign-in landed on, at planque (`…/grants/{id}/connect-landed`): the approve
    /// body with `landed_sha256`, the hash of the account, its mode and the connections it brings back as the computer drew
    /// them. The phone reads the grant alone, draws them itself, and signs only when its own hash of them is the ask's.
    case planqueLanded(tenant: String, grant: String)

    /// KIFF's own routes (its gateway's included): sent to KIFF. planque's grant approve goes to planque; the rest are tafs
    /// cloud's.
    var onKIFF: Bool {
        switch self {
        case .confirmDraft, .newCard, .extraRoom, .approveOnce, .coachTools: return true
        case .switchTo, .live, .trialInstall, .planqueGrant, .planqueFresh, .planqueLanded: return false
        }
    }

    /// planque's grant approve: sent to planque, never to KIFF or tafs cloud.
    var onPlanque: Bool {
        switch self {
        case .planqueGrant, .planqueFresh, .planqueLanded: return true
        default: return false
        }
    }
}

enum Asks {
    /// The header a phone names the ask with, on the request it sends for it (KIFF's `auth.AskHeader`).
    static let header = "Kiff-Ask"
    /// What KIFF answers of the ask on that request (`auth.AskStatusHeader`): "changed" when it didn't match the stored one.
    static let statusHeader = "Kiff-Ask-Status"
    /// KIFF's route for the asks waiting on this phone.
    /// Says that this app tells its person which computer asks (`says=who_asks`), now that the card draws a computer this phone
    /// never let in, since when, with "This wasn't me": so KIFF may ask this phone for such a computer, and never before.
    /// It says too which of planque's asks it draws, so KIFF serves them to this phone and tells a computer "not yet" for a
    /// phone that doesn't (`AskOnceDrawn`): a new sign-in (`connect_fresh`) and the yes over the account one landed on
    /// (`connect_landed`). Only those: a kind this phone has no frame for is never said.
    static let forMePath = "/v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"
    /// The highest version a phone reads (the vector's 2147483647), whatever the width of an `Int` here.
    static let highestVersion = Int(Int32.max)

    /// The decline route for `id`: the phone's answer, signed with its approval key.
    static func declinePath(_ id: String) -> String {
        "/v1/me/asks/\(id.addingPercentEncoding(withAllowedCharacters: segmentCharacters) ?? "")/decline"
    }

    /// Whether `path` is an ask's decline (`/v1/me/asks/{id}/decline`, one ask, never the list).
    static func isDecline(_ path: String) -> Bool {
        let parts = path.components(separatedBy: "/")
        return parts.count == 6 && path.hasPrefix("/v1/me/asks/") && parts[5] == "decline" && !parts[4].isEmpty
    }

    /// The act `ask` asks for, or nil when the phone won't draw it: not a POST; an address that isn't plain https on `kiff`'s or
    /// `tafs`'s own host (no user info, no other port, no query or fragment); a route not in `AskAct`; one service's route on
    /// the other's host; or a body whose SHA-256 isn't the one KIFF stored. Never a guess: an ask with no act is declined, never
    /// signed.
    static func act(_ ask: Ask, kiff: URL, tafs: URL, gateway: URL? = nil, planque: URL? = nil) -> AskAct? {
        guard ask.method == "POST", bodyMatches(ask), let parts = URLComponents(string: ask.url) else { return nil }
        guard parts.scheme == "https", parts.user == nil, parts.password == nil, parts.percentEncodedQuery == nil,
              parts.percentEncodedFragment == nil, parts.port == nil || parts.port == 443,
              let host = parts.host?.lowercased() else { return nil }
        let onKIFF = host == kiff.host?.lowercased()
        let onTafs = host == tafs.host?.lowercased()
        // KIFF's gateway, only where the caller names it: Coach's tools step is its one askable route.
        let onGateway = gateway.map { host == $0.host?.lowercased() } ?? false
        // planque, only where the caller names it: a connection's approve is its one askable route.
        let onPlanque = planque.map { host == $0.host?.lowercased() } ?? false
        guard onKIFF || onTafs || onGateway || onPlanque else { return nil }
        // The path as written, never decoded: an encoded dot or slash a server might decode isn't drawn.
        let path = parts.percentEncodedPath.components(separatedBy: "/")
        guard path.count >= 3, path[0] == "", path[1] == "v1" else { return nil }
        let seg = Array(path.dropFirst(2))
        // Each part as the route writes it: URL-safe characters a server never decodes (no %), never a "." or ".." step.
        guard seg.allSatisfy({ isSegment($0) && $0 != "." && $0 != ".." }) else { return nil }
        if onGateway, seg == ["connections", "batch"] { return batchAskable(ask.body) ? .coachTools : nil }
        if onPlanque {
            guard seg.count == 5, seg[0] == "accounts", seg[2] == "grants" else { return nil }
            if seg[4] == "approve", grantApproveAskable(ask.body) { return .planqueGrant(tenant: seg[1], grant: seg[3]) }
            // A new sign-in: the same body with the hash of the list it brings back, as the computer drew it.
            if seg[4] == "connect-fresh", grantFreshAskable(ask.body) { return .planqueFresh(tenant: seg[1], grant: seg[3]) }
            // The yes over the account a new sign-in landed on: the same body with the hash of what the computer drew.
            if seg[4] == "connect-landed", grantLandedAskable(ask.body) { return .planqueLanded(tenant: seg[1], grant: seg[3]) }
            return nil
        }
        if onKIFF {
            if seg.count == 4, seg[0] == "me", seg[1] == "agent-drafts", seg[3] == "confirm" { return .confirmDraft(draft: seg[2]) }
            if seg.count == 2, seg[0] == "me", seg[1] == "mandates" { return .newCard }
            if seg.count == 4, seg[0] == "me", seg[1] == "mandates", seg[3] == "extra-room" { return .extraRoom(card: seg[2]) }
            // No body, ever: a body would be the computer's words signed as the person's.
            if seg.count == 4, seg[0] == "me", seg[1] == "card-exceptions", seg[3] == "approve-once", ask.body.isEmpty {
                return .approveOnce(exception: seg[2])
            }
            return nil
        }
        guard onTafs else { return nil }
        if seg.count == 4, seg[0] == "tafs", seg[2] == "trial", seg[3] == "install" { return .trialInstall(taf: seg[1]) }
        guard seg.count == 5, seg[0] == "tafs", seg[2] == "versions", let n = version(seg[3]) else { return nil }
        switch seg[4] {
        case "switch": return .switchTo(taf: seg[1], version: n)
        case "live": return .live(taf: seg[1], version: n)
        default: return nil
        }
    }

    /// Whether `body` is a batch a computer may ask for, as KIFF's `BatchAskable` reads it: one JSON object, no key named twice
    /// anywhere in it, and connections, each `control: true` (the account's control server's tools). Anything else isn't drawn.
    /// As Android's `batchAskable`.
    static func batchAskable(_ body: String) -> Bool {
        var keys = KeysOnce(Array(body.utf8))
        guard keys.wholeValue(),
              let object = (try? JSONSerialization.jsonObject(with: Data(body.utf8))) as? [String: Any],
              let connections = object["connections"] as? [Any], !connections.isEmpty else { return false }
        return connections.allSatisfy { connection in
            guard let control = (connection as? [String: Any])?["control"] as? NSNumber,
                  CFGetTypeID(control) == CFBooleanGetTypeID() else { return false }
            return control.boolValue
        }
    }

    /// Reads one JSON value whole: false on any object naming a key twice, bad JSON, or anything after the value. A key is
    /// compared as its decoded text, so "a" and "\u0061" are the same key, as Go reads them.
    private struct KeysOnce {
        let s: [UInt8]
        var i = 0
        init(_ s: [UInt8]) { self.s = s }

        mutating func wholeValue() -> Bool {
            guard value() else { return false }
            space()
            return i == s.count
        }
        private mutating func space() { while i < s.count, [0x20, 0x09, 0x0D, 0x0A].contains(s[i]) { i += 1 } }
        private mutating func value() -> Bool {
            space()
            guard i < s.count else { return false }
            switch s[i] {
            case UInt8(ascii: "{"): return object()
            case UInt8(ascii: "["): return array()
            case UInt8(ascii: "\""): return string() != nil
            default: return literal()
            }
        }
        private mutating func object() -> Bool {
            i += 1
            var seen = Set<String>()
            space()
            if i < s.count, s[i] == UInt8(ascii: "}") { i += 1; return true }
            while true {
                space()
                guard let key = string(), seen.insert(key).inserted else { return false }
                space()
                guard i < s.count, s[i] == UInt8(ascii: ":") else { return false }
                i += 1
                guard value() else { return false }
                space()
                guard i < s.count else { return false }
                if s[i] == UInt8(ascii: ",") { i += 1; continue }
                if s[i] == UInt8(ascii: "}") { i += 1; return true }
                return false
            }
        }
        private mutating func array() -> Bool {
            i += 1
            space()
            if i < s.count, s[i] == UInt8(ascii: "]") { i += 1; return true }
            while true {
                guard value() else { return false }
                space()
                guard i < s.count else { return false }
                if s[i] == UInt8(ascii: ",") { i += 1; continue }
                if s[i] == UInt8(ascii: "]") { i += 1; return true }
                return false
            }
        }
        private mutating func string() -> String? {
            guard i < s.count, s[i] == UInt8(ascii: "\"") else { return nil }
            let start = i
            i += 1
            while i < s.count, s[i] != UInt8(ascii: "\"") {
                if s[i] == UInt8(ascii: "\\") { i += 1 }
                i += 1
            }
            guard i < s.count else { return nil }
            i += 1
            return (try? JSONSerialization.jsonObject(with: Data(s[start..<i]), options: .fragmentsAllowed)) as? String
        }
        private mutating func literal() -> Bool {
            let start = i
            while i < s.count, ![UInt8(ascii: ","), UInt8(ascii: "}"), UInt8(ascii: "]"), 0x20, 0x09, 0x0D, 0x0A].contains(s[i]) { i += 1 }
            guard i > start, let read = try? JSONSerialization.jsonObject(with: Data(s[start..<i]), options: .fragmentsAllowed) else { return false }
            return read is NSNumber || read is NSNull
        }
    }

    /// Whether `body` is a grant approve body a computer may ask for, as KIFF's `GrantApproveAskable` takes it: exactly its
    /// own JCS bytes, with `digest` (64 lower-case hex) and, for a grant with a profile, `kiff_profile` with `profile_sha256`
    /// alone (64 lower-case hex): no `words_sha256` or `words_lang` in an ask. Hashes only: no word of the grant.
    static func grantApproveAskable(_ body: String) -> Bool {
        let bytes = Data(body.utf8)
        var keys = KeysOnce(Array(body.utf8))
        guard keys.wholeValue(), let value = try? JCS.parse(bytes), let canonical = try? JCS.canonical(value), canonical == bytes,
              let fields = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
              let digest = fields["digest"] as? String, isHex64(digest),
              fields.keys.allSatisfy({ $0 == "digest" || $0 == "kiff_profile" }) else { return false }
        guard let profile = fields["kiff_profile"] else { return true }
        // A profile is named by its own hash alone: KIFF's words for it are this phone's to read and sign.
        guard let p = profile as? [String: Any], p.count == 1, let ps = p["profile_sha256"] as? String, isHex64(ps) else { return false }
        return true
    }

    /// Whether `body` is a new sign-in's ask (`connect-fresh`): its own JCS bytes, `with_sha256` (64 lower-case hex) beside the
    /// approve's own fields, and those fields alone a body `grantApproveAskable` takes. Hashes only, as KIFF's `grantApprove`
    /// reads it with `fresh`.
    static func grantFreshAskable(_ body: String) -> Bool {
        let bytes = Data(body.utf8)
        var keys = KeysOnce(Array(body.utf8))
        guard keys.wholeValue(), let value = try? JCS.parse(bytes), let canonical = try? JCS.canonical(value), canonical == bytes,
              var fields = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
              let with = fields.removeValue(forKey: "with_sha256") as? String, isHex64(with),
              let rest = try? JSONSerialization.data(withJSONObject: fields), let restValue = try? JCS.parse(rest),
              let restCanonical = try? JCS.canonical(restValue), let restBody = String(data: restCanonical, encoding: .utf8)
        else { return false }
        return grantApproveAskable(restBody)
    }

    /// A new sign-in ask's two halves: the approve body it carries (its fields but `with_sha256`, in JCS bytes) and the list's
    /// hash. Nil for a body `grantFreshAskable` refuses.
    static func freshParts(_ body: String) -> (approve: Data, with: String)? {
        guard grantFreshAskable(body), var fields = (try? JSONSerialization.jsonObject(with: Data(body.utf8))) as? [String: Any],
              let with = fields.removeValue(forKey: "with_sha256") as? String,
              let rest = try? JSONSerialization.data(withJSONObject: fields), let value = try? JCS.parse(rest),
              let approve = try? JCS.canonical(value) else { return nil }
        return (approve, with)
    }

    /// Whether `body` is a landed yes's ask (`connect-landed`): its own JCS bytes, `landed_sha256` (64 lower-case hex) beside
    /// the approve's own fields, and those fields alone a body `grantApproveAskable` takes, as `grantFreshAskable` reads its own.
    static func grantLandedAskable(_ body: String) -> Bool { landedParts(body) != nil }

    /// A landed yes ask's two halves: the approve body it carries (its fields but `landed_sha256`, in JCS bytes) and the hash of
    /// the account, mode and list the computer drew. Nil for any other body.
    static func landedParts(_ body: String) -> (approve: Data, landed: String)? {
        let bytes = Data(body.utf8)
        var keys = KeysOnce(Array(body.utf8))
        guard keys.wholeValue(), let value = try? JCS.parse(bytes), let canonical = try? JCS.canonical(value), canonical == bytes,
              var fields = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
              let landed = fields.removeValue(forKey: "landed_sha256") as? String, isHex64(landed),
              let rest = try? JSONSerialization.data(withJSONObject: fields), let restValue = try? JCS.parse(rest),
              let approve = try? JCS.canonical(restValue), let restBody = String(data: approve, encoding: .utf8),
              grantApproveAskable(restBody) else { return nil }
        return (approve, landed)
    }

    /// A SHA-256 as KIFF takes one in an ask: 64 lower-case hex digits.
    static func isHex64(_ s: String) -> Bool {
        s.utf8.count == 64 && s.utf8.allSatisfy { ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x61 && $0 <= 0x66) }
    }

    /// Whether `ask`'s body is the one KIFF stored: its SHA-256, hex, as `body_sha256` says.
    static func bodyMatches(_ ask: Ask) -> Bool {
        let want = ask.bodySha256.lowercased()
        guard want.count == 64 else { return false }
        let got = SHA256.hash(data: Data(ask.body.utf8)).map { String(format: "%02x", $0) }.joined()
        return got == want
    }

    /// The stored body's fields, when it's a JSON object (an empty body reads as none); nil when it isn't one. The phone signs
    /// these bytes, so a frame is drawn only when every field says what the frame shows.
    static func bodyFields(_ ask: Ask) -> [String: Any]? {
        if ask.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return [:] }
        return (try? JSONSerialization.jsonObject(with: Data(ask.body.utf8))) as? [String: Any]
    }

    /// The body fields a version's switch or live may carry, each only asking for nothing: a switch's `stop_blocking` and
    /// `redraft`, going live's `check`. A body with any other key isn't drawn, whatever its value, so a field tafs cloud adds
    /// later is never signed unseen.
    static func asksOnlyTheAct(_ ask: Ask, known: Set<String>) -> Bool {
        guard let fields = bodyFields(ask) else { return false }
        return fields.allSatisfy { known.contains($0.key) && asksNothing($0.value) }
    }

    /// A field that asks for nothing: absent, null or false (never a string "false").
    static func asksNothing(_ value: Any?) -> Bool {
        guard let value else { return true }
        if value is NSNull { return true }
        if let n = value as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() { return !n.boolValue }
        return false
    }

    /// A version as the route writes it: digits only, no leading zero, from 1 to the highest a phone reads.
    static func version(_ text: String) -> Int? {
        guard !text.isEmpty, text.count <= 10, text.allSatisfy({ $0.isASCII && $0.isNumber }), !text.hasPrefix("0"),
              let n = Int(text), n >= 1, n <= highestVersion else { return nil }
        return n
    }

    private static func isSegment(_ text: String) -> Bool {
        (1...128).contains(text.count) && text.unicodeScalars.allSatisfy { segmentCharacters.contains($0) }
    }

    /// ASCII letters and digits, and `.`, `_`, `~` and `-`: the URL-safe characters a server never decodes.
    private static let segmentCharacters = CharacterSet(charactersIn: "A"..."Z").union(CharacterSet(charactersIn: "a"..."z"))
        .union(CharacterSet(charactersIn: "0"..."9")).union(CharacterSet(charactersIn: "._~-"))
}
