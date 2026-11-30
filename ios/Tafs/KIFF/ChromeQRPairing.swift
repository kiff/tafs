import CryptoKit
import Foundation

/// The phone's side of pairing a Chrome by QR (docs/chrome.md, "Pairing by QR"): Chrome starts it and shows a code; the
/// phone reads the code (scanned in the app, or typed), claims it with planque, checks Chrome's proof with the code's
/// secret, and both screens show a match code made with it. planque never sees the secret, so it can neither forge a
/// proof nor make both screens agree on a code for keys it swapped. Pinned by `vectors/chrome-qr-pairing.json`.
extension ChromePairing {
    enum QR {
        static let extProofLabel = "tafs-chrome/qr-ext-proof/v1"
        static let phoneProofLabel = "tafs-chrome/qr-phone-proof/v1"
        static let matchLabel = "tafs-chrome/match/v1"
        /// The match code's characters: the code alphabet without S (it reads like 5), 29 in all.
        static let matchAlphabet = Array("23456789ABCDEFGHJKMNPQRTVWXYZ")

        /// A code read from Chrome: its lookup (13 characters in a QR, 8 typed) and its secret (27 in a QR, 17 typed).
        struct Code: Equatable {
            let lookup: String
            let secret: String
        }

        /// The QR's text, `TAFS-PAIR:1:<lookup>.<secret>`, exactly: anything else (another scheme, a URL, a version this
        /// phone doesn't know, a character outside the code alphabet) is no pairing code, and nothing is claimed.
        static func code(qr text: String) -> Code? {
            let prefix = "TAFS-PAIR:1:"
            guard text.hasPrefix(prefix) else { return nil }
            let parts = text.dropFirst(prefix.count).split(separator: ".", omittingEmptySubsequences: false)
            guard parts.count == 2, parts[0].count == 13, parts[1].count == 27,
                  inAlphabet(parts[0]), inAlphabet(parts[1]) else { return nil }
            return Code(lookup: String(parts[0]), secret: String(parts[1]))
        }

        /// A code typed from Chrome's fallback: 25 characters, the lookup's 8 then the secret's 17, in groups of four
        /// with or without the dashes and spaces, in either case.
        static func code(typed text: String) -> Code? {
            let chars = text.uppercased().filter { $0 != "-" && $0 != " " }
            guard chars.count == 25, inAlphabet(chars) else { return nil }
            return Code(lookup: String(chars.prefix(8)), secret: String(chars.dropFirst(8)))
        }

        private static func inAlphabet<S: StringProtocol>(_ s: S) -> Bool { s.allSatisfy { alphabet.contains($0) } }

        /// Whether `proof` is Chrome's: HMAC(secret, label ‖ 0 ‖ its key's SPKI ‖ lookup ‖ its KIFF offer's text). A wrong
        /// one means another Chrome's key, or planque changed something: nothing is paired.
        static func extensionProofHolds(_ code: Code, chromeKey: Data, proof: String, kiffOffer: String = "") -> Bool {
            guard let given = base64URLDecoded(proof) else { return false }
            let expected = hmac(code.secret, extProofLabel, chromeKey + Data(code.lookup.utf8) + Data(kiffOffer.utf8))
            return given.count == expected.count && zip(given, expected).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
        }

        /// This phone's proof for its claim: HMAC(secret, label ‖ 0 ‖ phone key ‖ SHA-256(Chrome's key) ‖ lookup).
        static func phoneProof(_ code: Code, phoneKey: Data, chromeKey: Data) -> String {
            var data = phoneKey
            data.append(contentsOf: SHA256.hash(data: chromeKey))
            data.append(Data(code.lookup.utf8))
            return base64URL(hmac(code.secret, phoneProofLabel, data))
        }

        /// The code both screens show: HMAC(secret, label ‖ 0 ‖ Chrome's SPKI ‖ phone key ‖ lookup), its first 8 bytes as
        /// four big-endian 16-bit numbers, each mod 29, in `matchAlphabet`.
        static func matchCode(_ code: Code, chromeKey: Data, phoneKey: Data) -> String {
            let mac = [UInt8](hmac(code.secret, matchLabel, chromeKey + phoneKey + Data(code.lookup.utf8)))
            return String((0..<4).map { i in matchAlphabet[Int(UInt16(mac[2 * i]) << 8 | UInt16(mac[2 * i + 1])) % matchAlphabet.count] })
        }
    }
}
