import SwiftUI
import WebKit

// Browser batch 2 on the iPhone (docs/api.md, "How a taf uses websites: the two ways, and sign-in health"), drawn to frames
// 2a, 2b and 2c as the Mac and Android draw them. Every line is tafs cloud's or planque's; the app works out nothing: not
// which way, not "soon", not when a run waits.

/// The colour a health line is drawn in: amber when it needs the owner soon, red when it stopped, quiet otherwise.
private func healthColor(_ tone: BrowserWays.Health.Tone) -> Color {
    switch tone {
    case .soon: return Theme.amberText
    case .stopped: return Theme.no
    case .plain: return Theme.soft
    }
}

// MARK: Needs you

/// A saved sign-in that needs the owner, on Needs you: tafs cloud's eyebrow above its title and line, Sign in again, then
/// Later (soon) or Skip this run (stopped) beside Why?, which shows how it's known. Why? is drawn only with tafs cloud's
/// label for it; a `why` sent without one shows under the buttons, as before.
struct SignInNeedCard: View {
    @EnvironmentObject private var model: AppModel
    let need: SignInNeed
    @State private var whyOpen = false

    var body: some View {
        let tone = need.stopped ? Theme.no : Theme.amber
        Panel(stroke: tone.opacity(0.45)) {
            if let eyebrow = need.words.eyebrow { Eyebrow(text: eyebrow, color: need.stopped ? Theme.no : Theme.amberText) }
            Text(need.words.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Text(need.words.line).scaledFont(14).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
            Button(need.words.signIn) { Task { await model.openSiteSignIn(grant: need.grant, key: need.id) } }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("needs-you.sign-in." + need.id)
            HStack(spacing: 10) {
                Button(need.words.other) { Task { await model.putOff(need) } }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier(need.stopped ? "needs-you.sign-in.skip" : "needs-you.sign-in.later")
                if need.words.why != nil, let whyTitle = need.words.whyTitle {
                    Button(whyTitle) { whyOpen.toggle() }
                        .buttonStyle(OutlineButtonStyle())
                        .accessibilityIdentifier("needs-you.sign-in.why")
                }
            }
            // How it's known, in tafs cloud's words: one page read with the saved sign-in, never a click.
            if let why = need.words.why, need.words.whyTitle == nil || whyOpen {
                Text(why).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("needs-you.sign-in.why-words")
            }
            if let problem = model.signInProblem[need.id] {
                Text(problem).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("needs-you.sign-in-need")
    }
}

/// An app a taf uses whose sign-in ended, on Needs you (`reconnects`): tafs cloud's title and line, and Sign in again,
/// which starts that app's sign-in from its Connect apps entry, or opens Connect apps (`AppModel.reconnect`).
struct ReconnectCard: View {
    @EnvironmentObject private var model: AppModel
    let reconnect: Reconnect
    @State private var busy = false

    var body: some View {
        Panel(stroke: Theme.amber.opacity(0.45)) {
            Text(KIFFMapping.visible(reconnect.words.title)).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Text(KIFFMapping.visible(reconnect.words.line)).scaledFont(14).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
            Button(KIFFMapping.visible(reconnect.words.signIn)) {
                busy = true
                Task { await model.reconnect(reconnect); busy = false }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(busy)
            .accessibilityIdentifier("needs-you.reconnect." + reconnect.id)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("needs-you.reconnect")
    }
}

// MARK: Connect apps

/// The two ways, at the account level (frame 2a): each with its title, line, two facts and, when tafs cloud has one, its
/// state on this account as a pill.
struct BrowserWayRow: View {
    let way: BrowserWays.Way
    /// The Chrome row's button, at its end (`design/ipad-connect-apps-mockup`): both open Account › Chrome.
    enum Action { case pair, manage }
    var action: Action? = nil
    var act: () -> Void = {}

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            details
            // Pairing is the person's own touch, approved on the phone: the main button, as every desktop has it.
            if action == .pair {
                Button(Words.Chrome.pair, action: act).buttonStyle(PrimaryButtonStyle()).fixedSize()
                    .confirming()
                    .accessibilityIdentifier("connect.way.pair-chrome")
            } else if action == .manage {
                Button(Words.Connect.Apps.manage, action: act).buttonStyle(OutlineButtonStyle(inset: 12)).fixedSize()
                    .accessibilityIdentifier("connect.way.manage-chrome")
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("connect.way." + way.way)
    }

    private var details: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: way.way == "cloud" ? "cloud" : "globe")
                .scaledFont(17, weight: .semibold).foregroundColor(Theme.blue)
                .frame(width: 34, height: 34)
                .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(Theme.blue.opacity(0.1)))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(way.words.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                    if let status = way.words.status {
                        Text(status).scaledFont(11, weight: .semibold).foregroundColor(Theme.soft)
                            .padding(.horizontal, 8).padding(.vertical, 2)
                            .background(Capsule().fill(Theme.soft.opacity(0.12)))
                    }
                }
                Text(way.words.line).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                ForEach(Array(way.words.facts.enumerated()), id: \.offset) { _, fact in
                    Text("· " + fact).scaledFont(12).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                }
                // Not offered on this account: tafs cloud's reason, where Connect would be.
                if let reason = way.notOffered {
                    Text(reason).scaledFont(13, weight: .medium).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 2)
                        .accessibilityIdentifier("connect.way.reason." + way.way)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// One saved sign-in (frame 2c): the site's tile and name, its health line with the tafs that use it on the same line, in
/// the health's tone, Why? behind ⓘ when tafs cloud says why, and Sign in again whenever it's offered, in the accent when the
/// sign-in needs the owner.
struct SavedSignInRow: View {
    @EnvironmentObject private var model: AppModel
    let sign: BrowserWays.SavedSignIn
    @State private var whyOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .center, spacing: 10) {
                Text(sign.initials).scaledFont(11, weight: .bold).foregroundColor(Theme.soft)
                    .frame(width: 28, height: 28)
                    .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(Theme.soft.opacity(0.1)))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(sign.site).scaledFont(14, weight: .medium).foregroundColor(Theme.ink)
                    if let line = statusLine {
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text(line).scaledFont(12.5).foregroundColor(sign.health.map { healthColor($0.tone) } ?? Theme.soft)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityIdentifier("connect.site.health")
                            if let why = sign.health?.words.why {
                                Button { whyOpen.toggle() } label: { Image(systemName: "info.circle") }
                                    .buttonStyle(.borderless).foregroundColor(Theme.dim)
                                    .accessibilityLabel(Text(why))
                                    .accessibilityIdentifier("connect.site.why")
                            }
                        }
                    }
                }
                Spacer(minLength: 8)
                if let title = sign.signIn {
                    if sign.health?.asksToSignIn == true {
                        Button(title) { Task { await model.openSiteSignIn(grant: sign.grant, key: sign.id) } }
                            .buttonStyle(.borderedProminent).tint(Theme.amber).controlSize(.small)
                            .accessibilityIdentifier("connect.site.sign-in")
                    } else {
                        Button(title) { Task { await model.openSiteSignIn(grant: sign.grant, key: sign.id) } }
                            .buttonStyle(.bordered).controlSize(.small)
                            .accessibilityIdentifier("connect.site.sign-in")
                    }
                }
            }
            if whyOpen, let why = sign.health?.words.why {
                Text(why).scaledFont(12.5).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 38)
            }
            if let problem = model.signInProblem[sign.id] {
                Text(problem).scaledFont(12.5).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 38)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("connect.saved-sign-in")
    }

    /// The health line, then who uses it ("Signed in · checked today 07:00 · used by Month end"), as one line; who uses it
    /// alone when there's no health. tafs cloud's words only: with neither, nothing.
    private var statusLine: String? {
        switch (sign.health?.words.line, sign.usedByWords) {
        case let (line?, used?): return line + " · " + used
        case let (line?, nil): return line
        case let (nil, used?): return used
        default: return nil
        }
    }
}

