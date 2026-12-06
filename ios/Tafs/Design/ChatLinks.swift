import SwiftUI

/// Links in an answer, a taf's or Coach's, as the chat draws them (docs/chat.md, "Links in an answer"). A link's words and
/// its address can both come from a page the taf read, so neither is trusted:
/// - **Drawn:** a bare `https://…` address becomes a link too. One whose words are its own address is shown readable: the
///   host first, the path percent-decoded, the query as "?…", at most `cap` characters (`shown`). Words that look like
///   another site's address get the real site after them, in brackets.
/// - **Carried:** every link in an answer carries `scheme` with its address sealed inside, never the address itself
///   (`sealed`). So the system has nothing to preview, prefetch or open on a long-press, and a tap reaches `PageLinkGuard`
///   alone, which unseals it and asks.
/// - **Opened:** only a clean `https` address (`PageLinks.opens`) with no user or password in it and no host of tafs' own
///   (`opens`), exactly as written, in the system browser.
enum ChatLinks {
    /// The scheme a drawn link carries. No app answers it, so a way around `openURL` opens nothing.
    static let scheme = "x-tafs-answer-link"
    /// tafs' own schemes, and its services' domains, subdomains included: its associated domain (KIFF's), and the hosts the
    /// app talks to for tafs cloud (its stream's too) and planque. A link to one opens tafs itself, or acts on the owner's
    /// account in a browser (a sign-in or approval link), so a page can't hand one over.
    static let ownSchemes: Set<String> = ["tafs"]
    static var ownDomains: [String] {
        ["kiff.dev"] + [TafsCloud.defaultURL, TafsCloud.defaultStreamURL, PlanqueClient.defaultURL].compactMap { $0.host?.lowercased() }
    }
    /// The most characters a link's address shows in the chat.
    static let cap = 64

    /// Why a link doesn't open, or nil when it does.
    enum Refusal: Equatable {
        /// Not a clean `https` address, one with a user or password in it, or one whose host holds a code point a browser
        /// drops (`hidesCodePoints`).
        case notSecure
        /// tafs' own scheme or one of its domains.
        case own
    }

    static func refusal(_ url: URL) -> Refusal? {
        if isOwn(url) { return .own }
        guard PageLinks.opens(url), url.user == nil, url.password == nil, !hidesCodePoints(url) else { return .notSecure }
        return nil
    }

    /// Whether the host holds a default-ignorable code point, as written or decoded: one a browser's host parsing drops (a
    /// combining grapheme joiner, a variation selector, a Hangul filler, and the format ones `PageLinks.opens` already
    /// refuses). A real site never needs one, so the address may read as one site and open another.
    static func hidesCodePoints(_ url: URL) -> Bool {
        // The host as written, escapes and all: `url.host` decodes it, and gives nil for one that doesn't decode.
        guard var host = url.host(percentEncoded: true), !host.isEmpty else { return false }
        while true {
            if host.unicodeScalars.contains(where: { $0.properties.isDefaultIgnorableCodePoint }) { return true }
            // An escape that doesn't decode hides whatever is behind it: refused, never read as clean.
            guard let decoded = host.removingPercentEncoding else { return true }
            guard decoded != host else { return false }
            host = decoded
        }
    }

    static func opens(_ url: URL) -> Bool { refusal(url) == nil }

    static func isOwn(_ url: URL) -> Bool {
        if let s = url.scheme?.lowercased(), ownSchemes.contains(s) { return true }
        // As written: `comparable` decodes it, and `url.host` is nil for a host that doesn't decode.
        guard let raw = url.host(percentEncoded: true), !raw.isEmpty else { return false }
        let host = comparable(raw)
        return ownDomains.contains { host == $0 || host.hasSuffix("." + $0) }
    }

