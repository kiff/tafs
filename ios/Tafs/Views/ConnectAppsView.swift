import SwiftUI
import UIKit

/// Connect apps (A1 of the approved "The knob, end to end"): what tafs cloud offers, the catalog
/// first, searched as the owner types, in tafs cloud's order and words. Each app is connected,
/// to connect, or to sign in again. Connecting opens its approval as a sheet over the list (A3),
/// with KIFF's words for it; the vendor's sign-in comes after the approval, as for any
/// connection. A connection is a taf's: opened from Settings, Connect asks which taf first,
/// unless only one can have it. An app nobody listed goes to Coach.
struct ConnectAppsView: View {
    static var title: String { Words.Connect.Apps.title }
    @EnvironmentObject private var model: AppModel
    /// The taf the apps connect for, when opened from one.
    var taf: UUID?
    @State private var query = ""
    @State private var loadingMore = false
    /// The app whose Connect screen is open: For, then Sign in, then Other ways (`ConnectScreen`).
    @State private var connecting: TafsCloud.ConnectApps.App?
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// `-screen connect-app`: the app with the most connections, opened from the list, for the reference set.
    @State private var openingApp = Screenshots.enabled && Screenshots.screen == "connect-app"
    /// Account › Chrome, from the Browsers section's Chrome row (Pair a Chrome or Manage).
    @State private var managingChrome = false
    /// On an iPad's full width, a table: App, How it connects, Whose, Status.
    private var table: Bool { sizeClass == .regular }

    var body: some View {
        ScrollViewReader { proxy in
        List {
            if let apps = model.connectApps {
                // The person's own first, with a ✓, then the rest of the catalog, each in tafs cloud's order.
                let parts = ConnectRow.split(apps.apps)
                // The two ways a taf can use websites, then each saved sign-in with its health (docs/api.md, "How a taf uses
                // websites"), at the top as on the Mac: only what tafs cloud sends, in its words.
                BrowserWaysSections(apps: apps, managing: $managingChrome)
                // Why apps connect through Coach: once, for every app, above the rows, as on Android.
                if query.isEmpty {
                    Text(Words.Connect.Apps.whyThroughCoach)
                        .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                        .accessibilityIdentifier("connect.whyThroughCoach")
                }
                if !parts.yours.isEmpty {
                    Section {
                        if table { columns }
                        ForEach(parts.yours) { app in row(app) }
                    } header: { Text(Words.Connect.Apps.yours) }
                }
                if !parts.discover.isEmpty {
                    Section {
                        // Connecting needs a taf: said over the apps to connect, never over Yours.
                        if ConnectRow.saysMakeATaf(discover: parts.discover, forTaf: taf != nil, connectable: model.connectableTafs) {
                            Text(Words.Connect.appsConnectTafMakeOne)
                                .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                        }
                        if table, parts.yours.isEmpty { columns }
                        ForEach(parts.discover) { app in row(app) }
                    } header: { Text(Words.Connect.Apps.discover) }
                }
                if apps.nextCursor != nil {
                    Button(loadingMore ? Words.Common.loading : Words.Connect.moreApps) {
                        loadingMore = true
                        Task { await model.loadMoreConnectApps(); loadingMore = false }
                    }
                    .disabled(loadingMore)
                    .accessibilityIdentifier("connect.more")
                }
                if apps.byKey {
                    Button(Words.Connect.Apps.notListed) { model.askCoachToConnect(nil) }
                        .accessibilityIdentifier("connect.askCoach")
                }
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        // The screenshots' `-sitesEnd`: the cloud browser's sites scrolled to their end, so the frame shows "and {count} more"
        // (or, opened, the last site), which sits below the fold.
        .task(id: model.connectApps?.savedSignIns.count) {
            guard Screenshots.sitesEnd, let signs = model.connectApps?.savedSignIns, !signs.isEmpty else { return }
            try? await Task.sleep(nanoseconds: 600_000_000)
            let end: String = signs.count > BrowserWaysSections.sitesShown && !Screenshots.allSites ? BrowserWaysSections.moreID : signs[signs.count - 1].id
            proxy.scrollTo(end, anchor: .center)
        }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.reading)
        // The app's cream, not the list's grey, as every screen in the detail pane.
        .screenBackground()
        .navigationTitle(Self.title)
        .navigationDestination(isPresented: $managingChrome) { ChromesView() }
        .navigationDestination(isPresented: $openingApp) {
            if let app = model.connectApps?.apps.max(by: { model.connections(of: $0).count < model.connections(of: $1).count }) {
                AppConnectionsView(app: app)
            }
        }
        .searchable(text: $query)
        .task(id: query) {
            // As the owner types, a moment after the last key.
            if !query.isEmpty { try? await Task.sleep(nanoseconds: 300_000_000) }
            guard !Task.isCancelled else { return }
            await model.loadConnectApps(query)
        }
        .navigationDestination(isPresented: Binding(get: { connecting != nil }, set: { if !$0 { connecting = nil } })) {
            if let app = connecting { ConnectScreen(app: app, openedFor: taf) }
        }
        .sheet(item: Binding(get: { model.connectStart.map(StartSheet.init) }, set: { if $0 == nil { model.connectStart = nil } })) { sheet in
            ConnectApprovalSheet(start: sheet.start).environmentObject(model)
        }
    }

    /// The owner's login at the vendor, asked before Connect: one email address, checked as planque checks it.
    /// A bad one is said under the field and nothing starts; Connect takes the email on.
    struct LoginSheet: View {
        let vendor: String
        let connect: (String) -> Void
        @Environment(\.dismiss) private var dismiss
        @State private var email = ""
        @State private var invalid = false

        var body: some View {
            NavigationStack {
                VStack(alignment: .leading, spacing: 14) {
                    Text(Words.Connect.loginWhat(vendor: vendor))
                        .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    DriveField(Words.Connect.loginPlaceholder, text: $email)
                        .textFieldStyle(.roundedBorder)
                        .keyboardType(.emailAddress)
                        .textContentType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .onSubmit(submit)
                    if invalid {
                        Text(Words.Connect.loginInvalid).scaledFont(13).foregroundColor(Theme.no)
                    }
                    Spacer()
                }
                .padding(20)
                .screenBackground()
                .navigationTitle(Words.Connect.loginTitle(vendor: vendor))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(Words.Connect.Apps.connect, action: submit)
                            .disabled(email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
            .presentationDetents([.medium])
        }

        private func submit() {
            let login = email.trimmingCharacters(in: .whitespacesAndNewlines)
            guard ConnectLogin.valid(login) else { invalid = true; return }
            connect(login)
        }
    }

    /// An app that takes the owner's login, for one taf, while its email is asked.
    struct LoginAsk: Identifiable {
        let app: TafsCloud.ConnectApps.App
        let taf: UUID
        var id: String { app.entry }
        var vendor: String { app.name ?? (app.vendor.isEmpty ? app.title : app.vendor) }
    }

    private struct StartSheet: Identifiable {
        let start: TafsCloud.ConnectStart
        var id: String { start.grant }
    }

    /// The table's header, on an iPad: the same widths as each row's cells (`ConnectColumns`).
    private var columns: some View {
        ConnectColumns {
            Text(Words.Connect.Apps.columnApp).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Text(Words.Connect.Apps.columnHow).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Text(Words.Connect.Apps.columnWhose).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Text(Words.Connect.Apps.columnStatus).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        }
        .scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.dim)
        .accessibilityHidden(true)
    }

    /// One app: its connected apps, and any this device holds a connection to, open their detail (what
    /// it can read and do, which tafs use it, and Disconnect); the rest have a compact Connect.
    @ViewBuilder
    private func row(_ app: TafsCloud.ConnectApps.App) -> some View {
        let said = ConnectRow(app, usedHere: model.connectionGroups(of: app).tafs.map(\.taf),
                              removing: model.connections(of: app).contains { model.removingGrants.contains($0.id) })
        // A connected app always opens its detail, never a tap that does nothing: there, the connections this
        // device reads, or why it reads none. So does an app this device holds a connection to that isn't
        // connected (a declined sign-in), so its Disconnect is in reach; its Connect stays beside it.
        if AppModel.opensConnections(app, in: model.grants) {
            NavigationLink { AppConnectionsView(app: app) } label: { cells(app, said) }
                .accessibilityIdentifier("connect.manage." + app.entry)
        } else if app.needsSetup || route(app) == .noTaf || route(app) == .askCoach {
            // Ask Coach is its button's alone, as on Android: the row's body opens nothing there.
            cells(app, said)
        } else {
            // The row's body opens its Connect screen too, as its Connect does: never a tap that does nothing.
            cells(app, said)
                .contentShape(Rectangle())
                .onTapGesture { connect(app) }
                .accessibilityAddTraits(.isButton)
                .accessibilityIdentifier("connect.open." + app.entry)
        }
    }

    @ViewBuilder
    private func cells(_ app: TafsCloud.ConnectApps.App, _ said: ConnectRow) -> some View {
        if table {
            ConnectColumns {
                name(app, said).frame(maxWidth: .infinity, alignment: .leading)
                Text(said.how).scaledFont(14).foregroundColor(Theme.soft).frame(maxWidth: .infinity, alignment: .leading)
                Text(said.whose ?? "").scaledFont(14).foregroundColor(Theme.soft).frame(maxWidth: .infinity, alignment: .leading)
                // The status, and Connect (or Sign in again, or Ask Coach) beside it while the status keeps room to read;
                // in a narrow Status column (Spanish's "Volver a iniciar sesión"), the button goes under it instead,
                // so the button never squeezes the status to a sliver (`BesideOrUnder`).
                BesideOrUnder(textLeast: BesideOrUnder.tableLeast) {
                    Group {
                        if let setup = said.setup, !setup.isEmpty {
                            Text(setup).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft).lineLimit(2)
                        } else if let status = said.status {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(status).scaledFont(14, weight: .semibold).foregroundColor(said.removing ? Theme.soft : app.connected ? Theme.ok : Theme.amberText)
                                    .fixedSize(horizontal: false, vertical: true)
                                if let used = said.usedBy { Text(used).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim).lineLimit(2) }
                            }
                        } else {
                            Color.clear.frame(width: 0, height: 0)
                        }
                    }
                    trailing(app)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: 52)
        } else {
            // The name and its line, with the button beside them while they keep room to read; a wide button
            // (Spanish's "Volver a iniciar sesión") on a phone goes under them instead of cutting the name.
            BesideOrUnder(textLeast: BesideOrUnder.rowLeast, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    name(app, said)
                    // How it connects, whose it is, and where it stands, in one line.
                    Text(said.second).scaledFont(13, relativeTo: .footnote).foregroundColor(app.needsReconnect ? Theme.amberText : Theme.dim)
                        .fixedSize(horizontal: false, vertical: true)
                }
                trailing(app)
            }
            .frame(minHeight: 52)
        }
    }

