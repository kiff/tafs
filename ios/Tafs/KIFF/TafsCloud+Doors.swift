import Foundation

/// A taf's doors (docs/doors.md): where work reaches it from outside the app, with the
/// answer going back the same way. tafs cloud keeps them; the phone opens, pairs and
/// closes them with the owner's session.
extension TafsCloud {
    /// One door: an email address or a WhatsApp number.
    struct Door: Decodable, Equatable, Identifiable {
        struct Key: Decodable, Equatable, Identifiable {
            let id: String
            var name: String? = nil
            /// Paired by tafs: the owner's own sign-in email.
            var auto: Bool = false
            /// An application's key (an `api` door): its last four characters and when it was made and last used.
            /// Never the key itself, which tafs cloud shows once, when it's made.
            var last4: String? = nil
            var madeAt: String? = nil
            var lastUsedAt: String? = nil

            enum CodingKeys: String, CodingKey {
                case id, name, auto, last4
                case madeAt = "made_at", lastUsedAt = "last_used_at"
            }
            init(id: String, name: String? = nil, auto: Bool = false, last4: String? = nil, madeAt: String? = nil,
                 lastUsedAt: String? = nil) {
                self.id = id; self.name = name; self.auto = auto
                self.last4 = last4; self.madeAt = madeAt; self.lastUsedAt = lastUsedAt
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                id = try c.decode(String.self, forKey: .id)
                name = try? c.decodeIfPresent(String.self, forKey: .name)
                auto = (try? c.decode(Bool.self, forKey: .auto)) ?? false
                last4 = try? c.decodeIfPresent(String.self, forKey: .last4)
                madeAt = try? c.decodeIfPresent(String.self, forKey: .madeAt)
                lastUsedAt = try? c.decodeIfPresent(String.self, forKey: .lastUsedAt)
            }
        }

        let id: String
        let app: String
        let kind: String
        let label: String
        var open: Bool
        let address: String
        /// "proven": it can tell who wrote, so it holds keys. "none": everything knocks.
        let proof: String
        /// How it knows who's writing, in a line.
        let how: String
        var keys: [Key]
        /// Today's messages from the owner and paired senders, and their cap.
        var today: Int
        var limit: Int
        var resting: Bool
        /// Today's messages from anyone else, and their own cap.
        var othersToday: Int? = nil
        var othersLimit: Int? = nil
        /// tafs cloud's words for the door (docs/doors.md), shown as they are; none from an older tafs cloud.
        var words: Words? = nil
        /// A Slack door's connection, channel and planque subscription: removing the door
        /// takes the subscription back first.
        var grant: String? = nil
        var channel: String? = nil
        var trigger: String? = nil
        /// An `api` door ("From another application": a company's own software handing a taf work): today's requests and those waiting, and the
        /// last request's state and when. None on any other door, or from a tafs cloud without them.
        var counts: Counts? = nil
        var lastRequest: LastRequest? = nil

        struct Counts: Decodable, Equatable {
            var today: Int? = nil
            var waiting: Int? = nil
        }

        /// The door's last request: its state, when, and tafs cloud's word for that state in the reader's language.
        struct LastRequest: Decodable, Equatable {
            let status: String
            let at: String
            var words: String? = nil
            /// What the app draws: tafs cloud's word, never one the app maps from `status`; `status` only until it's sent.
            var shown: String {
                let w = words?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                return w.isEmpty ? status : w
            }
        }

        /// Where the door stands, what a tap on it does, and that its settings are below; on an email door that proves who
        /// writes, its two answer settings' words (`proven_senders`, `replies`), each drawn only when whole, and Pair
        /// someone's ⓘ sheet (`pair_sheet`), whole or none, as on Android.
        struct Words: Decodable, Equatable {
            let state: String
            let tap: String
            let settings: String
            var provenSenders: SettingText? = nil
            var replies: SettingText? = nil
            var pairSheet: SwitchSheet? = nil

