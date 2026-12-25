import SwiftUI


/// Who a taf is shared with, on its page, and Share for whoever may change it (KIFF's
/// manage). Nothing for a taf KIFF doesn't run.
struct ShareLine: View {
    @EnvironmentObject private var model: AppModel
    let tafID: UUID
    @State private var shares: [KIFFClient.Share]?
    @State private var sharing = false

    var body: some View {
        if model.mode == .kiff, let agent = model.kiffAgent(for: tafID), let taf = model.taf(tafID) {
            // The system's share mark, large enough to find, with who uses the taf beside it
            // (the 870 test: the small "Share" link went unseen).
            HStack(spacing: 10) {
                if model.access[agent]?.manage == true {
                    Button { sharing = true } label: {
                        Label(Words.People.Share.action, systemImage: "square.and.arrow.up")
                            .scaledFont(15, weight: .semibold)
                            .padding(.horizontal, 12).padding(.vertical, 7)
                            .background(Theme.panel)
                            .overlay(Capsule().stroke(Theme.line))
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.drivablePlain)
                    .foregroundColor(Theme.ink)
                    .accessibilityIdentifier("share-taf")
                }
                // The model's kept copy at once (the Overview's read), so the line isn't blank while it's read again.
                Text(Self.sharedWith(shares ?? model.sharesByAgent[agent], model)).scaledFont(14).foregroundColor(Theme.soft).oneLineUnlessLarge()
            }
            .padding(.top, 2)
            // Read again only once the kept copy is older than the freshness window (the owner's ask: no read per visit);
            // after this device changes a share, the sheet's dismiss below reads it fresh.
            .task(id: model.groups) { shares = await model.refreshShares(agent: agent) }
            .task { if model.groups.isEmpty && model.people.isEmpty { await model.refreshPeople() } }
            // Share, asked for by name (`AppModel.requestedTafPage`).
            .onAppear { take(model.requestedTafPage) }
            .onChange(of: model.requestedTafPage) { take($0) }
            // Read again after the sheet, into the model's copy too, so the Overview draws the change.
            .sheet(isPresented: $sharing, onDismiss: { Task { shares = await model.refreshShares(agent: agent, force: true) } }) {
                ShareTafSheet(taf: taf, agent: agent).environmentObject(model)
            }
        }
    }

    private func take(_ request: AppModel.TafPageRequest?) {
        guard let request, request.taf == tafID, request.page == .share, model.manages(tafID) else { return }
        sharing = true
        model.requestedTafPage = nil
    }

    /// "Shared with Support and ana@acme.com", or not shared yet. The person reading it is
    /// never named: a taf that only they use is "Not shared", not "Shared with" themselves.
    static func sharedWith(_ shares: [KIFFClient.Share]?, _ model: AppModel) -> String {
        // Nothing read yet, and the read failed: said, with why.
        if !model.peopleRead, let error = model.peopleError { return error }
        let email = model.kiffAccount?.email?.lowercased()
        return sharedWith(shares, groups: model.peopleRead ? model.groups : nil, you: { subject in
            let person = model.person(subject)
            return person?.you == true || (email != nil && (person?.email?.lowercased() == email || subject.lowercased() == email))
        }) { model.person($0)?.label ?? $0 }
    }

    /// `you` says whether a subject is the person reading the line. `groups` is nil until they're read, and
    /// until then the line says it's being read. Read, and without a group the taf is shared with, it says nothing: that's
    /// neither "Not shared" nor the names of the others alone.
    static func sharedWith(_ shares: [KIFFClient.Share]?, groups: [KIFFClient.Group]?, you: (String) -> Bool = { _ in false }, label: (String) -> String) -> String {
        guard let shares, let groups else { return Words.People.sharing }
        guard shares.allSatisfy({ s in s.group == nil || groups.contains { $0.id == s.group } }) else { return "" }
        // Shared with KIFF's default group alone: its own sentence, so the languages that inflect it read right.
        if let g = shares.first?.group, shares.count == 1, groups.first(where: { $0.id == g })?.everyone == true {
            return Words.People.sharedWithEveryone
        }
        let names = shares.compactMap { s in
            s.group.flatMap { g in groups.first { $0.id == g }?.shownName } ?? s.subject.flatMap { you($0) ? nil : label($0) }
        }
        return names.isEmpty ? Words.People.notShared : Words.People.sharedWithPrefix + Words.list(names)
    }
}