    /// The logo, from tafs cloud only, beside the name.
    private func name(_ app: TafsCloud.ConnectApps.App, _ said: ConnectRow) -> some View {
        HStack(spacing: 10) {
            if let url = model.cloud.logoURL(app.logo) {
                AsyncImage(url: url) { phase in
                    if case .success(let image) = phase {
                        image.resizable().interpolation(.high).scaledToFit().frame(width: 24, height: 24)
                    }
                }
                .frame(width: 24, height: 24)
                .accessibilityHidden(true)
            }
            // tafs cloud's name for it (`name`, else `title`), and what this entry is under it, in a
            // line or two. The name on one line, never broken inside a word ("G m ail"): the table gives
            // the name its room first, and a name longer than that is cut at its end, the last resort.
            VStack(alignment: .leading, spacing: 1) {
                Text(app.displayName).scaledFont(16, weight: .semibold).foregroundColor(app.needsSetup ? Theme.soft : Theme.ink)
                    .lineLimit(1).truncationMode(.tail)
                    .accessibilityIdentifier("connect.title." + app.entry)
                if let subtitle = app.subtitle {
                    Text(subtitle).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                        .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("connect.subtitle." + app.entry)
                }
            }
        }
    }

    /// A ✓ for a connected app; else a Connect (or Sign in again) as wide as its words, never the
    /// row's: on an iPad a button across the screen reads as a field to type in.
    @ViewBuilder
    private func trailing(_ app: TafsCloud.ConnectApps.App) -> some View {
        if app.needsSetup {
            // Not set up for anyone to connect yet: tafs cloud's words say so, and there's no Connect.
            EmptyView()
        } else if app.connected {
            Image(systemName: "checkmark").foregroundColor(Theme.ok)
                .accessibilityLabel(Words.Connect.Status.connected)
        } else {
            Button { connect(app) } label: {
                // No taf needs it: Coach sets one up, never a guess.
                Text(route(app) == .askCoach ? Words.Coach.ask : app.needsReconnect ? Words.Connect.signInAgain : Words.Connect.Apps.connect).padding(.horizontal, 16)
            }
                .buttonStyle(OutlineButtonStyle())
                .fixedSize(horizontal: true, vertical: false)
                .disabled(route(app) == .noTaf)
        }
    }

    /// Its Connect screen, where the taf is picked (the one this was opened from is picked already), else Coach when
    /// no taf needs it (`ConnectRow.connectFor`).
    private func connect(_ app: TafsCloud.ConnectApps.App) {
        switch route(app) {
        case .taf, .ask: connecting = app
        case .askCoach: model.askCoachToConnect(app.displayName)
        case .noTaf: break
        }
    }

    private func route(_ app: TafsCloud.ConnectApps.App) -> ConnectRow.ConnectFor {
        ConnectRow.connectFor(openedFrom: taf, connectable: model.connectableTafs(for: app), needed: app.neededBy != nil)
    }
}

/// Connect apps' table on an iPad: App, How it connects, Whose and Status, the same widths in the
/// header and every row. The App column is given its room first, so a name reads whole at an
/// iPad's widths, portrait or landscape, beside a sidebar too; the other three give way down to
/// their least, then the App column takes what is left.
struct ConnectColumns: Layout {
    static let spacing: CGFloat = 12
    /// The App column's least: "Google Sheets" with its logo, at the default text size.
    static let appLeast: CGFloat = 200
    /// How it connects, Whose and Status: as wide as they like to be, and the least they give way to.
    static let wide: [CGFloat] = [150, 130, 230]
    static let least: [CGFloat] = [96, 84, 180]

