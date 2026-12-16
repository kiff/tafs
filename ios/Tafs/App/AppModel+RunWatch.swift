import Foundation

/// Coach step 4b on the iPhone and iPad: watching a taf's run in planque's hosted browser, view only. planque answers the
/// grant's owner alone, and keeps no picture: each poll's is the worker's latest, held in its memory for the call.
extension AppModel {
    /// A watch link for the runs of a hosted browser connection, signed with this phone's key.
    func startRunWatch(grant: String) async throws -> URL {
        guard mode == .kiff, planqueReady, let tenant = kiffTenant else { throw PlanqueClient.PlanqueError.notSigning }
        planque.tenant = tenant
        planque.signer = planqueSigning()
        defer { planque.signer = nil }
        return try await routineInWindow(Words.WatchRun.open) { try await planque.startRunWatch(grantID: grant) }
    }

    /// One poll of that link.
    func runWatchFrame(_ link: URL) async throws -> PlanqueClient.RunWatchFrame {
        try await planque.runWatchFrame(link)
    }
}