/// Share a taf, in two steps (the signed-off design): who uses it, then what that means,
/// then one Face ID for all of it.
struct ShareTafSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let taf: Taf
    let agent: String
    @State private var step = 1
    /// Who the taf is shared with now; nil until it's read, and while it is, nobody can be chosen: a list with no one
    /// ticked would say that nobody has it.
    @State private var had: Set<KIFFClient.Share>?
    @State private var chosen: Set<KIFFClient.Share> = []
    /// Why `had` couldn't be read.
    @State private var unread: String?
    @State private var saving = false

    var body: some View {
        NavigationStack {
            List {
                if step == 1 { whoUses } else { whatItMeans }
                if let error = model.peopleError ?? unread {
                    Section { Text(error).scaledFont(14).foregroundColor(Theme.no) }
                }
            }
            .scrollContentBackground(.hidden)
            .pageColumn(PageWidth.list)
            .screenBackground()
            .navigationTitle(Words.People.Share.title(taf: "\(taf.name)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if step == 1 { Button(Words.Common.cancel) { dismiss() } } else { Button(Words.Common.back) { step = 1 } }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if step == 1 {
                        Button(Words.Common.next) { step = 2 }.disabled(!Self.mayGoOn(had: had, chosen: chosen))
                    } else {
                        Button(Words.People.Share.action) { save() }.disabled(saving)
                    }
                }
            }
            .task {
                if model.groups.isEmpty && model.people.isEmpty { await model.refreshPeople() }
                do {
                    let now = Set(try await model.kiff.shares(agent: agent))
                    had = now
                    chosen = now
                } catch {
                    unread = Words.People.notRead(why: "\(error.localizedDescription)")
                }
            }
        }
    }

    /// Next, once who has the taf is read and something is changed.
    static func mayGoOn(had: Set<KIFFClient.Share>?, chosen: Set<KIFFClient.Share>) -> Bool {
        guard let had else { return false }
        return chosen != had
    }

    // Step 1 of 2: who uses it.
    @ViewBuilder private var whoUses: some View {
        Section {
            Text(Words.People.Share.step1).scaledFont(11, weight: .bold).foregroundColor(Theme.dim)
            Text(Words.People.Share.whoUses(taf: "\(taf.name)")).scaledFont(20, weight: .bold).foregroundColor(Theme.ink)
        }
        .listRowBackground(Color.clear)
        if had != nil { everybody }
    }

    // The groups and people to choose from, each ticked if it has the taf.
    @ViewBuilder private var everybody: some View {
        if !model.groups.isEmpty {
            Section {
                ForEach(model.groups) { group in
                    pick(.init(group: group.id)) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(group.shownName).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                            Text(Self.people(of: group, model)).scaledFont(12).foregroundColor(Theme.dim).oneLineUnlessLarge()
                        }
                    }
                }
            } header: { Text(Words.People.groups) }
        }
        Section {
            ForEach(model.people) { person in
                pick(.init(subject: person.subject)) {
                    HStack(spacing: 12) {
                        PersonBadge(label: person.label, size: 28)
                        Text(person.label).scaledFont(15).foregroundColor(Theme.ink).oneLineUnlessLarge()
                    }
                }
            }
        } header: { Text(Words.People.onePerson) } footer: { Text(Words.People.Share.chooseSomeone) }
    }

    // Step 2 of 2: what sharing means for them.
    @ViewBuilder private var whatItMeans: some View {
        Section {
            Text(Words.People.Share.step2).scaledFont(11, weight: .bold).foregroundColor(Theme.dim)
            Text(chosen.isEmpty ? Words.People.Share.notShared(taf: "\(taf.name)") : Words.People.Share.whoGets(taf: "\(taf.name)")).scaledFont(20, weight: .bold).foregroundColor(Theme.ink)
        }
        .listRowBackground(Color.clear)
        Section {
            ForEach(Self.consequences(taf: taf, had: had ?? [], chosen: chosen, model: model), id: \.self) { line in
                Label(line, systemImage: "checkmark.circle").scaledFont(14).foregroundColor(Theme.ink)
            }
        }
    }

    private func pick<Label: View>(_ share: KIFFClient.Share, @ViewBuilder label: () -> Label) -> some View {
        Button {
            if chosen.contains(share) { chosen.remove(share) } else { chosen.insert(share) }
        } label: {
            HStack {
                label()
                Spacer()
                Image(systemName: chosen.contains(share) ? "checkmark.circle.fill" : "circle")
                    .foregroundColor(chosen.contains(share) ? Theme.amber : Theme.dim)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.drivablePlain)
        .accessibilityAddTraits(chosen.contains(share) ? .isSelected : [])
    }

    private func save() {
        guard !saving, let had else { return }
        saving = true
        let add = chosen.subtracting(had), remove = had.subtracting(chosen), agent = agent
        Task {
            let done = await model.changePeople(Words.People.Share.title(taf: "\(taf.name)")) { kiff in
                for s in add { try await kiff.share(agent: agent, with: s) }
                for s in remove { try await kiff.unshare(agent: agent, from: s) }
            }
            saving = false
            if done { dismiss() }
        }
    }

    /// "Maria (manager), Ana, Luis".
    static func people(of group: KIFFClient.Group, _ model: AppModel) -> String {
        let names = group.members.sorted(by: PeopleGroupsView.managersFirst(model)).map { m in
            let label = model.person(m.subject)?.label ?? m.subject
            return m.isManager ? Words.People.nameManager(name: "\(label)") : label
        }
        return names.isEmpty ? Words.People.noOneYet : names.joined(separator: ", ")
    }

    /// What the change means, as it holds today: each person's own chats and notes, which no
    /// one else sees in the app, and who stops using it.
    static func consequences(taf: Taf, had: Set<KIFFClient.Share>, chosen: Set<KIFFClient.Share>, model: AppModel) -> [String] {
        var lines: [String] = []
        if !chosen.isEmpty { lines.append(Words.People.ownChats) }
        for share in chosen.sorted(by: { ($0.group ?? $0.subject ?? "") < ($1.group ?? $1.subject ?? "") }) {
            if let id = share.group, let group = model.groups.first(where: { $0.id == id }), group.everyone == true {
                lines.append(Words.People.everyoneUses(taf: "\(taf.name)", people: "\(people(of: group, model))"))
            } else if let id = share.group, let group = model.groups.first(where: { $0.id == id }) {
                lines.append(Words.People.groupUses(group: "\(group.shownName)", taf: "\(taf.name)", people: "\(people(of: group, model))"))
            } else if let subject = share.subject {
                lines.append(Words.People.personUses(person: "\(model.person(subject)?.label ?? subject)", taf: "\(taf.name)"))
            }
        }
        for share in had.subtracting(chosen) {
            let name = share.group.flatMap { g in model.groups.first { $0.id == g }?.shownName } ?? share.subject.map { model.person($0)?.label ?? $0 } ?? ""
            lines.append(Words.People.stopsUsing(who: "\(name)", taf: "\(taf.name)"))
        }
        return lines
    }
}