    /// The four columns' widths in `total`: App first, then How it connects, Whose and Status.
    static func widths(_ total: CGFloat) -> [CGFloat] {
        let room = max(0, total - spacing * 3)
        let wideSum = wide.reduce(0, +)
        if room - wideSum >= appLeast { return [room - wideSum] + wide }
        // The three give way together, each in proportion to what it can give, so the App column keeps its least.
        let leastSum = least.reduce(0, +)
        let give = wideSum - leastSum
        let need = min(give, appLeast - (room - wideSum))
        let others = zip(wide, least).map { w, l in give > 0 ? w - (w - l) * need / give : w }
        return [max(0, room - others.reduce(0, +))] + others
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let ideal = Self.appLeast + Self.wide.reduce(0, +) + Self.spacing * 3
        let total = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? ideal
        let widths = Self.widths(total)
        let height = zip(subviews, widths).map { $0.sizeThatFits(ProposedViewSize(width: $1, height: nil)).height }.max() ?? 0
        return CGSize(width: total, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        for (view, width) in zip(subviews, Self.widths(bounds.width)) {
            view.place(at: CGPoint(x: x, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width + Self.spacing
        }
    }
}

/// A row's words and its button (Connect, Sign in again, Ask Coach): the button as wide as its words, beside the words while
/// they keep at least `textLeast` to read in, else under them, at the trailing edge. A long label in another language
/// (Spanish's "Volver a iniciar sesión") never squeezes a status to a sliver or cuts an app's name.
struct BesideOrUnder: Layout {
    /// The least the Status column's words keep beside the button, in the iPad's and the Mac's table.
    static let tableLeast: CGFloat = 110
    /// The least a phone row's name and line keep beside the button.
    static let rowLeast: CGFloat = 150

    var textLeast: CGFloat
    var spacing: CGFloat = 8

    /// Whether the button goes under the words: the room beside it, in `total`, is under `textLeast`.
    static func under(total: CGFloat, button: CGFloat, spacing: CGFloat, textLeast: CGFloat) -> Bool {
        total - button - spacing < textLeast
    }

    private func sizes(_ width: CGFloat, _ subviews: Subviews) -> (under: Bool, text: CGSize, button: CGSize) {
        let button = subviews.count > 1 ? subviews[1].sizeThatFits(.unspecified) : .zero
        let under = button.width > 0 && Self.under(total: width, button: button.width, spacing: spacing, textLeast: textLeast)
        let textWidth = under || button.width == 0 ? width : width - button.width - spacing
        let text = subviews.first?.sizeThatFits(ProposedViewSize(width: max(0, textWidth), height: nil)) ?? .zero
        return (under, text, button)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let ideal = (subviews.first?.sizeThatFits(.unspecified).width ?? 0) + spacing + (subviews.count > 1 ? subviews[1].sizeThatFits(.unspecified).width : 0)
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? ideal
        let s = sizes(width, subviews)
        let height = s.under ? s.text.height + spacing + s.button.height : max(s.text.height, s.button.height)
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let s = sizes(bounds.width, subviews)
        guard let words = subviews.first else { return }
        if s.under {
            words.place(at: CGPoint(x: bounds.minX, y: bounds.minY), anchor: .topLeading, proposal: ProposedViewSize(width: bounds.width, height: nil))
            if subviews.count > 1 {
                subviews[1].place(at: CGPoint(x: bounds.maxX, y: bounds.minY + s.text.height + spacing), anchor: .topTrailing, proposal: .unspecified)
            }
        } else {
            let textWidth = subviews.count > 1 ? bounds.width - s.button.width - spacing : bounds.width
            words.place(at: CGPoint(x: bounds.minX, y: bounds.midY), anchor: .leading, proposal: ProposedViewSize(width: max(0, textWidth), height: nil))
            if subviews.count > 1 {
                subviews[1].place(at: CGPoint(x: bounds.maxX, y: bounds.midY), anchor: .trailing, proposal: .unspecified)
            }
        }
    }
}

/// What a Connect apps row says, from tafs cloud's fields (the same as Android's): how it connects,
/// whose it is, where it stands, and which tafs use it. Every word but the app's own is tafs
/// cloud's or a shared key.
struct ConnectRow: Equatable {
    let how: String
    let whose: String?
    let status: String?
    let usedBy: String?
    let line: String?
    /// One of its connections is being removed, from Face ID until planque answered and the list was read
    /// again: it says so where "Connected" would be, as Android does.
    let removing: Bool

    /// `usedHere`: the tafs this phone's planque read names, until tafs cloud sends `used_by`.
    init(_ app: TafsCloud.ConnectApps.App, usedHere: [String] = [], removing: Bool = false) {
        how = app.takesKey ? Words.Connect.How.key : Words.Connect.How.signIn
        whose = app.whose
        self.removing = removing
        status = removing ? Words.Connect.disconnecting
            : app.connected ? Words.Connect.Status.connected : app.needsReconnect ? Words.Connect.signInAgain : nil
        let names = app.usedBy ?? usedHere
        usedBy = app.yours && !names.isEmpty ? Words.Connect.Apps.usedBy(tafs: Words.list(names)) : nil
        line = app.line
        setup = app.needsSetup ? (app.setupWords ?? "") : nil
    }

    /// For an app not set up for anyone to connect yet: tafs cloud's words, in place of Connect.
    var setup: String?

    /// The phone's second line: an app to set up says tafs cloud's words for it; else tafs cloud's
    /// line, as sent; else how, whose, where it stands and who uses it.
    /// While a removal runs, the status goes in place of tafs cloud's line, which still says it's connected.
    var second: String { setup ?? (removing ? nil : line) ?? [how, whose, status, usedBy].compactMap { $0 }.joined(separator: " · ") }

    /// The person's own first (connected, or to sign in again), then the rest, each in tafs cloud's order.
    /// An app under Yours isn't under Discover again in another of its catalog forms: Stripe connected
    /// through a managed provider's entry (`connector:composio:stripe`) leaves out its reviewed entry
    /// (`stripe@3`), and the other way round.
    static func split(_ apps: [TafsCloud.ConnectApps.App]) -> (yours: [TafsCloud.ConnectApps.App], discover: [TafsCloud.ConnectApps.App]) {
        let yours = apps.filter(\.yours)
        let had = Set(yours.flatMap(keys))
        return (yours, apps.filter { !$0.yours && keys($0).isDisjoint(with: had) })
    }

    /// The names one app goes by across the catalog's forms, as tafs cloud matches them (`firstRank`
    /// and `foldVendor` in runtime/src/cloud): its entry's last part without its version ("stripe" of
    /// `stripe@3` and of `connector:composio:stripe`), and its vendor, each in lower case without
    /// spaces, dots, dashes or underscores.
    static func keys(_ app: TafsCloud.ConnectApps.App) -> Set<String> {
        let last = app.entry.split(separator: ":").last.map(String.init) ?? app.entry
        let slug = last.replacingOccurrences(of: #"@\d+$"#, with: "", options: .regularExpression)
        return Set([slug, app.vendor].map(fold).filter { !$0.isEmpty })
    }

    private static func fold(_ name: String) -> String {
        String(name.lowercased().filter { !$0.isWhitespace && !".-_".contains($0) })
    }

    /// "Make one first" shows over Discover only, where connecting needs a taf: there are apps to
    /// connect, the list wasn't opened from a taf, and no taf can have them. Never over Yours.
    static func saysMakeATaf(discover: [TafsCloud.ConnectApps.App], forTaf: Bool, connectable: [Taf]) -> Bool {
        !discover.isEmpty && !forTaf && connectable.isEmpty
    }

    /// Whom a Connect is for.
    enum ConnectFor: Equatable {
        /// The taf the list was opened from.
        case taf(UUID)
        /// The person picks, in "Which taf is this for?".
        case ask
        /// No taf needs it: Coach sets one up.
        case askCoach
        /// No taf can have it: Connect is off, and "Make one first" says why.
        case noTaf
    }

    /// A connection goes only to a taf the person named, among those that need the app when tafs cloud says
    /// (`needed_by`, so `needed`): the taf the list was opened from, else their pick, asked even when one taf
    /// is all there is. With `needed_by`, none, or a taf opened from that doesn't need it, is Ask Coach. Without
    /// it (a tafs cloud before), every taf you manage. Never a guess: a guessed taf takes an app its Card never
    /// asked for (Stripe under a Gmail taf).
    static func connectFor(openedFrom taf: UUID?, connectable: [Taf], needed: Bool = false) -> ConnectFor {
        guard needed else {
            if let taf { return .taf(taf) }
            return connectable.isEmpty ? .noTaf : .ask
        }
        if let taf { return connectable.contains { $0.id == taf } ? .taf(taf) : .askCoach }
        return connectable.isEmpty ? .askCoach : .ask
    }
}

/// Disconnect's words, the same on every screen and in the Face ID prompt: it names the one taf
/// it ends, and says other tafs' connections to the vendor stay.
/// How a connection is fixed, and a sign-in that never came back cancelled (gap 13), the same
/// as Android's words.
enum ConnectionFixWords {
    static var replaceKey: String { Words.Connect.replaceKey }
    static var signInAgain: String { Words.Connect.signInAgain }
    /// In place of Sign in again on a provider's connection, as planque says it.
    static func throughProvider(_ vendor: String) -> String {
        Words.Connect.throughProvider(vendor: "\(vendor)")
    }
    static var cancel: String { Words.Common.cancel }
    static func waiting(_ vendor: String) -> String { Words.Connect.Status.waitingSignIn(vendor: "\(vendor)") }
    /// What's cancelled, asked first: the request nobody answered, or the sign-in that never came back.
    static func cancelTitle(_ g: PlanqueClient.Grant) -> String {
        g.pendingRequest ? Words.Connect.CancelRequest.title(vendor: "\(g.vendor)") : Words.Connect.CancelSignIn.title(vendor: "\(g.vendor)")
    }
    /// The confirmation's own button for it.
    static func cancelWord(_ g: PlanqueClient.Grant) -> String {
        g.pendingRequest ? Words.Connect.CancelRequest.button : Words.Connect.CancelSignIn.button
    }
    /// The row's word for ending a connection: "Cancel the request" for one nobody answered,
    /// Cancel for a sign-in that waits, else Remove access.
    static func endWord(_ g: PlanqueClient.Grant) -> String {
        g.pendingRequest ? Words.Connect.CancelRequest.button : g.waitingSignIn ? cancel : Words.Connect.disconnectButton
    }
    static func cancelBody(_ vendor: String) -> String { Words.Connect.CancelSignIn.body(vendor: "\(vendor)") }
}

enum DisconnectWords {
    static var footer: String { Words.Connect.Apps.disconnectWhy }

    /// The footer speaks of "that taf": shown only to whoever manages Cards, and only when a
    /// connection here is a taf's. With no taf, it applies to nothing.
    static func showsFooter(manages: Bool, tafs: [AppModel.ConnectionGroup]) -> Bool {
        manages && !tafs.isEmpty
    }

    /// The question, naming the one taf it ends and `alsoStops`, the other tafs whose Card
    /// draws on its tools; the Face ID prompt asks the same.
    static func title(_ vendor: String, taf: String?, alsoStops: [String] = []) -> String {
        let asked = taf.map { Words.Connect.Disconnect.titleFrom(vendor: "\(vendor)", taf: "\($0)") } ?? Words.Connect.Disconnect.title(vendor: "\(vendor)")
        guard !alsoStops.isEmpty else { return asked }
        return asked + " " + Words.Connect.Disconnect.alsoStops(count: alsoStops.count, names: Words.list(alsoStops))
    }

    /// What removing access ends. For a key (`key`), the key is deleted from tafs once no taf uses
    /// it: nothing is revoked at the vendor, which a sign-in's text says.
    static func message(_ vendor: String, taf: String?, alsoStops: [String] = [], key: Bool = false) -> String {
        let others: String
        switch alsoStops.count {
        case 0: others = ""
        case 1: others = " " + Words.Connect.Disconnect.alsoCard(owner: alsoStops[0])
        default: others = " " + Words.Connect.Disconnect.alsoCards(names: Words.list(alsoStops))
        }
        return (taf.map { Words.Connect.Disconnect.toolsStop(owner: $0, vendor: vendor) } ?? Words.Connect.Disconnect.noTafUses(vendor: "\(vendor)"))
            + others
            + (key ? " " + Words.Connect.Disconnect.restKey(vendor: "\(vendor)")
               : Words.Connect.otherConnectionsStayConnectedNo(vendor: "\(vendor)", vendor2: "\(vendor)") + Words.Connect.connectingAgainAsksYouApprove)
    }
}

/// The words of an app's connections grouped by taf, the same on both apps.
enum ConnectionGroupWords {
    /// The last group: connections whose taf the app can't name and tafs cloud doesn't name as
    /// removed. That may be a taf this person doesn't see, an agent that isn't a taf, or a taf
    /// removed before tafs cloud named them, so the words claim none of them.
    static var others: String { Words.Connect.otherConnections }

    // The connections of tafs tafs cloud names as removed (`removed_tafs`), under their own
    // heading, cleared at once.
    static var fromRemoved: String { Words.Connect.fromRemoved }
    static var clearRemoved: String { Words.Connect.ClearRemoved.button }
    static func clearTitle(_ n: Int) -> String { Words.Connect.ClearRemoved.title(count: n) }
    static var clearBody: String { Words.Connect.ClearRemoved.body }
    static var clear: String { Words.Connect.ClearRemoved.clear }

    /// How clearing went: "Cleared 2. Kept 1 for Chargebacks, whose Card uses it.", and what
    /// couldn't be, to try again. `kept` connections were kept for `keptFor`, the tafs whose
    /// Cards use them, by tafs cloud's names.
    static func cleared(done: Int, kept: Int, keptFor: [String], left: Int) -> String {
        var parts: [String] = []
        if done > 0 { parts.append(Words.Connect.ClearRemoved.cleared(count: done)) }
        if kept > 0 { parts.append(keptLine(kept, distinct(keptFor))) }
        if left > 0 { parts.append(Words.Connect.couldNotClearedTryAgain(left: "\(left)")) }
        return parts.joined(separator: " ")
    }

    /// A connection a live taf's Card still uses, as tafs cloud says (`used_by`): kept, and for whom.
    static func keptLine(_ kept: Int, _ names: [String]) -> String {
        let who = names.isEmpty ? Words.Connect.Kept.anotherTaf : joined(names)
        return names.count > 1 ? Words.Connect.Kept.forCards(count: kept, who: who) : Words.Connect.Kept.forCard(count: kept, who: who)
    }

    /// Under a removed taf's connection that Clear keeps: the tafs whose Cards still use it.
    static func usedBy(_ names: [String]) -> String? {
        let n = distinct(names)
        guard !n.isEmpty else { return nil }
        return n.count == 1 ? Words.Connect.UsedBy.one(name: joined(n)) : Words.Connect.UsedBy.many(names: joined(n))
    }

    /// The names that aren't blank, each once, in order.
    private static func distinct(_ names: [String]) -> [String] {
        var seen = Set<String>()
        return names.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty && seen.insert($0).inserted }
    }

    /// "A", "A and B", "A, B and C".
    private static func joined(_ names: [String]) -> String {
        Words.list(names)
    }
}

/// A connected app's connections, grouped by the taf each was set up for (the owner's ask): a
/// section per taf, those needing attention first, then the rest by name; and last, "Other
/// connections", those with no taf this app can name. Each shows any other taf whose Card
/// covers it, how to fix it, and Disconnect (Cancel while its sign-in waits), which removes its
/// tools from KIFF and signs tafs out of the app (Face ID first).
struct AppConnectionsView: View {
    @EnvironmentObject private var model: AppModel
    let app: TafsCloud.ConnectApps.App
    @State private var busy: String?
    /// The connection whose Disconnect waits for the owner's yes.
    @State private var confirming: PlanqueClient.Grant?
    /// The connection whose waiting sign-in Cancel would end.
    @State private var cancelling: PlanqueClient.Grant?
    /// The key-based connection taking a new key (gap 13), on the key sheet.
    @State private var replacing: PlanqueClient.Grant?
    /// Sign in again's sheet, open on this connection (docs/connect-apps.md).
    @State private var reapproving: TafsCloud.ConnectStart?
    /// The removed tafs' connections whose Clear waits for the owner's yes.
    @State private var clearing: [String]?

    var body: some View {
        let groups = model.connectionGroups(of: app)
        // What tafs cloud says of each removed taf's connection: only one it lists with nobody
        // using it is cleared. Not listed means no Clear.
        let listed = model.removedListed
        let clearable = groups.removed.filter { listed[$0.id]?.usedBy.isEmpty == true }.map(\.id)
        List {
            // This device hasn't read its connections (connected tools not set up on it, or its session holds no
            // key): it says so, rather than an empty list.
            if !model.readsConnections {
                Text(Words.Connect.startConnectedToolsFirst(device: "\(ThisDevice.kind)"))
                    .scaledFont(15).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("connect.not-read")
            }
            ForEach(groups.tafs) { group in
                Section {
                    ForEach(group.grants) { g in entry(g) }
                } header: {
                    Text(group.taf)
                }
            }
            // Another taf's connection to the app: its Connect screen, with nothing picked under For.
            if !app.needsSetup, !model.connectableTafs(for: app).isEmpty {
                Section {
                    NavigationLink { ConnectScreen(app: app).environmentObject(model) } label: {
                        Label(Words.Connect.V2.connectForAnother(app: app.displayName), systemImage: "plus")
                            .scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                    }
                    .accessibilityIdentifier("connect.another." + app.entry)
                }
            }
            // Removed tafs' connections, as tafs cloud names them: no sign-in again and no
            // Disconnect each, one action that clears them.
            if !groups.removed.isEmpty {
                Section {
                    ForEach(groups.removed) { g in removedRow(g, usedBy: listed[g.id]?.usedBy) }
                    if model.canManageCards, !clearable.isEmpty {
                        Button(model.clearingRemoved ? Words.Connect.Apps.clearing : ConnectionGroupWords.clearRemoved, role: .destructive) { clearing = clearable }
                            .buttonStyle(.borderless)
                            .confirming()
                            .disabled(model.clearingRemoved || busy != nil)
                            .accessibilityIdentifier("connect.clear-removed")
                    }
                } header: {
                    Text(ConnectionGroupWords.fromRemoved)
                }
            }
            // tafs cloud couldn't read the removed tafs: its line says so, so no empty section reads as "none".
            if groups.removed.isEmpty, let unread = model.connectApps?.removedTafsNote {
                Text(unread).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("connect.removed-unread")
            }
            if let note = model.clearNote {
                Text(note).scaledFont(13).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("connect.clear-note")
            }
            if !groups.others.isEmpty {
                Section {
                    ForEach(groups.others) { g in entry(g) }
                } header: {
                    Text(ConnectionGroupWords.others)
                }
            }
            if DisconnectWords.showsFooter(manages: model.canManageCards, tafs: groups.tafs) {
                Section { } footer: { Text(DisconnectWords.footer) }
            }
            if model.lastErrorFrom == .disconnect, let error = model.lastError {
                Text(error).foregroundColor(Theme.no)
            }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.list)
        // The app's cream, not the list's grey, as every screen in the detail pane.
        .screenBackground()
        .navigationTitle(Words.Connect.Apps.yourConnections(app: "\(app.displayName)"))
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $replacing) { g in
            ConnectApprovalSheet(start: .init(grant: g.id, needsKey: true)).environmentObject(model)
        }
        .reapprovalSheet($reapproving)
        // Asked first, naming the one taf it ends; only then Face ID, in the same words.
        .confirmationDialog(confirming.map { DisconnectWords.title($0.vendor, taf: model.tafOf($0), alsoStops: model.alsoStops($0)) } ?? "",
                            isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
                            titleVisibility: .visible, presenting: confirming) { g in
            Button(Words.Connect.disconnectButton, role: .destructive) { disconnect(g) }
            Button(Words.Common.cancel, role: .cancel) { confirming = nil }
        } message: { g in
            Text(DisconnectWords.message(g.vendor, taf: model.tafOf(g), alsoStops: model.alsoStops(g), key: g.takesKey))
        }
        // Clearing removed tafs' connections asks first, then one Face ID for all of them.
        .confirmationDialog(ConnectionGroupWords.clearTitle(clearing?.count ?? 0),
                            isPresented: Binding(get: { clearing != nil }, set: { if !$0 { clearing = nil } }),
                            titleVisibility: .visible, presenting: clearing) { ids in
            Button(ConnectionGroupWords.clear, role: .destructive) { clearRemoved(ids) }
            Button(Words.Common.cancel, role: .cancel) { clearing = nil }
        } message: { _ in
            Text(ConnectionGroupWords.clearBody)
        }
        .confirmationDialog(cancelling.map { ConnectionFixWords.cancelTitle($0) } ?? "",
                            isPresented: Binding(get: { cancelling != nil }, set: { if !$0 { cancelling = nil } }),
                            titleVisibility: .visible, presenting: cancelling) { g in
            Button(ConnectionFixWords.cancelWord(g), role: .destructive) { disconnect(g) }
            Button(Words.Connect.CancelSignIn.keepWaiting, role: .cancel) { cancelling = nil }
        } message: { g in
            Text(ConnectionFixWords.cancelBody(g.vendor))
        }
    }

    /// A connection's row: as planque draws it when it says (its name, the tafs on it, its health), opening
    /// its detail, where its actions are; else the app's own row, as before.
    @ViewBuilder private func entry(_ g: PlanqueClient.Grant) -> some View {
        if g.rowFromPlanque {
            NavigationLink { ConnectionDetailView(grantID: g.id, appTitle: app.displayName).environmentObject(model) } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(g.name ?? app.displayName).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                    if let used = g.usedBy, !used.isEmpty {
                        Text(Words.Connect.Apps.usedBy(tafs: used.joined(separator: ", "))).scaledFont(13).foregroundColor(Theme.soft)
                    }
                    holderLine(g)
                    if let health = g.health {
                        Text(health.words).scaledFont(13).foregroundColor(health.ok ? Theme.dim : Theme.amberText)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    misplacedNote(g)
                }
                .frame(minHeight: 44, alignment: .leading)
            }
            .accessibilityIdentifier("connect.row." + g.id)
        } else {
            row(g)
        }
    }

    /// Who keeps the connection's sign-in or key, in tafs cloud's words ("Composio holds it", "tafs keeps it encrypted"),
    /// from its `connections` by grant: nothing when tafs cloud didn't name a holder, never a guess.
    @ViewBuilder private func holderLine(_ g: PlanqueClient.Grant) -> some View {
        if let held = app.connections?.first(where: { $0.grant == g.id })?.route.holderWords {
            Text(held).scaledFont(13).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("connect.holder." + g.id)
        }
    }

    /// A connection made under a taf that doesn't need the app (tafs cloud's `misplaced`): said, so it can be
    /// removed (Remove access, here or in its detail), never kept without a word.
    @ViewBuilder private func misplacedNote(_ g: PlanqueClient.Grant) -> some View {
        if let wrong = app.misplaced.first(where: { $0.grant == g.id }) {
            Text(Words.Connect.misplaced(taf: wrong.name, app: app.displayName)).scaledFont(13).foregroundColor(Theme.amberText)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("connect.misplaced." + g.id)
        }
    }

    /// A connection: its lines, how to fix it, and Disconnect, or Cancel while its sign-in waits.
    private func row(_ g: PlanqueClient.Grant) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                lines(g)
                misplacedNote(g)
                if model.canManageCards, g.signsInThroughProvider {
                    // A provider's connection isn't signed in again in place: said before any Face ID.
                    Text(ConnectionFixWords.throughProvider(g.vendor)).scaledFont(13).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                } else if model.canManageCards, !g.cancellable {
                    Button(g.takesKey ? ConnectionFixWords.replaceKey : ConnectionFixWords.signInAgain) {
                        if g.takesKey { replacing = g } else { reapproving = model.reconnectStart(g) }
                    }
                    .buttonStyle(.borderless)
                    .scaledFont(15, weight: .semibold).foregroundColor(Theme.amberText)
                    .disabled(model.connecting != nil || busy != nil)
                    .accessibilityIdentifier("connect.fix." + g.id)
                    .confirming()
                }
                if let why = model.reconnectErrors[g.id] {
                    Text(why).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer()
            if model.canManageCards {
                Button(busy == g.id ? Words.Connect.disconnecting : ConnectionFixWords.endWord(g), role: .destructive) {
                    if g.cancellable { cancelling = g } else { confirming = g }
                }
                .buttonStyle(.borderless)
                .confirming()
                .disabled(busy != nil)
                .accessibilityIdentifier("connect.disconnect." + g.id)
            }
        }
        .frame(minHeight: 44)
    }

