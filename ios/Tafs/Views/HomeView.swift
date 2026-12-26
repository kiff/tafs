import SwiftUI

struct HomeView: View {
    /// Whether the screenshots' `-screen` was opened this launch.
    @MainActor private static var screenOpened = false
    @EnvironmentObject private var model: AppModel
    @Binding var tab: Tab
    @State private var showingBuyCredits = false
    /// A taf's page a destination asked for (`AppModel.requestedTafPush`), pushed here.
    @State private var pushedTaf: UUID?
    @State private var showingSolo = false
    @State private var showingExport = false
    @State private var showingDownload = false
    @State private var showingProducts = false
    @State private var showingItems = false
    @State private var showingItemOpened = false
    @State private var showingDeleteAccount = false
    @State private var openingFirst = false
    /// The calendar of the tafs' scheduled work (kiff/tafs#534): the phone has no Overview, so it opens from the bar.
    @State private var showingCalendar = false
    /// Halt, opened from a halted taf's chip: the account's when the account is halted (that's
    /// what resumes it), else the taf's.
    @State private var showingHalt = false
    @State private var haltTaf: UUID?
    /// A taf asked for by name (`AppModel.requestedTafPage`), pushed here.
    @State private var namedTaf: UUID?
    /// A recipe's sheet, opened from Home with no taf, or from the strip under the tafs list.
    @State private var openRecipe: TafsCloud.Recipes.Recipe?
    /// + New's gallery of every ready-made job, and what was chosen in it: acted on once it closes.
    @State private var showingGallery: GalleryMode?
    /// How tafs works, from the first Home (docs/onboarding.md).
    @State private var showingHowItWorks = false
    @State private var galleryChoice: GalleryChoice?

    private func openHalt(_ tafID: UUID) {
        // The account's own, once it's known to be halted: a taf halted with all is resumed there.
        if let all = model.haltState(nil), all.state != .running { haltTaf = nil } else { haltTaf = tafID }
        showingHalt = true
    }

    /// A taf's page asked for by name: pushed, unless it's on screen already. The taf's page
    /// opens on the part asked for and clears the request.
    private func take(_ request: AppModel.TafPageRequest?) {
        guard let request, !model.sidebarShown, model.tafOnScreen != request.taf else { return }
        namedTaf = request.taf
    }

