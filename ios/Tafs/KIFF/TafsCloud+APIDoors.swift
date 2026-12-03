import Foundation

/// A door "From another application" (`api`): a company's own software handing a taf work over the API, by a key the owner
/// makes on the phone (docs/doors.md). Its keys are made, revoked and its door opened again only with the owner's signature:
/// `kiff.request.v1` over the method, path and raw body, after Face ID or the fingerprint, as a taf's removal is signed.
/// Pausing it needs none: stopping is always safe. Offered where tafs cloud offers it (`TAFS_API_DOORS`, per account): Coach
/// drafts a door, and an account holds one, only there, so the app draws what it's given and has no switch of its own.

extension TafsCloud {
    /// A key as tafs cloud makes it: shown in this one answer only, never again.
    struct IssuedKey: Decodable, Equatable {
        let id: String
        let key: String
        let last4: String
        let madeAt: String

        enum CodingKeys: String, CodingKey { case id, key, last4, madeAt = "made_at" }
    }

    /// The path of a taf's door, as it's sent and as it's signed.
    func doorPath(_ taf: String, door: String) -> String { "/v1/tafs/\(escaped(taf))/doors/\(escaped(door))" }
    /// Its keys, as sent and signed.
    func doorKeysPath(_ taf: String, door: String) -> String { doorPath(taf, door: door) + "/keys" }
    /// One key, as sent and signed.
    func doorKeyPath(_ taf: String, door: String, key: String) -> String { doorKeysPath(taf, door: door) + "/\(escaped(key))" }

    /// A JSON object of the given string fields, in this order: the exact bytes that are signed and sent.
    nonisolated static func signedBody(_ fields: [(String, String)]) -> Data {
        func quoted(_ s: String) -> String {
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.withoutEscapingSlashes]
            return (try? encoder.encode(s)).map { String(decoding: $0, as: UTF8.self) } ?? "\"\""
        }
        return Data(("{" + fields.map { "\(quoted($0.0)):\(quoted($0.1))" }.joined(separator: ",") + "}").utf8)
    }

    /// New key's body: its name.
    nonisolated static func newKeyBody(name: String) -> Data { signedBody([("name", name)]) }
    /// Opening a paused door again: the one change to a door that's signed.
    nonisolated static let reopenBody = Data(#"{"open":true}"#.utf8)

    /// Makes a door's new key (at most two live). `signature` is the `KIFF-Device-Signature` made over `newKeyBody`'s bytes.
    func newKey(_ taf: String, door: String, body: Data, signature: String) async throws -> IssuedKey {
        let data = try await sendData("POST", doorKeysPath(taf, door: door), body: KIFFClient.RawJSON(data: body),
                                      headers: ["KIFF-Device-Signature": signature])
        return try KIFFClient.decoder.decode(IssuedKey.self, from: data)
    }

    /// Revokes a door's key: its next request is 404. Signed over the DELETE and its empty body.
    func revokeKey(_ taf: String, door: String, key: String, signature: String) async throws {
        _ = try await sendData("DELETE", doorKeyPath(taf, door: door, key: key), body: Optional<[String: String]>.none,
                               headers: ["KIFF-Device-Signature": signature])
    }

    /// Removes an `api` door, signed over the DELETE and its empty body: its keys go with it.
    func removeAPIDoor(_ taf: String, door: String, signature: String) async throws {
        _ = try await sendData("DELETE", doorPath(taf, door: door), body: Optional<[String: String]>.none,
                               headers: ["KIFF-Device-Signature": signature])
    }

    /// Opens a paused door again, signed: it re-admits a caller the owner may have paused for misuse.
    func reopenDoor(_ taf: String, door: String, signature: String) async throws -> Door {
        struct Answer: Decodable { let door: Door }
        let data = try await sendData("PATCH", doorPath(taf, door: door), body: KIFFClient.RawJSON(data: Self.reopenBody),
                                      headers: ["KIFF-Device-Signature": signature])
        return try KIFFClient.decoder.decode(Answer.self, from: data).door
    }
}

// MARK: Coach's drafted door, approved signed

extension TafsCloud {
    /// The door Coach drafted for a taf (`GET /v1/tafs/{id}/doors/drafts/{draft}`, `contracts/doors-api-draft.json`), as the
    /// owner approves it. What's drawn is read from `body`, the bytes the phone signs and sends, never from a copy beside it,
    /// so the owner approves exactly what they see.
    struct DoorDraft: Equatable {
        /// One field the application sends: its name, its type, a string's most characters, and an enum's values.
        struct Field: Equatable {
            let name: String
            let type: String
            var max: Int? = nil
            var values: [String]? = nil
        }

