import Foundation

// A version's check moving onto a new connection as it goes live (docs/api.md, the switch and Install): its old read's
// connection is gone and its Card names the same read on another. tafs cloud names it at the switch and at Try
// (`check_moved: {tool, grant, words}`); the phone shows `words` before Face ID and carries `{tool, grant}` back with the
// install, which tafs cloud compares before it moves anything. The phone decides none of it.
extension TafsCloud {
    struct CheckMoved: Equatable, Sendable {
        let tool: String
        let grant: String
        let words: String
    }

    /// The `check_moved` tafs cloud sends: each part a non-blank string, or none. Any other shape reads as none.
    struct CheckMovedSent: Decodable {
        let tool: String?
        let grant: String?
        let words: String?

        var value: CheckMoved? {
            func part(_ s: String?) -> String? { s.flatMap { KIFFMapping.showsNothing($0) ? nil : $0 } }
            guard let tool = part(tool), let grant = part(grant), let words = part(words) else { return nil }
            return CheckMoved(tool: tool, grant: grant, words: words)
        }
    }

    /// A version live whose check couldn't be moved after its switch (`check_not_moved`): tafs cloud's words, and the
    /// button that sends the same read back to `…/live` (its label, the read).
    struct CheckNotMoved: Equatable, Sendable {
        let words: String
        let label: String
        let tool: String
        let grant: String
    }

    struct CheckNotMovedSent: Decodable {
        struct Retry: Decodable { let label: String?; let check: CheckMovedSent? }
        let words: String?
        let retry: Retry?

        var value: CheckNotMoved? {
            guard let words, !words.isEmpty, let label = retry?.label, !label.isEmpty,
                  let tool = retry?.check?.tool, !tool.isEmpty, let grant = retry?.check?.grant, !grant.isEmpty else { return nil }
            return CheckNotMoved(words: words, label: label, tool: tool, grant: grant)
        }
    }

    /// The read carried back with an install, as it was shown.
    struct CheckBody: Encodable {
        struct Read: Encodable { let tool: String; let grant: String }
        let check: Read
        init(_ m: CheckMoved) { check = Read(tool: m.tool, grant: m.grant) }
        init(tool: String, grant: String) { check = Read(tool: tool, grant: grant) }
    }

    /// The one app event an install carries (docs/doors.md, "An app event at install"): the version's stop for it on the
    /// dial (`trg_event_<n>`), the connection it's heard through, and planque's subscribe body, byte for byte as it's signed.
    struct InstallEvent: Equatable {
        let trigger: String
        let grant: String
        let subscribe: Data
    }

    /// `…/live`'s body when it carries an event: the check it moves, if any, and the event with planque's subscribe body as
    /// its UTF-8 text, the bytes that were hashed.
    private struct LiveBody: Encodable {
        struct Event: Encodable { let trigger: String; let grant: String; let subscribe: String }
        let check: CheckBody.Read?
        let event: Event
    }

    /// The app event an install carried, as tafs cloud answers it (`event: {trigger, subscribed}`): its stop, and whether
    /// planque subscribed it. Not subscribed leaves it waiting on its own card, as before; subscribed, that card asks
    /// nothing more.
    struct EventAtInstall: Equatable {
        let trigger: String
        let subscribed: Bool
    }

    /// What going live answered about the version's check: moved (`check_moved`), or not moved after the switch
    /// (`check_not_moved`, with its retry). Neither when it had nothing to move. `event`: the app event the install
    /// carried, or none when it carried none or the answer doesn't say.
    struct LiveAnswer: Equatable {
        var moved: CheckMoved? = nil
        var notMoved: CheckNotMoved? = nil
        var event: EventAtInstall? = nil
    }

    /// What Try answered for a version: the KIFF draft to confirm as its trial Card, or a trial with no Card of its own
    /// (a version with no Card draft on a taf with no live Card: one that works only from its doors), with tafs cloud's
    /// lines for it in the person's language.
    enum TrialTry: Equatable {
        case draft(String)
        case cardless(words: [String])

