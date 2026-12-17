import Foundation

/// Shown = signed: the one check before the phone signs a body KIFF takes, as it is sent, as Android's `SignCheck`. An agent
/// draft (`POST /v1/me/agent-drafts`) and a batch of connections (`POST /v1/connections/batch`, connections only) are separate
/// requests. Only KIFF's preview takes them together (`KIFFClient.previewBatch`, or `previewDraft` for a draft alone), so the
/// words the person reads are KIFF's for that draft over those connections, from a preview this phone asked for with its own
/// session.
///
/// No Card's figures are held here: KIFF's rules stay KIFF's, and the phone holds the bytes to what was shown.
/// - **A draft:** its bytes are their own canonical JSON (RFC 8785, `JCS`); it holds only a draft's keys; every Card in it came
///   back worded by the preview, with lines; its KIFF digests are exactly the preview's (absent where the preview answered
///   none); and its agent is the step's own, at the top and as every Card's `subject` (a Card with none is refused).
/// - **Connections:** canonical bytes holding `connections` alone, each a name the step offers (once), at the step's own server
///   as both `url` and `audience`, as the account's control server.
/// Anything else, a preview that failed, or bytes that aren't their own JCS: nothing is drawn and nothing is signed.
enum SignCheck {
    /// What the step itself says the bodies are for: the agent, the connection names it offers, and the one server they connect to.
    struct Expected: Equatable {
        var agent: String
        var names: Set<String> = []
        var server: String? = nil
    }

    enum Out: Equatable {
        /// Sign these bytes; draw `lines`, KIFF's words for each Card in the draft's order (none for connections alone).
        case sign(lines: [[String]])
        /// Nothing is drawn or signed; `why` names the condition that failed.
        case refuse(why: String)
    }

    static let draftKeys: Set<String> = ["agent_id", "label", "cards", "contract_digest", "openings_digest", "no_tools", "lines"]
    static let connectionKeys: Set<String> = ["name", "tool", "url", "audience", "mode", "control", "idempotency_argument",
                                              "resource_argument", "replace", "title"]
    static let digests = ["openings_digest", "contract_digest"]

    /// Checks `draft`, the exact bytes to send, against `preview`, KIFF's answer to this phone's own preview of them (nil: it failed).
    static func draft(_ draft: Data, preview: Data?, expected: Expected) -> Out {
        guard let d = canonical(draft) else { return .refuse(why: "canonical") }
        guard let preview, case .object(let p)? = try? JCS.parse(preview) else { return .refuse(why: "preview") }
        guard Set(d.keys).isSubset(of: draftKeys) else { return .refuse(why: "keys") }
        guard !expected.agent.trimmingCharacters(in: .whitespaces).isEmpty, text(d["agent_id"]) == expected.agent else {
            return .refuse(why: "agent")
        }
        for k in digests where (text(d[k]) ?? "") != (text(p[k]) ?? "") { return .refuse(why: "digest") }
        guard case .array(let cards)? = d["cards"], !cards.isEmpty else { return .refuse(why: "unworded") }
        var worded: [String: [String: JCS.Value]] = [:]
        if case .array(let said)? = p["cards"] {
            for case .object(let card) in said { if let id = text(card["id"]), worded[id] == nil { worded[id] = card } }
        }
        var lines: [[String]] = []
        for c in cards {
            guard case .object(let card) = c else { return .refuse(why: "unworded") }
            guard text(card["subject"]) == expected.agent else { return .refuse(why: "agent") }
            guard let id = text(card["id"]), let said = worded[id] else { return .refuse(why: "unworded") }
            var words: [String] = []
            if case .array(let each)? = said["lines"] {
                for case .string(let line) in each where !line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { words.append(line) }
            }
            guard !words.isEmpty else { return .refuse(why: "unworded") }
            lines.append(words)
        }
        return .sign(lines: lines)
    }

    /// Checks `connections`, the exact bytes of a batch to send: the step's own names, once each, at its one server.
    static func connections(_ connections: Data, expected: Expected) -> Out {
        guard let o = canonical(connections) else { return .refuse(why: "canonical") }
        guard Set(o.keys) == ["connections"], case .array(let list)? = o["connections"] else { return .refuse(why: "keys") }
        guard let server = expected.server, !list.isEmpty else { return .refuse(why: "connection") }
        var seen: Set<String> = []
        for e in list {
            guard case .object(let c) = e else { return .refuse(why: "connection") }
            guard Set(c.keys).isSubset(of: connectionKeys) else { return .refuse(why: "keys") }
            guard let name = text(c["name"]), expected.names.contains(name), seen.insert(name).inserted else {
                return .refuse(why: "connection")
            }
            guard text(c["url"]) == server, text(c["audience"]) == server else { return .refuse(why: "connection") }
            guard case .bool(true)? = c["control"] else { return .refuse(why: "connection") }
        }
        return .sign(lines: [])
    }

    /// `body` parsed, only when it is exactly its own canonical JSON object.
    private static func canonical(_ body: Data) -> [String: JCS.Value]? {
        guard let parsed = try? JCS.parse(body), case .object(let o) = parsed,
              (try? JCS.canonical(parsed)) == body else { return nil }
        return o
    }

    private static func text(_ v: JCS.Value?) -> String? {
        if case .string(let s)? = v { return s }
        return nil
    }
}