            enum CodingKeys: String, CodingKey { case state, tap, settings, provenSenders = "proven_senders", replies, pairSheet = "pair_sheet" }
            init(state: String, tap: String, settings: String, provenSenders: SettingText? = nil, replies: SettingText? = nil, pairSheet: SwitchSheet? = nil) {
                self.state = state; self.tap = tap; self.settings = settings
                self.provenSenders = provenSenders; self.replies = replies; self.pairSheet = pairSheet
            }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                state = try c.decode(String.self, forKey: .state)
                tap = try c.decode(String.self, forKey: .tap)
                settings = try c.decode(String.self, forKey: .settings)
                provenSenders = try c.decodeIfPresent(SettingText.self, forKey: .provenSenders)
                replies = try c.decodeIfPresent(SettingText.self, forKey: .replies)
                // A sheet that isn't whole is none, and never stops the door's words being read.
                pairSheet = c.switchSheet(forKey: .pairSheet)
            }
        }

        /// One of a door's answer settings, in tafs cloud's words: its name, what turning it on does, the Face ID prompt's
        /// words when it's turned on, and its ⓘ sheet. The switch is drawn only with the first three, as on Android: no
        /// setting that lets a taf answer strangers or send unread is drawn in the app's own words. Read leniently, so a
        /// setting of another shape is none, never an unread door.
        struct SettingText: Decodable, Equatable {
            var title = ""
            var line = ""
            var onPrompt = ""
            var sheet: SwitchSheet? = nil

            var whole: Bool { [title, line, onPrompt].allSatisfy { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } }

            enum CodingKeys: String, CodingKey { case title, line, onPrompt = "on_prompt", sheet }
            init(title: String = "", line: String = "", onPrompt: String = "", sheet: SwitchSheet? = nil) {
                self.title = title; self.line = line; self.onPrompt = onPrompt; self.sheet = sheet
            }
            init(from decoder: Decoder) throws {
                guard let c = try? decoder.container(keyedBy: CodingKeys.self) else { return }
                func text(_ key: CodingKeys) -> String { ((try? c.decodeIfPresent(String.self, forKey: key)) ?? nil) ?? "" }
                title = text(.title); line = text(.line); onPrompt = text(.onPrompt)
                sheet = c.switchSheet(forKey: .sheet)
            }
        }

        enum CodingKeys: String, CodingKey {
            case id, app, kind, label, open, address, proof, how, keys, today, limit, resting, words, grant, channel, trigger, counts
            case othersToday = "others_today", othersLimit = "others_limit", lastRequest = "last_request"
            case provenSenders = "proven_senders", replies
        }

        /// The email door's answer settings, as tafs cloud keeps them: whether a proven sender who isn't paired starts work,
        /// and whether replies to paired senders go by themselves (`auto`) or wait (`ask`). Nil from a door without them.
        var provenSenders: Bool? = nil
        var replies: String? = nil
        /// Whether this door draws its answer settings: an email door that proves who writes.
        var hasAnswerSettings: Bool { kind == "email" && proof == "proven" }

