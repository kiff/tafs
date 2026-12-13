import Foundation

/// Voice calls with a taf (docs/voice.md): consent A read in the app's language, given and withdrawn, and a call's start.
extension TafsCloud {
    /// Whether calls are on, consent A as given, and its words in the app's language (`GET /v1/me/voice`).
    func voiceConsent() async throws -> VoiceConsentRead {
        try await send("GET", "/v1/me/voice")
    }

    /// The yes to consent A, naming the version and SHA-256 of the words drawn; 409 `consent_changed` when they aren't
    /// the ones in force, so a yes never covers words the person didn't see.
    func giveVoiceConsent(version: String, sha256: String) async throws -> VoiceConsentRead {
        try await send("POST", "/v1/me/voice/consent", body: ["version": version, "sha256": sha256])
    }

    /// Withdraws consent A, which ends an open call at once.
    func withdrawVoiceConsent() async throws -> VoiceConsentRead {
        try await send("DELETE", "/v1/me/voice/consent")
    }

    /// Starts a call with the taf tafs cloud knows as `cloudID` (docs/voice.md, A call), in the BCP 47 `lang` the person
    /// speaks. The id is tafs cloud's own, as the chat's reads send it, never the KIFF agent the app keys a taf by: a call
    /// on the agent's id is refused `not_your_taf`. tafs cloud checks the switch, consent A, that the taf is the person's
    /// and isn't Coach, and the minutes, then answers the relay's address and the call's one-time credentials.
    /// How long a call's start may wait for tafs cloud. Talk is off while it waits, and a start sent over a line that dropped can
    /// hang until its timeout (the iPad's call of 11 Dec: Talk stayed off after the connection came back), so it gives up well
    /// before the requests' 70 s and Talk can be tapped again.
    static let voiceStartWait: TimeInterval = 15

    /// Ends the person's own open call on tafs cloud (`POST /v1/me/voice/end`), whatever the relay heard: End sends it beside
    /// the relay's `hangup`, so a call whose socket went while the app was away never stays open on the account. Ending none
    /// is fine (`ended: false`); another person's call is never ended.
    /// `call`: the id the start answered, so only that call ends; without it, the open call the person started.
    @discardableResult
    func endVoice(call: String? = nil) async throws -> VoiceEnded {
        try await send("POST", "/v1/me/voice/end", body: call.map { ["call": $0] } ?? [String: String](), timeout: Self.voiceStartWait)
    }

    func startVoice(cloudID: String, lang: String, car: VoiceCar? = nil) async throws -> VoiceStart {
        try await send("POST", "/v1/tafs/\(escaped(cloudID))/voice/session", body: VoiceStartBody(lang: lang, car: car),
                       timeout: Self.voiceStartWait)
    }
}

/// A call from the car (docs/voice.md, "In the car"): the phone says whether it was unlocked since it connected to the car,
/// and tafs cloud refuses a car call without it (`car_locked`). tafs cloud can't see the phone; this is the app's own report.
struct VoiceCar: Equatable {
    let unlocked: Bool
}

/// The start's body: the language, and for a car call `car` with `car_unlocked`; a phone call sends the language alone.
struct VoiceStartBody: Encodable, Equatable {
    let lang: String
    let car: Bool?
    let carUnlocked: Bool?

    init(lang: String, car: VoiceCar?) {
        self.lang = lang
        self.car = car == nil ? nil : true
        carUnlocked = car?.unlocked
    }

    enum CodingKeys: String, CodingKey { case lang, car, carUnlocked = "car_unlocked" }
}

/// tafs cloud's answer to End: whether an open call of this person's was ended.
struct VoiceEnded: Decodable, Equatable {
    var ended = false
    enum CodingKeys: String, CodingKey { case ended }
    init(ended: Bool = false) { self.ended = ended }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ended = (try? c.decodeIfPresent(Bool.self, forKey: .ended)) ?? false
    }
}
