import Foundation

/// "Get tafs ready" (app 1.2): the checklist at the top of Home, from `GET /v1/ready` (contracts/tafs-ready*.json). Each
/// step's state is tafs cloud's, read from the records that answer it, never a flag kept on this device, so every device
/// agrees. It carries no words: each step's title and button are the app's own. Read leniently: a step the app doesn't
/// know (one added later) is left out, never the list, and the app counts what it shows itself.
extension TafsCloud {
    struct Ready: Decodable, Equatable {
        /// The steps this app draws, in its own order of ids.
        enum StepID: String, CaseIterable {
            case plan, alerts, app, job, card, chrome, computer, watch
        }

        enum State: String {
            case done, todo, unknown
        }

        struct Step: Decodable, Equatable, Identifiable {
            let id: StepID
            let state: State
            /// Not counted in "N of M done": Chrome, the computer and the watch.
            var optional = false

            /// Drawn as done only on tafs cloud's own `done`; an unknown state is drawn as to do.
            var done: Bool { state == .done }

            enum CodingKeys: String, CodingKey { case id, state, optional }

            init(id: StepID, state: State, optional: Bool = false) {
                self.id = id; self.state = state; self.optional = optional
            }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                guard let id = ((try? c.decodeIfPresent(String.self, forKey: .id)) ?? nil).flatMap(StepID.init(rawValue:)) else {
                    throw DecodingError.dataCorrupted(.init(codingPath: c.codingPath, debugDescription: "a step this app doesn't know"))
                }
                self.id = id
                // A state that doesn't read is unknown: drawn as to do, never as done.
                state = ((try? c.decodeIfPresent(String.self, forKey: .state)) ?? nil).flatMap(State.init(rawValue:)) ?? .unknown
                optional = ((try? c.decodeIfPresent(Bool.self, forKey: .optional)) ?? nil) == true
            }
        }

        /// Every step the app knows, in tafs cloud's order, each id once.
        var steps: [Step] = []

        enum CodingKeys: String, CodingKey { case steps }

        init(steps: [Step] = []) { self.steps = steps }

        /// An answer whose `steps` is missing or isn't a list doesn't read (vectors/ready-read.json: no checklist), so what
        /// Home showed stays; a list reads leniently, step by step.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            var seen = Set<StepID>()
            steps = try c.decode([LenientItem<Step>].self, forKey: .steps)
                .compactMap(\.value).filter { seen.insert($0.id).inserted }
        }

        /// The counted steps (not optional), in order.
        var counted: [Step] { steps.filter { !$0.optional } }
        /// The optional ones, behind Show.
        var optionalSteps: [Step] { steps.filter(\.optional) }
        /// "N of M done", counted from the steps the app shows: tafs cloud's `left` is a hint, never the count.
        var doneCount: Int { counted.filter(\.done).count }
        /// Every counted step is done, and there is at least one: the checklist leaves Home. A list with no counted step
        /// read (steps this build doesn't know, or none) is never complete; whether it's shown is Home's to decide.
        var complete: Bool { !counted.isEmpty && counted.allSatisfy(\.done) }
        /// Home draws the checklist (before the person's own Hide): some counted step, and not every one done.
        var shows: Bool { !counted.isEmpty && !complete }
    }

    func ready() async throws -> Ready {
        try await send("GET", "/v1/ready")
    }
}
