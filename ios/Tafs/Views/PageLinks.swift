import SwiftUI

/// Links in an answer, a taf's or Coach's (docs/chat.md, "The confirm"). A tap on one that isn't a clean `https` address
/// (`opens`), has a user or password in it, or goes to tafs' own scheme or services (`ChatLinks.refusal`) opens nothing: "This
/// link won't open", its whole address and Cancel alone, in any answer, so a page or a model can't steer the app into another
/// app's action (`tel:`, `sms:`, a deep link, plain `http`), hand over a sign-in link, or show one address and open another.
/// A clean `https` link always asks in a taf's answer, whose links may come from any page it read. In Coach's it asks in words
/// from a page turn (`page_turn`: the run read the page in front, from the Chrome extension) or in an answer still arriving
/// (a stream picked back up says nothing of `page_turn`), and otherwise opens on a tap. A question shows the real site first,
/// then the whole address, never shortened and always left to right, and opens only on Open. The owner's own words open
/// their links as before. An answer's links reach here sealed (`ChatLinks`), so the system never holds the address itself.
///
/// Only a tap reaches this, through `openURL`. A way to open a link that doesn't go through `openURL` (a long-press menu
/// with Open Link, a link preview) would skip it: anything that adds one to a chat bubble routes it through `PageLinks.ask`.
enum PageLinks {
    /// Whether Open is offered: an `https` address with a host, and nothing in it that could make what's read differ from
    /// what opens: no control, format (a direction mark, an override such as RLO, an isolate) or line-breaking character, as
    /// written or percent-decoded; no space as written; no space in the host, decoded too; and no space but the plain
    /// ASCII one (no no-break, ideographic or other width) anywhere decoded. A percent-encoded plain space in the path or
    /// query is fine: it's how a search address writes its words (`/suche/55%20zoll%20fernseher/`), and the question names
    /// the host on its own line.
    static func opens(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host, !host.isEmpty else { return false }
        let address = url.absoluteString
        func hides(_ text: String, spaces: Bool) -> Bool {
            text.unicodeScalars.contains { scalar in
                switch scalar.properties.generalCategory {
                case .control, .format, .lineSeparator, .paragraphSeparator: return true
                case .spaceSeparator: return spaces || scalar != " "
                default: return false
                }
            }
        }
        // An escape that doesn't decode (an invalid UTF-8 byte, a cut-off sequence) isn't clean: checking the raw text instead
        // would pass a hidden code point behind it (`%FF%E2%80%AE`), so what can't be read never opens.
        guard let decodedHost = host.removingPercentEncoding, let decodedAddress = address.removingPercentEncoding else { return false }
        if hides(address, spaces: true) || hides(decodedHost, spaces: true) { return false }
        return !hides(decodedAddress, spaces: false)
    }

    /// The address as the confirm shows it: whole, as the link has it, in a left-to-right isolate so an Arabic, Hebrew or
    /// Urdu line around it never reorders its parts.
    static func shown(_ url: URL) -> String { "\u{2066}" + url.absoluteString + "\u{2069}" }

    /// What a tap asks before anything opens; none opens the link as before.
    enum Ask: Equatable {
        /// Not a clean `https` address, or one with a user or password in it: "This link won't open", with Cancel alone.
        case blocked
        /// tafs' own scheme or one of its services' domains (`ChatLinks.isOwn`): "This link won't open", with the line that
        /// a chat never opens tafs itself, and Cancel alone.
        case blockedSelf
        /// A page turn's link in a taf's answer: "Open this link?", with the line that a page the taf read gave it.
        case taf
        /// Any other link in a taf's answer: "Open this link?", with the line that it opens in the browser.
        case plain
        /// From a page turn: "Open this link?", with the page's line.
        case pageTurn
        /// Coach's answer still arriving: "Open this link?", with the live line.
        case live
    }

    /// What a tap on `url` in an answer asks. A link that won't open is said so whatever the message (`ChatLinks.refusal`:
    /// not clean `https`, a user or password in it, or tafs' own). A clean one always asks in a taf's answer (`taf`), and in
    /// Coach's only from a page turn or while it's still arriving.
    static func ask(_ url: URL, pageTurn: Bool, live: Bool, taf: Bool = false) -> Ask? {
        switch ChatLinks.refusal(url) {
        case .own: return .blockedSelf
        case .notSecure: return .blocked
        case nil: break
        }
        if taf { return pageTurn ? .taf : .plain }
        if pageTurn { return .pageTurn }
        if live { return .live }
        return nil
    }

