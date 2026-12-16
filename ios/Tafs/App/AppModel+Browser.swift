import Foundation

/// Browser batch 2 on the iPhone (docs/api.md, "How a taf uses websites: the two ways, and sign-in health"): Sign in again
/// in planque's live view, Later and Skip this run on Needs you's sign-in items, the other way's button as an ask to Coach,
/// and Disconnect on a connection tafs cloud offered as unused. The app works out nothing: every word is tafs cloud's or
/// planque's, and each act is theirs to allow.
extension AppModel {
    /// Sign in again on a cloud connection's saved sign-in, from Connect apps, a taf's setup or Needs you: planque's live
    /// view, asked for fresh each time with this phone's key. `key` is the row or item it's for, where a failure is said.
    func openSiteSignIn(grant: String, key: String) async {
        guard mode == .kiff, planqueReady, let tenant = kiffTenant else { return }
        let gen = accountGeneration
        signInProblem[key] = nil
        planque.tenant = tenant
        planque.signer = planqueSigning()
        defer { planque.signer = nil }
        do {
            let view = try await routineInWindow(Words.Connect.signInAgain) { try await planque.siteSignIn(grant: grant) }
            guard gen == accountGeneration else { return }
            // Opened only on planque's own https origin; anything else is never shown.
            guard view.opens(on: planque.baseURL) else {
                signInProblem[key] = Words.Error.down
                return
            }
            siteSignInView = view
            SiteSignInPresentation.show(view, planque: planque.baseURL) { [weak self] in
                Task { await self?.closeSiteSignIn() }
            }
        } catch {
            guard gen == accountGeneration else { return }
            signInProblem[key] = error.localizedDescription
        }
    }

    /// The live view closed: it lapses at planque. What it changed shows on the next reads.
    func closeSiteSignIn() async {
        SiteSignInPresentation.dismiss()
        siteSignInView = nil
        await refresh()
        if connectApps != nil { await loadConnectApps(connectAppsQuery) }
    }

    /// Later on a sign-in that needs the owner soon, or Skip this run on one that stopped: the item goes from Needs you at
    /// once and comes back if tafs cloud refuses, with its words.
    func putOff(_ need: SignInNeed) async {
        guard mode == .kiff else { return }
        let gen = accountGeneration
        signInProblem[need.id] = nil
        let shown = signInNeeds
        signInNeeds.removeAll { $0.id == need.id }
        do {
            if need.stopped {
                try await cloud.skipHeldSignIn(taf: need.taf.id)
            } else {
                try await cloud.laterSignIn(grant: need.grant, site: need.site)
            }
            guard gen == accountGeneration else { return }
            await refresh()
        } catch {
            guard gen == accountGeneration else { return }
            signInNeeds = shown
            signInProblem[need.id] = (error as? TafsCloud.CloudError)?.words ?? error.localizedDescription
        }
    }

    /// The other way's button on a taf's setup ("Use your Chrome instead"): Coach on the taf, with tafs cloud's ask written
    /// in for the owner to read and send. Nothing is sent from here.
    func askCoachToSwitchWay(_ tafID: UUID, ask: String) {
        guard mode == .kiff, mayUseCoach, manages(tafID) else { return }
        improveTaf(tafID)
        setupDraft = ask
        coachOpen = true
    }

    /// Disconnect on a connection tafs cloud offered as unused: tafs cloud checks again first, with this phone's signed
    /// grants read. Still unused, it's planque's own disconnect, as any other (Face ID, then the signed end). In use now,
    /// nothing is disconnected: tafs cloud's words say why, and the setup is read again. True when it was disconnected.
    func disconnectUnused(_ tafID: UUID, grant: String) async -> Bool {
        guard mode == .kiff, let taf = cloudTaf(for: tafID) else { return false }
        let gen = accountGeneration
        unusedRefused[grant] = nil
        planque.tenant = kiffTenant
        let proof = try? await planque.grantsReadProof(signedBy: planqueSigning())
        let check: TafsCloud.DisconnectCheck
        do {
            check = try await cloud.disconnectCheck(taf: taf.id, grant: grant, proof: proof)
        } catch {
            guard gen == accountGeneration else { return false }
            unusedRefused[grant] = (error as? TafsCloud.CloudError)?.words ?? error.localizedDescription
            return false
        }
        guard gen == accountGeneration else { return false }
        switch check {
        case .inUse(let words):
            unusedRefused[grant] = words ?? Words.Error.down
            await loadTafSetup(tafID)
            return false
        case .unused:
            let done = await disconnect(grantID: grant)
            if done { await loadTafSetup(tafID) }
            return done
        }
    }
}