    /// What a connection is: planque's name for it (`Grant.name`), else the app's
    /// name; planque's words for its status; the other tafs whose Card uses it; its last failure.
    @ViewBuilder private func lines(_ g: PlanqueClient.Grant) -> some View {
        Text(g.name ?? app.displayName)
            .scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
        if let also = model.alsoOnCards(g) {
            Text(also).scaledFont(13).foregroundColor(Theme.soft)
        }
        holderLine(g)
        if let words = g.shownStatusWords {
            Text(words).scaledFont(13).foregroundColor(Theme.dim)
        } else if g.waitingSignIn {
            Text(ConnectionFixWords.waiting(g.vendor)).scaledFont(13).foregroundColor(Theme.dim)
        }
        // Its last failed call, in KIFF's words (gap 13), and how to fix the connection.
        if let failed = model.lastFailure(g) {
            Text(failed).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// A removed taf's connection: what it is, the removed taf it was made for by the name
    /// planque keeps, planque's status words, and the tafs whose Cards still use it.
    private func removedRow(_ g: PlanqueClient.Grant, usedBy: [TafsCloud.ConnectApps.UsedBy]?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(g.name ?? app.displayName)
                .scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
            if let name = g.shownAgentName {
                Text(name).scaledFont(13).foregroundColor(Theme.soft)
            }
            if let words = g.shownStatusWords {
                Text(words).scaledFont(13).foregroundColor(Theme.dim)
            }
            if let kept = usedBy.flatMap({ ConnectionGroupWords.usedBy($0.map(\.name)) }) {
                Text(kept).scaledFont(13).foregroundColor(Theme.soft)
            }
        }
        .frame(minHeight: 44, alignment: .leading)
    }

    /// Clears the removed tafs' connections (one Face ID), then reads the list again.
    private func clearRemoved(_ ids: [String]) {
        clearing = nil
        Task {
            await model.clearRemovedConnections(ids)
            await model.loadConnectApps()
        }
    }

    private func disconnect(_ g: PlanqueClient.Grant) {
        confirming = nil
        cancelling = nil
        busy = g.id
        Task {
            // Removing reads the list again itself.
            _ = await model.disconnect(grantID: g.id)
            busy = nil
        }
    }

}

/// Sign in again's sheet (docs/connect-apps.md): a connection's Sign in again sets `start` (`AppModel.reconnectStart`), and
/// the connection's approval opens on it, as planque has it now, with Approve. `then` follows once it's signed in again.
struct ReapprovalSheet: ViewModifier {
    @Binding var start: TafsCloud.ConnectStart?
    var then: (() async -> Void)? = nil
    @EnvironmentObject private var model: AppModel