    /// A host as a browser would resolve it, for comparing: percent-escapes decoded (`planque%2Ekiff%2Edev`), compatibility
    /// forms folded (fullwidth `ｋｉｆｆ`), the code points a browser's host parsing drops taken out (a soft hyphen, a
    /// zero-width space, a word joiner, a byte-order mark, a grapheme joiner: Unicode's default-ignorable ones), the other
    /// full stops a browser reads as dots (`。`, `．`, `｡`) made dots, lowercased, with no dot at either end (`KIFF.DEV.`).
    static func comparable(_ raw: String) -> String {
        var host = raw
        // Decoded until nothing changes, so a double-encoded escape (`%252E`) can't wait for a second decode elsewhere.
        while let decoded = host.removingPercentEncoding, decoded != host { host = decoded }
        host = host.precomposedStringWithCompatibilityMapping
        host = String(String.UnicodeScalarView(host.unicodeScalars.filter { !$0.properties.isDefaultIgnorableCodePoint }))
        host = host
            .replacingOccurrences(of: "\u{3002}", with: ".")
            .replacingOccurrences(of: "\u{FF0E}", with: ".")
            .replacingOccurrences(of: "\u{FF61}", with: ".")
            .lowercased()
        return host.trimmingCharacters(in: CharacterSet(charactersIn: "."))
    }

    // MARK: Sealed

    /// The link a drawn answer carries for `url`: `scheme`, then the address as unpadded base64url.
    static func sealed(_ url: URL) -> URL {
        let code = Data(url.absoluteString.utf8).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        return URL(string: "\(scheme):\(code)") ?? URL(string: "\(scheme):")!
    }

    /// The address a sealed link carries, or nil for any other link.
    static func unsealed(_ link: URL) -> URL? {
        guard link.scheme?.lowercased() == scheme else { return nil }
        let text = link.absoluteString
        guard let colon = text.firstIndex(of: ":") else { return nil }
        var code = String(text[text.index(after: colon)...])
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        while code.count % 4 != 0 { code += "=" }
        guard let data = Data(base64Encoded: code), let address = String(data: data, encoding: .utf8) else { return nil }
        return URL(string: address)
    }

    // MARK: Shown

    /// The host as the chat and the question show it: ASCII, a label that mixes scripts in punycode, no "www.".
    static func host(_ url: URL) -> String? {
        guard let encoded = url.host?.lowercased(), !encoded.isEmpty else { return nil }
        let raw = encoded.removingPercentEncoding ?? encoded
        let labels = raw.split(separator: ".", omittingEmptySubsequences: false).map { label -> String in
            let s = String(label)
            return s.unicodeScalars.allSatisfy(\.isASCII) || singleScript(s) ? s : "xn--" + (Punycode.encode(s) ?? s)
        }
        let host = labels.joined(separator: ".")
        return host.hasPrefix("www.") && host.count > 4 ? String(host.dropFirst(4)) : host
    }

    /// The part of a host someone registered, which is what the owner should read: its last two labels, or three under a
    /// country's second level (`shop.co.uk`) or a host anyone can publish under (`someone.github.io`). An IP address is itself.
    static func registrable(_ host: String) -> String {
        let labels = host.split(separator: ".").map(String.init)
        guard labels.count > 2, !labels.allSatisfy({ Int($0) != nil }) else { return host }
        let secondLevels: Set<String> = ["co", "com", "net", "org", "gov", "edu", "ac", "or", "ne", "go", "gob", "nic", "ltd", "plc", "mil"]
        let n = labels.count
        let shared = sharedSuffixes.contains(labels.suffix(2).joined(separator: "."))
        let take = shared || (labels[n - 1].count == 2 && secondLevels.contains(labels[n - 2])) ? 3 : 2
        return labels.suffix(take).joined(separator: ".")
    }

    /// Hosts under which anyone can publish their own site, so the site is the label before them.
    static let sharedSuffixes: Set<String> = [
        "github.io", "gitlab.io", "netlify.app", "vercel.app", "pages.dev", "workers.dev", "web.app", "firebaseapp.com",
        "herokuapp.com", "appspot.com", "blogspot.com", "azurewebsites.net", "cloudfront.net", "amazonaws.com", "glitch.me",
        "onrender.com", "fly.dev", "ngrok.io", "ngrok-free.app", "wordpress.com", "wixsite.com", "myshopify.com",
    ]