        var holdsKeys: Bool { proof == "proven" }
        /// A door "From another application": its keys, reopening and removal are signed (docs/doors.md).
        var isAPI: Bool { kind == "api" }
    }

    /// An app a door can open on here.
    struct DoorApp: Decodable, Equatable, Identifiable {
        let id: String
        let label: String
        let kind: String
        let proof: String
        let how: String
    }

    /// Someone without a key wrote: the owner decides.
    struct Knock: Decodable, Equatable, Identifiable {
        let id: String
        let door: String
        let app: String
        let from: String
        var name: String? = nil
        /// "pass", "fail" (the sender check failed) or "none" (the door can't tell).
        let proof: String
        var subject: String? = nil
        let text: String
        var attachments: Int = 0
        let at: Date
        let state: String
        /// Not a message: the line saying the door had its day's messages, from the owner and
        /// paired senders ("keys") or from anyone else ("others"), and how many more were dropped.
        var rest: String? = nil
        var dropped: Int = 0
        /// Its sender was paired from it; the message still waits (kiff/tafs#236, item 18).
        var paired = false
        /// The case this knock is on, when tafs cloud keeps cases (`case`): an app that draws that case leaves the knock out.
        var caseID: String? = nil

        enum CodingKeys: String, CodingKey { case id, door, app, from, name, proof, subject, text, attachments, at, state, rest, dropped, paired, caseID = "case" }
        init(id: String, door: String, app: String, from: String, name: String? = nil, proof: String, subject: String? = nil,
             text: String, attachments: Int = 0, at: Date, state: String = "open", rest: String? = nil, dropped: Int = 0) {
            self.id = id; self.door = door; self.app = app; self.from = from; self.name = name; self.proof = proof
            self.subject = subject; self.text = text; self.attachments = attachments; self.at = at; self.state = state
            self.rest = rest; self.dropped = dropped
        }

        var isLine: Bool { rest != nil }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            door = try c.decode(String.self, forKey: .door)
            app = try c.decode(String.self, forKey: .app)
            from = try c.decode(String.self, forKey: .from)
            name = try? c.decodeIfPresent(String.self, forKey: .name)
            proof = (try? c.decode(String.self, forKey: .proof)) ?? "none"
            subject = try? c.decodeIfPresent(String.self, forKey: .subject)
            text = (try? c.decode(String.self, forKey: .text)) ?? ""
            attachments = (try? c.decode(Int.self, forKey: .attachments)) ?? 0
            at = try c.decode(Date.self, forKey: .at)
            state = (try? c.decode(String.self, forKey: .state)) ?? "open"
            rest = try? c.decodeIfPresent(String.self, forKey: .rest)
            dropped = (try? c.decode(Int.self, forKey: .dropped)) ?? 0
            paired = (try? c.decode(Bool.self, forKey: .paired)) ?? false
            caseID = try? c.decodeIfPresent(String.self, forKey: .caseID)
        }

        /// Who wrote, as the owner reads it.
        var who: String { name.map { "\($0) (\(from))" } ?? from }
    }

    struct Doors: Decodable, Equatable {
        var doors: [Door]
        var apps: [DoorApp]
        var knocks: [Knock]
        /// Replies held for the owner to send, and writers the taf couldn't answer (TafsCloud+HeldReplies.swift).
        var replies: [HeldReply] = []
        var unanswered: [Unanswered] = []

        init(doors: [Door], apps: [DoorApp], knocks: [Knock], replies: [HeldReply] = [], unanswered: [Unanswered] = []) {
            self.doors = doors; self.apps = apps; self.knocks = knocks; self.replies = replies; self.unanswered = unanswered
        }

        /// Each door, app, knock, reply and writer is read on its own: one this app can't read is left out, and never
        /// hides the others (an `api` door on a build without it, say, must leave email and WhatsApp showing; a reply
        /// without its words is none, since the app has no words of its own for it).
        init(from decoder: Decoder) throws {
            enum K: String, CodingKey { case doors, apps, knocks, replies, unanswered }
            let c = try decoder.container(keyedBy: K.self)
            doors = ((try? c.decode([LenientItem<Door>].self, forKey: .doors)) ?? []).compactMap(\.value)
            apps = ((try? c.decode([LenientItem<DoorApp>].self, forKey: .apps)) ?? []).compactMap(\.value)
            knocks = ((try? c.decode([LenientItem<Knock>].self, forKey: .knocks)) ?? []).compactMap(\.value)
            replies = ((try? c.decode([LenientItem<HeldReply>].self, forKey: .replies)) ?? []).compactMap(\.value)
            unanswered = ((try? c.decode([LenientItem<Unanswered>].self, forKey: .unanswered)) ?? []).compactMap(\.value)
        }
    }

    private struct DoorResponse: Decodable { let door: Door }

    func doors(_ id: String) async throws -> Doors {
        try await send("GET", "/v1/tafs/\(escaped(id))/doors")
    }

    /// Turns a door on. Email needs nothing more; WhatsApp, its signup's code and ids. `proof` is this phone's signed read
    /// of its planque grants (`Planque-Device-Signature`), sent when the phone holds a key: tafs cloud reads the account's
    /// connections with it, so a Slack door goes only on the taf's own Slack bot connection.
    func addDoor(_ id: String, app: String, extra: [String: String] = [:], proof: String? = nil) async throws -> Door {
        var body = extra
        body["app"] = app
        let r: DoorResponse = try await send("POST", "/v1/tafs/\(escaped(id))/doors", body: body,
                                             headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:])
        return r.door
    }

    /// The email door's answer settings, as sent to `PATCH …/doors/{door}`: only the fields that change, in this order, as
    /// Android sends them. The bytes are what Face ID signs when the change widens.
    nonisolated static func doorAnswersBody(replies: String? = nil, provenSenders: Bool? = nil) -> Data {
        var fields: [String] = []
        if let replies { fields.append("\"replies\":\"\(replies == "auto" ? "auto" : "ask")\"") }
        if let provenSenders { fields.append("\"proven_senders\":\(provenSenders)") }
        return Data(("{" + fields.joined(separator: ",") + "}").utf8)
    }

    /// Turning either on lets the taf answer someone outside, or send, with no one reading first: Face ID signs it.
    nonisolated static func doorAnswersWiden(replies: String?, provenSenders: Bool?) -> Bool {
        replies == "auto" || provenSenders == true
    }

    /// Changes the email door's answer settings, signed when it widens (`KIFF-Device-Signature`), else with the session.
    /// tafs cloud answers with the door as it now is.
    func setDoorAnswers(_ id: String, door: String, body: Data, signature: String?) async throws -> Door {
        let data = try await sendData("PATCH", doorPath(id, door: door), body: KIFFClient.RawJSON(data: body),
                                      headers: signature.map { ["KIFF-Device-Signature": $0] } ?? [:])
        return try KIFFClient.decoder.decode(DoorResponse.self, from: data).door
    }

    func setDoorOpen(_ id: String, door: String, open: Bool) async throws -> Door {
        let r: DoorResponse = try await send("PATCH", "/v1/tafs/\(escaped(id))/doors/\(escaped(door))", body: ["open": open])
        return r.door
    }

    func removeDoor(_ id: String, door: String) async throws {
        struct Response: Decodable { let removed: String }
        let _: Response = try await send("DELETE", "/v1/tafs/\(escaped(id))/doors/\(escaped(door))")
    }

    func pair(_ id: String, door: String, sender: String, name: String?) async throws -> Door {
        var body = ["id": sender]
        if let name, !name.isEmpty { body["name"] = name }
        let r: DoorResponse = try await send("POST", "/v1/tafs/\(escaped(id))/doors/\(escaped(door))/keys", body: body)
        return r.door
    }

    func unpair(_ id: String, door: String, sender: String) async throws -> Door {
        let r: DoorResponse = try await send("DELETE", "/v1/tafs/\(escaped(id))/doors/\(escaped(door))/keys/\(escaped(sender))")
        return r.door
    }

    /// The owner's answer to a knock: "do" (with their own words, if they wrote some),
    /// "pair" or "ignore".
    func answerKnock(_ id: String, knock: String, action: String, say: String? = nil) async throws {
        struct Response: Decodable { let state: String }
        var body = ["action": action]
        if let say, !say.isEmpty { body["say"] = say }
        let _: Response = try await send("POST", "/v1/tafs/\(escaped(id))/doors/knocks/\(escaped(knock))", body: body)
    }

    /// The page that runs WhatsApp's signup for this taf, served by tafs cloud.
    func whatsappSignupURL(_ id: String) -> URL? {
        var c = URLComponents(url: baseURL.appendingPathComponent("doors/whatsapp/connect"), resolvingAgainstBaseURL: false)
        c?.queryItems = [URLQueryItem(name: "taf", value: id)]
        return c?.url
    }
}
