import Foundation

/// tafs cloud's served words (`GET /v1/app/words`, docs/languages.md) laid over this build's own lines: for each served key,
/// the line the app shows in place of its catalog's, or nothing, and the catalog's stands. A line is taken only where
/// `ServedWords` says the build's own line allows it, and only for a plain line: a count keeps the build's plural forms. A
/// held key never takes one, by this build's own list (`words_values.json`, from `app/strings/held.json` when it was built),
/// whatever the pack says.
enum ServedOverlay {
    /// What this build says about its lines: each formatted key's values in its catalog entry's order, the held keys, and every
    /// plain line's key: the only entries a served line may stand for. A key outside it (the catalog's `_plural` and
    /// `_language`) never takes one.
    struct Build: Equatable {
        var values: [String: [String]]
        var held: Set<String>
        var plain: Set<String>

        /// `words_values.json`, as app/strings/generate.py writes it; nil when it isn't that.
        static func parse(_ data: Data) -> Build? {
            guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let values = root["values"] as? [String: [String]],
                  let held = root["held"] as? [String], let plain = root["plain"] as? [String] else { return nil }
            return Build(values: values, held: Set(held), plain: Set(plain))
        }

        /// The table this build ships, beside its catalog; nil when the bundle has none (a target without it).
        static let shipped: Build? = Bundle.main.url(forResource: "words_values", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }.flatMap(parse)
    }

    /// One language's pack, as tafs cloud answers it: its language, its version (the `ETag`), and its lines by key.
    struct Pack {
        var lang: String
        var version: String
        var lines: [String: Any]

        /// The answer's body, or nil when it isn't a pack for `lang`: the build's own lines stand.
        static func parse(_ data: Data, lang: String) -> Pack? {
            guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let sent = root["lang"] as? String, let version = root["version"] as? String, !version.isEmpty,
                  let lines = root["lines"] as? [String: Any],
                  sent.caseInsensitiveCompare(lang) == .orderedSame else { return nil }
            return Pack(lang: sent, version: version, lines: lines)
        }
    }

    private static let placeholder = try! NSRegularExpression(pattern: #"\{([a-z][a-z0-9_]*)(?:\|(possessive|this|This))?\}"#)
    /// A catalog entry's `%N$@`.
    private static let position = try! NSRegularExpression(pattern: #"%(\d+)\$@"#)

    /// `text` with each match of `re` replaced by `with`, or nil when `with` gives nil for any.
    private static func replacing(_ re: NSRegularExpression, in text: String, with: (NSTextCheckingResult, NSString) -> String?) -> String? {
        let ns = text as NSString
        var out = ""
        var at = 0
        for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            guard let swap = with(m, ns) else { return nil }
            out += ns.substring(with: NSRange(location: at, length: m.range.location - at)) + swap
            at = m.range.location + m.range.length
        }
        return out + ns.substring(from: at)
    }

    /// A catalog line as app/strings writes it: each `%N$@` back to the value it stands for (`{name}`, `{name|this}`), and a
    /// formatted line's `%%` back to `%`. A line with no values is as it is. Nil when a position has no value in `values`.
    static func asWritten(_ entry: String, values: [String]?) -> String? {
        guard let values else { return entry }
        let named = replacing(position, in: entry) { m, ns in
            guard let at = Int(ns.substring(with: m.range(at: 1))), at >= 1, at <= values.count else { return nil }
            return "{\(values[at - 1])}"
        }
        return named?.replacingOccurrences(of: "%%", with: "%")
    }

    /// A served line as this build's catalog writes it: a formatted line's `%` doubled, then each `{name}` as `%N$@` by its
    /// place in `values`. A line with no values is as it is. Nil when a placeholder isn't one of them.
    static func asEntry(_ written: String, values: [String]?) -> String? {
        guard let values else { return written }
        return replacing(placeholder, in: written.replacingOccurrences(of: "%", with: "%%")) { m, ns in
            let token = ns.substring(with: m.range)
            guard let at = values.firstIndex(of: String(token.dropFirst().dropLast())) else { return nil }
            return "%\(at + 1)$@"
        }
    }

    /// The lines to show, by key, as the catalog writes them: each served key that is one of this build's plain lines, that
    /// isn't held here, and that `ServedWords.usable` takes against the build's own line (`built`, the catalog's entry). Every
    /// other key keeps the build's line, and so does one the pack writes exactly as the build does.
    static func lines(_ pack: Pack, build: Build, built: (String) -> String) -> [String: String] {
        var out: [String: String] = [:]
        for (key, sent) in pack.lines where build.plain.contains(key) && !build.held.contains(key) {
            guard let text = sent as? String else { continue }
            let values = build.values[key]
            let entry = built(key)
            // A key the catalog lacks answers with the key itself: nothing of the build's to check against.
            guard entry != key, let own = asWritten(entry, values: values), text != own,
                  ServedWords.usable(built: .plain(own), served: text),
                  let served = asEntry(text, values: values) else { continue }
            out[key] = served
        }
        return out
    }
}
