import Foundation

/// An app a taf uses whose sign-in ended, as Home lists it for Needs you (`reconnects` on `GET /v1/home?can=reconnect`,
/// docs/api.md): the brief's urgent "Sign in again" with its own row. Every word is tafs cloud's; one that doesn't read
/// whole is left out, never the list with it.
struct Reconnect: Decodable, Equatable, Identifiable, Sendable {
    /// The brief decision's own id (`connection:<taf>:<vendor>`).
    let id: String
    let taf: Taf
    let vendor: String
    /// The Connect apps entry its sign-in starts from; nil when tafs cloud names none, and Connect apps opens instead.
    let entry: String?
    /// This taf's own signed-out grant, when tafs cloud names it: Sign in again starts only that one, never another taf's
    /// on the same app (`AppModel.startsReconnect`). Nil when none is named.
    let grant: String?
    let words: Words

    struct Taf: Decodable, Equatable, Sendable {
        let id: String
        let name: String
    }

    struct Words: Decodable, Equatable, Sendable {
        let title: String
        let line: String
        let signIn: String
        enum CodingKeys: String, CodingKey { case title, line, signIn = "sign_in" }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            title = try Reconnect.text(c, .title)
            line = try Reconnect.text(c, .line)
            signIn = try Reconnect.text(c, .signIn)
        }
    }

    enum CodingKeys: String, CodingKey { case kind, id, taf, vendor, entry, grant, words }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard try c.decode(String.self, forKey: .kind) == "reconnect" else {
            throw DecodingError.dataCorruptedError(forKey: .kind, in: c, debugDescription: "not a reconnect")
        }
        id = try Self.text(c, .id)
        taf = try c.decode(Taf.self, forKey: .taf)
        guard !taf.id.isEmpty else { throw DecodingError.dataCorruptedError(forKey: .taf, in: c, debugDescription: "no taf") }
        vendor = try Self.text(c, .vendor)
        let raw = (try? c.decodeIfPresent(String.self, forKey: .entry)) ?? nil
        entry = raw.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        let named = (try? c.decodeIfPresent(String.self, forKey: .grant)) ?? nil
        grant = named.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        words = try c.decode(Words.self, forKey: .words)
    }

    /// A line that's text and not blank, else the item doesn't read.
    fileprivate static func text<K: CodingKey>(_ c: KeyedDecodingContainer<K>, _ key: K) throws -> String {
        let s = try c.decode(String.self, forKey: key)
        guard !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: key, in: c, debugDescription: "blank")
        }
        return s
    }
}

/// Home's reconnects, each read on its own.
struct Reconnects: Decodable, Equatable, Sendable {
    var items: [Reconnect]
    init(_ items: [Reconnect]) { self.items = items }
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        // Each once, by its id (the first served), so one connection is never two rows.
        var seen = Set<String>()
        items = ((try? c.decode([LenientItem<Reconnect>].self)) ?? []).compactMap(\.value).filter { seen.insert($0.id).inserted }
    }
}
