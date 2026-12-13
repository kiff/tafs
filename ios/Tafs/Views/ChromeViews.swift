import SwiftUI

/// The browser connections that run in a Chrome ("Your Chrome", docs/chrome.md), as planque lists them on the Chrome: live ones only,
/// decided there once, never by the app. Unpairing the Chrome ends them, so they are read to the owner before it goes, and listed
/// under the Chrome.
enum ChromeConnections {
    /// The sites of those connections, as the owner reads them: "wikipedia.org, shop.example". Empty when none.
    static func sites(of connections: [PlanqueClient.Chrome.Connection]) -> String {
        var seen: [String] = []
        for site in connections.flatMap(\.sites) where !seen.contains(site) { seen.append(site) }
        return seen.joined(separator: ", ")
    }
}

/// Re-pairing replaces, never adds ("Your Chrome" 1, docs/chrome.md): which paired Chrome a new one replaces, and the connections
/// that move to it. The pick is the owner's; only a connection that is live on the Chrome replaced moves, with the sites planque
/// holds for it, which the phone's fingerprint then signs for the new Chrome (`ChromePairing.Carried`).
/// Which Chrome a browser connection runs in, and where it may move ("Your Chrome" 2 and 4).
enum ChromeSwitch {
    /// The action planque offers on this connection's row, only where its own `PUT …/chrome` would accept the move (one rule, in the
    /// service): the app keeps no status list of its own, and a planque that doesn't send it offers no move.
    static func action(of grant: PlanqueClient.Grant) -> PlanqueClient.Grant.Action? {
        guard grant.request.browser?.driver == "extension" else { return nil }
        return (grant.actions ?? []).first { $0.id == PlanqueClient.Grant.Action.useAnotherChrome && $0.known }
    }

    /// The sites to sign again for the new Chrome: the connection's own, **only if this phone's own signature verifies** them for the
    /// Chrome it uses now (`chrome_sites_sig` over `{chrome_id, grant, sites}`, by `phoneKey`, its approval key). Never from what planque
    /// says: a planque that widened the list would otherwise get the owner's signature over the wider one. Nil for anything else
    /// (no signature, another key, other sites, a connection carried here from an earlier Chrome).
    static func signedSites(of grant: PlanqueClient.Grant, phoneKey: Data) -> [String]? {
        guard let browser = grant.request.browser, browser.driver == "extension", let chrome = browser.chrome, !chrome.isEmpty,
              let sites = browser.sites, !sites.isEmpty, sites.count <= 100, let sig = grant.chromeSitesSig, !sig.isEmpty,
              ChromePairing.sitesSignatureHolds(sig, publicKeyDER: phoneKey, chromeID: chrome, grant: grant.id, sites: sites) else { return nil }
        return sites
    }

    /// The paired Chromes it could move to: every one but the one it uses.
    static func others(for grant: PlanqueClient.Grant, in chromes: [PlanqueClient.Chrome]) -> [PlanqueClient.Chrome] {
        chromes.filter { $0.id != grant.request.browser?.chrome }
    }
}

enum ChromeReplace {
    /// What the pick starts on: the Chrome with the offer's profile id; else, when the extension was reinstalled and its id is new,
    /// the one paired Chrome on the same browser and system. Nothing otherwise ("a new Chrome").
    static func preselect(offer: PlanqueClient.ChromeOffer, chromes: [PlanqueClient.Chrome]) -> PlanqueClient.Chrome? {
        if !offer.profileID.isEmpty, let same = chromes.first(where: { $0.profileID == offer.profileID }) { return same }
        // A reinstalled extension has a new profile id, so a Chrome with another id is still a candidate: the one of the same browser
        // and system (docs/chrome.md, "Your Chrome" 1). Two alike is never a guess, and the owner can pick another or none.
        let alike = chromes.filter { !offer.browser.isEmpty && $0.browser == offer.browser && !offer.os.isEmpty && $0.os == offer.os }
        return alike.count == 1 ? alike[0] : nil
    }