    static func title(_ ask: Ask) -> String {
        ask == .blocked || ask == .blockedSelf ? Words.Chat.linkBlockedTitle : Words.Chat.linkConfirmTitle
    }

    /// The question's line with the address set apart left to right in every language. `Words.line` sets a value apart by
    /// its first letter (U+2068) in a right-to-left language and takes out any direction character, so the address goes in
    /// after the line is made, in its own left-to-right isolate: an Arabic, Hebrew or Urdu sentence can't reorder it.
    static func body(_ ask: Ask, _ url: URL) -> String {
        let mark = "\u{E000}"
        let address = shown(URL(string: Words.withoutDirection(url.absoluteString)) ?? url)
        let line: String
        switch ask {
        case .blocked: line = Words.Chat.linkBlockedBody(address: mark)
        case .blockedSelf: line = Words.Chat.linkBlockedSelfBody(address: mark)
        case .taf: line = Words.Chat.linkConfirmBodyTaf(address: mark)
        case .plain: line = Words.Chat.linkConfirmBodyPlain(address: mark)
        case .pageTurn: line = Words.Chat.linkConfirmBody(address: mark)
        case .live: line = Words.Chat.linkConfirmBodyLive(address: mark)
        }
        return line
            .replacingOccurrences(of: "\u{2068}" + mark + "\u{2069}", with: address)
            .replacingOccurrences(of: mark, with: address)
    }

    /// A page turn's line, as the confirm shows it.
    static func confirmBody(_ url: URL) -> String { body(.pageTurn, url) }

    /// What the question says: the site the link really goes to on its own line first, then `body`. The site is the
    /// registrable part of the parsed host (after any `user@`, ASCII, punycode where a label mixes scripts), left to right,
    /// so a long path, a subdomain or the link's words can't hide it. None for an address with no host.
    static func message(_ ask: Ask, _ url: URL) -> String {
        guard let host = ChatLinks.host(url) else { return body(ask, url) }
        return "\u{2066}" + ChatLinks.registrable(host) + "\u{2069}\n\n" + body(ask, url)
    }
}

/// A tap on a link in an answer asks first where `PageLinks.ask` says to: "This link won't open" with Cancel alone, or "Open
/// this link?" with Open and Cancel. A link it doesn't ask about opens as before. Off for the owner's own words.
struct PageLinkGuard: ViewModifier {
    /// The words are an answer (a taf's or Coach's), not the owner's own.
    let answer: Bool
    var pageTurn = false
    var live = false
    /// The answer is a taf's, not Coach's: every link in it asks (`PageLinks.Ask.taf`, `.plain`).
    var taf = false
    /// The system's opener, read outside the override below: what Open uses.
    @Environment(\.openURL) private var openURL
    @State private var asking: Asking?

    struct Asking: Equatable {
        let url: URL
        let ask: PageLinks.Ask
    }

    func body(content: Content) -> some View {
        if answer {
            content
                .environment(\.openURL, OpenURLAction { link in
                    // An answer's links carry their address sealed (`ChatLinks.sealed`): what opens is the address inside.
                    let url = ChatLinks.unsealed(link) ?? link
                    guard let ask = PageLinks.ask(url, pageTurn: pageTurn, live: live, taf: taf) else { return .systemAction(url) }
                    asking = Asking(url: url, ask: ask)
                    return .handled
                })
                .alert(asking.map { PageLinks.title($0.ask) } ?? "",
                       isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }),
                       presenting: asking) { asked in
                    // Open only for a clean https address; a link that won't open has Cancel alone.
                    if asked.ask != .blocked && asked.ask != .blockedSelf { Button(Words.Chat.linkConfirmOpen) { openURL(asked.url) } }
                    Button(Words.Common.cancel, role: .cancel) {}
                } message: { asked in
                    Text(PageLinks.message(asked.ask, asked.url))
                }
        } else {
            content
        }
    }
}
