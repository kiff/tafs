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
            func part(_ s: String?) -> String? { s.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } }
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

    /// What going live answered about the version's check: moved (`check_moved`), or not moved after the switch
    /// (`check_not_moved`, with its retry). Neither when it had nothing to move.
    struct LiveAnswer: Equatable {
        var moved: CheckMoved? = nil
        var notMoved: CheckNotMoved? = nil
    }

    /// The KIFF draft to confirm as version n's trial Card, with where its check moves when the trial's Install makes it
    /// live (`check_moved`), named here and carried back with the install.
    func trialDraftAndCheck(_ id: String, version n: Int) async throws -> (draft: String, moved: CheckMoved?) {
        struct Response: Decodable {
            let draft: String
            let checkMoved: LenientItem<CheckMovedSent>?
            enum CodingKeys: String, CodingKey { case draft, checkMoved = "check_moved" }
        }
        let r: Response = try await send("POST", "/v1/tafs/\(escaped(id))/versions/\(n)/try")
        return (r.draft, r.checkMoved?.value?.value)
    }

    /// Makes version n live, carrying back the read its check moves to as the owner was shown it (none: nothing moves).
    /// For a live version, the same read sent again runs only the move (Move the check).
    ///
    ///
    /// `signature`, for a version with no Card draft that a plain tap doesn't install: the `KIFF-Device-Signature` value
    /// the approval key made over exactly `liveRequest(id, version: n, check: check)` (`kiff.request.v1` over the method,
    /// the path and those body bytes), as a removal is. tafs cloud asks KIFF whether this phone signed it (docs/api.md,
    /// `…/live`). The body sent is those same bytes.
    func makeLive(_ id: String, version n: Int, check: CheckMoved?, signature: String? = nil) async throws -> LiveAnswer {
        guard let signature else { return try await makeLive(id, version: n, read: check.map { CheckBody($0) }) }
        let request = try liveRequest(id, version: n, check: check)
        let data = try await sendData("POST", request.path, body: request.body.isEmpty ? nil : KIFFClient.RawJSON(data: request.body),
                                      headers: ["KIFF-Device-Signature": signature])
        return try Self.liveAnswer(data)
    }

    /// The POST that makes version n live, as it goes out: its path, and its body's bytes (empty with no check to carry
    /// back). What the approval key signs for an install that isn't a plain tap.
    func liveRequest(_ id: String, version n: Int, check: CheckMoved?) throws -> (path: String, body: Data) {
        (livePath(id, version: n), try check.map { try JSONEncoder().encode(CheckBody($0)) } ?? Data())
    }

    func livePath(_ id: String, version n: Int) -> String { "/v1/tafs/\(escaped(id))/versions/\(n)/live" }

    private struct LiveResponse: Decodable {
        let live: Int
        let checkMoved: LenientItem<CheckMovedSent>?
        let checkNotMoved: LenientItem<CheckNotMovedSent>?
        enum CodingKeys: String, CodingKey { case live, checkMoved = "check_moved", checkNotMoved = "check_not_moved" }
    }

    static func liveAnswer(_ data: Data) throws -> LiveAnswer {
        let r = try KIFFClient.decoder.decode(LiveResponse.self, from: data)
        return LiveAnswer(moved: r.checkMoved?.value?.value, notMoved: r.checkNotMoved?.value?.value)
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

    /// Install, carrying back the read the trial's Try named for its check; the check's state as it went live.
    func installTrial(_ id: String, check: CheckMoved?) async throws -> (ended: TrialSummary, notMoved: CheckNotMoved?) {
        struct Response: Decodable {
            let live: Int
            let ended: TrialSummary
            let checkNotMoved: LenientItem<CheckNotMovedSent>?
            enum CodingKeys: String, CodingKey { case live, ended, checkNotMoved = "check_not_moved" }
        }
        let path = "/v1/tafs/\(escaped(id))/trial/install"
        let r: Response
        if let check { r = try await send("POST", path, body: CheckBody(check)) } else { r = try await send("POST", path) }
        return (r.ended, r.checkNotMoved?.value?.value)
    }
}