    /// The connections that move when `old` is replaced: each of its live connections (planque's list on the Chrome) whose sites **this
    /// phone's own signature verifies** for the Chrome replaced (`chrome_sites_sig` over `{chrome_id, grant, sites}`, by `phoneKey`, its
    /// approval key, from planque's grant read), with those sites, in planque's order. Never from what planque says: a connection
    /// without a verifying signature, one carried here from an earlier Chrome whose pairing this phone did not sign (or that names other
    /// sites), or one with no sites moves nothing and ends with the old Chrome, as unpairing does. A connection planque refuses to carry (pending, failed, ended) is left out. At most the
    /// extension's limits (50 connections, 100 sites each).
    static func carried(from old: PlanqueClient.Chrome, in grants: [PlanqueClient.Grant], phoneKey: Data) -> [ChromePairing.Carried] {
        (old.connections ?? []).compactMap { c in
            guard let g = grants.first(where: { $0.id == c.grant }), !["pending", "failed", "disconnected"].contains(g.status),
                  !c.sites.isEmpty, c.sites.count <= 100 else { return nil }
            // Signed by this phone for this Chrome, or carried here by a re-pairing that this phone signed (planque's `paired_with`).
            let signedHere = g.chromeSitesSig.map { sig in
                !sig.isEmpty && ChromePairing.sitesSignatureHolds(sig, publicKeyDER: phoneKey, chromeID: old.id, grant: c.grant, sites: c.sites)
            } ?? false
            let carriedHere = g.chromeSitesCarried == old.id && (old.pairedWith.map {
                ChromePairing.pairingVouches($0, phoneKey: phoneKey, chromeKeySHA256: old.keySHA256, grant: c.grant, sites: c.sites)
            } ?? false)
            guard signedHere || carriedHere else { return nil }
            return ChromePairing.Carried(grant: c.grant, sites: c.sites)
        }.prefix(50).map { $0 }
    }

    /// The connections on `old` that do not move: they end with it.
    static func ending(on old: PlanqueClient.Chrome, carried: [ChromePairing.Carried]) -> [PlanqueClient.Chrome.Connection] {
        (old.connections ?? []).filter { c in !carried.contains { $0.grant == c.grant } }
    }

    /// The connections that do move.
    static func moving(from old: PlanqueClient.Chrome, carried: [ChromePairing.Carried]) -> [PlanqueClient.Chrome.Connection] {
        (old.connections ?? []).filter { c in carried.contains { $0.grant == c.grant } }
    }
}

/// Account › Chrome (docs/chrome.md): the Chromes paired to the account, Pair a Chrome, and Unpair. It shows only once
/// planque offers Chromes (`AppModel.chromes` is nil until then): planque's switch decides, never the app.
struct ChromesView: View {
    static var title: String { Words.Chrome.title }
    @EnvironmentObject private var model: AppModel
    @State private var pairing = false
    @State private var removing: PlanqueClient.Chrome?