    /// The calendar asked for by name.
    private func takeCalendar() {
        guard model.calendarRequested else { return }
        showingCalendar = true
        model.calendarRequested = false
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Eyebrow(text: Words.Home.tagline)
                headline
                // KIFF can't be reached just now: said quietly, under the account's name.
                if let words = model.unreachable { UnreachableLine(words: words, retrying: model.retryingRefresh) }
                // The key gone and the device not ready show as one state: the device's first.
                if model.showsApprovalKeyLost { ApprovalKeyLostLine() } else if model.approvalKeyLost { ApprovalNotice() }
                // The plan, only when it needs the owner: a trial ended or ending, tasks nearly gone.
                PlanLine()

                // Needs you, one entrance (the design book's page 1): tafs cloud's count, then up to two waiting jobs, each
                // its taf and the action it asks, whole. The whole block opens Needs you; each taf's row below keeps its page.
                if !queue.isEmpty {
                    Button { tab = .needsYou } label: { needsYouQueue(queue) }
                        .buttonStyle(.drivablePlain)
                }

                // The labels' chips (Missions draft): All, two labels, then "+N"; a chip filters the list,
                // whose order never changes.
                if !model.listLabels.isEmpty { LabelChips(labels: model.listLabels, selected: model.listLabel, all: model.labelsAllWords) { model.filterList($0) } }

                // Theirs, then the ones shared with them (kiff/tafs#306).
                let all = model.tafSections
                let sections = (own: model.filtered(all.own), shared: model.filtered(all.shared))
                VStack(spacing: 10) {
                    ForEach(sections.own) { taf in tafLinks(taf) }
                    // A taf being set up, among the tafs: by its name, with no state; its Coach chat
                    // for the person it was (docs/tafs.md).
                    ForEach(model.settingUp) { taf in settingUpRow(taf) }
                }
                if !sections.shared.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Eyebrow(text: Words.Home.sharedYou)
                        ForEach(sections.shared) { taf in tafLinks(taf) }
                    }
                }

                // The jobs, to browse with nothing created: with or without tafs, and whoever may
                // or may not use Coach, once tafs cloud sends the row's words.
                if model.mode == .kiff, let words = model.gallery?.explore {
                    ExploreRow(words: words) { showingGallery = .browse }
                }

                // A few jobs the account doesn't run yet, where tafs cloud shows them: it picks
                // and orders them; Home draws them.
                if model.mode == .kiff, !model.tafs.isEmpty, let gallery = model.gallery {
                    RecipeStrip(gallery: gallery, logo: { model.cloud.logoURL($0) }, open: { openRecipe = $0 }, seeAll: { showingGallery = .browse })
                }

                if !model.otherAgents.isEmpty {
                    // Agents made through KIFF's API, not run by tafs: their Cards, apart.
                    VStack(alignment: .leading, spacing: 10) {
                        Eyebrow(text: Words.Home.otherAgents)
                        ForEach(model.otherAgents) { taf in
                            if let finish = taf.finish, model.canFinishSetup(finish) {
                                // Its setup stopped partway: Coach's chat where it stopped (docs/tafs.md).
                                Button { Task { await model.finishSetup(finish) } } label: { TafRow(taf: taf) }
                                    .buttonStyle(.drivablePlain)
                                    .driveWords(taf.name)
                                    .accessibilityIdentifier("home.finish-setup")
                            } else {
                                NavigationLink(value: taf.id) { TafRow(taf: taf, onHalted: { openHalt(taf.id) }) }
                                    .buttonStyle(.drivablePlain)
                                    .driveWords(taf.name)
                            }
                        }
                    }
                }

                if model.showsAccountHalt {
                    // Every taf at once, from its own screen: also with no taf, while the account is halted.
                    HaltRow(tafID: nil, framed: true)
                }

                ForEach(model.unfinishedRemovals) { r in
                    Panel {
                        Text(Words.Home.notFullyRemoved(name: "\(r.name)")).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                        Text(Words.Home.noLongerRunsTafsDeletes)
                            .scaledFont(14).foregroundColor(Theme.soft)
                    }
                }

                if model.mode == .kiff, model.listLoaded, !model.listUnread, model.tafs.isEmpty {
                    // A first taf to try (first-run v2): the first recipe tafs cloud lists with a proof, for
                    // someone who may use Coach; with none proved, nothing here.
                    if model.mayUseCoach, let first = model.recipes?.firstToTry {
                        FirstTafCard(first: first) { model.handWordsToCoach(first.say) }
                    }
                    // tafs cloud says what Home shows with no taf: the recipes under its line, or
                    // its empty line (docs/ios-app.md).
                    if let recipes = model.recipes, recipes.homeListsRecipes {
                        HomeRecipes(recipes: recipes, logo: { model.cloud.logoURL($0) }, ownWords: ownWords) { openRecipe = $0 }
                    } else {
                        // Board 2, no tafs yet (docs/ios-app.md › Illustrations), above the empty line.
                        Illustration.noTafs.frame(maxWidth: .infinity)
                        if Onboarding.showsFirstHome(mayUseCoach: model.mayUseCoach) {
                            FirstHome(showingHowItWorks: $showingHowItWorks)
                        } else {
                            Panel {
                                if let words = model.recipes?.homeWords {
                                    // tafs cloud's empty line, whoever reads it: no words of the app's.
                                    Text(words).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                                } else {
                                    // Not read yet, or a tafs cloud from before the line: the app's own.
                                    Text(Words.Home.noTafs).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                                    // Setting one up is Coach's: someone who may not use it reads where shared tafs show.
                                    Text(model.mayUseCoach ? Words.Home.Empty.coach : Words.Home.Empty.shared)
                                        .scaledFont(14).foregroundColor(Theme.soft)
                                }
                            }
                            // No job listed: "Say it in your own words" still leads to Coach.
                            if let ownWords, let own = model.recipes?.homeOwnWords {
                                OwnWordsRow(title: own.title, line: own.line, action: ownWords)
                            }
                        }
                    }
                }

                if model.mode == .sample {
                    Button(Words.Sample.playNext) { model.playNextDemoActions() }
                        .buttonStyle(OutlineButtonStyle(color: Theme.soft))
                    // The sample has no form for a new taf (as on Android): one starts in Coach, signed in.
                    Text(Words.Home.sampleFoot)
                        .scaledFont(12)
                        .foregroundColor(Theme.dim)
                } else {
                    Text(Words.Home.footer)
                        .scaledFont(12)
                        .foregroundColor(Theme.dim)
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
        }
        .refreshable { await model.refresh() }
        .screenBackground()
        .navigationDestination(isPresented: $showingCalendar) { CalendarView() }
        .navigationDestination(isPresented: $showingHowItWorks) { HowTafsWorksView() }
        .navigationDestination(isPresented: $showingHalt) { HaltScreen(tafID: haltTaf) }
        .navigationDestination(isPresented: Binding(get: { namedTaf != nil }, set: { if !$0 { namedTaf = nil } })) {
            // A new page for each taf asked for, which opens on what was asked.
            if let id = namedTaf { TafDetailView(tafID: id).id(id) }
        }
        .onAppear { take(model.requestedTafPage); takeCalendar() }
        .onChange(of: model.requestedTafPage) { take($0) }
        .onChange(of: model.calendarRequested) { _ in takeCalendar() }
        .sheet(item: $openRecipe) { recipe in
            // A recipe no longer listed (the account has a taf now) shows no sheet's worth: the
            // sheet draws what was tapped, and handing it over closes it.
            RecipeSheet(recipe: recipe, recipes: sheetRecipes(for: recipe), canHand: model.mayUseCoach,
                        sampleLabel: model.gallery?.sampleLabel) {
                openRecipe = nil
                model.handRecipeToCoach(recipe)
            }
        }
        // A taf's page a route asked for (the brief's "Open the taf").
        .navigationDestination(isPresented: Binding(get: { pushedTaf != nil }, set: { if !$0 { pushedTaf = nil } })) {
            if let pushedTaf { TafDetailView(tafID: pushedTaf) }
        }
        .onChange(of: model.requestedTafPush) { id in
            guard let id else { return }
            pushedTaf = id
            model.requestedTafPush = nil
            model.requestedTaf = nil
        }
        .navigationDestination(for: UUID.self) { id in
            if let tafID = model.tafOfTrialChat(id) { TrialScreen(chatID: id, tafID: tafID) } else { TafDetailView(tafID: id) }
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarLeading) {
                // The account this is, always in sight (the 870 test); its settings are the
                // bar's Account.
                HStack(spacing: 8) {
                    Mascot(size: 34)
                    if let account = model.accountLabel {
                        Text(account).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft).lineLimit(1)
                    }
                }
                .accessibilityElement(children: .combine)
            }
            ToolbarItem(placement: .navigationBarTrailing) {
                if model.mode == .kiff, !model.tafs.isEmpty {
                    Button { showingCalendar = true } label: {
                        Image(systemName: "calendar").scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                            .frame(width: 36, height: 36)
                    }
                    .accessibilityLabel(Words.Calendar.heading)
                    .accessibilityIdentifier("home.calendar")
                }
            }
            ToolbarItem(placement: .navigationBarTrailing) {
                if model.canStartTafs {
                    // + New opens every ready-made job, where tafs cloud sends the gallery; a new
                    // taf then starts in Coach mode, a conversation (kiff/tafs#138, item 59).
                    // Without the gallery, it opens Coach as before.
                    Button { if model.gallery != nil { showingGallery = .create } else { model.startNewTaf() } } label: {
                        Image(systemName: "plus")
                            .scaledFont(17, weight: .bold)
                            .foregroundColor(Theme.amberInk)
                            .frame(width: 36, height: 36)
                            .background(Theme.brand)
                            .clipShape(Circle())
                    }
                    .accessibilityLabel(Words.Home.startNewTaf)
                }
            }
        }
        .sheet(item: $showingGallery, onDismiss: actOnGalleryChoice) { mode in
            if let gallery = model.gallery {
                RecipeGallerySheet(gallery: gallery, mode: mode, labels: model.recipes?.labels, logo: { model.cloud.logoURL($0) },
                                   canHand: model.mayUseCoach, choose: { galleryChoice = $0; showingGallery = nil },
                                   close: { showingGallery = nil })
            }
        }
        // The purchase screens, for their screenshots (Screenshots.screen).
        .sheet(isPresented: $showingBuyCredits) { BuyCreditsView().environmentObject(model) }
        .sheet(isPresented: $showingSolo) { NavStack { SoloView() }.environmentObject(model) }
        // Export my chats, for its UI test: the sample has no KIFF account to open.
        .sheet(isPresented: $showingExport) {
            NavStack { List { ExportChatsSection() }.navigationTitle(Words.Settings.title) }.environmentObject(model)
        }
        // Download my data's row in one state, for its screenshots: the sample has no tafs cloud to read.
        .sheet(isPresented: $showingDownload) {
            NavStack { List { DownloadMyDataSection() }.navigationTitle(Words.Settings.title) }.environmentObject(model)
        }
        // A product search's picks as their item card, for its screenshot: the sample has no tafs cloud to read.
        .sheet(isPresented: $showingProducts) {
            NavStack {
                ScrollView { if let item = Screenshots.productsItem { TafItemCardView(card: .init(item)).padding(16) } }
                    .background(Theme.background)
            }
            .environmentObject(model)
        }
        // A taf's Activity with its items as cards (design/typed-items-mockup frame 2), for its screenshot.
        .sheet(isPresented: $showingItems) {
            NavStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        ForEach(Screenshots.typedItems) { TafItemCardView(card: TafsCloud.TafItemCard($0)) }
                    }
                    .padding(16)
                }
                .background(Theme.background)
            }
            .environmentObject(model)
        }
        // An item opened (frame 3): the invoice, as its card opens it.
        .sheet(isPresented: $showingItemOpened) {
            if let invoice = Screenshots.typedItems.last { TafItemOpenedView(card: TafsCloud.TafItemCard(invoice)).environmentObject(model) }
        }
        // Delete account with Download my data's row in one state above what goes (design/download-my-data-mockup).
        .sheet(isPresented: $showingDeleteAccount) { DeleteAccountView().environmentObject(model) }
        .navigationDestination(isPresented: $openingFirst) {
            if let id = model.tafs.first(where: { $0.name == TafTemplates.support.name })?.id ?? model.tafs.first?.id {
                TafDetailView(tafID: id)
            }
        }
        .task(id: model.tafs.count) {
            // Once per launch: Home's task runs again each time Home shows, so going back from the screen it opened would
            // open it again over the list (the UI test that leaves the chat found the list's row never hittable).
            guard Screenshots.enabled, !Self.screenOpened, model.tafs.count >= TafTemplates.all.count else { return }
            try? await Task.sleep(nanoseconds: 500_000_000)
            guard !Task.isCancelled, !Self.screenOpened else { return }
            Self.screenOpened = true
            switch Screenshots.screen {
            case "taf", "chat", "card", "setup", "starts", "results": openingFirst = true
            case "buy-credits": showingBuyCredits = true
            case "solo": showingSolo = true
            case "export": showingExport = true
            case "download":
                model.dataExport = Screenshots.download
                model.dataExportOn = true
                showingDownload = true
            case "products": showingProducts = true
            case "items": showingItems = true
            case "item-opened": showingItemOpened = true
            case "delete-account":
                model.dataExport = Screenshots.download
                model.dataExportOn = true
                showingDeleteAccount = true
            // As Home's calendar button opens it.
            case "calendar", "calendar-week": showingCalendar = true
            default: break
            }
        }
    }

    /// A taf in the list, and its open trial under it (kiff/tafs#173).
    @ViewBuilder private func tafLinks(_ taf: Taf) -> some View {
        NavigationLink(value: taf.id) { TafRow(taf: taf, onHalted: { openHalt(taf.id) }) }
            .buttonStyle(.drivablePlain)
            .driveWords(taf.name)
        if let chat = model.trialChat(of: taf.id), let trying = model.taf(chat) {
            NavigationLink(value: chat) { TafRow(taf: trying) }
                .buttonStyle(.drivablePlain)
                .driveWords(trying.name)
        }
    }

    /// The recipes a job's sheet draws from: Home's list when the job is on it, else the
    /// gallery's, with `/v1/recipes`' sheet words where the gallery sends none.
    private func sheetRecipes(for recipe: TafsCloud.Recipes.Recipe) -> TafsCloud.Recipes {
        if let recipes = model.recipes, recipes.recipes.contains(where: { $0.id == recipe.id }) { return recipes }
        return model.gallery?.asRecipes(labels: model.recipes?.labels) ?? model.recipes ?? TafsCloud.Recipes()
    }

    @ViewBuilder
    private func settingUpRow(_ taf: Taf) -> some View {
        VStack(alignment: .trailing, spacing: 6) {
            if let finish = taf.finish, model.canFinishSetup(finish) {
                Button { Task { await model.finishSetup(finish) } } label: { TafRow(taf: taf) }
                    .buttonStyle(.drivablePlain)
                    .driveWords(taf.name)
                    .accessibilityIdentifier("home.finish-setup")
            } else {
                TafRow(taf: taf)
            }
            // Discard, beside Finish setting up, for the person whose setup it was.
            DiscardSettingUpButton(taf: taf)
        }
    }

    /// "Say it in your own words" opens Coach with nothing in its box, for someone who may use
    /// it; nil, the row isn't drawn.
    private var ownWords: (() -> Void)? {
        model.mayUseCoach ? { model.startNewTaf() } : nil
    }

    /// What was chosen in the gallery, once it has closed: Coach opens over Home.
    private func actOnGalleryChoice() {
        guard let choice = galleryChoice else { return }
        galleryChoice = nil
        switch choice {
        case .recipe(let recipe): model.handRecipeToCoach(recipe)
        case .ownWords: model.startNewTaf()
        }
    }

    private var headline: some View {
        VStack(alignment: .leading, spacing: 0) {
            if model.loadingList {
                // Never "0 tafs working" before the tafs are read (#91).
                Text(Words.Home.loading)
                    .foregroundColor(Theme.dim)
            } else if model.listUnread {
                Text(Words.Home.notLoaded)
                    .foregroundColor(Theme.dim)
            } else if !model.homeListsRecipes {
                // With no taf and the recipes listed, tafs cloud's line leads: no "0 tafs
                // working" above them (as on Android).
                // tafs cloud's line as sent; the app's own count only when it sent none.
                Text(model.listHeadline)
                    .foregroundColor(Theme.ink)
                // The count leads the queue's block when there's one, so it's said once.
                if queue.isEmpty {
                    Text(model.needsYouWords)
                        .foregroundColor(Theme.dim)
                }
            }
        }
        .scaledFont(36, weight: .bold, design: .rounded, relativeTo: .title)
    }

    /// The held calls Home's queue shows: up to two, in Needs you's order, each with its taf. The rest are a tap away.
    private var queue: [(call: HeldCall, taf: Taf)] {
        Array(model.held.compactMap { call in model.taf(call.tafID).map { (call: call, taf: $0) } }.prefix(2))
    }

    /// Needs you's one entrance: tafs cloud's count with the way in, then each waiting job's taf and the action it asks,
    /// never cut short. The deadline and the reason are on the call's card, one tap away.
    private func needsYouQueue(_ calls: [(call: HeldCall, taf: Taf)]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 6) {
                Text(model.needsYouWords).scaledFont(17, weight: .semibold).foregroundColor(Theme.amberText)
                Image(systemName: "chevron.forward").scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText)
                    .accessibilityHidden(true)
            }
            ForEach(Array(calls.enumerated()), id: \.offset) { _, waiting in
                HStack(alignment: .top, spacing: 12) {
                    TafRowMascot(taf: waiting.taf, size: 30)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(waiting.taf.name).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(waiting.call.proposed.summary).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.amber.opacity(0.1))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.amber.opacity(0.4)))
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("home.needs-you")
    }
}

