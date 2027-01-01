import Foundation

/// What Setup's conversation has made so far, for the "Taking shape" panel beside it on
/// a wide screen (kiff/tafs#85): the taf's name, the plan, the tools it connects and the
/// Card it drafts. Read only from what the app already holds: the thread, planque's
/// grants and KIFF's drafts. Nothing here asks a server for more.
struct SetupShape: Equatable {
    struct Step: Equatable {
        enum State: Equatable { case done, needsYou, now, toDo, failed, skipped }
        let label: String
        let state: State
    }

    /// A vendor the conversation connects, from planque's grant.
    struct Tool: Equatable, Identifiable {
        enum State: Equatable { case connected, signedIn, waiting, failed(String?) }
        /// planque's grant id.
        let id: String
        let vendor: String
        let state: State
        /// The tools the taf calls through it, once connected.
        let actions: [String]
    }

    /// The taf's Cards as KIFF drafted them: a draft until the owner confirms it.
    struct Card: Equatable {
        let agent: String
        /// What the owner reads it as: "Refunds assistant's Card".
        var title = ""
        let lines: [String]
        let confirmed: Bool
    }

    /// The taf's name, once Setup hands it over.
    var name: String?
    /// The plan's title, such as "Connect Stripe".
    var title: String?
    var steps: [Step] = []
    var tools: [Tool] = []
    var card: Card?

    var isEmpty: Bool { name == nil && steps.isEmpty && tools.isEmpty && card == nil }

    /// The name heading "Taking shape": the taf the chat made last, until a card for another comes after it; from that card on,
    /// KIFF's name for that one (its draft's label), and the one made before again after a no to it, or once it's drawn again.
    /// Before any taf is made, none. As Windows' v1.2.55: a second taf begun in the same chat stood under the first one's name.
    static func name(shown: [SetupComponent], thread: SetupThread, drafts: [String: KIFFClient.AgentDraft],
                     states: [String: AppModel.CardState]) -> String? {
        guard let made = shown.lastIndex(where: { $0.type == .result && $0.taf != nil }) else { return nil }
        let next = shown[(made + 1)...].last { c in
            c.type == .approval && c.draft != nil && states[c.id] != .declined && !thread.replaced(c.id)
        }
        let named = next.flatMap { c in c.draft.flatMap { drafts[$0]?.label }?.trimmingCharacters(in: .whitespacesAndNewlines) }
        if let named, !named.isEmpty { return named }
        return shown[made].taf?.name
    }

    /// `waiting` is the card waiting for the owner; `states` each card's state, by id, as
    /// `AppModel.setupCardState` says.
    init(thread: SetupThread, grants: [PlanqueClient.Grant], drafts: [String: KIFFClient.AgentDraft],
         waiting: String?, states: [String: AppModel.CardState]) {
        let shown = thread.components.map(\.component)
        name = Self.name(shown: shown, thread: thread, drafts: drafts, states: states)

        // The plan, as Setup keeps it. Its step at work waits for the owner when a card does.
        if let plan = thread.plan?.component {
            title = plan.title
            var waited = false
            steps = (plan.steps ?? []).map { step in
                switch step.status {
                case "done": return Step(label: step.label, state: .done)
                case "failed": return Step(label: step.label, state: .failed)
                case "skipped": return Step(label: step.label, state: .skipped)
                case "active":
                    let needsYou = waiting != nil && !waited
                    waited = waited || needsYou
                    return Step(label: step.label, state: needsYou ? .needsYou : .now)
                default: return Step(label: step.label, state: .toDo)
                }
            }
        } else {
            // No plan shown: what Setup asked of the owner, and where each stands. A card Coach drew again is history, not a
            // step: the newer one is the step, and one that had its yes before it stays, done.
            steps = thread.asks.compactMap { ask -> Step? in
                let c = ask.component
                if thread.replaced(c.id), states[c.id] != .done { return nil }
                let vendor = grants.first { $0.id == c.grant }?.vendor ?? c.service
                let label: String
                switch c.type {
                case .approval: label = Words.Coach.Shape.approveNamed(vendor: vendor ?? Words.Coach.Shape.theConnection)
                case .signIn: label = vendor.map { Words.Coach.SignIn.at(vendor: $0) } ?? Words.Coach.SignIn.atVendor
                default: label = c.text ?? c.title ?? Words.NeedsYou.answer
                }
                if ask.id == waiting { return Step(label: label, state: .needsYou) }
                if c.type == .confirm {
                    // Answered, or written past: the conversation went on without it.
                    return Step(label: label, state: thread.answer(to: c.id) != nil ? .done : .skipped)
                }
                switch states[c.id] ?? .needsYou {
                case .done: return Step(label: label, state: .done)
                case .declined, .askedAgain: return Step(label: label, state: .skipped)
                case .failed: return Step(label: label, state: .failed)
                case .working: return Step(label: label, state: .now)
                case .needsYou: return Step(label: label, state: .toDo)
                }
            }
        }

        // The latest draft an approval names that KIFF has shown the app.
        let named = shown.filter { $0.type == .approval }.compactMap { c in c.draft.flatMap { id in drafts[id] } }
        let shownDraft = named.last(where: { $0.noTools != true })

        // The grants the conversation's cards name, in the order they came, then the rest of that draft's connections in its
        // order (KIFF's `connections`, each `{grant, digest}`), each once: a whole job's card names its first app alone, and its
        // draft each app it connects, so a job whose apps were all connected already lists every one. A grant planque hasn't
        // shown stays out, as a card's does.
        let connected = (shownDraft?.connects ?? []).compactMap { value -> String? in
            guard case .object(let o) = value, case .string(let grant)? = o["grant"] else { return nil }
            return grant
        }
        var seen: Set<String> = []
        tools = (shown.compactMap(\.grant) + connected).compactMap { id -> Tool? in
            guard !seen.contains(id), let grant = grants.first(where: { $0.id == id }) else { return nil }
            seen.insert(id)
            let state: Tool.State
            if grant.connected {
                state = .connected
            } else if grant.status == "failed" || grant.status == "disconnected" {
                // planque's words for its state, never its `reason` (English, for the log).
                state = .failed(grant.statusWords.flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 })
            } else if grant.holdsSignIn {
                state = .signedIn
            } else {
                state = .waiting
            }
            return Tool(id: id, vendor: grant.vendor, state: state, actions: grant.connected ? grant.request.tools.map(\.action) : [])
        }

        if let draft = shownDraft {
            card = Card(agent: draft.agentID, title: draft.cardTitle, lines: draft.lines, confirmed: draft.confirmed)
        }
    }
}

extension AppModel {
    /// Setup's conversation so far, for the "Taking shape" panel (kiff/tafs#85).
    var setupShape: SetupShape {
        let states = Dictionary(setupThread.asks.map { ($0.id, setupCardState($0.component)) }, uniquingKeysWith: { a, _ in a })
        return SetupShape(thread: setupThread, grants: grants, drafts: setupDrafts, waiting: setupWaiting?.id, states: states)
    }
}