/// The ways and the saved sign-ins, as Connect apps lists them (`design/ipad-connect-apps-mockup`): one titled Browsers,
/// first, with the two ways; the Chrome row's own button (Pair a Chrome, or Manage once one is paired); and each site the
/// tafs used set in once under the cloud browser, the first 6 then "and {count} more". Nothing when tafs cloud sends
/// neither, and only its words.
struct BrowserWaysSections: View {
    @EnvironmentObject private var model: AppModel
    let apps: TafsCloud.ConnectApps
    /// Account › Chrome, opened by the Chrome row's button; the screen holding the list goes there (a destination inside
    /// a List is ignored).
    @Binding var managing: Bool

    /// The sites shown under the cloud browser before "and {count} more" (connections v2 §3), which opens the rest in place.
    static let sitesShown = 6
    nonisolated static let moreID = "connect.sites.more"
    @State private var allSites = Screenshots.allSites

    var body: some View {
        if !apps.ways.isEmpty || !apps.savedSignIns.isEmpty {
            Section {
                ForEach(apps.ways) { way in
                    BrowserWayRow(way: way, action: action(way)) { managing = true }
                    if way.way == "cloud" { sites }
                }
                // No cloud way sent: the sites still sit in Browsers, after the ways.
                if !apps.ways.contains(where: { $0.way == "cloud" }) { sites }
            } header: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(Words.Connect.V2.browsers)
                    Text(Words.Connect.V2.browsersSubtitle).textCase(nil).scaledFont(13).foregroundColor(Theme.soft)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("connect.browsers")
            }
        }
    }

    /// The Chrome row's button: Manage once a Chrome is paired (its screen reads planque's list itself), and Pair a Chrome
    /// where none is and planque's list was read (pairing starts from it).
    private func action(_ way: BrowserWays.Way) -> BrowserWayRow.Action? {
        guard way.way == "chrome" else { return nil }
        if way.paired == true { return .manage }
        if way.unpairedChrome, model.chromes != nil { return .pair }
        return nil
    }

    /// The sites drawn: the first `sitesShown`, or every one once "and {count} more" was tapped.
    nonisolated static func shown<Sign>(_ signs: [Sign], all: Bool) -> [Sign] { all ? signs : Array(signs.prefix(sitesShown)) }

    @ViewBuilder private var sites: some View {
        ForEach(Self.shown(apps.savedSignIns, all: allSites)) { sign in
            SavedSignInRow(sign: sign).padding(.leading, 18)
                .overlay(alignment: .leading) { Rectangle().fill(Theme.soft.opacity(0.25)).frame(width: 2).padding(.leading, 4) }
        }
        if !allSites, apps.savedSignIns.count > Self.sitesShown {
            Button { allSites = true } label: {
                Text(Words.Connect.V2.moreSites(count: apps.savedSignIns.count - Self.sitesShown))
                    .scaledFont(13).foregroundColor(Theme.amberText)
            }
            .buttonStyle(.plain).padding(.leading, 18)
            .accessibilityIdentifier(Self.moreID)
            .id(Self.moreID)
        }
    }
}