    var body: some View {
        List {
            if let error = model.chromesError {
                Section { Text(error).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true) }
            }
            Section {
                if (model.chromes ?? []).isEmpty {
                    Text(Words.Chrome.none).scaledFont(15).foregroundColor(Theme.dim)
                }
                ForEach(model.chromes ?? []) { chrome in
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(chrome.shownName).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                            if let browser = chrome.browser, let os = chrome.os {
                                Text(Words.Chrome.browserOn(browser: KIFFMapping.visible(browser), system: KIFFMapping.visible(os))).scaledFont(13).foregroundColor(Theme.dim)
                            }
                            let used = ChromeConnections.sites(of: chrome.connections ?? [])
                            if !used.isEmpty {
                                Text(Words.Chrome.usedFor(sites: used)).scaledFont(13).foregroundColor(Theme.soft)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        Spacer()
                        Button(Words.Chrome.remove) { removing = chrome }
                            .buttonStyle(.borderless)
                            .confirming()
                            .foregroundColor(Theme.no)
                    }
                    .accessibilityElement(children: .combine)
                }
            } footer: {
                Text(Words.Chrome.footer)
            }
            Section {
                Button { pairing = true } label: { Label(Words.Chrome.pair, systemImage: "globe") }
                    .confirming()
                    .accessibilityIdentifier("chrome.pair")
            } footer: {
                Text(Words.Chrome.profileNote)
            }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.reading)
        .screenBackground()
        .navigationTitle(Self.title)
        .task { await model.refreshChromes() }
        .refreshable { await model.refreshChromes() }
        .sheet(isPresented: $pairing, onDismiss: { Task { await model.refreshChromes() } }) { PairChromeView() }
        .confirmationDialog(removing.map { Words.Chrome.removeNamed(name: $0.shownName) } ?? "",
                            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                            titleVisibility: .visible) {
            Button(Words.Chrome.remove, role: .destructive) {
                if let chrome = removing { Task { await model.removeChrome(chrome) } }
                removing = nil
            }
        } message: {
            // What unpairing ends (Your Chrome 3): the connections run in this Chrome, and come back only by connecting again.
            if let chrome = removing {
                let ends = ChromeConnections.sites(of: chrome.connections ?? [])
                if !ends.isEmpty { Text(Words.Chrome.unpairEnds(sites: ends)) }
            }
        }
    }
}

