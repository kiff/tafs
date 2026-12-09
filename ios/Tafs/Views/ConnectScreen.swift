import SwiftUI

/// The ways to connect an app, as the Connect screen shows them: tafs cloud's chosen route first (a sign-in before a
/// key, as it ranks them), then the other ways, in its order. Only the routes tafs cloud sends: a route not set up for
/// anyone to connect yet is left out, and an app from a tafs cloud before `routes` has its own entry as its one way.
struct ConnectWays: Equatable {
    struct Way: Equatable {
        let entry: String
        /// A key, not a sign-in.
        let key: Bool
        /// Our own registered app (`own`), not a connection provider's.
        let own: Bool
        /// Who keeps its sign-in or key, in tafs cloud's words ("Composio holds it"); nil when it names nobody.
        let holderWords: String?
        /// What it connects, in tafs cloud's words; nil when it sends none.
        var subtitle: String? = nil
        /// Its key goes with the owner's own login at the vendor: the email is asked first.
        var login = false
    }

    /// The way that leads: tafs cloud's first route. nil only when there's none to offer.
    let lead: Way?
    /// Every other way, in tafs cloud's order.
    let others: [Way]

    static func of(_ app: TafsCloud.ConnectApps.App) -> ConnectWays {
        let ways: [Way]
        if app.routes.isEmpty {
            ways = app.needsSetup ? [] : [Way(entry: app.entry, key: app.takesKey, own: !app.entry.hasPrefix("connector:"), holderWords: nil, login: app.login)]
        } else {
            ways = app.routes.filter { $0.state != "needs_setup" }.map { r in
                // A route from a tafs cloud before `how` says nothing of it: the row's own how stands for the row's own route.
                let key = r.how.isEmpty ? (r.entry == app.entry && app.takesKey) : r.how == "key"
                return Way(entry: r.entry, key: key, own: r.kind == "own", holderWords: r.holderWords, subtitle: r.subtitle, login: r.login)
            }
        }
        return ConnectWays(lead: ways.first, others: Array(ways.dropFirst()))
    }

    /// A way's line: how it connects, then who keeps it, as the connection rows say it ("Sign-in · Composio holds it").
    static func line(_ way: Way) -> String {
        [way.key ? Words.Connect.V2.key : Words.Connect.Custom.signIn, way.holderWords].compactMap { $0 }.joined(separator: " · ")
    }

    /// An other way's name: the app's key, its own server, or a sign-in to it through a connection provider.
    static func title(_ way: Way, app: String) -> String {
        way.key ? Words.Connect.V2.appKey(app: app) : way.own ? Words.Connect.V2.appServer(app: app) : Words.Connect.V2.signInTo(app: app)
    }

    /// An other way's button: Use a key for a key, else Connect.
    static func button(_ way: Way) -> String {
        way.key ? Words.Connect.V2.useKey : Words.Connect.Apps.connect
    }

    /// The leading way's heading and button: Sign in and Sign in to <app>, or Key and Use a key on a key route.
    static func leadHeading(_ way: Way) -> String { way.key ? Words.Connect.V2.key : Words.Connect.How.signIn }
    static func leadButton(_ way: Way, app: String) -> String { way.key ? Words.Connect.V2.useKey : Words.Connect.V2.signInTo(app: app) }
}

/// Connect <app>: **For** first, then
/// **Sign in**, then **Other ways**. Nothing is picked under For, even with one taf, and every way waits for the tap:
/// a connection is for the taf the owner picks, never a guess. Opened from a taf's own Connect apps, that taf is
/// picked already. Only what the code backs is drawn: no "A new taf" until Coach can be opened with the app, and no
/// approval on another device (this phone approves in place).
struct ConnectScreen: View {
    @EnvironmentObject private var model: AppModel
    let app: TafsCloud.ConnectApps.App
    @State private var picked: UUID?
    @State private var starting: String?
    /// A key that goes with the owner's login at the vendor: its email is asked first.
    @State private var askingLogin: ConnectAppsView.LoginAsk?
    @State private var askingEntry: String?
    /// The connection's approval, over this screen.
    @State private var start: TafsCloud.ConnectStart?

    init(app: TafsCloud.ConnectApps.App, openedFor taf: UUID? = nil) {
        self.app = app
        _picked = State(initialValue: taf)
    }