// MARK: A taf's setup

/// How the taf uses websites (frame 2b): its way and the way's line, Coach's reason, and the other way's button, which opens
/// Coach on the taf with tafs cloud's ask written in, for someone who manages the taf and may use Coach.
struct BrowsingPanel: View {
    @EnvironmentObject private var model: AppModel
    let tafID: UUID
    let browsing: BrowserWays.Browsing

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: browsing.way == "cloud" ? "cloud" : "globe").foregroundColor(Theme.blue).accessibilityHidden(true)
                Text(browsing.wayWords.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
            }
            Text(browsing.wayWords.line).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            if let why = browsing.why {
                Text(why).scaledFont(13).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taf.browsing.why")
            }
            if let refused = browsing.refused {
                // tafs cloud's line, as sent, in the switch's place: no button, nothing to ask Coach.
                Text(refused.words).scaledFont(13).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taf.browsing.refused")
                if !refused.sites.isEmpty {
                    Text(refused.sites.joined(separator: ", ")).scaledFont(13).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else if let change = browsing.switchTo, model.manages(tafID), model.mayUseCoach || (model.mode == .sample && Screenshots.browser) {
                Button(change.button) { model.askCoachToSwitchWay(tafID, ask: change.ask) }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("taf.browsing.switch")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taf.browsing")
    }
}

/// A browser connection on a taf's setup, inside its sheet: its way, each site's sign-in health, and Sign in again when
/// tafs cloud offers it, for someone who manages the taf.
struct ConnectionBrowsingSection: View {
    @EnvironmentObject private var model: AppModel
    let tafID: UUID
    let app: TafsCloud.ConnectedApp
    @State private var watching = false

    var body: some View {
        if app.wayWords != nil || !app.siteHealth.isEmpty || app.siteSignIn != nil {
            Section {
                if let way = app.wayWords {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(way.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                        Text(way.line).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    }
                }
                ForEach(app.siteHealth) { site in SiteHealthRow(site: site) }
                // Coach step 4b: the run in planque's hosted browser, as it goes, for the connection's owner (planque
                // refuses anyone else). The owner's own Chrome isn't watched here: its tab is in their own window.
                if RunWatch.offered(way: app.way, mode: model.mode, manages: model.manages(tafID)) {
                    Button(Words.WatchRun.open) { watching = true }
                        .accessibilityIdentifier("taf.site.watch")
                        .sheet(isPresented: $watching) { RunWatchView(grant: app.id).environmentObject(model) }
                }
                if let signIn = app.siteSignIn, model.manages(tafID) {
                    VStack(alignment: .leading, spacing: 4) {
                        if let words = signIn.words {
                            Text(words).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        }
                        Button(signIn.title) { Task { await model.openSiteSignIn(grant: app.id, key: "setup." + app.id) } }
                            .accessibilityIdentifier("taf.site.sign-in")
                        if let problem = model.signInProblem["setup." + app.id] {
                            Text(problem).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
    }
}

/// One site of a `cloud` connection on a taf's setup, with its health line in its tone, and Why? behind ⓘ.
struct SiteHealthRow: View {
    let site: BrowserWays.SetupSite
    @State private var whyOpen = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 10) {
                Text(BrowserWays.initials(site.site)).scaledFont(11, weight: .bold).foregroundColor(Theme.soft)
                    .frame(width: 28, height: 28)
                    .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(Theme.soft.opacity(0.1)))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(site.site).scaledFont(14, weight: .medium).foregroundColor(Theme.ink)
                    if let health = site.health {
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text(health.words.line).scaledFont(12.5).foregroundColor(healthColor(health.tone))
                            if let why = health.words.why {
                                Button { whyOpen.toggle() } label: { Image(systemName: "info.circle") }
                                    .buttonStyle(.borderless).foregroundColor(Theme.dim)
                                    .accessibilityLabel(Text(why))
                            }
                        }
                    }
                }
            }
            if whyOpen, let why = site.health?.words.why {
                Text(why).scaledFont(12.5).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true).padding(.leading, 38)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taf.site." + site.site)
    }
}

// MARK: Sign in again

/// planque's live sign-in view for a cloud browser connection (Sign in again), as the Mac's `SiteSignInSheet` and Android's
/// `SiteSignInScreen`. The owner signs in to the site themselves; tafs keeps only what the site keeps, sealed at planque.
/// What holds here:
/// - it opens only a view on planque's own https origin (`SiteSignInView.opens`), asked for fresh each time;
/// - its web data lives in memory only (`.nonPersistent()`), so nothing reaches disk and nothing is left once it closes;
/// - it follows nothing off planque's origin, redirects included, opens no window, and downloads nothing;
/// - nothing of the app reaches the page: no message handler and no script of the app's own;
/// - over it are planque's words and Close, and nothing else. Closing leaves the view to lapse at planque.
struct SiteSignInSheet: View {
    let view: SiteSignInView
    let planque: URL
    let close: () -> Void

    var body: some View {
        NavStack {
            VStack(spacing: 0) {
                if let words = view.words {
                    Text(words).scaledFont(13).foregroundColor(Theme.soft)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 16).padding(.vertical, 8)
                    Rectangle().fill(Theme.line).frame(height: 1)
                }
                if view.opens(on: planque) {
                    PlanqueWebView(url: view.view, origin: planque)
                } else {
                    // Never opened: a view that isn't on planque's own origin.
                    Spacer()
                }
            }
            .screenBackground()
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Words.Common.close, action: close).accessibilityIdentifier("site-sign-in.close")
                }
            }
        }
        .interactiveDismissDisabled()
    }
}