/// Pairing a Chrome (docs/chrome.md, "Pairing"): the phone shows a code whose last six characters only it knows, the owner
/// types it into Chrome, and the phone shows that Chrome only once its proof holds under that secret. Then the owner names
/// it, and Face ID or Touch ID signs. Nothing is paired from the code alone.
///
/// Or the other way ("Pairing by QR"): Chrome shows a code, and the owner types it here (**Type the code instead**). The
/// model reads the Chrome behind it, checks its proof and claims it; the sheet then asks the match question (the four
/// characters the side panel shows), and only **Yes, it does** goes on to the same name and confirm. **No** ends the
/// pairing on planque. A claim the owner leaves unconfirmed is ended when the sheet closes. As Android's sheet; scanning the
/// QR waits for the camera's words.
struct PairChromeView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var pairing: AppModel.ChromePairingInProgress?
    @State private var step: AppModel.ChromePairingStep = .waiting
    @State private var name = ""
    @State private var outcome: String?
    @State private var sending = false
    /// The paired Chrome this one replaces ("Your Chrome" 1), by id; none is "a new Chrome".
    @State private var replacingID: String?
    /// A code Chrome showed: the typed field while it's open, a claim waiting for the match question, and the line that says
    /// why a code didn't lead to one.
    @State private var typing = false
    @State private var typed = ""
    @State private var claiming = false
    @State private var matching: AppModel.ChromeQRClaimed?
    @State private var qrLine: String?
    @State private var paired = false

    private var replacing: PlanqueClient.Chrome? { model.chromes?.first { $0.id == replacingID } }

    var body: some View {
        NavigationStack {
            ScrollView {
                content
                    .padding(20)
                    .frame(maxWidth: 560, alignment: .leading)
                    .frame(maxWidth: .infinity)
            }
            .screenBackground()
            .navigationTitle(Words.Chrome.pair)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(outcome == nil ? Words.Common.cancel : Words.Common.done) { dismiss() }
                        .disabled(sending)
                }
            }
        }
        .task { await run() }
        // While the confirm is in flight (Face ID, then planque's confirm), the sheet stays: a swipe down then would end a
        // claim the owner may just have signed.
        .interactiveDismissDisabled(sending)
        .onDisappear {
            // A claim from a code Chrome showed that the owner left unconfirmed ends now, not when it expires. Never while a
            // confirm is in flight: a cancel racing it could undo a pairing just signed (an unconfirmed claim ends by itself).
            guard !paired, !sending else { return }
            let left = matching?.pairing ?? (pairing?.qr == true ? pairing : nil)
            if let left { Task { await model.cancelChromeQR(left) } }
        }
    }

    @ViewBuilder private var content: some View {
        if let outcome {
            Text(outcome).scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("chrome.outcome")
        } else if let m = matching {
            // The match question: the owner compares the four characters with the side panel's before anything is signed.
            VStack(alignment: .leading, spacing: 14) {
                Text(Words.Chrome.pairMatchQuestion(code: m.match)).scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text(m.match)
                    .font(.system(size: 34, weight: .bold, design: .monospaced))
                    .foregroundColor(Theme.ink)
                    .accessibilityIdentifier("chrome.qr.match")
                Text(Words.Chrome.offeredSays(browser: m.offer.browser, system: m.offer.os)).scaledFont(14).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                Text(Words.Chrome.pairMatchNotPage).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Button {
                    Task { await matched(m) }
                } label: {
                    Text(Words.Chrome.pairMatchYes).frame(maxWidth: .infinity)
                }
                .buttonStyle(PrimaryButtonStyle())
                .confirming()
                .accessibilityIdentifier("chrome.qr.yes")
                Button {
                    matching = nil
                    outcome = Words.Chrome.pairEnded
                    Task { await model.cancelChromeQR(m.pairing) }
                } label: {
                    Text(Words.Chrome.pairMatchNo).frame(maxWidth: .infinity)
                }
                .buttonStyle(OutlineButtonStyle())
                .accessibilityIdentifier("chrome.qr.no")
            }
        } else if case .offered(let offer) = step {
            VStack(alignment: .leading, spacing: 14) {
                Text(Words.Chrome.offeredTitle).scaledFont(22, weight: .bold, design: .rounded).foregroundColor(Theme.ink)
                Text(Words.Chrome.offeredSays(browser: offer.browser, system: offer.os)).scaledFont(15).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                DriveField(Words.Chrome.nameLabel, text: $name)
                    .textFieldStyle(.roundedBorder)
                    .accessibilityIdentifier("chrome.name")
                if let chromes = model.chromes, !chromes.isEmpty {
                    // Re-pairing replaces, never adds: the pick starts on the Chrome this one most likely replaces.
                    Picker(Words.Chrome.replaceTitle, selection: $replacingID) {
                        Text(Words.Chrome.replaceNone).tag(String?.none)
                        ForEach(chromes) { chrome in Text(chrome.shownName).tag(Optional(chrome.id)) }
                    }
                    .accessibilityIdentifier("chrome.replace")
                    if let old = replacing {
                        let carried = ChromeReplace.carried(from: old, in: model.grants, phoneKey: model.approvalPublicKey)
                        let moves = ChromeConnections.sites(of: ChromeReplace.moving(from: old, carried: carried))
                        let ends = ChromeConnections.sites(of: ChromeReplace.ending(on: old, carried: carried))
                        if !moves.isEmpty { Text(Words.Chrome.replaceMoves(sites: moves)).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true) }
                        Text(Words.Chrome.replaceUnpairs(name: old.name)).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        if !ends.isEmpty { Text(Words.Chrome.unpairEnds(sites: ends)).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true) }
                    }
                }
                Text(Words.Chrome.onlyYours).scaledFont(14).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                Button {
                    Task { await confirm(offer) }
                } label: {
                    Text(Words.Chrome.confirm).frame(maxWidth: .infinity)
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(sending)
                .confirming()
                .accessibilityIdentifier("chrome.confirm")
            }
        } else if let pairing {
            VStack(alignment: .leading, spacing: 14) {
                Text(Words.Chrome.codeTitle).scaledFont(22, weight: .bold, design: .rounded).foregroundColor(Theme.ink)
                Text(pairing.code)
                    .font(.system(size: 34, weight: .bold, design: .monospaced))
                    .foregroundColor(Theme.ink)
                    .textSelection(.enabled)
                    .accessibilityIdentifier("chrome.code")
                // The code is typed or pasted into the computer's Chrome, so it copies in one tap, for a few minutes
                // (`Clipboard.copyPairingCode`), and Universal Clipboard may carry it to the person's own computer.
                Button { Clipboard.copyPairingCode(pairing.code) } label: { Label(Words.Common.copy, systemImage: "doc.on.doc") }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("chrome.code.copy")
                Text(Words.Chrome.codeBody).scaledFont(15).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                Text(Words.Chrome.onlyYours).scaledFont(14).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    ProgressView()
                    Text(Words.Chrome.waiting).scaledFont(14).foregroundColor(Theme.dim)
                }
                typedCode
            }
        } else if let error = model.chromesError {
            Text(error).scaledFont(15).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
        } else {
            ProgressView()
        }
    }

    /// The other way: the code Chrome's side panel shows, typed here (Chrome's 25 characters).
    @ViewBuilder private var typedCode: some View {
        if let qrLine {
            Text(qrLine).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("chrome.qr.line")
        }
        if typing {
            Text(Words.Chrome.pairTypeBody).scaledFont(15).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            // Chrome's 25 characters, with room for the dashes and stray spaces.
            DriveField(Words.Chrome.pairTypeBody, text: Binding(get: { typed }, set: { typed = String($0.prefix(40)) }))
                .textFieldStyle(.roundedBorder)
                .font(.system(size: 20, weight: .semibold, design: .monospaced))
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .accessibilityIdentifier("chrome.qr.typed")
            Button {
                Task { await claimTyped() }
            } label: {
                Text(Words.Common.next).frame(maxWidth: .infinity)
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(claiming || typed.trimmingCharacters(in: .whitespaces).isEmpty)
            .confirming()
            .accessibilityIdentifier("chrome.qr.typed.go")
        } else {
            Button(Words.Chrome.pairTypeInstead) { typing = true; qrLine = nil }
                .buttonStyle(.borderless)
                .accessibilityIdentifier("chrome.qr.type")
        }
    }

    /// Claims the typed code: the match question, or the line that says why not. The model decides; this draws.
    private func claimTyped() async {
        claiming = true
        defer { claiming = false }
        qrLine = nil
        switch await model.claimChromeQR(typed, typed: true) {
        case .claimed(let claimed):
            matching = claimed
            typing = false
            typed = ""
        case .notACode:
            qrLine = Words.Chrome.pairTypeBody
        case .gone:
            qrLine = Words.Chrome.pairCodeGone
        case .proofFailed:
            qrLine = Words.Chrome.pairProofFailed
        case .failed(let why):
            qrLine = Words.Chrome.pairNotStarted(why: why)
        }
    }

    /// The owner said the codes match: on to the same name, replace and confirm as an offer from the phone's own code.
    private func matched(_ m: AppModel.ChromeQRClaimed) async {
        await model.refreshChromes()
        replacingID = ChromeReplace.preselect(offer: m.offer, chromes: model.chromes ?? [])?.id
        pairing = m.pairing
        step = .offered(m.offer)
        matching = nil
    }

    /// Opens the pairing, then reads it every 3 seconds until an extension's proof holds, or it ends.
    private func run() async {
        guard pairing == nil, let opened = await model.openChromePairing() else { return }
        pairing = opened
        for _ in 0..<200 {
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            // A code Chrome showed took over (a claim, or its match question): the phone's own code is left to expire.
            if Task.isCancelled || matching != nil || pairing?.qr == true { return }
            let next = await model.chromePairingStep(opened)
            switch next {
            case .waiting:
                continue
            case .offered(let offer):
                // The Chrome it most likely replaces, and what is live on it, read now so the pick shows what would move.
                await model.refreshChromes()
                replacingID = ChromeReplace.preselect(offer: offer, chromes: model.chromes ?? [])?.id
                step = next
                return
            case .refused:
                outcome = Words.Chrome.refused
                return
            case .expired:
                outcome = Words.Chrome.expired
                return
            }
        }
        outcome = Words.Chrome.expired
    }

    private func confirm(_ offer: PlanqueClient.ChromeOffer) async {
        guard let pairing else { return }
        sending = true
        defer { sending = false }
        let named = ChromePairing.name(name, browser: Words.Chrome.browserOn(browser: offer.browser, system: offer.os))
        // What the sheet showed moving: the confirm signs this list and no other.
        let shown = replacing.map { ChromeReplace.carried(from: $0, in: model.grants, phoneKey: model.approvalPublicKey) } ?? []
        if await model.confirmChrome(pairing, offer: offer, name: name, replacing: replacing, shown: shown) {
            paired = true
            outcome = Words.Chrome.paired(name: named)
        } else if let error = model.chromesError {
            outcome = error
        }
    }
}