/// Today across the account's tafs (the signed-off Overview): what needs them, and a line per taf with who uses it, what it does now, its Card and its last result.
/// Each line opens the taf.
struct OverviewView: View {
    @EnvironmentObject private var model: AppModel
    /// The calendar's button at the top right: off where the whole app's sidebar already has
    /// Calendar as an item, so the iPad doesn't show it twice.
    var showsCalendar = true
    /// Opens a taf, or a held call on its taf's page, beside the sidebar.
    let open: (HomeSelection) -> Void
    @Environment(\.horizontalSizeClass) private var sizeClass
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(Words.Home.Overview.title).scaledFont(30, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                        Text(Words.Home.Overview.subtitle).scaledFont(14).foregroundColor(Theme.dim)
                    }
                    Spacer()
                    // The tafs' scheduled work to come (kiff/tafs#534), unless the sidebar beside has it.
                    if showsCalendar {
                        Button { open(.calendar) } label: {
                            Image(systemName: "calendar").scaledFont(20, weight: .semibold).foregroundColor(Theme.ink)
                                .frame(width: 44, height: 44)
                                .background(Circle().fill(Theme.raised))
                        }
                        .buttonStyle(.drivablePlain)
                        .accessibilityLabel(Words.Calendar.heading)
                        .accessibilityIdentifier("overview.calendar")
                    }
                }
                // Board 10, the Overview's header (docs/ios-app.md › Illustrations): an iPad's or a Mac's width only.
                if sizeClass == .regular { Illustration.overview.frame(maxWidth: .infinity) }
                // Everything Needs you counts, not only the held calls: with no taf, a Coach chat or a step
                // still waits (the owner's iPad: "Needs you · 3" beside "No tafs yet").
                if model.needsYouCount > 0 { needsYou }
                // The labels' chips (Missions draft), filtering the table below.
                if showsFirstHome {
                    VStack(alignment: .leading, spacing: 16) {
                        // A first taf to try (first-run v2), above the first Home, as Home draws it.
                        if let first = model.recipes?.firstToTry {
                            FirstTafCard(first: first) { model.handWordsToCoach(first.say) }
                        }
                        FirstHome(showingHowItWorks: $showingHowItWorks)
                    }
                        .frame(maxWidth: 520, alignment: .leading)
                } else {
                    if !model.listLabels.isEmpty { LabelChips(labels: model.listLabels, selected: model.listLabel, all: model.labelsAllWords) { model.filterList($0) } }
                    tafsTable
                    Text(Words.Home.Overview.eachLineOpens).scaledFont(12).foregroundColor(Theme.dim)
                }
            }
            .padding(24)
            // The column is centred and stretches to the pane's width, so the cream reaches both edges (the owner's iPad:
            // white strips beside a 980-point column), as the recipes' pane does.
            .pageColumn(PageWidth.list)
        }
        .screenBackground()
        .navigationDestination(isPresented: $showingHowItWorks) { HowTafsWorksView() }
        // The people and each taf's shares are the model's, kept for a few minutes (`AppModel.peopleFreshFor`): opened again,
        // the lines are there at once and KIFF isn't asked again. A pull reads them all again.
        .task { await model.loadOverview() }
        .refreshable { await model.loadOverview(force: true) }
    }

    @State private var showingHowItWorks = false

    /// With no taf, for someone who may use Coach, the Overview is the first Home (docs/onboarding.md), as the phone's Home is:
    /// the iPad's wide layout opens here, so the table's "No tafs yet" line would be the first thing it said.
    private var showsFirstHome: Bool {
        Self.showsFirstHome(kiff: model.mode == .kiff, loaded: model.listLoaded, unread: model.listUnread,
                            noTafs: model.tafs.isEmpty, mayUseCoach: model.mayUseCoach, listsRecipes: model.homeListsRecipes)
    }

    /// Where tafs cloud lists recipes, Home is as it ships (docs/onboarding.md): the phone shows the recipes, and the
    /// Overview keeps its table, not the first Home.
    static func showsFirstHome(kiff: Bool, loaded: Bool, unread: Bool, noTafs: Bool, mayUseCoach: Bool, listsRecipes: Bool) -> Bool {
        kiff && loaded && !unread && noTafs && !listsRecipes && Onboarding.showsFirstHome(mayUseCoach: mayUseCoach)
    }

    private var needsYou: some View {
        VStack(alignment: .leading, spacing: 8) {
            Eyebrow(text: Words.NeedsYou.title, color: Theme.amber)
            ForEach(model.held) { call in
                if let taf = model.taf(call.tafID) {
                    Button { open(.held(call.id, taf: taf.id)) } label: {
                        HStack(spacing: 10) {
                            Circle().fill(Theme.amber).frame(width: 8, height: 8)
                            Text("\(taf.name) · \(call.proposed.summary)").scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).oneLineUnlessLarge()
                            Spacer()
                            Text(Words.NeedsYou.answerBy(time: "\(call.expiresAt.zonedDeadline)")).scaledFont(12).foregroundColor(Theme.soft)
                        }
                        .padding(12)
                        .background(RoundedRectangle(cornerRadius: 12).fill(Theme.raised))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.drivablePlain)
                }
            }
            // What else waits (Coach's chats, steps, "Did this happen?", Card units): tafs cloud's count,
            // in its words, opening Needs you, where each is answered.
            if Self.showsRest(count: model.needsYouCount, held: model.held.count) {
                Button { open(.needsYou) } label: {
                    HStack(spacing: 10) {
                        Circle().fill(Theme.amber).frame(width: 8, height: 8)
                        Text(model.needsYouWords).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).oneLineUnlessLarge()
                        Spacer()
                        Image(systemName: "chevron.forward").scaledFont(12, weight: .semibold).foregroundColor(Theme.soft)
                    }
                    .padding(12)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Theme.raised))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.drivablePlain)
                .accessibilityIdentifier("overview.needsYou")
            }
        }
    }

    /// Needs you counts more than the held calls listed here: a line opens the rest.
    static func showsRest(count: Int, held: Int) -> Bool { count > held }

    /// One grid, so each heading sits over its column (the 870 test: the headings drifted
    /// apart from the rows, and only one showed over its column).
    private var tafsTable: some View {
        Grid(alignment: .topLeading, horizontalSpacing: 16, verticalSpacing: 12) {
            GridRow {
                ForEach([Words.Home.Overview.columnTaf, Words.Home.Overview.columnNow, Words.Home.Overview.columnCard, Words.Home.Overview.columnLastResult], id: \.self) { title in
                    Text(title).scaledFont(11, weight: .bold).foregroundColor(Theme.dim)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            ForEach(model.filtered(model.listedTafs)) { taf in
                Divider().gridCellUnsizedAxes(.horizontal)
                row(taf)
            }
            if model.listedTafs.isEmpty {
                Text(Words.Home.noTafs).scaledFont(14).foregroundColor(Theme.dim).gridCellColumns(4)
            }
        }
    }

    private func row(_ taf: Taf) -> some View {
        GridRow {
            Button { open(.taf(taf.id)) } label: {
                HStack(spacing: 10) {
                    TafAvatar(taf: taf, size: 30)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(taf.name).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink).oneLineUnlessLarge()
                        let who = usedBy(taf)
                        // Two lines at most, so a medium window ends on "1 persona", never "1 per…" (`peopleLine`).
                        if !who.isEmpty { Text(who).scaledFont(12).foregroundColor(Theme.dim).lineLimit(2).fixedSize(horizontal: false, vertical: true) }
                        TafLabels(taf: taf)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.drivablePlain)
            .accessibilityLabel([taf.name, taf.statusLine, Self.cardLine(taf), lastResult(taf)].compactMap { $0 }.joined(separator: ", "))
            .accessibilityHint(Words.People.opensTaf)
            Group {
                // Under attention, tafs cloud's line alone, never a next run (`Taf.statusLine`).
                Text(taf.statusLine).scaledFont(13).foregroundColor(taf.underAttention ? Theme.amberText : Theme.ink)
                Text(Self.cardLine(taf) ?? "–").scaledFont(13).foregroundColor(Theme.ink)
                Text(lastResult(taf)).scaledFont(13).foregroundColor(Theme.soft).lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture { open(.taf(taf.id)) }
            .accessibilityHidden(true)
        }
    }

    /// "Support · 3 people", or who else it's shared with: only for whoever manages the taf,
    /// as on its page. Someone who uses it doesn't see who else does (the 870 test).
    private func usedBy(_ taf: Taf) -> String {
        guard model.manages(taf.id), let agent = model.kiffAgent(for: taf.id), let shares = model.sharesByAgent[agent] else { return "" }
        if shares.isEmpty { return Words.People.notShared }
        var people = Set<String>()
        var names: [String] = []
        for s in shares {
            if let g = s.group, let group = model.groups.first(where: { $0.id == g }) {
                names.append(group.shownName); group.members.forEach { people.insert($0.subject) }
            } else if let subject = s.subject {
                names.append(model.person(subject)?.label ?? subject); people.insert(subject)
            }
        }
        return Self.peopleLine(names: names, count: people.count)
    }

    /// "Support · 3 people": the count held together by no-break spaces, so a narrow column moves "3 people" (or "1 persona")
    /// to the next line whole, never splitting or cutting it.
    static func peopleLine(names: [String], count: Int) -> String {
        names.joined(separator: ", ") + " · " + Words.People.count(count: count).replacingOccurrences(of: " ", with: "\u{00A0}")
    }

    /// "300 US$ left today of 300 US$", from the Card in front, as its page says it: its money,
    /// else its calls.
    static func cardLine(_ taf: Taf) -> String? {
        guard let card = taf.shownCards.first else { return nil }
        if let line = card.heroLine { return line }
        if let t = card.total {
            guard let used = t.used else { return "\(t.limit.formatted) \(t.window.label)" }
            return "\(used.formatted) of \(t.limit.formatted) \(t.window.current)"
        }
        if let c = card.calls {
            guard let used = c.used else { return Words.Card.callsWindow(count: c.limit, window: c.window.label) }
            return Words.Card.callsUsedOf(count: c.limit, used: "\(used)", window: c.window.current)
        }
        return nil
    }

    /// The first line of its last run's report, else when it last ran.
    private func lastResult(_ taf: Taf) -> String {
        guard let cloud = model.cloudTaf(for: taf.id) else { return "–" }
        if let report = model.reports[cloud.id] {
            let first = report.text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty }
            if let first { return first.replacingOccurrences(of: "**", with: "").replacingOccurrences(of: "#", with: "").trimmingCharacters(in: .whitespaces) }
            if let error = report.error { return error }
        }
        return cloud.lastRun.map { Words.People.lastRan(time: "\($0.shortTime)") } ?? Words.Overview.nothingYet
    }
}