/// The web view under `SiteSignInSheet`: planque's origin only, nothing kept, no window and no download.
struct PlanqueWebView: UIViewRepresentable {
    let url: URL
    let origin: URL

    func makeCoordinator() -> Coordinator { Coordinator(origin: origin) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // Web data in memory only, no message handler and no script of the app's own.
        config.websiteDataStore = .nonPersistent()
        config.userContentController = WKUserContentController()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsLinkPreview = false
        web.load(URLRequest(url: url))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.stopLoading()
        web.navigationDelegate = nil
        web.uiDelegate = nil
    }

    /// What the sign-in view may do: stay on planque's origin, open no window, download nothing. Its handlers match WebKit's
    /// own signatures exactly, so WebKit calls them: one that only nearly matched would be skipped, and the view would go
    /// anywhere.
    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let origin: URL
        init(origin: URL) { self.origin = origin }

        /// Whether a navigation may go: on planque's own https origin, and never a download. `about:blank` frames the page
        /// itself makes stay inside the view; anything else must be planque's.
        func allows(_ url: URL?, download: Bool = false) -> Bool {
            guard !download, let url else { return false }
            if url.absoluteString == "about:blank" { return true }
            return SiteSignInView.sameHTTPSOrigin(url, origin)
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            decisionHandler(allows(navigationAction.request.url, download: navigationAction.shouldPerformDownload) ? .allow : .cancel)
        }

