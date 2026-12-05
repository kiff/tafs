import Foundation

/// A taf's reply spoken a sentence at a time while it streams (voice mode, docs/ios-app.md › Voice mode). It is fed the
/// reply's text as it grows and hands back each sentence once it's whole, never one twice. `finish` hands back what's
/// left when the reply ends. The words are made fit to speak: no markdown marks, and a link reads as its words.
struct VoiceSentences {
    /// How many characters of the reply have been handed back.
    private(set) var said = 0
    /// The reply as last fed, so a new reply (not a longer one) starts again from its beginning.
    private var last = ""

    /// The sentences whole since the last call. A sentence is whole at `.`, `!`, `?` or `…` followed by a space or a
    /// line break, at a line break, or at `。`, `！` or `？`, which need no space.
    mutating func feed(_ text: String) -> [String] {
        restartIfNew(text)
        let chars = Array(text)
        var out: [String] = []
        var start = said
        var i = said
        while i < chars.count {
            let c = chars[i]
            let next: Character? = i + 1 < chars.count ? chars[i + 1] : nil
            var ends = false
            if Self.closesAlone.contains(c) || c == "\n" {
                ends = true
            } else if Self.closes.contains(c), let next, next == " " || next == "\n" {
                ends = true
            }
            if ends {
                let sentence = Self.speakable(String(chars[start...i]))
                if !sentence.isEmpty { out.append(sentence) }
                start = i + 1
            }
            i += 1
        }
        said = start
        last = text
        return out
    }

    /// The reply has ended: what's left after the last whole sentence, if any.
    mutating func finish(_ text: String) -> [String] {
        var out = feed(text)
        let chars = Array(text)
        if said < chars.count {
            let rest = Self.speakable(String(chars[said...]))
            if !rest.isEmpty { out.append(rest) }
            said = chars.count
        }
        return out
    }

    private mutating func restartIfNew(_ text: String) {
        if !text.hasPrefix(last) {
            said = 0
            last = ""
        }
    }

    private static let closes: Set<Character> = [".", "!", "?", "…"]
    private static let closesAlone: Set<Character> = ["。", "！", "？"]

    /// The words as a voice should say them: a markdown link as its words, a bare web address left out, list marks,
    /// headings and emphasis marks taken off, spacing folded.
    static func speakable(_ text: String) -> String {
        var s = text
        s = s.replacingOccurrences(of: #"\[([^\]]+)\]\([^)]*\)"#, with: "$1", options: .regularExpression)
        s = s.replacingOccurrences(of: #"https?://\S+"#, with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: #"(?m)^\s*(?:[-*•]|#{1,6}|\d+[.)])\s+"#, with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: #"[*_`~]+"#, with: "", options: .regularExpression)
        s = s.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