struct TafRow: View {
    @EnvironmentObject private var model: AppModel
    let taf: Taf
    /// A halted taf's chip opens Halt, where it's resumed ("Halted · resume it from Halt");
    /// the rest of the row opens the taf.
    var onHalted: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                TafRowMascot(taf: taf)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(taf.name).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                        if let badge = taf.badge {
                        Text(badge).scaledFont(11, weight: .bold).foregroundColor(.white)
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(Theme.amber).clipShape(Capsule())
                    }
                    }
                    // A connection its vendor signed out says so, in planque's words, in place of
                    // what it's doing: it waits on the owner.
                    if let out = model.signedOut(taf.id) {
                        Text(out.signedOutWords).scaledFont(13).foregroundColor(Theme.amberText).oneLineUnlessLarge()
                    } else if taf.finish != nil {
                        // Its setup stopped partway: it needs the owner, in tafs cloud's words.
                        Text(taf.now).scaledFont(13).foregroundColor(Theme.amberText).oneLineUnlessLarge()
                    } else if taf.settingUp {
                        // Being set up, by someone else's Coach chat: its name alone, no line.
                        EmptyView()
                    } else if let line = taf.healthNow {
                        // Idle and not healthy: tafs cloud's line says why, where it would say the next run.
                        Text(line).scaledFont(13).foregroundColor(taf.health?.failing == true ? Theme.no : Theme.amberText).oneLineUnlessLarge()
                    } else {
                        Text(taf.now).scaledFont(13).foregroundColor(Theme.dim).oneLineUnlessLarge()
                    }
                }
                Spacer(minLength: 8)
                if taf.state == .halted, let onHalted {
                    // Its own tap, over the row's: a borderless button takes it inside the link.
                    Button(action: onHalted) { StateChip(state: taf.state) }
                        .buttonStyle(.borderless)
                        .accessibilityLabel(Words.Home.haltedOpenHalt)
                        .accessibilityIdentifier("taf.halted.\(taf.name)")
                } else if !taf.settingUp, taf.showsStateChip {
                    // What went wrong is said in its line, in place of "Working" (docs/reliability.md).
                    StateChip(state: taf.state)
                }
            }
            TafLabels(taf: taf)
            if let rule = taf.card.rules.first(where: { $0.perWindow != nil }), let limit = rule.perWindow {
                let used = taf.used[rule.action] ?? .zero
                // KIFF couldn't read the use: say so, never show an empty meter.
                let unknown = taf.usageUnknown?.contains(rule.action) == true
                VStack(spacing: 6) {
                    HStack {
                        Text("\(rule.label) · \(limit.formatted) \(rule.window.label)")
                        Spacer()
                        Text(unknown ? Words.Usage.useUnavailable : used.formatted).scaledFont(12, design: .monospaced)
                    }
                    .scaledFont(12)
                    .foregroundColor(Theme.dim)
                    if !unknown {
                        Meter(fraction: Double(used.minor) / Double(max(limit.minor, 1)), color: Theme.tafColor(taf.colorIndex))
                    }
                }
            }
        }
        .padding(16)
        .background(Theme.panel)
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line))
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taf-row")
    }
}