    /// A link's address as the chat shows it: the host first, then the path percent-decoded, "?…" for a query, at most
    /// `cap` characters. Display only: what opens is the address as written.
    static func shown(_ url: URL) -> String {
        var out = host(url) ?? url.absoluteString
        var path = url.path
        if path.hasSuffix("/") { path.removeLast() }
        out += path
        if url.query != nil { out += "?…" }
        let hidden: [Unicode.GeneralCategory] = [.control, .format, .lineSeparator, .paragraphSeparator]
        out = Words.withoutDirection(out).filter { c in !c.unicodeScalars.contains { hidden.contains($0.properties.generalCategory) } }
        return out.count > cap ? String(out.prefix(cap - 1)) + "…" : out
    }

    /// Words that read as an address or a host (`otto.de`, `https://otto.de/x`), and the host they name. A character the
    /// reader can't see (a default-ignorable code point, a format character, a control that isn't a space) is left out
    /// first, so it can't stop the host being read and the real site's note with it: `paypal<soft hyphen>.com` names
    /// paypal.com.
    static func namedHost(_ words: String) -> String? {
        let seen = String(String.UnicodeScalarView(words.unicodeScalars.filter { s in
            let p = s.properties
            return !p.isDefaultIgnorableCodePoint && p.generalCategory != .format && !(p.generalCategory == .control && !p.isWhitespace)
        }))
        let w = seen.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard let m = MarkdownBlock.groups(w, #"^(?:[a-z][a-z0-9+.-]*://)?(?:[^@/\s]+@)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\.?(?::\d+)?(?:[/?#]\S*)?$"#) else { return nil }
        let host = m[0]
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    // MARK: Drawn

    /// An answer's inline text with its links made safe: each one sealed, styled, and shown readable; a bare `https://…`
    /// address made a link; a link that won't open kept tappable, so its question says why, but never opened.
    static func drawn(_ text: AttributedString) -> AttributedString {
        var out = AttributedString()
        for run in text.runs {
            let piece = AttributedString(text[run.range])
            if let link = run.link {
                out += linked(piece, to: link)
            } else {
                out += bare(piece)
            }
        }
        return out
    }

    /// One run that was a link: shown readable where its words are an address, the real site after words that name
    /// another, sealed and styled.
    static func linked(_ piece: AttributedString, to url: URL) -> AttributedString {
        let words = String(piece.characters)
        var shownPiece = piece
        if let target = host(url) {
            if let named = namedHost(words) {
                if registrable(named) == registrable(target) {
                    shownPiece = restyled(piece, AttributedString(shown(url)))
                } else {
                    shownPiece = piece + restyled(piece, AttributedString(" (\(registrable(target)))"))
                }
            }
        }
        shownPiece.link = sealed(url)
        shownPiece[AttributeScopes.SwiftUIAttributes.UnderlineStyleAttribute.self] = .single
        return shownPiece
    }

    /// A run that wasn't a link: each bare `https://…` address in it made one, shown readable.
    static func bare(_ piece: AttributedString) -> AttributedString {
        let text = String(piece.characters)
        guard text.contains("https://") || text.contains("HTTPS://"),
              let re = try? NSRegularExpression(pattern: #"(?i)https://[^\s<>"'`\[\]()]+"#) else { return piece }
        var out = AttributedString()
        var at = text.startIndex
        for m in re.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard var range = Range(m.range, in: text) else { continue }
            // A sentence's own punctuation after the address isn't part of it.
            while range.upperBound > range.lowerBound, let last = text[range].last, ".,;:!?'\"".contains(last) {
                range = range.lowerBound..<text.index(before: range.upperBound)
            }
            guard let url = URL(string: String(text[range])) else { continue }
            out += slice(piece, text, at..<range.lowerBound)
            out += linked(slice(piece, text, range), to: url)
            at = range.upperBound
        }
        out += slice(piece, text, at..<text.endIndex)
        return out
    }

    /// The part of `piece` that `range` covers in `text` (its characters), keeping its attributes.
    private static func slice(_ piece: AttributedString, _ text: String, _ range: Range<String.Index>) -> AttributedString {
        let lower = text.distance(from: text.startIndex, to: range.lowerBound)
        let upper = text.distance(from: text.startIndex, to: range.upperBound)
        let a = piece.characters.index(piece.startIndex, offsetBy: lower)
        let b = piece.characters.index(piece.startIndex, offsetBy: upper)
        return AttributedString(piece[a..<b])
    }

    /// New words with the attributes `like` starts with (bold, italic), its link aside.
    private static func restyled(_ like: AttributedString, _ words: AttributedString) -> AttributedString {
        var out = words
        if let first = like.runs.first {
            out.mergeAttributes(first.attributes)
            out.link = nil
        }
        return out
    }

    // MARK: Scripts

    /// Whether a host label's letters are all in one script (digits and hyphens go with any). Han, kana and Hangul count
    /// as one, as Japanese and Korean names mix them. A letter in no script listed here counts as mixing.
    static func singleScript(_ label: String) -> Bool {
        var seen: Int?
        for s in label.unicodeScalars {
            if s.isASCII && !s.properties.isAlphabetic { continue }
            guard let script = script(s.value) else { return false }
            if let seen, seen != script { return false }
            seen = script
        }
        return true
    }

    private static func script(_ v: UInt32) -> Int? {
        switch v {
        case 0x41...0x5A, 0x61...0x7A, 0xC0...0x24F, 0x1E00...0x1EFF: return 1        // Latin
        case 0x370...0x3FF, 0x1F00...0x1FFF: return 2                                  // Greek
        case 0x400...0x52F: return 3                                                   // Cyrillic
        case 0x530...0x58F: return 4                                                   // Armenian
        case 0x590...0x5FF: return 5                                                   // Hebrew
        case 0x600...0x6FF, 0x750...0x77F: return 6                                    // Arabic
        case 0x900...0x97F: return 7                                                   // Devanagari
        case 0x980...0x9FF: return 8                                                   // Bengali
        case 0xE00...0xE7F: return 9                                                   // Thai
        case 0x10A0...0x10FF: return 10                                                // Georgian
        case 0x3040...0x30FF, 0x3400...0x4DBF, 0x4E00...0x9FFF, 0xAC00...0xD7AF: return 11 // Han, kana, Hangul
        default: return nil
        }
    }
}

/// RFC 3492's encoder, for a host label shown as punycode (`ChatLinks.host`): the label's ASCII, a hyphen when there is
/// any, then the rest as deltas.
enum Punycode {
    static func encode(_ label: String) -> String? {
        let base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700
        let input = label.unicodeScalars.map(\.value)
        var output = input.filter { $0 < 0x80 }.map { Character(Unicode.Scalar($0)!) }
        let basic = output.count
        var handled = basic
        if basic > 0 { output.append("-") }
        var n: UInt32 = 0x80, delta = 0, bias = 72
        func digit(_ d: Int) -> Character { Character(Unicode.Scalar(UInt8(d < 26 ? d + 97 : d + 22))) }
        func adapt(_ d: Int, _ count: Int, _ first: Bool) -> Int {
            var d = first ? d / damp : d / 2
            d += d / count
            var k = 0
            while d > ((base - tMin) * tMax) / 2 { d /= base - tMin; k += base }
            return k + (base - tMin + 1) * d / (d + skew)
        }
        while handled < input.count {
            guard let m = input.filter({ $0 >= n }).min() else { return nil }
            let (step, overflow) = Int(m - n).multipliedReportingOverflow(by: handled + 1)
            guard !overflow else { return nil }
            delta += step
            n = m
            for c in input {
                if c < n { delta += 1 }
                if c == n {
                    var q = delta
                    var k = base
                    while true {
                        let t = k <= bias ? tMin : (k >= bias + tMax ? tMax : k - bias)
                        if q < t { break }
                        output.append(digit(t + (q - t) % (base - t)))
                        q = (q - t) / (base - t)
                        k += base
                    }
                    output.append(digit(q))
                    bias = adapt(delta, handled + 1, handled == basic)
                    delta = 0
                    handled += 1
                }
            }
            delta += 1
            n += 1
        }
        return String(output)
    }
}
