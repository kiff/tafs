import CryptoKit
import Foundation

/// What a taf's doors hold for the owner before anything goes to someone outside (docs/doors.md, "Answering someone
/// outside"): a reply the taf wrote that tafs cloud held, with the exact text that would go, and a writer the taf
/// couldn't do anything for, with nothing drafted. Every word drawn is tafs cloud's; the app has none of its own for
/// either, so an item that comes without its words isn't drawn.
extension TafsCloud {
    /// A held reply: who it goes to, what about, the exact text, and tafs cloud's SHA-256 of that text.
    struct HeldReply: Decodable, Equatable, Identifiable {
        struct Words: Decodable, Equatable {
            let line: String
            let send: String
            let discard: String
            /// Face ID's prompt for Send ("Send this reply to Ben").
            let prompt: String
            /// Why nothing went when the text changed since it was read.
            let changed: String
            /// Send is drawn and signed only when its label and Face ID's prompt both show words (`KIFFMapping.showsNothing`):
            /// nothing is ever signed under a prompt that draws nothing.
            var signable: Bool { !KIFFMapping.showsNothing(send) && !KIFFMapping.showsNothing(prompt) }
        }
        let run: String
        let door: String
        let to: String
        var subject: String? = nil
        let text: String
        let at: String
        let textSHA256: String
        let words: Words
        /// Why tafs cloud held it, in the person's language ("it links a site this door doesn't allow (kiff-login.example)"),
        /// one line each, for the owner to read before Send: none when it was held only because the door holds every reply.
        var concernList: ConcernList? = nil
        var id: String { run }

        /// The reasons as drawn: each with no direction character, blank ones left out.
        var concerns: [String] { concernList?.lines ?? [] }
        /// tafs cloud gave reasons this app couldn't read (not a list of lines, or an entry that isn't one): the card says
        /// so, so it never looks like a reply held only because its door holds every reply.
        var concernsUnread: Bool { concernList?.unread ?? false }

        /// The case this reply is on, when tafs cloud keeps cases (`case`): an app that draws that case leaves the reply out.
        var caseID: String? = nil
        enum CodingKeys: String, CodingKey { case run, door, to, subject, text, at, words, textSHA256 = "text_sha256", concernList = "concerns", caseID = "case" }
    }

    /// A held reply's reasons, read leniently: anything but a list of lines is none, and never loses the reply itself.
    struct ConcernList: Decodable, Equatable {
        var lines: [String] = []
        /// Something was sent that isn't a list of lines, or an entry in it isn't a line with words.
        var unread = false
        init(lines: [String] = [], unread: Bool = false) { self.lines = lines; self.unread = unread }
        init(from decoder: Decoder) throws {
            guard let raw = try? decoder.singleValueContainer().decode([LenientItem<String>].self) else {
                unread = true
                return
            }
            let read = raw.compactMap(\.value).map { KIFFMapping.shownText($0) }.filter { !$0.isEmpty }
            lines = read
            unread = read.count < raw.count
        }
    }

    /// A writer the taf couldn't answer: nothing was drafted, so the owner answers in their own words, ignores it, connects
    /// the app it needs (`no_app`) or adds what it needs to the setup (`needs_setup`).
    struct Unanswered: Decodable, Equatable, Identifiable {
        struct Words: Decodable, Equatable {
            let line: String
            /// Connect an app: only for `no_app`.
            var connect: String? = nil
            /// Add to the setup, and the need written in for the taf's Improve: only for `needs_setup`.
            var setup: String? = nil
            var setupText: String? = nil
            let reply: String
            let ignore: String
            let prompt: String
            let changed: String
            enum CodingKeys: String, CodingKey { case line, connect, setup, reply, ignore, prompt, changed, setupText = "setup_text" }
            /// Reply is drawn and signed only when its label and Face ID's prompt both show words (`KIFFMapping.showsNothing`).
            var signable: Bool { !KIFFMapping.showsNothing(reply) && !KIFFMapping.showsNothing(prompt) }
        }
        let run: String
        let door: String
        let to: String
        var subject: String? = nil
        let at: String
        let cantDo: String
        var needs: [String]? = nil
        let words: Words
        var id: String { run }

        /// The case this writer is on, when tafs cloud keeps cases (`case`): an app that draws that case leaves it out.
        var caseID: String? = nil
        enum CodingKeys: String, CodingKey { case run, door, to, subject, at, needs, words, cantDo = "cant_do", caseID = "case" }
    }

    /// The hex SHA-256 of a text's UTF-8 bytes: what Send names, so only the text drawn (or typed) goes.
    nonisolated static func textSHA256(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// One held reply's route: Send (signed) and Don't send / Ignore (not signed) both answer it.
    func replyPath(_ taf: String, run: String) -> String { doorsPath(taf) + "/replies/\(escaped(run))" }

    /// Send's body for a held reply: the action and tafs cloud's hash of the text drawn, the exact bytes signed and sent.
    nonisolated static func sendReplyBody(textSHA256: String) -> Data {
        signedBody([("action", "send"), ("text_sha256", textSHA256)])
    }

    /// Send's body for a writer the taf couldn't answer: the owner's text exactly as typed, and the phone's own hash of it.
    nonisolated static func answerBody(text: String) -> Data {
        signedBody([("action", "send"), ("text", text), ("text_sha256", textSHA256(text))])
    }

    /// Don't send or Ignore: nothing goes, so nothing is signed.
    nonisolated static let discardReplyBody = Data(#"{"action":"discard"}"#.utf8)

    /// Set aside, from Needs you: nothing goes and nothing is signed; the reply stays in the taf's doors.
    nonisolated static let setAsideReplyBody = Data(#"{"action":"set_aside"}"#.utf8)

    /// Answers a held reply or an unanswered writer with `body`; `signature` is the `KIFF-Device-Signature` over
    /// `POST`, the path and those bytes, and only Send carries one.
    func answerReply(_ taf: String, run: String, body: Data, signature: String?) async throws {
        _ = try await sendData("POST", replyPath(taf, run: run), body: KIFFClient.RawJSON(data: body),
                               headers: signature.map { ["KIFF-Device-Signature": $0] } ?? [:])
    }
}