    var body: some View {
        let ways = ConnectWays.of(app)
        let tafs = model.connectableTafs(for: app)
        List {
            Section {
                Text(Words.Drawn.Connect.V2.pickTaf).scaledFont(15).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Section {
                if tafs.isEmpty {
                    // No taf needs it: Coach sets one up, never a guess.
                    Text(Words.Connect.appsConnectTafMakeOne).scaledFont(14).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                    Button(Words.Drawn.Coach.ask) { model.openCoach() }
                        .buttonStyle(OutlineButtonStyle())
                        .fixedSize()
                        .accessibilityIdentifier("connect.screen.askCoach")
                } else {
                    WrapRow {
                        ForEach(tafs) { t in tafButton(t) }
                    }
                    .padding(.vertical, 4)
                }
            } header: { Text(Words.Connect.V2.for) }
            if let lead = ways.lead {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        Button(starting == lead.entry ? Words.Common.loading : ConnectWays.leadButton(lead, app: app.displayName)) { connect(lead) }
                            .buttonStyle(PrimaryButtonStyle())
                            .disabled(picked == nil || starting != nil)
                            .accessibilityIdentifier("connect.screen.signIn")
                        Label(ConnectWays.line(lead), systemImage: lead.key ? "key" : "person")
                            .scaledFont(14).foregroundColor(Theme.soft)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("connect.screen.signIn.line")
                    }
                    .padding(.vertical, 6)
                } header: { Text(ConnectWays.leadHeading(lead)) }
            }
            if !ways.others.isEmpty {
                Section {
                    ForEach(ways.others, id: \.entry) { way in other(way) }
                } header: { Text(Words.Connect.V2.otherWays) }
            }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.reading)
        .screenBackground()
        // A connection that couldn't start is said in the app's own alert, as from the list.
        .navigationTitle(Words.Drawn.Connect.Prompt.connectApp(vendor: app.displayName))
        .sheet(item: $askingLogin) { ask in
            ConnectAppsView.LoginSheet(vendor: ask.vendor) { email in begin(askingEntry ?? app.entry, for: ask.taf, login: email) }
        }
        .reapprovalSheet($start)
    }

    /// A taf under For: tap to pick it, tap again to pick none. The picked one is drawn in blue, with a ✓.
    @ViewBuilder private func tafButton(_ t: Taf) -> some View {
        if picked == t.id {
            Button { picked = nil } label: { Label(t.name, systemImage: "checkmark").padding(.horizontal, 16) }
                .buttonStyle(OutlineButtonStyle(color: Theme.blue))
                .fixedSize()
                .accessibilityAddTraits(.isSelected)
                .accessibilityIdentifier("connect.screen.taf." + t.id.uuidString)
        } else {
            Button { picked = t.id } label: { Text(t.name).padding(.horizontal, 16) }
                .buttonStyle(OutlineButtonStyle())
                .fixedSize()
                .accessibilityIdentifier("connect.screen.taf." + t.id.uuidString)
        }
    }

    /// One other way: its name, its line, and its button, which waits for a taf too.
    private func other(_ way: ConnectWays.Way) -> some View {
        BesideOrUnder(textLeast: BesideOrUnder.rowLeast, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(ConnectWays.title(way, app: app.displayName)).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                if let subtitle = way.subtitle {
                    Text(subtitle).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text(ConnectWays.line(way)).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Button(starting == way.entry ? Words.Common.loading : ConnectWays.button(way)) { connect(way) }
                .buttonStyle(OutlineButtonStyle())
                .fixedSize(horizontal: true, vertical: false)
                .disabled(picked == nil || starting != nil)
                .accessibilityIdentifier("connect.screen.way." + way.entry)
        }
        .frame(minHeight: 52)
    }

    private func connect(_ way: ConnectWays.Way) {
        guard let taf = picked else { return }
        // A key that goes with the owner's login at the vendor: the email first, then the connection with it.
        if way.login {
            askingEntry = way.entry
            askingLogin = ConnectAppsView.LoginAsk(app: app, taf: taf)
            return
        }
        begin(way.entry, for: taf, login: nil)
    }

    private func begin(_ entry: String, for taf: UUID, login: String?) {
        askingLogin = nil
        starting = entry
        Task {
            start = await model.startConnect(app, entry: entry, for: taf, login: login, show: false)
            starting = nil
        }
    }
}