        /// A response the view can't show is a download: refused, as is one that isn't planque's.
        func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                     decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void) {
            decisionHandler(navigationResponse.canShowMIMEType && allows(navigationResponse.response.url) ? .allow : .cancel)
        }

        /// A redirect off planque's origin stops where it is.
        func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
            if !allows(webView.url) { webView.stopLoading() }
        }

        /// No pop-ups: a page that asks for a new window gets none.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            nil
        }
    }
}

/// Shows planque's live sign-in view over whatever is on top (Connect apps, a taf's connection sheet, Needs you): one
/// presentation, made from UIKit over the topmost controller, so no sheet binding can close it as it opens and a sheet
/// already up never keeps it from showing. It can't be swiped away: Close ends it.
@MainActor
enum SiteSignInPresentation {
    private static weak var shown: UIViewController?

    /// Presents the view, unless one is already open.
    static func show(_ view: SiteSignInView, planque: URL, close: @escaping @MainActor () -> Void) {
        guard shown == nil, let top = topController() else { return }
        let host = UIHostingController(rootView: SiteSignInSheet(view: view, planque: planque, close: close))
        host.isModalInPresentation = true
        shown = host
        top.present(host, animated: true)
    }

    /// Takes the view down, if it's open.
    static func dismiss() {
        shown?.dismiss(animated: true)
        shown = nil
    }

    /// The topmost controller of the key window: the last one presented, else its root.
    private static func topController() -> UIViewController? {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        guard var top = (windows.first(where: \.isKeyWindow) ?? windows.first)?.rootViewController else { return nil }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}