    func body(content: Content) -> some View {
        content.sheet(isPresented: Binding(get: { start != nil }, set: { if !$0 { start = nil } })) {
            if let start {
                ConnectApprovalSheet(start: start, onAgain: then).environmentObject(model)
            }
        }
    }
}

extension View {
    /// Sign in again's approval sheet, opened on `start`.
    func reapprovalSheet(_ start: Binding<TafsCloud.ConnectStart?>, then: (() async -> Void)? = nil) -> some View {
        modifier(ReapprovalSheet(start: start, then: then))
    }
}

/// A connection's approval over the list: what it may do, KIFF's words for it, then Face ID.
/// Approving opens the vendor's sign-in. An API-key vendor takes its key here instead, on a
/// sheet that looks and acts protected (docs/secure-connection.md): tafs cloud's words for it,
/// the key pasted with one button and never typed, only its last 4 characters shown, the
/// technical lines under Details, and a receipt once it's connected.
struct ConnectApprovalSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let start: TafsCloud.ConnectStart
    /// Called once the key was given and its receipt read: Coach's card, which opened this
    /// sheet for the key, is then approved as any other.
    var onGiven: (() -> Void)? = nil
    /// Coach's card this sheet was opened from, when it carries the taf's Card as a draft: the
    /// key and that Card can then go under one Face ID (docs/secure-connection.md).
    var card: SetupComponent? = nil
    /// Sign in again (`start.again`): what follows once it's signed in again, before the sheet closes (a taf's page read
    /// again, tafs cloud's done words).
    var onAgain: (() async -> Void)? = nil
    /// The key and the Card went under one signature: Coach's card is answered already.
    @State private var together = false
    /// The pasted key. It's never drawn: only its last 4 characters are.
    @State private var key = ""
    /// Its last 4 characters, kept for the receipt after the key itself is forgotten.
    @State private var last4 = ""
    @State private var busy = false
    /// Sign in again: the digest of the connection as this sheet first drew it, which Approve signs. A grant read again while
    /// the sheet is open changes what's drawn, never what's signed: Approve then signs nothing and says it's out of date, and
    /// the new one is what the next Approve signs.
    @State private var drawnDigest: String?
    /// A new sign-in (`start.fresh`): the connections it brings back as planque listed them for this sheet, this one first,
    /// drawn before the yes; Approve signs their hash. Nil until read, and still nil when the read failed (`freshRead`).
    @State private var freshMoves: [FreshMove]?
    @State private var freshRead = false
    /// tafs cloud's words for the key's sheet, once read.
    @State private var sheet: TafsCloud.ConnectionSheet?
    /// tafs cloud's words were asked for, and came or didn't.
    @State private var sheetAsked = false
    /// The key went in: the sheet shows its receipt.
    @State private var given = false
    @State private var detailsOpen = false
    @State private var disconnecting = false
    /// The connections were read once for a grant this device didn't list: still none, the sheet says why, never a blank one.
    @State private var grantRead = false