        /// The application's name, the fields it sends, what the taf does with them, what it gets back, and whether the
        /// taf may answer in its own words.
        struct Draft: Equatable {
            let name: String
            let fields: [Field]
            let job: String
            let outcomes: [String]
            let text: Bool
        }

        let id: String
        let draft: Draft
        /// `body` in its canonical form (RFC 8785): what's signed, and the same bytes sent to `POST …/doors`.
        let body: Data

        /// The keys the card draws, and so the only ones a signed `body` may carry (vectors/door-draft-keys.json, every
        /// app alike): what's signed is what's shown.
        static let bodyKeys: Set<String> = ["kind", "draft_id", "draft"]
        static let draftKeys: Set<String> = ["name", "fields", "job", "outcomes", "text"]
        static let fieldKeys: Set<String> = ["name", "type", "max", "values"]
        static let fieldTypes: Set<String> = ["string", "number", "boolean", "enum"]

        /// Read from tafs cloud's answer; nil for one with no draft, a draft with no name or job, or a `body` the card
        /// can't draw whole: a key it doesn't draw, in the body, the draft or a field; a field it can't read; outcomes
        /// that aren't text. The signature covers the whole `body`, so nothing in it is left undrawn: no Approve.
        static func read(_ data: Data) throws -> DoorDraft? {
            let answer = try JCS.parse(data)
            guard let id = answer["draft_id"]?.string, let bodyValue = answer["body"],
                  case .object(let bodyObject) = bodyValue, bodyValue["kind"]?.string == "api",
                  let draftValue = bodyValue["draft"], case .object(let draftObject) = draftValue,
                  Set(bodyObject.keys).isSubset(of: bodyKeys), Set(draftObject.keys).isSubset(of: draftKeys) else { return nil }
            // The signed body names the one draft tafs cloud keeps (#1494): never another's.
            if let named = bodyObject["draft_id"], named.string != id { return nil }
            // What's drawn holds no hidden character: a control or format character, or a line or paragraph separator,
            // could draw something else than what's signed (a second line that looks like the Card's own, a reversed word).
            guard drawable(draftObject["name"]?.string), drawable(draftObject["job"]?.string) else { return nil }
            let name = draftObject["name"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let job = draftObject["job"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            // Each must draw as something: a name of only a variation selector, a combining mark or the joiners draws blank.
            guard draws(name), draws(job) else { return nil }
            var fields: [Field] = []
            if let listed = draftObject["fields"] {
                guard let items = listed.array else { return nil }
                for item in items {
                    guard let field = Self.field(item) else { return nil }
                    fields.append(field)
                }
            }
            var outcomes: [String] = []
            if let listed = draftObject["outcomes"] {
                guard let items = listed.array else { return nil }
                for item in items {
                    guard let outcome = item.string, drawable(outcome) else { return nil }
                    outcomes.append(outcome)
                }
            }
            var text = false
            if let given = draftObject["text"] {
                guard case .bool(let b) = given else { return nil }
                text = b
            }
            return DoorDraft(id: id, draft: Draft(name: name, fields: fields, job: job, outcomes: outcomes, text: text),
                             body: try JCS.canonical(bodyValue))
        }

        /// Whether text can be drawn as it's signed (vectors/door-draft-keys.json): no control character (Cc, a line
        /// feed included), no format character (Cf, a tag one too) but the zero-width joiner and non-joiner that emoji and
        /// scripts such as Persian need (U+200D, U+200C), no line or paragraph separator (Zl, Zp), no private-use character
        /// (Co), which a font can draw as anything, and no code point this Unicode doesn't assign (Cn, a noncharacter
        /// included), which this device can't know how to draw. Nor the letters that draw as blank space, wherever they
        /// stand (`blank`), so a name of only them isn't a name. A lone surrogate (Cs) never reaches here: the answer
        /// doesn't read as JSON. Text that isn't there passes: whether it must be is decided apart.
        static func drawable(_ text: String?) -> Bool {
            guard let text else { return true }
            return !text.unicodeScalars.contains { scalar in
                if blank.contains(scalar.value) { return true }
                switch scalar.properties.generalCategory {
                case .control, .lineSeparator, .paragraphSeparator, .privateUse, .surrogate, .unassigned: return true
                case .format: return scalar.value != 0x200C && scalar.value != 0x200D
                default: return false
                }
            }
        }

        /// Whether text has a character that draws as something: a letter, a digit, a symbol or punctuation (Unicode L, N,
        /// S, P), as tafs cloud's `DRAWS`. Empty text has none.
        static func draws(_ text: String) -> Bool {
            text.unicodeScalars.contains { scalar in
                switch scalar.properties.generalCategory {
                case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
                     .decimalNumber, .letterNumber, .otherNumber,
                     .mathSymbol, .currencySymbol, .modifierSymbol, .otherSymbol,
                     .connectorPunctuation, .dashPunctuation, .openPunctuation, .closePunctuation,
                     .initialPunctuation, .finalPunctuation, .otherPunctuation: return true
                default: return false
                }
            }
        }

        /// Text as it draws beside other text: without the joiners and the variation selectors (U+200C, U+200D,
        /// U+180B–U+180F, U+FE00–U+FE0F, U+E0100–U+E01EF), trimmed, as tafs cloud's `UNSEEN`.
        static func seen(_ text: String) -> String {
            var kept = String.UnicodeScalarView()
            for s in text.unicodeScalars {
                let v = s.value
                if v == 0x200C || v == 0x200D || (0x180B...0x180F).contains(v) || (0xFE00...0xFE0F).contains(v) || (0xE0100...0xE01EF).contains(v) { continue }
                kept.append(s)
            }
            // In NFKC, so one text in two spellings (a letter with its accent or the letter and a combining accent, a ligature
            // or its letters, a fullwidth letter or its own) is one.
            return String(kept).precomposedStringWithCompatibilityMapping.trimmingCharacters(in: .whitespacesAndNewlines)
        }

        /// Letters that draw as blank space: the Hangul fillers (U+115F, U+1160, U+3164, U+FFA0), the Khmer invisible
        /// vowels (U+17B4, U+17B5), the braille blank (U+2800) and the combining grapheme joiner (U+034F), as tafs cloud's `HIDDEN` refuses them.
        static let blank: Set<UInt32> = [0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x2800, 0x3164, 0xFFA0]

        /// One field, read whole, or nil: a name and a known type; `max` a string's positive whole number of characters,
        /// and `values` an enum's list of text, never empty, each only on its own type.
        private static func field(_ value: JCS.Value) -> Field? {
            guard case .object(let o) = value, Set(o.keys).isSubset(of: fieldKeys),
                  let name = o["name"]?.string, !name.isEmpty, drawable(name), let type = o["type"]?.string, fieldTypes.contains(type) else { return nil }
            var field = Field(name: name, type: type)
            if let given = o["max"] {
                guard type == "string", case .number(let n) = given, let max = Int(n), max > 0 else { return nil }
                field.max = max
            }
            if let given = o["values"] {
                guard type == "enum", let items = given.array else { return nil }
                var values: [String] = []
                for item in items {
                    // Each value draws as something, and no two draw the same once what draws nothing is left out.
                    guard let v = item.string, drawable(v), draws(v) else { return nil }
                    values.append(v)
                }
                guard !values.isEmpty, Set(values.map(seen)).count == values.count else { return nil }
                field.values = values
            } else if type == "enum" {
                return nil
            }
            return field
        }
    }

    /// A taf's doors, as approving a draft posts to them.
    func doorsPath(_ taf: String) -> String { "/v1/tafs/\(escaped(taf))/doors" }
    /// One of its drafts, as read.
    func doorDraftPath(_ taf: String, draft: String) -> String { doorsPath(taf) + "/drafts/\(escaped(draft))" }

    /// Reads a draft Coach made; nil when tafs cloud's answer holds none the app can draw.
    func doorDraft(_ taf: String, draft: String) async throws -> DoorDraft? {
        try DoorDraft.read(try await sendData("GET", doorDraftPath(taf, draft: draft), body: Optional<[String: String]>.none))
    }

    /// The door the approval opened, and its first key, shown in this one answer only.
    struct AddedAPIDoor: Decodable {
        let door: Door
        let key: IssuedKey
    }

    /// Approves Coach's draft: `sign` makes the `KIFF-Device-Signature` over `POST`, the doors' path and the draft's exact
    /// `body` bytes (Face ID or Touch ID), and those same bytes are sent. A cancelled signature sends nothing.
    func approveDoorDraft(_ taf: String, draft: DoorDraft,
                          sign: (_ method: String, _ path: String, _ body: Data) async throws -> String) async throws -> AddedAPIDoor {
        let path = doorsPath(taf)
        let signature = try await sign("POST", path, draft.body)
        let data = try await sendData("POST", path, body: KIFFClient.RawJSON(data: draft.body), headers: ["KIFF-Device-Signature": signature])
        return try KIFFClient.decoder.decode(AddedAPIDoor.self, from: data)
    }
}
