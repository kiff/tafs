import Foundation

/// Browser batch 2's calls to tafs cloud (docs/api.md, "How a taf uses websites: the two ways, and sign-in health"): Later
/// and Skip this run on a sign-in that needs the owner, and the check before a connection no version uses is disconnected.
/// Each is the person's own session; the disconnect itself stays planque's, signed by this phone.
extension TafsCloud {
    /// Later, on a sign-in that needs the owner soon: it's hidden for everyone on the account until planque's next check of
    /// that site (`POST /v1/needs-you/sign-in/{grant}/{site}/later`).
    func laterSignIn(grant: String, site: String) async throws {
        _ = try await sendData("POST", "/v1/needs-you/sign-in/\(escaped(grant))/\(escaped(site))/later", body: [String: String]())
    }

    /// Skip this run, on a run a stopped sign-in holds: that held run's item goes; a later firing held again shows again
    /// (`POST /v1/tafs/{id}/held-sign-in/skip`).
    func skipHeldSignIn(taf: String) async throws {
        _ = try await sendData("POST", "/v1/tafs/\(escaped(taf))/held-sign-in/skip", body: [String: String]())
    }

    /// What tafs cloud answers at the tap on a connection it offered as unused.
    enum DisconnectCheck: Equatable, Sendable {
        /// Still unused: the usual disconnect goes on.
        case unused
        /// Something uses it now, in tafs cloud's words: nothing is disconnected.
        case inUse(String?)
    }

    /// The check at the tap on Disconnect, for a connection tafs cloud offered as unused
    /// (`POST /v1/tafs/{id}/connections/{grant}/disconnect-check`, with this phone's signed grants read). It disconnects
    /// nothing: a 409 `in_use` comes back as `.inUse` with tafs cloud's words; any other failure throws.
    func disconnectCheck(taf: String, grant: String, proof: String?) async throws -> DisconnectCheck {
        do {
            _ = try await sendData("POST", "/v1/tafs/\(escaped(taf))/connections/\(escaped(grant))/disconnect-check",
                                   body: [String: String](), headers: proof.map { ["Planque-Device-Signature": $0] } ?? [:])
            return .unused
        } catch let error as TafsCloud.CloudError where error.status == 409 {
            return .inUse(error.words)
        }
    }
}