    private var grant: PlanqueClient.Grant? { model.grants.first { $0.id == start.grant } }

    /// What the sheet says when the connection it opened on isn't among this device's after a read: where to start when it
    /// can't read them, or that it couldn't read this one.
    static func noGrantLine(reads: Bool, readError: String?, device: String) -> String {
        reads ? Words.Connect.approveNotRead(why: readError ?? Words.Connect.noSuchConnection)
            : Words.Connect.startConnectedToolsFirst(device: device)
    }
    /// The card's draft as this phone read it from KIFF: what Its Card shows, and the version that's signed.
    private var cardDraft: KIFFClient.AgentDraft? {
        guard let draft = card?.draft.flatMap({ model.setupDrafts[$0] }), !draft.confirmed, draft.cards != nil else { return nil }
        return draft
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let grant {
                        if !start.needsKey {
                            signIn(grant)
                        } else if !sheetAsked {
                            ProgressView().frame(maxWidth: .infinity)
                        } else if let sheet {
                            if !SecureKey.saysTrue(sheet, of: grant) {
                                // The sheet says read only, and the request this phone read isn't: nothing to paste or sign.
                                heading(sheet)
                                Text(Words.Connect.requestDoesNotMatchWhat)
                                    .scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                                    .accessibilityIdentifier("connect.sheet.unchecked")
                            } else if given {
                                receipt(grant, sheet)
                            } else {
                                keySheet(grant, sheet)
                            }
                        } else {
                            plainKeySheet(grant)
                        }
                    } else if !grantRead {
                        Text(Words.Connect.readingRequest).scaledFont(14).foregroundColor(Theme.dim)
                    } else {
                        // Read, and still not on this device: why, and a way out.
                        Text(Self.noGrantLine(reads: model.readsConnections, readError: model.connectionsReadError, device: "\(ThisDevice.kind)"))
                            .scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("connect.sheet.no-grant")
                        Button(Words.Common.close) { dismiss() }
                            .buttonStyle(PrimaryButtonStyle())
                            .accessibilityIdentifier("connect.sheet.no-grant.close")
                    }
                }
                .padding(20)
            }
            .navigationTitle(start.again ? Words.Connect.signInAgain
                             : start.needsKey && sheet != nil ? "" : grant.map { Words.Coach.connectService(service: "\($0.vendor)") } ?? Words.Connect.Apps.connect)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !given { Button(Words.Common.cancel) { dismiss() } }
                }
            }
            .interactiveDismissDisabled(given)
            .task(id: start.grant) {
                // A connection this device hasn't listed (an iPad that never read them, a list from before): read once.
                if grant == nil { await model.refreshConnections() }
                grantRead = true
            }
            .task(id: start.grant) {
                guard start.needsKey else { return }
                // tafs cloud's words for this grant. One that doesn't serve them yet leaves the plain sheet.
                sheet = await model.connectionSheet(grant: start.grant)
                sheetAsked = true
            }
        }
    }

    // MARK: A sign-in at the vendor: approved here, signed in after

    @ViewBuilder private func signIn(_ grant: PlanqueClient.Grant) -> some View {
        connectionWords(grant)
        if isFresh(grant) { freshList(grant) }
        mismatch(grant)
        errorLine
        ApprovalGate {
            Button(busy ? Words.Approval.approving : Words.Approval.approveWith(biometry: "\(Biometry.name)")) { approve(grant) }
                .buttonStyle(PrimaryButtonStyle())
                // A new sign-in takes its yes only over a list this sheet drew: none read, none signed.
                .disabled(busy || !ready(grant) || (isFresh(grant) && freshMoves == nil))
        }
        .onAppear { if start.again, drawnDigest == nil { drawnDigest = grant.digest } }
        // Read again whenever it turns into a new sign-in, as one planque marks so after this sheet drew it.
        .task(id: isFresh(grant)) {
            guard isFresh(grant), freshMoves == nil else { return }
            freshMoves = await model.freshMoves(of: start.grant)
            freshRead = true
        }
    }

    /// A new sign-in: started as one, or marked so by planque since (`reconnect: fresh`).
    private func isFresh(_ grant: PlanqueClient.Grant) -> Bool { start.fresh || grant.reconnectsFresh }

    /// What a new sign-in brings back besides this connection, by its taf's name, and that the account can't be compared:
    /// planque's own list, read for this sheet. A list that couldn't be read says so, and the yes waits.
    @ViewBuilder private func freshList(_ grant: PlanqueClient.Grant) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Words.Connect.freshNotCompared).scaledFont(14).foregroundColor(Theme.dim)
                .fixedSize(horizontal: false, vertical: true)
            if let moves = freshMoves {
                let others = moves.filter { $0.id != grant.id }
                if !others.isEmpty {
                    Text(Words.Connect.freshBringsBack).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    ForEach(others) { move in
                        Text("· " + (move.taf.isEmpty ? Words.Connect.freshNoTaf : move.taf)).scaledFont(14).foregroundColor(Theme.ink)
                    }
                }
            } else if freshRead {
                Text(Words.Connect.approveNotRead(why: Words.Error.onOurSide)).scaledFont(13).foregroundColor(Theme.no)
            }
        }
        .accessibilityIdentifier("connect.fresh-list")
    }

    // MARK: A key, on the protected sheet, in tafs cloud's words

    @ViewBuilder private func keySheet(_ grant: PlanqueClient.Grant, _ sheet: TafsCloud.ConnectionSheet) -> some View {
        heading(sheet)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(sheet.lines.enumerated()), id: \.offset) { _, line in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Image(systemName: SecureKey.icon(line.kind)).foregroundColor(Theme.soft).frame(width: 22).accessibilityHidden(true)
                    Text(line.text).scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityIdentifier("connect.sheet.lines")
        profileWords(grant)
        mismatch(grant)
        paste(what: sheet.paste.what,
              pasted: SecureKey.filled(sheet.paste.pasted, last4: last4, vendor: sheet.vendor.name),
              cleared: sheet.paste.cleared, next: sheet.paste.next)
        // Its Card, when the setup has one drafted: KIFF's own lines for the draft this phone read.
        // Connect then signs the key and this Card together, when tafs cloud asks for that.
        if let draft = cardDraft {
            VStack(alignment: .leading, spacing: 6) {
                CardHeadline(text: sheet.cardTitle ?? draft.shownTitle)
                // tafs cloud's "Its Card" heads it: the job signed with the Card stands under it, or no Connect (`ready`).
                DraftJobLine(draft: draft)
                ForEach(Array(draft.lines.enumerated()), id: \.offset) { _, line in
                    Text(line).scaledFont(12, design: .monospaced, relativeTo: .caption).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.raised)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .accessibilityIdentifier("connect.sheet.card")
        }
        // What the tap agrees to, in sight before it: the one legal line, then Connect, right
        // under the pasted key (and the Card it signs with it), never below the technical lines.
        if let legal = sheet.legal {
            Text(SecureKey.legal(legal)).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                .tint(Theme.amberText).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("connect.sheet.legal")
        }
        errorLine
        ApprovalGate {
            Button(busy ? Words.Approval.approving : sheet.button) { approve(grant) }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(busy || !ready(grant))
                .accessibilityIdentifier("connect.sheet.connect")
        }
        DisclosureGroup(isExpanded: $detailsOpen) {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(Array((sheet.details?.lines ?? []).enumerated()), id: \.offset) { _, line in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(line.label).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                        Text(line.value).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    }
                }
                // The connection's own words, as the connection server keeps them: what its digest covers.
                Text(grant.text).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 8)
        } label: {
            Text(sheet.details?.title ?? "").scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
        }
        .accessibilityIdentifier("connect.sheet.details")
    }

    /// The vendor's logo and name with a lock, and tafs cloud's title.
    private func heading(_ sheet: TafsCloud.ConnectionSheet) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                if let url = model.cloud.sheetLogoURL(sheet.vendor.logo) {
                    AsyncImage(url: url) { phase in
                        if case .success(let image) = phase {
                            image.resizable().interpolation(.high).scaledToFit().frame(width: 36, height: 36)
                        }
                    }
                    .accessibilityHidden(true)
                }
                Image(systemName: "lock.fill").foregroundColor(Theme.ok).accessibilityHidden(true)
                if let host = sheet.vendor.host, !host.isEmpty {
                    Text(host).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                }
            }
            Text(sheet.title).scaledFont(22, weight: .bold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("connect.sheet.title")
        }
    }

    /// Paste the key: Apple's own paste button, so the clipboard is read only on that tap and
    /// iOS asks nothing more. Never a typing field. Once pasted, only the key's last 4
    /// characters show, and the copy is taken off the clipboard, where other apps could read it.
    @ViewBuilder private func paste(what: String, pasted: String, cleared: String, next: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(what).scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if !key.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    Text(pasted).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                        .accessibilityIdentifier("connect.key.pasted")
                    Text(cleared).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    // What to do next, in tafs cloud's words: the app has none of its own for it.
                    if let next = next?.trimmingCharacters(in: .whitespacesAndNewlines), !next.isEmpty {
                        Text(next).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("connect.key.next")
                    }
                }
                .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            PasteButton(payloadType: String.self) { strings in
                Task { @MainActor in take(strings) }
            }
            .disabled(busy)
            .accessibilityIdentifier("connect.key.paste")
        }
    }

    /// The key from a paste, kept for this sheet only, and the clipboard emptied.
    @MainActor private func take(_ pasted: [String]) {
        guard let taken = SecureKey.taken(from: pasted) else { return }
        key = taken
        last4 = SecureKey.last4(of: taken)
        Self.clearClipboard()
    }

    // MARK: The receipt, on the sheet

    @ViewBuilder private func receipt(_ grant: PlanqueClient.Grant, _ sheet: TafsCloud.ConnectionSheet) -> some View {
        // Board 5, an app connected (docs/ios-app.md › Illustrations): the moment the key went in.
        Illustration.appConnected.frame(maxWidth: .infinity)
        heading(sheet)
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: "checkmark.circle.fill").foregroundColor(Theme.ok).accessibilityHidden(true)
            Text(SecureKey.filled(sheet.receipt?.text ?? Words.Connect.Status.connected, last4: last4, vendor: sheet.vendor.name))
                .scaledFont(16, weight: .semibold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("connect.sheet.receipt")
        }
        errorLine
        Button(Words.Common.done) { finish() }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(busy)
            .accessibilityIdentifier("connect.sheet.done")
        if let words = sheet.receipt?.disconnect, model.canManageCards {
            Button(busy ? Words.Connect.disconnecting : words, role: .destructive) { disconnecting = true }
                .buttonStyle(.borderless)
                .disabled(busy)
                .accessibilityIdentifier("connect.sheet.disconnect")
                // Asked first, naming the one taf it ends; only then Face ID, in the same words.
                .confirmationDialog(DisconnectWords.title(grant.vendor, taf: model.tafOf(grant), alsoStops: model.alsoStops(grant)),
                                    isPresented: $disconnecting, titleVisibility: .visible) {
                    Button(Words.Connect.disconnectButton, role: .destructive) { disconnect(grant) }
                    Button(Words.Common.cancel, role: .cancel) { }
                } message: {
                    Text(DisconnectWords.message(grant.vendor, taf: model.tafOf(grant), alsoStops: model.alsoStops(grant), key: grant.takesKey))
                }
        }
    }

    /// The receipt was read: the key is forgotten, and Coach's card goes on.
    private func finish() {
        last4 = ""
        // Under one signature the card is answered already; else it's approved now, as any other.
        if !together { onGiven?() }
        dismiss()
    }

    /// Disconnect from the receipt: the connection ends, so Coach's card isn't approved with it.
    private func disconnect(_ grant: PlanqueClient.Grant) {
        busy = true
        Task {
            defer { busy = false }
            if await model.disconnect(grantID: grant.id) {
                last4 = ""
                dismiss()
            }
        }
    }

    // MARK: A key, when tafs cloud's words can't be read: the app's own lines, still pasted

    @ViewBuilder private func plainKeySheet(_ grant: PlanqueClient.Grant) -> some View {
        connectionWords(grant)
        mismatch(grant)
        // Where the key goes, before it's pasted: from this phone to the connection server,
        // which sends it only to the vendor's host, and never to Coach.
        paste(what: Words.Connect.keyGoesTo(host: "\(Self.host(of: grant))"),
              pasted: last4.isEmpty ? "…" : "…" + last4,
              cleared: Words.Connect.keyClipboard)
        errorLine
        ApprovalGate {
            Button(busy ? Words.Approval.approving : Words.Connect.giveKeyWith(biometry: "\(Biometry.name)")) { approve(grant) }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(busy || !ready(grant))
        }
    }

    // MARK: Shared

    /// The connection's own words from the connection server, and KIFF's for its profile.
    @ViewBuilder private func connectionWords(_ grant: PlanqueClient.Grant) -> some View {
        Text(grant.text).scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
        profileWords(grant)
    }

    /// KIFF's words for the connection's profile, never folded away: what KIFF can't check
    /// stays in sight, and Connect waits until they're read.
    @ViewBuilder private func profileWords(_ grant: PlanqueClient.Grant) -> some View {
        if grant.profile != nil {
            ProfileWordsView(words: model.shownWords(for: grant), error: model.profileWordsError[grant.id])
                .task(id: grant.digest) { await model.loadProfileWords(for: grant) }
        }
    }

    @ViewBuilder private func mismatch(_ grant: PlanqueClient.Grant) -> some View {
        if !grant.digestMatches {
            Text(Words.Connect.requestDoesNotMatchWhat)
                .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
        }
    }

    @ViewBuilder private var errorLine: some View {
        if let error = model.lastError {
            Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
        }
        // What tafs cloud said of the key and its Card together, when that didn't finish.
        if let card, let note = model.cardNotes[card.id] {
            Text(note).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Approve only what's shown: its digest checked, KIFF's words read when it has a profile,
    /// and for a key vendor, a key pasted.
    private func ready(_ grant: PlanqueClient.Grant) -> Bool {
        grant.digestMatches && (grant.profile == nil || model.shownWords(for: grant) != nil)
            && (!start.needsKey || !key.isEmpty)
            // The Card signed with the key carries a job that can't be drawn: nothing signed unread.
            && !(cardDraft?.jobUnshown ?? false)
    }

    private func approve(_ grant: PlanqueClient.Grant) {
        busy = true
        Task {
            defer { busy = false }
            if start.needsKey {
                // The key and its Card under one Face ID, when the card has a Card drafted and tafs
                // cloud asks for it. Not asked: the key goes by itself, as before.
                if let card, let draft = cardDraft {
                    switch await model.approveKeyAndCard(card, shown: grant.digest, shownDraft: draft.version, key: key) {
                    case .done:
                        key = ""
                        together = true
                        if sheet?.receipt != nil { given = true } else { finish() }
                        await model.loadConnectApps()
                        return
                    case .failed:
                        return
                    case .notOffered:
                        break
                    }
                }
                if await model.giveKey(grantID: grant.id, shown: grant.digest, key: key) {
                    // The key is forgotten now. The receipt keeps its last 4 until the sheet closes.
                    key = ""
                    if sheet?.receipt != nil {
                        given = true
                    } else {
                        finish()
                    }
                }
            } else if start.again {
                // Signed in again on the digest this sheet drew: a request that changed since signs nothing, and this
                // sheet says so over the new one.
                if await model.reconnect(grant.id, shown: drawnDigest ?? grant.digest, fresh: start.fresh,
                                         freshMoves: isFresh(grant) ? freshMoves : nil) {
                    await onAgain?()
                    dismiss()
                } else if model.takeFreshListMoved(grant.id) {
                    // planque refused it over a list that moved: read again, and drawn, before the next Approve signs it.
                    freshMoves = nil
                    freshRead = false
                    freshMoves = await model.freshMoves(of: start.grant)
                    freshRead = true
                } else if model.lastError == Words.Version.outOfDateCard {
                    // Out of date: the sheet now draws the request as it is, and that's what the next Approve signs.
                    drawnDigest = model.grants.first { $0.id == grant.id }?.digest
                }
            } else if let done = await model.connect(grantID: grant.id, shown: grant.digest), done.connected || done.listed {
                dismiss()
            }
            await model.loadConnectApps()
        }
    }

    /// The host a key is used with: the vendor's server, without its scheme or path.
    static func host(of grant: PlanqueClient.Grant) -> String {
        URL(string: grant.request.server)?.host ?? grant.request.server
    }

    /// Empties the clipboard after a key was pasted. A test puts its own in.
    @MainActor static var clearClipboard: @MainActor () -> Void = { UIPasteboard.general.items = [] }
}

/// A connection's detail (planque's rows): its health, the tafs on it, and only the actions planque says
/// can work for it now. Remove is here, never beside the row, and asks once more, saying what stops.
struct ConnectionDetailView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let grantID: String
    let appTitle: String
    /// The remove action waiting for the owner's yes.
    @State private var asking: PlanqueClient.Grant.Action?
    /// The key-based connection taking a new key, on the key sheet.
    @State private var replacing: PlanqueClient.Grant?
    /// Sign in again's sheet, open on this connection (docs/connect-apps.md).
    @State private var reapproving: TafsCloud.ConnectStart?
    @State private var busy = false

    var body: some View {
        let g = model.grants.first { $0.id == grantID }
        List {
            if let g {
                Section {
                    if let health = g.health {
                        Text(health.words).scaledFont(15, weight: .semibold).foregroundColor(health.ok ? Theme.ink : Theme.amberText)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let used = g.usedBy, !used.isEmpty {
                        Text(Words.Connect.Apps.usedBy(tafs: used.joined(separator: ", "))).scaledFont(14).foregroundColor(Theme.soft)
                    }
                    if g.picksFiles, let files = g.picked {
                        Text(Words.Connect.Picked.reaches(files: PlanqueClient.Grant.shownTitles(files))).scaledFont(14).foregroundColor(Theme.soft)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("connect.picked")
                    }
                    if let failed = model.lastFailure(g) {
                        Text(failed).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    }
                }
                if g.request.browser?.driver == "extension" {
                    chromeSection(g)
                }
                // The whole web in the owner's Chrome (work#924's frame 3): the sites its Card names, and any other site.
                if g.request.browser?.driver == "extension", g.chromeScope == "full" {
                    FullScopeSites(grant: g)
                }
                if model.canManageCards, g.picksFiles, g.connected {
                    pickedSection(g)
                }
                let actions = (g.actions ?? []).filter(\.known).filter { $0.id != PlanqueClient.Grant.Action.useAnotherChrome }
                if model.canManageCards, !actions.isEmpty {
                    Section {
                        ForEach(actions) { action in
                            Button(role: action.removes ? .destructive : nil) { take(action, g) } label: {
                                Text(model.connecting == g.id && !action.removes ? model.connectStep ?? Words.Connect.openingSignIn : action.words)
                            }
                            .disabled(model.connecting != nil || busy)
                            .confirming()
                            .accessibilityIdentifier("connect.action." + action.id)
                        }
                        if let why = model.reconnectErrors[g.id] {
                            Text(why).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                if model.lastErrorFrom == .disconnect, let error = model.lastError {
                    Text(error).foregroundColor(Theme.no)
                }
            }
        }
        .scrollContentBackground(.hidden)
        // The app's cream, not the list's grey, as every screen in the detail pane.
        .screenBackground()
        .navigationTitle(g?.name ?? appTitle)
        .navigationBarTitleDisplayMode(.inline)
        .task { if g?.request.browser?.driver == "extension" { await model.refreshChromes() } }
        .sheet(item: $replacing) { g in
            ConnectApprovalSheet(start: .init(grant: g.id, needsKey: true)).environmentObject(model)
        }
        .reapprovalSheet($reapproving)
        // One more ask, in planque's words, naming what stops; only then Face ID.
        .confirmationDialog(asking?.words ?? "", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }),
                            titleVisibility: .visible, presenting: asking) { action in
            Button(action.words, role: .destructive) { remove() }
            Button(Words.Common.cancel, role: .cancel) { asking = nil }
        } message: { action in
            if let stops = action.stops { Text(stops) }
        }
    }

    /// The files a connection that reaches only picked files can act on, changed: planque's picker page, then one Face ID
    /// naming exactly the files picked. The old files stay until then.
    @ViewBuilder private func pickedSection(_ g: PlanqueClient.Grant) -> some View {
        Section {
            Button {
                Task { await model.changePicked(g) }
            } label: {
                Text(model.changingPicked == g.id ? Words.Connect.Picked.changing : Words.Connect.Picked.change)
            }
            .disabled(model.connecting != nil || model.changingPicked != nil || busy)
            .confirming()
            .accessibilityIdentifier("connect.picked.change")
            if let why = model.pickedErrors[g.id] {
                Text(why).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// The Chrome this connection runs in, and the choice of another one ("Your Chrome" 2 and 4): moving signs its sites for that Chrome
    /// under one Face ID; its sites and Card stay.
    @ViewBuilder private func chromeSection(_ g: PlanqueClient.Grant) -> some View {
        let name = g.request.browser?.shownChromeName ?? ""
        let move = model.canManageCards ? ChromeSwitch.action(of: g) : nil
        let others = ChromeSwitch.others(for: g, in: model.chromes ?? [])
        if !name.isEmpty || (move != nil && !others.isEmpty) {
            Section {
                if !name.isEmpty {
                    Text(Words.Chrome.heldIn(name: name)).scaledFont(14).foregroundColor(Theme.soft)
                        .accessibilityIdentifier("connect.chrome")
                }
                if let move, !others.isEmpty {
                    Menu {
                        ForEach(others) { chrome in
                            Button(chrome.shownName) { moveTo(chrome, g) }
                        }
                    } label: {
                        Text(move.words)
                    }
                    .disabled(model.connecting != nil || busy)
                    .accessibilityIdentifier("connect.chrome.switch")
                }
                if let why = model.chromesError {
                    Text(why).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func moveTo(_ chrome: PlanqueClient.Chrome, _ g: PlanqueClient.Grant) {
        busy = true
        Task {
            _ = await model.switchChrome(g, to: chrome)
            busy = false
        }
    }

    private func take(_ action: PlanqueClient.Grant.Action, _ g: PlanqueClient.Grant) {
        if action.removes { asking = action; return }
        if action.how == "key" { replacing = g } else { reapproving = model.reconnectStart(g) }
    }

    private func remove() {
        asking = nil
        busy = true
        Task {
            if await model.disconnect(grantID: grantID) {
                dismiss()
            }
            busy = false
        }
    }
}
