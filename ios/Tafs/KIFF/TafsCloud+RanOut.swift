import Foundation

/// A question that ran out, as Home lists it for Needs you (`ran_out` on `GET /v1/home?can=ran_out`, docs/api.md "A question
/// that ran out"): a call KIFF held whose person didn't answer in time, closed by KIFF with nothing done. Drawn as what the
/// question showed, under the app's own "Nothing was paid." or "Nothing was done.", and never as something about to happen.
/// One that doesn't read whole is left out, never the list with it.
struct RanOut: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let taf: Taf
    /// The call by its name, in KIFF's words.
    let title: String
    /// KIFF's own words for how much, where it held a sum; nil where it didn't.
    let amount: String?
    /// What the taf said the call was for, drawn as the taf's; nil where it said nothing.
    let about: String?
    let asked: Date
    let ranOut: Date
    /// Which line says what didn't happen: a call that moves money, "Nothing was paid."; any other, "Nothing was done.".
    let nothing: Nothing

    enum Nothing: String, Decodable, Sendable { case paid, done }

    struct Taf: Decodable, Equatable, Sendable {
        let id: String
        let name: String
    }

    enum CodingKeys: String, CodingKey { case id, taf, title, amount, about, asked, ranOut = "ran_out", nothing }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try Self.text(c, .id)
        taf = try c.decode(Taf.self, forKey: .taf)
        guard !taf.id.isEmpty, !taf.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .taf, in: c, debugDescription: "no taf")
        }
        title = try Self.text(c, .title)
        amount = Self.optionalText(c, .amount)
        about = Self.optionalText(c, .about)
        asked = try Self.date(c, .asked)
        ranOut = try Self.date(c, .ranOut)
        // A word this app doesn't know yet keeps the row: "Nothing was done." is true of any question that ran out.
        nothing = (try? c.decode(String.self, forKey: .nothing)).flatMap(Nothing.init(rawValue:)) ?? .done
    }

    private static func text(_ c: KeyedDecodingContainer<CodingKeys>, _ key: CodingKeys) throws -> String {
        let s = try c.decode(String.self, forKey: key)
        guard !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: key, in: c, debugDescription: "blank")
        }
        return s
    }

    private static func optionalText(_ c: KeyedDecodingContainer<CodingKeys>, _ key: CodingKeys) -> String? {
        let s = (try? c.decodeIfPresent(String.self, forKey: key)) ?? nil
        return s.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
    }

    private static func date(_ c: KeyedDecodingContainer<CodingKeys>, _ key: CodingKeys) throws -> Date {
        let s = try c.decode(String.self, forKey: key)
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = iso.date(from: s) { return d }
        iso.formatOptions = [.withInternetDateTime]
        guard let d = iso.date(from: s) else {
            throw DecodingError.dataCorruptedError(forKey: key, in: c, debugDescription: "not a time")
        }
        return d
    }
}

/// Home's questions that ran out, each read on its own, each once by its id.
struct RanOuts: Decodable, Equatable, Sendable {
    var items: [RanOut]
    init(_ items: [RanOut]) { self.items = items }
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        var seen = Set<String>()
        items = ((try? c.decode([LenientItem<RanOut>].self)) ?? []).compactMap(\.value).filter { seen.insert($0.id).inserted }
    }
}

/// `ran_out_unread`: tafs cloud couldn't read them, which is never the same as none. Anything but `true` is false, so a value of
/// another shape never fails Home.
struct RanOutUnread: Decodable, Equatable, Sendable {
    let value: Bool
    init(_ value: Bool) { self.value = value }
    init(from decoder: Decoder) throws {
        value = ((try? decoder.singleValueContainer().decode(Bool.self)) ?? false)
    }
}

extension TafsCloud {
    /// Do it now (`POST /v1/tafs/{taf}/holds/{id}/again`): the person's own message to that taf, in a chat of its own, to do
    /// that one piece of work with what's true now. It answers nothing and approves nothing: KIFF decides each call anew.
    struct RanOutAgain: Decodable, Equatable, Sendable {
        let session: String
        let run: String?
    }

    func ranOutAgain(taf: String, id: String) async throws -> RanOutAgain {
        try await send("POST", "/v1/tafs/\(escaped(taf))/holds/\(escaped(id))/again", body: [String: String]())
    }

    /// Leave it (`POST …/leave`): the question is set aside, once for the whole account.
    func ranOutLeave(taf: String, id: String) async throws {
        struct Left: Decodable { let left: Bool? }
        let _: Left = try await send("POST", "/v1/tafs/\(escaped(taf))/holds/\(escaped(id))/leave", body: [String: String]())
    }
}