/// The first Home (docs/onboarding.md): tafs cloud's line, else the app's; Ask Coach; the cards again. One block for the
/// phone's Home and the iPad's wide Overview, so both say the same thing with no taf.
/// A first taf to try (first-run v2, docs/onboarding.md): the first recipe tafs cloud lists with a proof, its title and
/// line in tafs cloud's words; Set it up with Coach opens Coach with the recipe's words in the box, to edit and send.
/// Nothing is sent.
struct FirstTafCard: View {
    let first: TafsCloud.Recipes.Home.FirstTaf
    let setUp: () -> Void

    var body: some View {
        Panel {
            Eyebrow(text: Words.Home.firstTafTry)
            Text(first.title).scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Text(first.line).scaledFont(14).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
            Button(Words.Home.firstTafCoach, action: setUp)
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("home.firstTaf")
        }
        .accessibilityElement(children: .contain)
    }
}

struct FirstHome: View {
    @EnvironmentObject private var model: AppModel
    @Binding var showingHowItWorks: Bool

    var body: some View {
        let lines = Onboarding.firstHomeLines(cloud: model.recipes?.homeWords)
        Panel {
            Text(lines.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
            if let lead = lines.lead {
                Text(lead).scaledFont(14).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        Button(Words.Coach.ask) { model.startNewTaf() }
            .buttonStyle(PrimaryButtonStyle())
            .accessibilityIdentifier("home.askCoach")
        Button(Words.Onboarding.howItWorks) { showingHowItWorks = true }
            .buttonStyle(OutlineButtonStyle())
            .accessibilityIdentifier("home.howItWorks")
    }
}