/// The phones' approval of a paired Chrome's full scope (work#924's frame 1), on the approval card of a grant that asks for the
/// whole web in the owner's Chrome (`asksFullScope`): what it opens, what stays closed, what still waits, and the sites its Card
/// names. The card's own approve, with Face ID, signs v2 over those sites (`ChromePairing.fullSignature`).
struct FullScopeAsk: View {
    let grant: PlanqueClient.Grant
    /// The taf the grant is for, as the card names it.
    let taf: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(Words.ChromeFull.askTitle(taf: taf)).scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("chrome-full.title")
            Text(Words.ChromeFull.askBody).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            Eyebrow(text: Words.ChromeFull.neverHeading)
            row("xmark", Theme.no, Words.ChromeFull.neverList)
            row("exclamationmark", Theme.amberText, Words.ChromeFull.namedOnly)
            Eyebrow(text: Words.ChromeFull.waitsHeading)
            row("questionmark", Theme.amberText, Words.ChromeFull.waitsActs)
            row("questionmark", Theme.amberText, Words.ChromeFull.waitsLink)
            let named = grant.chromeNamed ?? []
            if !named.isEmpty {
                Eyebrow(text: Words.ChromeFull.namedHeading)
                ForEach(named, id: \.site) { site in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(site.site).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                        if !site.acts.isEmpty {
                            Text(Self.kinds(site.acts)).scaledFont(12).foregroundColor(Theme.dim)
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .accessibilityIdentifier("chrome-full.ask")
    }

    private func row(_ symbol: String, _ tone: Color, _ text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: symbol).scaledFont(11, weight: .bold).foregroundColor(tone).accessibilityHidden(true)
            Text(text).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// A named site's kinds of write in the app's words, in the frames' order: forms, sign-in, uploads, joined by `Words.list`.
    static func kinds(_ acts: [String]) -> String {
        // Joined as the lines' language joins a list (ar, ja and zh join differently).
        Words.list([("submit", Words.ChromeFull.kindForms), ("sign_in", Words.ChromeFull.kindSignIn), ("upload", Words.ChromeFull.kindUploads)]
            .filter { acts.contains($0.0) }.map(\.1))
    }
}

/// A connection in the owner's Chrome with the full scope, on its page (work#924's frame 3): the sites its Card names with the
/// kinds of write each may take, as planque lists them (`chrome_named`), then any other site, which it may read but never write to
/// without the owner.
struct FullScopeSites: View {
    let grant: PlanqueClient.Grant

    var body: some View {
        Section {
            ForEach(grant.chromeNamed ?? [], id: \.site) { site in
                VStack(alignment: .leading, spacing: 2) {
                    Text(site.site).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                    if !site.acts.isEmpty {
                        Text(FullScopeAsk.kinds(site.acts)).scaledFont(13).foregroundColor(Theme.dim)
                    }
                }
                .accessibilityElement(children: .combine)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(Words.ChromeFull.anyOther).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                Text(Words.ChromeFull.anyOtherBody).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
            }
            .accessibilityElement(children: .combine)
        } header: {
            Text(Words.ChromeFull.sitesHeading)
        }
        .accessibilityIdentifier("chrome-full.sites")
    }
}
