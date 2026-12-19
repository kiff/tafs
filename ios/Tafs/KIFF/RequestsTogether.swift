import CryptoKit
import Foundation

/// Two requests under one Face ID (`kiff.requests.v1`, docs/secure-connection.md): the phone
/// builds both in full, with one `signed_at`, and signs once, with the approval key, over the
/// two request messages' hashes. Each service rebuilds its own request's message, takes the
/// other's hash as given (`with`), and checks the one signature. Neither reads the other's
/// request.
enum RequestsTogether {
    static let scheme = "kiff.requests.v1"
    /// The approval step tafs cloud asks it for: an app's key and its taf's Card.
    static let keyAndCards = "key_and_cards"
    /// The approval step tafs cloud asks it for: tools added to a connected app and the taf's Card over them.
    static let toolsAndCards = "tools_and_cards"
    /// The approval step tafs cloud asks it for: the Cards tafs cloud built from what the owner agreed, as one KIFF draft
    /// request signed as given (`kiff.request.v1`, not two requests together), shown as KIFF's own preview of it first.
    static let builtCards = "built_cards"
    /// Not a step: the phone says it signs tafs cloud's built Cards on `tools_and_cards` too (E4 3a′): the ask then carries
    /// KIFF's draft route (`request`) in place of Coach's draft (`kiff`), signed with planque's approve under one
    /// `kiff.requests.v1`, and held to this phone's own KIFF preview first, as `built_cards` is.
    static let builtCombined = "built_combined"
    /// Not a step: the phone draws tafs cloud's mark of what a fingerprint signs (`signs`). Only then is a held
    /// sign-in's first tools asked with their Card in one fingerprint; a phone without it keeps two steps.
    static let signs = "signs"

    /// A request message's hash, as both services write it: lowercase hex SHA-256.
    static func hash(_ message: Data) -> String {
        SHA256.hash(data: message).map { String(format: "%02x", $0) }.joined()
    }

    /// What the approval key signs: the scheme, the account, the one `signed_at`, and the two
    /// hashes in sorted order, a line each.
    static func message(tenant: String, signedAt: String, _ one: String, _ other: String) -> Data {
        let hashes = one <= other ? [one, other] : [other, one]
        return Data(([scheme, tenant, signedAt] + hashes).joined(separator: "\n").utf8)
    }

    /// A request's signature header: `v3` for the one signature, `with` for the other request's hash.
    static func header(signedAt: String, signature: String, with other: String) -> String {
        "t=\(signedAt),v3=\(signature),with=sha256:\(other)"
    }
}
