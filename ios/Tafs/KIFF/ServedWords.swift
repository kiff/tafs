import Foundation

/// Whether an app shows a served words line (tafs cloud's `GET /v1/app/words`) in place of its build's own line for the
/// same key, by the rules of `app/strings/served.py` and its vector, `vectors/served-words.json`, the same in every app.
/// A served line is shown only when all of these hold; otherwise the build's own line stays, for that key alone:
/// - the key is in the build, and isn't held (`app/strings/held.json`);
/// - it has the build's shape: a plain line for a plain line, a count with exactly the build's plural forms;
/// - each form has the build's placeholders, token for token, modifier included, in any order;
/// - it has something to show: not empty, nor only white space and format characters;
/// - it has no control, format, direction or line-separator character the build's form doesn't have;
/// - it has no link or markup the build's form doesn't have: a markdown link, a tag, an entity;
/// - it has no web address, domain, e-mail address or phone number the build's form doesn't have.
/// Plain Foundation, so the Mac's Core compiles this file as it is.
enum ServedWords {
    /// A build's line: plain, or a count's plural forms by name.
    enum Line: Equatable {
        case plain(String)
        case count([String: String])
    }

    /// Whether `served` (as JSON decoded it: a string, a dictionary of strings, or anything else) stands for `built`.
    static func usable(built: Line?, served: Any?, held: Bool = false) -> Bool {
        guard let built, !held else { return false }
        switch built {
        case .plain(let own):
            guard let line = served as? String else { return false }
            return formUsable(own, line)
        case .count(let own):
            guard let forms = served as? [String: Any], Set(forms.keys) == Set(own.keys) else { return false }
            return own.allSatisfy { name, line in (forms[name] as? String).map { formUsable(line, $0) } ?? false }
        }
    }

    /// Whether a key is held: in a held file, under a held prefix, or held by name (`held.json`'s `files`, `prefixes`,
    /// `keys`).
    static func held(_ key: String, files: [String], prefixes: [String], keys: [String]) -> Bool {
        let file = key.split(separator: ".", maxSplits: 1).first.map(String.init) ?? key
        return files.contains(file) || prefixes.contains { key.hasPrefix($0) } || keys.contains(key)
    }

    static func formUsable(_ built: String, _ served: String) -> Bool {
        guard shows(served) else { return false }
        guard matches(placeholder, in: served).sorted() == matches(placeholder, in: built).sorted() else { return false }
        guard hidden(served).isSubset(of: hidden(built)) else { return false }
        return links(served).isSubset(of: links(built))
    }

    private static func isHidden(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.properties.generalCategory {
        case .control, .format, .lineSeparator, .paragraphSeparator: return true
        default: return false
        }
    }

    /// The characters a line holds that don't show as text.
    private static func hidden(_ text: String) -> Set<Unicode.Scalar> { Set(text.unicodeScalars.filter(isHidden)) }

    private static func shows(_ text: String) -> Bool {
        text.unicodeScalars.contains { !$0.properties.isWhitespace && !isHidden($0) }
    }

    private static func regex(_ pattern: String, caseless: Bool = false) -> NSRegularExpression {
        // The patterns are constants, checked by the vector's cases.
        try! NSRegularExpression(pattern: pattern, options: caseless ? [.caseInsensitive] : [])
    }

    private static let placeholder = regex(#"\{[^{}]*\}"#)
    private static let markup = regex(#"\[[^\]]*\]\([^)]*\)|<\s*/?\s*[A-Za-z!][^>]*>?|&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);"#)
    private static let email = regex(#"[^\s@<>()\[\]]+@[^\s@<>()\[\]]+\.[^\s@<>()\[\]]+"#)
    private static let url = regex(#"(?:[A-Za-z][A-Za-z0-9+.-]*://|www\.)[^\s<>()\[\]]+"#, caseless: true)
    private static let domain = regex(#"(?<![\w@.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![\w@-])"#)
    private static let phone = regex(#"\+?\d(?:[\s().-]*\d){6,}"#)

    private static func matches(_ re: NSRegularExpression, in text: String) -> [String] {
        let ns = text as NSString
        return re.matches(in: text, range: NSRange(location: 0, length: ns.length)).map { ns.substring(with: $0.range) }
    }

    private static func replacing(_ re: NSRegularExpression, in text: String) -> String {
        re.stringByReplacingMatches(in: text, range: NSRange(location: 0, length: (text as NSString).length), withTemplate: " ")
    }

    /// What could take a person somewhere: markup, web and e-mail addresses, domains, and phone numbers (digits only).
    private static func links(_ text: String) -> Set<String> {
        var found = Set(matches(markup, in: text)).union(matches(url, in: text)).union(matches(email, in: text))
        let bare = replacing(email, in: replacing(url, in: text))
        found.formUnion(matches(domain, in: bare).map { $0.lowercased() })
        found.formUnion(matches(phone, in: bare).map { "tel:" + $0.filter(\.isNumber) })
        return found
    }
}