        var draft: String? { if case .draft(let id) = self { return id } else { return nil } }
    }

    /// The KIFF draft to confirm as version n's trial Card, with where its check moves when the trial's Install makes it
    /// live (`check_moved`), named here and carried back with the install. This app can open a trial with no Card
    /// (`can=cardless`): for such a version tafs cloud answers `draft: null, cardless: true` with its lines.
    func trialDraftAndCheck(_ id: String, version n: Int) async throws -> (answer: TrialTry, moved: CheckMoved?) {
        try Self.trialTry(await sendData("POST", "/v1/tafs/\(escaped(id))/versions/\(n)/try?can=cardless", body: Optional<[String: String]>.none))
    }

    /// Try's answer read: a draft, or no Card only as tafs cloud says it (`cardless: true` and no draft). A draft missing
    /// otherwise is an answer this app can't read, never taken for a trial with no Card.
    static func trialTry(_ data: Data) throws -> (answer: TrialTry, moved: CheckMoved?) {
        struct Response: Decodable {
            let draft: String?
            let cardless: Bool?
            let words: [String]?
            let checkMoved: LenientItem<CheckMovedSent>?
            enum CodingKeys: String, CodingKey { case draft, cardless, words, checkMoved = "check_moved" }
        }
        let r = try KIFFClient.decoder.decode(Response.self, from: data)
        let moved = r.checkMoved?.value?.value
        if let draft = r.draft, !draft.isEmpty { return (.draft(draft), moved) }
        guard r.draft == nil, r.cardless == true else {
            throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "a Try with no draft that isn't a trial with no Card"))
        }
        return (.cardless(words: r.words ?? []), moved)
    }

    /// Makes version n live, carrying back the read its check moves to as the owner was shown it (none: nothing moves).
    /// For a live version, the same read sent again runs only the move (Move the check).
    ///
    ///
    /// `signed`, for a version with no Card draft that a plain tap doesn't install: the request `liveRequest` made and the
    /// `KIFF-Device-Signature` value the approval key made over it (`kiff.request.v1` over the method, the path and those
    /// body bytes), as a removal is. tafs cloud asks KIFF whether this phone signed it (docs/api.md, `…/live`). The bytes
    /// sent are the ones signed, never encoded again: JSONEncoder doesn't promise the same key order twice.
    func makeLive(_ id: String, version n: Int, check: CheckMoved?, signed: SignedLive? = nil) async throws -> LiveAnswer {
        guard let signed else { return try await makeLive(id, version: n, read: check.map { CheckBody($0) }) }
        let data = try await sendData("POST", signed.path, body: signed.body.isEmpty ? nil : KIFFClient.RawJSON(data: signed.body),
                                      headers: signed.headers.merging(["KIFF-Device-Signature": signed.signature]) { _, kiff in kiff })
        return try Self.liveAnswer(data)
    }

    /// The POST that makes a version live as the approval key signed it: its path, its body's bytes and the signature.
    /// `headers`: planque's two, when the install carries an app event signed with it (`Planque-Subscribe-Signature`, and
    /// the read proof `Planque-Device-Signature`, for tafs cloud to check the connection is this taf's own).
    struct SignedLive: Equatable {
        let path: String
        let body: Data
        let signature: String
        var headers: [String: String] = [:]
    }

    /// The POST that makes version n live, as it goes out: its path, and its body's bytes (empty with no check to carry
    /// back). What the approval key signs for an install that isn't a plain tap. With `event`, the body carries the one
    /// app event the install subscribes, signed with it; without, the bytes are as they always were.
    func liveRequest(_ id: String, version n: Int, check: CheckMoved?, event: InstallEvent? = nil) throws -> (path: String, body: Data) {
        guard let event else { return (livePath(id, version: n), try check.map { try JSONEncoder().encode(CheckBody($0)) } ?? Data()) }
        let body = LiveBody(check: check.map { CheckBody($0).check },
                            event: .init(trigger: event.trigger, grant: event.grant, subscribe: String(decoding: event.subscribe, as: UTF8.self)))
        return (livePath(id, version: n), try JSONEncoder().encode(body))
    }

    func livePath(_ id: String, version n: Int) -> String { "/v1/tafs/\(escaped(id))/versions/\(n)/live" }

    /// tafs cloud's `event`: `{trigger, subscribed}` with a non-blank trigger and a real boolean, else none.
    private struct EventAtInstallSent: Decodable {
        let trigger: String?
        let subscribed: Bool?
        var value: EventAtInstall? {
            guard let trigger, !trigger.isEmpty, let subscribed else { return nil }
            return EventAtInstall(trigger: trigger, subscribed: subscribed)
        }
    }

    private struct LiveResponse: Decodable {
        let live: Int
        let checkMoved: LenientItem<CheckMovedSent>?
        let checkNotMoved: LenientItem<CheckNotMovedSent>?
        let event: LenientItem<EventAtInstallSent>?
        enum CodingKeys: String, CodingKey { case live, checkMoved = "check_moved", checkNotMoved = "check_not_moved", event }
    }

    static func liveAnswer(_ data: Data) throws -> LiveAnswer {
        let r = try KIFFClient.decoder.decode(LiveResponse.self, from: data)
        return LiveAnswer(moved: r.checkMoved?.value?.value, notMoved: r.checkNotMoved?.value?.value, event: r.event?.value?.value)
    }

    /// Move the check: the read `check_not_moved` named, sent back to the live version's `…/live`.
    func retryCheckMove(_ id: String, version n: Int, _ notMoved: CheckNotMoved) async throws -> LiveAnswer {
        try await makeLive(id, version: n, read: CheckBody(tool: notMoved.tool, grant: notMoved.grant))
    }

    private func makeLive(_ id: String, version n: Int, read: CheckBody?) async throws -> LiveAnswer {
        let path = livePath(id, version: n)
        let data = try await sendData("POST", path, body: read)
        return try Self.liveAnswer(data)
    }

    private struct InstallResponse: Decodable {
        let live: Int
        let ended: TrialSummary
        let checkNotMoved: LenientItem<CheckNotMovedSent>?
        enum CodingKeys: String, CodingKey { case live, ended, checkNotMoved = "check_not_moved" }
    }

    /// Install, carrying back the read the trial's Try named for its check; the check's state as it went live.
    func installTrial(_ id: String, check: CheckMoved?) async throws -> (ended: TrialSummary, notMoved: CheckNotMoved?) {
        let path = installPath(id)
        let r: InstallResponse
        if let check { r = try await send("POST", path, body: CheckBody(check)) } else { r = try await send("POST", path) }
        return (r.ended, r.checkNotMoved?.value?.value)
    }

    /// Install of a trial with no Card of its own, as `…/live` installs a version with no Card draft: the request
    /// `installRequest` made, signed by the approval key over exactly those bytes (`KIFF-Device-Signature`). tafs cloud
    /// asks KIFF whether this phone signed it, unless its change goes live on a plain tap (docs/api.md, `…/trial/install`).
    func installTrial(signed: SignedLive) async throws -> (ended: TrialSummary, notMoved: CheckNotMoved?) {
        let data = try await sendData("POST", signed.path, body: signed.body.isEmpty ? nil : KIFFClient.RawJSON(data: signed.body),
                                      headers: ["KIFF-Device-Signature": signed.signature])
        let r = try KIFFClient.decoder.decode(InstallResponse.self, from: data)
        return (r.ended, r.checkNotMoved?.value?.value)
    }

    /// The POST that installs the open trial, as it goes out: its path, and its body's bytes (empty with no check to
    /// carry back). What the approval key signs for a trial with no Card.
    func installRequest(_ id: String, check: CheckMoved?) throws -> (path: String, body: Data) {
        (installPath(id), try check.map { try JSONEncoder().encode(CheckBody($0)) } ?? Data())
    }

    func installPath(_ id: String) -> String { "/v1/tafs/\(escaped(id))/trial/install" }
}
