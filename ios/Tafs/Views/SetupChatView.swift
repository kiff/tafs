import SwiftUI
import UIKit

/// The setup chat (kiff/tafs#50): the owner tells Setup what to connect, and Setup shows
/// its plan, asks, and hands over approvals the owner signs on this phone. A component
/// grants nothing: an approval shows planque's own text and KIFF's draft, and Face ID
/// signs there.
struct SetupChatView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    /// The taf to improve (kiff/tafs#107): the chat opens a new conversation on it.
    var improving: UUID? = nil
    /// Whether this screen has opened its improvement: once, not each time it appears.
    @State private var openedImprovement = false
    @FocusState private var typing: Bool
    /// When the chat opened: Setup's messages after it are revealed as they arrive.
    @State private var openedAt = Date()
    @State private var revealed: Set<String> = []
    /// Counts each step of a reveal, so the thread keeps the growing answer in view.
    @State private var grown = 0
    /// Whether the bottom of the thread shows, and whether the thread follows what arrives.
    @State private var atBottom = true
    @State private var following = true
    /// Something arrived below while the owner read back: the ↓ button shows a dot.
    @State private var unseen = false
    /// The cards on screen, so the "Needs you" bar shows only when the waiting one isn't.
    @State private var cardsInView: Set<String> = []
    /// Whether the chat has landed where it opens: the waiting card, or the latest.
    @State private var landed = false
    /// As in ChatGPT and Claude (#73): the owner's sent message moves to the top and stays,
    /// and the answer grows below it without the view following, so they never scroll
    /// back up to its start. `pinNext` marks the next message the owner sends.
    @State private var pinNext = false
    @State private var pinned: String?
    /// The words of the pinned message: when tafs cloud's copy takes the place of the one
    /// shown on sending, the pin moves to it, and the view doesn't move (kiff/tafs#206).
    @State private var pinnedWords: String?
    /// The owner has scrolled since the chat opened: a late landing leaves them where they are.
    @State private var touched = false
    /// What the owner just sent, while it waits behind Setup's answer: its bubble is pinned,
    /// then the thread's copy, without the view moving (kiff/tafs#138).
    @State private var pinText: String?
    /// The thread's ids when the owner sent it: the pin goes only to a message that wasn't
    /// there, so the same words sent again never pin the older copy (kiff/tafs#138, item 34).
    @State private var sentBefore: Set<String> = []
    /// What the thread has drawn, in its order (`SteadyOrder`): nothing moves while Coach answers.
    @State private var drawn: [SteadyOrder.Entry] = []
    @State private var viewport: CGFloat = 600
    /// The pinned message's turn, as laid out: the room under it is the screen less this (the 845 test).
    @State private var turn = PinnedTurn()
    /// The list of recent conversations, to reopen or archive one (#73, #82).
    @State private var showingChats = false
    /// Coach's tools step, opened from its row; a first Start opens it too (`coachToolsAsked`).
    @State private var toolsOpen = false
    /// New conversation on a chat that's already empty: the thread shows its top.
    @State private var toTop = 0
    /// The answer of Coach's being reported, from its menu (kiff/tafs#421).
    @State private var reporting: ReportedAnswer?
    @Environment(\.horizontalSizeClass) private var sizeClass
    /// The screen's width, so the "Taking shape" panel shows only where it fits beside the chat.
    @State private var width: CGFloat = 0

    /// A wide screen (kiff/tafs#85): the conversation, and beside it what it has made so far.
    /// A compact width, the iPhone's or an iPad's narrow split, keeps the chat alone.
    private var shaping: Bool {
        sizeClass == .regular && width >= 780 && model.setupTaf != nil && model.planqueReady
    }

    var body: some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                // `-screen coach-chat` draws the sample conversation, over the sample, which has no Coach to start.
                if !model.setupStarted && !Screenshots.coachChat {
                    intro
                    // No typing before Coach's tools are approved (the Card step): the words handed over wait in the draft,
                    // and the box's place says so, in tafs cloud's words or the app's own. It never opens without a line.
                    if cardStepShown {
                        Text(Self.cardStepLockedLine(model.coachStart?.words)).scaledFont(14, weight: .semibold).foregroundColor(Theme.dim)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 16).padding(.vertical, 12)
                            .background(Theme.panel)
                            .accessibilityIdentifier("coach-composer-locked")
                    } else if talksFirst || (model.setupHanded && !model.approvalBlocked && !cardStepShown) {
                        // Coach talks first: the box is there from the start on a session that isn't view-only; Send starts Coach's
                        // agent alone, with no prompt, then sends.
                        // Words first (docs/ios-app.md): what was handed over waits in the
                        // box, and Send starts Coach behind its one prompt, then sends. A
                        // phone that can't approve yet gets no box: the intro says why, and
                        // the words wait in the draft until it can.
                        composer
                        DictationBar(dictation: model.dictation)
                    }
                } else {
                    // Coach's tools still to give: one line, which opens the step (docs/coach.md). While the box is locked, the
                    // locked box is that line, so it isn't drawn twice.
                    if !composerLocked { CoachToolsRow { toolsOpen = true } }
                    // Beside the chat, the plan is in the panel.
                    if !shaping, let plan = model.setupThread.plan { SetupPlan(shown: plan).padding(.horizontal, 12).padding(.top, 8) }
                    thread
                    if let words = model.setupPlanPrompt {
                        // Refused for want of a plan: a prompt that stays; Choose a plan closes Coach on the way to
                        // Plan & usage, as Android's does (kiff/tafs#2190).
                        PlanPrompt(words: words, choose: { model.dismissSetupPlanPrompt(); model.coachOpen = false; model.plansRequested = true },
                                   notNow: { model.dismissSetupPlanPrompt() })
                    } else if let error = model.setupError {
                        Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 4)
                    } else if let line = OfflineLine.words(offline: model.offline, waiting: model.waitingHereInCoach.count) {
                        // No internet: one quiet line, never an error (design/no-internet-mockup).
                        Text(line).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 4)
                            .accessibilityIdentifier("chat.offline")
                    }
                    if composerLocked {
                        lockedComposer
                    } else {
                        composer
                        DictationBar(dictation: model.dictation)
                    }
                }
            }
            if shaping {
                Rectangle().fill(Theme.line).frame(width: 1).ignoresSafeArea()
                SetupShapePanel().frame(width: 420)
            }
        }
        .background(GeometryReader { g in
            Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { width = $0 }
        })
        // Coach mode's own wash (kiff/tafs#138): never a taf's chat.
        .background(Theme.coachWash.ignoresSafeArea())
        .navigationTitle(Words.Coach.title)
        .inlineTitle()
        .toolbar {
            ToolbarItemGroup(placement: .navigationBarTrailing) {
                Button(action: newConversation) { Image(systemName: "square.and.pencil") }.accessibilityLabel(Words.Coach.newConversation)
                Menu { Button(Words.Coach.Chats.previous) { showingChats = true } } label: { Image(systemName: "ellipsis") }.accessibilityLabel(Words.Coach.conversations)
            }
        }
        .setupChrome(wide: sizeClass == .regular)
        .sheet(item: $reporting) { ReportAnswerSheet(answer: $0).environmentObject(model) }
        .sheet(isPresented: Binding(get: { toolsOpen || model.coachToolsAsked },
                                    set: { shown in if !shown { toolsOpen = false; model.notNowCoachTools() } })) {
            CoachToolsSheet(close: { toolsOpen = false; model.notNowCoachTools() }).environmentObject(model)
        }
        .sheet(isPresented: $showingChats) {
            SetupChatsList { session in
                showingChats = false
                landed = false
                pinned = nil
                Task { await model.openSetupChat(session) }
            }
            .environmentObject(model)
        }
        .task {
            // Opened on a taf to improve it: a new conversation on that taf, once.
            if let improving, !openedImprovement {
                openedImprovement = true
                model.improveTaf(improving)
            }
            await model.followSetup()
        }
        // Back in front: Setup's thread is read once, at once, not after the next wait of the slowed-down poll.
        .onChange(of: scenePhase) { phase in
            if phase == .active { Task { await model.loadSetupThread() } }
        }
    }

    private func newConversation() {
        Haptics.tap(); pinned = nil
        if model.coachChatIsEmpty { toTop += 1 }
        else { landed = true; following = true; model.newCoachConversation() }
        typing = true
    }

    @ViewBuilder
    private var intro: some View {
        if let start = model.coachStart, start.cardStep(face: Biometry.isFace), let words = start.words {
            cardStepScreen(start, words)
        } else if let start = model.coachStart, start.oneScreen, let words = start.words {
            startScreen(start, words)
        } else {
            introBefore
        }
    }

    /// Coach talks first: tafs cloud's start is Coach's agent alone, which this phone sends with no Face ID prompt,
    /// on a session that isn't view-only (`coachTalksFirst`).
    private var talksFirst: Bool { model.coachTalksFirst && !model.setupStarted }

    /// Start's screen is the Card step (tafs#2091's words, sent by tafs cloud).
    private var cardStepShown: Bool { model.coachStart?.cardStep(face: Biometry.isFace) == true && !model.setupStarted }

    /// Coach takes no typing until its tools are approved (docs/ios-app.md, "The Card step"): while the tools themselves are
    /// still to give, the box is one line that opens the step, in tafs cloud's words.
    private var composerLocked: Bool {
        // Coach talks first (`tools.talks_first`): its box stays open while its tools are to give.
        guard let tools = model.coachTools, tools.toGive, !tools.talksFirst else { return false }
        return tools.connect != nil || tools.together?.connect != nil
    }

    /// The Card step's locked box (docs/ios-app.md, "The Card step"): tafs cloud's `locked`, or the app's own line when none
    /// came. The box stays locked either way.
    static func cardStepLockedLine(_ words: TafsCloud.CoachStart.Words?) -> String {
        CoachToolsSheet.said(words?.locked, Words.Coach.Tools.writeAfter)
    }

    private var lockedComposer: some View {
        Button { toolsOpen = true } label: {
            HStack(spacing: 8) {
                Image(systemName: "lock.fill").scaledFont(13).foregroundColor(Theme.dim).accessibilityHidden(true)
                Text(model.coachTools.map(CoachToolsRow.words) ?? Words.Coach.Tools.title)
                    .scaledFont(15, weight: .semibold).foregroundColor(Theme.amberText)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(.drivablePlain)
        .background(Theme.panel)
        .accessibilityIdentifier("coach-composer-locked")
    }

    /// The Card step (docs/ios-app.md): what the approval allows, what always waits for the person, how it signs and how to
    /// stop it; then the plain list, each tool with its limit; then KIFF's own words for the Cards under "Exactly what you
    /// sign", folded. Its one button signs what's drawn, and only when the plain list is exactly what the draft signs
    /// (`CardStepCheck`): otherwise there's no button, and the step says it changed.
    /// Why Coach's Start or Card step didn't go, drawn above its button, outside the scroll (docs/coach.md, "Coach's tools step").
    @ViewBuilder private var stepError: some View {
        if let error = model.coachToolsError ?? model.setupError ?? model.lastError {
            Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("coach-step-error")
        }
    }

    private func cardStepScreen(_ start: TafsCloud.CoachStart, _ words: TafsCloud.CoachStart.Words) -> some View {
        // KIFF's own lines for the exact bytes the approval signs, from this phone's preview (`SignCheck`): without a passed
        // check, no Card line is drawn and nothing is signed.
        let kiffLines = model.coachDraftSigns(start)
        let signs = start.cardStepSigns && kiffLines != nil
        return VStack(alignment: .leading, spacing: 12) {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if sizeClass == .regular { Illustration.coachStarting.frame(maxWidth: .infinity).padding(.bottom, 8) }
                    Text(words.title).scaledFont(26, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.coach)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    ForEach([words.allows, words.asks, words.sign, words.stop], id: \.self) { said in
                        Text(said).scaledFont(15).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    CardStepList(start: start, exact: words.exact, kiffLines: kiffLines)
                    if !signs {
                        Text(Words.Version.outOfDateCard).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            // Why the last Approve didn't go, right above the button and outside the scroll: at the list's end it could be off
            // screen, and Approve looked like it did nothing.
            if signs { stepError }
            if signs {
                // The one confirmation: the person's, never a drive's. A phone that can't approve yet reads why instead.
                ApprovalGate {
                    Button {
                        Task { _ = await model.giveCoachTools() }
                    } label: {
                        Label(model.givingCoachTools || model.startingSetup ? Words.Common.starting : words.give(face: Biometry.isFace),
                              systemImage: Biometry.symbol)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(model.givingCoachTools || model.startingSetup || model.mode != .kiff)
                    .accessibilityIdentifier("coach-card-step-give")
                }
            }
        }
        .padding(20)
    }

    /// Start's own screen, from tafs cloud's first start (docs/ios-app.md): its one line, then
    /// what's signed (Coach's tools and its Cards in KIFF's words), then the one button, which
    /// signs all of it under one Face ID. Nothing signed is left unread, so there's no step after.
    /// With words handed over, Send below is that tap.
    private func startScreen(_ start: TafsCloud.CoachStart, _ words: TafsCloud.CoachStart.Words) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    // Board 9, an iPad's or a Mac's first start (docs/ios-app.md › Illustrations).
                    if sizeClass == .regular { Illustration.coachStarting.frame(maxWidth: .infinity).padding(.bottom, 8) }
                    Text(Words.Coach.coachMode).scaledFont(30, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.coach)
                    Text(words.lead).scaledFont(16).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    CoachToolsGiven(tools: start.tools, start: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            stepError
            if !model.setupHanded || model.approvalBlocked {
                // The one confirmation: the person's, never a drive's. A phone that can't approve
                // yet reads why in the button's place.
                ApprovalGate {
                    Button {
                        Task { _ = await model.giveCoachTools() }
                    } label: {
                        Label(model.givingCoachTools || model.startingSetup ? Words.Common.starting : words.start, systemImage: Biometry.symbol)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(model.givingCoachTools || model.startingSetup || model.mode != .kiff)
                    .accessibilityIdentifier("coach-start")
                }
            }
            if !words.does.isEmpty {
                Text(words.does).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity)
            }
        }
        .padding(20)
    }

    /// Start as before tafs cloud's words for it: the app's own lines, and Start opens the step.
    private var introBefore: some View {
        VStack(alignment: .leading, spacing: 14) {
            Spacer()
            // Board 9, an iPad's or a Mac's first start (docs/ios-app.md › Illustrations): Coach before its first message.
            if sizeClass == .regular { Illustration.coachStarting.frame(maxWidth: .infinity) }
            Text(Words.Coach.coachMode).scaledFont(30, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.coach)
            Text(Words.Coach.nameToolTafShouldWork(biometry: "\(Biometry.name)"))
                .scaledFont(16).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
            if model.tafs.isEmpty, model.approvalBlocked, !talksFirst {
                // Before the first taf (kiff/tafs#423), on a phone that can't approve yet: finishing
                // it takes approvals. Otherwise the line above says it already (as on Android).
                Text(Words.Coach.approvingNeededFinishYourFirst)
                    .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let error = model.setupError ?? model.lastError {
                Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
            }
            Spacer()
            // With words handed over the box's Send starts Coach, so there's no Start button;
            // on a phone that can't approve yet the gate stays, for its words. Coach talking first needs neither: the box is
            // there, and its Send starts Coach.
            if (!model.setupHanded || model.approvalBlocked) && !talksFirst {
                ApprovalGate {
                    // With tafs cloud's first start, Start opens what Coach is given, and its one
                    // button starts Coach and gives it, under one Face ID; else Start as before.
                    Button(model.startingSetup ? Words.Common.starting : Words.Coach.start) {
                        if model.coachStart?.startable == true { model.coachToolsAsked = true } else { Task { _ = await model.startSetup() } }
                    }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(model.startingSetup || model.mode != .kiff)
                }
            }
            // With words handed over, Send is what starts: the same line says what it asks.
            Text(model.setupHanded && model.startingSetup ? Words.Common.starting : Words.Coach.startingAsks(biometry: "\(Biometry.name)"))
                .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                .frame(maxWidth: .infinity)
        }
        .padding(20)
    }

    /// The thread as shown, in the order already drawn: a card never moves under the person's eyes when
    /// tafs cloud's copy of their message lands, or Coach's words come at the end of its turn.
    private var shown: [SetupThread.Item] {
        // A run that ended without an answer: tafs cloud's words, last, after everything else (`setupRunFailedLine`).
        SteadyOrder.order(textBeforeCards(model.setupThread.items), drawn: drawn, id: \.id, at: \.at, ownerText: Self.ownerText)
            + (model.setupRunFailedLine.map { [SetupThread.Item.message($0)] } ?? [])
    }

    static func ownerText(_ item: SetupThread.Item) -> String? {
        if case .message(let m) = item, m.from == .owner { return m.text }
        return nil
    }

    private func rememberDrawn() {
        drawn = shown.map { SteadyOrder.Entry(id: $0.id, ownerText: Self.ownerText($0)) }
    }

    private var thread: some View {
        let items = shown
        let thinking = model.setupThinking
        let waiting = model.setupWaiting
        return ScrollViewReader { proxy in
            ScrollView {
                // Not lazy (the 845 test): a lazy stack only estimates rows it hasn't drawn, so
                // a pinned message landed short and a return from another app showed blank rows.
                VStack(alignment: .leading, spacing: 12) {
                    Color.clear.frame(height: 0).id(Self.top)
                    if items.isEmpty && !thinking && model.setupUnsent.isEmpty { starts }
                    // The answer streaming now starts at the first item it recorded: its work block
                    // goes just before it, under what started it, so it folds in place to "Worked
                    // for" when the answer ends, as in a taf's chat (the 870 test).
                    let firstOfRun = model.setupLive == nil ? nil : items.firstIndex { item in
                        if case .message(let m) = item, m.from == .owner { return false }
                        return !model.setupLiveBefore.contains(item.id)
                    }
                    ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                        if i == firstOfRun, let live = model.setupLive {
                            LiveWork(live: live).id("work")
                        }
                        // A header where a day starts (row 44, C): Today, Yesterday, then the date.
                        if ChatTime.startsDay(items.map(\.at), at: i, calendar: AccountTime.calendar) {
                            ChatDayHeader(date: item.at)
                        }
                        Group {
                            switch item {
                            case .message(let m) where m.from == .owner:
                                VStack(alignment: .trailing, spacing: 4) {
                                    ChatBubble(message: TafsCloud.ChatMessage(at: m.at, from: .owner, kind: m.kind,
                                                                              text: model.setupThread.ownerWords(m.text), session: m.session,
                                                                              attachments: m.attachments), taf: nil)
                                    // Written while a card waited: these words were its answer (`answers`).
                                    if m.answers != nil { AnsweredCardLine() }
                                    ChatSentTime(date: m.at)
                                }
                            case .message(let m):
                                // Streamed answers show as written; only without a stream are they revealed.
                                VStack(alignment: .leading, spacing: 6) {
                                    if let work = m.work { WorkSummary(work: work, coach: true) }
                                    RevealingBubble(message: m, reveal: revealing(m), revealed: $revealed, grown: $grown)
                                        .reportable(m, in: nil, model: model, reporting: $reporting)
                                    ChatSentTime(date: m.at)
                                }
                            case .component(let c):
                                SetupComponentView(shown: c)
                                    .onAppear { cardsInView.insert(c.ref) }
                                    .onDisappear { cardsInView.remove(c.ref) }
                            case .drive(let d):
                                // What Coach did while it drove the app (docs/drive.md), where the drive ended.
                                DriveRecapCard(recap: d)
                            }
                        }
                        .id(item.id)
                        .pinnedTop(item.id == pinned)
                    }
                    // What ended while the owner was away, in one message, a line each (kiff/tafs#210).
                    let away = model.setupThread.coachLines.filter { $0.away == true }
                    if !away.isEmpty {
                        WhileYouWereAway(lines: away).id("while-away")
                    }
                    // How the tasks Coach handed tafs went, until Coach reads them (kiff/tafs#206).
                    ForEach(model.setupThread.coachLines.filter { $0.away != true }) { line in
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Image(systemName: "arrow.turn.down.right").flipsForRightToLeftLayoutDirection(true).scaledFont(11, relativeTo: .caption).foregroundColor(Theme.dim)
                            Text("\(line.taf): \(line.said)").scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .id("line|" + line.id)
                    }
                    ForEach(model.setupUnsent) { unsent in
                        UnsentBubble(message: unsent, words: model.setupThread.ownerWords(unsent.text), busy: model.setupSending,
                                     retry: { await model.retrySetup(unsent) }, discard: { model.discardUnsent(unsent) },
                                     edit: { if let words = model.editUnsent(unsent) { model.setupDraft = words } })
                            .id(unsent.id.uuidString)
                            .pinnedTop(unsent.id.uuidString == pinned)
                    }
                    // What Coach is doing and thinking, and the steps it took (kiff/tafs#285), in one
                    // block under the owner's message, with the answer streaming below it (the 845
                    // test); the dots while nothing streams yet.
                    if let live = model.setupLive {
                        if firstOfRun == nil { LiveWork(live: live).id("work") }
                    } else if thinking {
                        TypingBubble(taf: nil, fullWidth: true).id("thinking")
                    }
                    if !model.setupLiveText.isEmpty {
                        // Words still arriving ask before opening a link, whatever their turn: a stream picked back up or
                        // sent again says nothing of `page_turn`, so only the thread's own read of the answer settles it.
                        // They ask with the live line, not the page's (`PageLinks.Ask.live`).
                        ChatBubble(message: TafsCloud.ChatMessage(at: Date(), from: .taf, text: model.setupLiveText, session: "live"),
                                   taf: nil, fullWidth: true, steady: true, live: true).id("live")
                    }
                    if !thinking { ended }
                    // Written to Coach's run while it goes, not read yet, as kiff/agents says (docs/chat.md).
                    if let steering = model.setupThread.steering, !steering.over {
                        ForEach(Array(steering.untaken.enumerated()), id: \.offset) { i, m in
                            VStack(alignment: .trailing, spacing: 4) {
                                ChatBubble(message: TafsCloud.ChatMessage(at: m.at, from: .owner, text: m.text, session: "steered"), taf: nil)
                                    .opacity(0.8)
                                Text(steering.status == "PAUSED" ? Words.Chat.Steer.coachReadsPaused : Words.Chat.Steer.coachReadsNext)
                                    .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                            }
                            .frame(maxWidth: .infinity, alignment: .trailing)
                            .accessibilityElement(children: .combine)
                            .id("steer|\(i)")
                            .pinnedTop("steer|\(i)" == pinned)
                        }
                    }
                    // tafs cloud holds it, and sends it once Coach is done (docs/chat.md).
                    if let queued = model.setupQueued { QueuedBubble(text: queued, who: Words.Chat.Queued.thisAnswer).id("queued").pinnedTop(pinned == "queued") }
                    // Written with no internet: here until it goes, to this conversation, in the order it was written.
                    ForEach(model.waitingHereInCoach) { w in
                        WaitingBubble(text: w.text, dontSend: { model.dontSendCoach(w.id) }).id("waiting|\(w.id.uuidString)")
                    }
                    Color.clear.frame(height: 0).threadFoot()
                    // Room under a pinned message, so a short one reaches the top at once (kiff/tafs#243):
                    // the screen less the turn it starts (the 845 test), so the answer grows into it
                    // and nothing moves.
                    if pinned != nil { Color.clear.frame(height: turn.room(viewport)) }
                    Color.clear.frame(height: 1).id(Self.bottom)
                        .onAppear {
                            // A pinned message stays at the top: seeing the bottom under it doesn't make
                            // the thread follow what arrives (kiff/tafs#206).
                            atBottom = true
                            if pinned == nil { following = true }
                            unseen = false
                        }
                        .onDisappear { atBottom = false }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .coordinateSpace(name: PinnedTurn.space)
                .onPreferenceChange(PinnedTopKey.self) { turn.top = $0 }
                .onPreferenceChange(ThreadFootKey.self) { turn.foot = $0 }
            }
            .dismissesKeyboardInteractively()
            .background(GeometryReader { g in
                Color.clear.onAppear { viewport = g.size.height }.onChange(of: g.size.height) { viewport = $0 }
            })
            // The owner scrolling stops the thread following what arrives; reaching the
            // bottom again, or the button, starts it.
            .simultaneousGesture(DragGesture().onChanged { _ in following = false; touched = true })
            .overlay(alignment: .bottom) {
                VStack(spacing: 8) {
                    // The card that needs the owner, when it's out of view (#58).
                    if let waiting, !cardsInView.contains(waiting.ref) {
                        NeedsYouBar(shown: waiting) {
                            following = false
                            withMotion(.easeOut(duration: 0.25)) { proxy.scrollTo("c|" + waiting.ref, anchor: .center) }
                        }
                    }
                    if !atBottom && !following {
                        Button {
                            following = true
                            unseen = false
                            pinned = nil
                            withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
                        } label: {
                            Image(systemName: "arrow.down")
                                .scaledFont(15, weight: .bold).foregroundColor(Theme.ink)
                                .frame(width: 38, height: 38)
                                .background(Theme.panel)
                                .overlay(Circle().stroke(Theme.line))
                                .clipShape(Circle())
                                .shadow(color: Theme.ink.opacity(0.12), radius: 6, y: 2)
                                // Something arrived below while the owner read back.
                                .overlay(alignment: .topTrailing) {
                                    if unseen { Circle().fill(Theme.amber).frame(width: 10, height: 10).offset(x: 1, y: -1) }
                                }
                        }
                        .accessibilityLabel(unseen ? Words.Chat.jumpLatestSomethingNew : Words.Chat.jumpToLatest)
                    }
                }
                .padding(.bottom, 10)
            }
            .onChange(of: items.map(\.id)) { ids in
                rememberDrawn()
                // The thread as it is now: the captured `items` can be the body's before the
                // change, without the message just sent (the 845 test, as in TafChatView).
                let items = shown
                if let p = pinned, p.hasPrefix("m|"), !ids.contains(p) {
                    if let words = pinnedWords,
                       let copy = items.last(where: { if case .message(let m) = $0 { return m.from == .owner && SetupThread.matchesSent(m.text, words) } else { return false } })?.id {
                        pinned = copy
                    } else {
                        // Gone, with nothing in its place: to the latest, not past the end, blank
                        // (the 859 test, as in TafChatView).
                        pinned = nil
                        following = true
                        withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
                        return
                    }
                }
                // The message the owner just sent is in the thread: it goes to the top and stays
                // (kiff/tafs#138). Matched by its words among the messages that are new since the send, so
                // neither a reply arriving first nor an older copy of the same words is pinned. If its bubble was already pinned while the taf (or Setup) worked,
                // the pin moves to it without animating, so the view doesn't move.
                if let text = pinText, let sent = items.last(where: { if case .message(let m) = $0 { return m.from == .owner && !sentBefore.contains($0.id) && SetupThread.matchesSent(m.text, text) } else { return false } })?.id {
                    let animate = pinNext
                    pinNext = false
                    pinnedWords = text
                    pinText = nil
                    pinned = sent
                    following = false
                    touched = false
                    proxy.pinToTop(sent, animated: animate) { touched }
                    return
                }
                // The thread changed under a pinned message: back at the top unless the owner has
                // scrolled, so the view never ends past the thread's end (the 859 test).
                if let pinned {
                    if !touched { proxy.pinToTop(pinned, animated: false) { touched } }
                    return
                }
                if !following && !ids.isEmpty { unseen = true }
                land(proxy, waiting: waiting)
                follow(proxy)
            }
            .onChange(of: thinking) { _ in follow(proxy) }
            .onChange(of: toTop) { _ in withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.top, anchor: .top) } }
            .onChange(of: grown) { _ in if following && pinned == nil { proxy.scrollTo(Self.bottom, anchor: .bottom) } }
            .onChange(of: model.setupLive) { _ in if following && pinned == nil { proxy.scrollTo(Self.bottom, anchor: .bottom) } }
            // A card's answer starts Coach's next answer: the card goes to the top and stays,
            // with the work and the answer under it, as a typed message does (the 870 test).
            .onChange(of: model.setupAnsweredCard) { card in
                guard let card, items.contains(where: { $0.id == "c|" + card }) else { return }
                pinned = "c|" + card
                pinText = nil
                following = false
                touched = false
                proxy.pinToTop("c|" + card, animated: true) { touched }
            }
            .onChange(of: model.setupQueued) { queued in
                // Waiting behind Setup's answer: its bubble goes to the top at once.
                if pinNext, let text = pinText, let queued, SetupThread.matchesSent(queued, text) {
                    pinNext = false
                    pinned = "queued"
                    touched = false
                    proxy.pinToTop("queued", animated: true) { touched }
                }
            }
            .onChange(of: model.setupUnsent) { unsent in
                // Not sent: nothing is pinned, and the chat goes to its end, where the bubble with Retry
                // is, as on Android (docs/chat.md). Pinned, Retry left the pin on a row that was gone.
                if pinNext, !unsent.isEmpty {
                    pinNext = false
                    pinText = nil
                    pinned = nil
                    following = true
                    withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
                    return
                }
                follow(proxy)
            }
            .onAppear { land(proxy, waiting: waiting); rememberDrawn() }
            // Another conversation is drawn in its own order, from nothing.
            .onChange(of: model.setupChat) { _ in drawn = [] }
            .onChange(of: model.setupFresh) { _ in drawn = [] }
        }
        // Back here after an approval made elsewhere: how many more need the person.
        .overlay(alignment: .top) { MoreNeedYouPill() }
    }

    private static let bottom = "bottom"
    private static let top = "top"

    private func follow(_ proxy: ScrollViewProxy) {
        guard following, pinned == nil else { return }
        withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
    }

    /// Opening the chat lands at the card waiting for the owner, or at the latest (#58).
    private func land(_ proxy: ScrollViewProxy, waiting: ShownComponent?) {
        // Only once the thread is in: landing on an empty chat would count as landed.
        guard !landed, !model.setupThread.items.isEmpty else { return }
        landed = true
        if waiting != nil { following = false }
        let (target, anchor): (String, UnitPoint) = waiting.map { ("c|" + $0.ref, .center) } ?? (Self.bottom, .bottom)
        // Lazy rows aren't laid out on the first pass after the app comes back, so one
        // scroll lands nowhere (kiff/tafs#138): it lands again once they are, unless the
        // owner has scrolled meanwhile.
        proxy.scrollTo(target, anchor: anchor)
        for delay in [0.05, 0.3] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                if !touched { proxy.scrollTo(target, anchor: anchor) }
            }
        }
    }

    /// The time to show above item `i`: the first, and any after an hour's quiet.
    /// A message of Setup's still being revealed, letter by letter, when there's no stream.
    private func revealing(_ m: TafsCloud.ChatMessage) -> Bool {
        !model.setupStreamWorks && m.from == .taf && m.at > openedAt && !revealed.contains(m.id)
    }

    /// Text first, then its card (kiff/tafs#138): while Setup's reply is still being
    /// written, or its message still revealed, the cards that come with it wait, so the
    /// question or approval never shows above words still arriving.
    private func textBeforeCards(_ items: [SetupThread.Item]) -> [SetupThread.Item] {
        let streaming = !model.setupLiveText.isEmpty
        let lastOwner = items.last { if case .message(let m) = $0 { return m.from == .owner } else { return false } }?.at
        var holding = false
        return items.filter { item in
            switch item {
            case .message(let m):
                if m.from == .owner { holding = false } else if revealing(m) { holding = true }
                // An answer to a card the thread shows reads once: the card folds to what was
                // asked and the answer, so no bubble repeats it (kiff/tafs#138, item 38). One
                // that didn't go through keeps its bubble, which says so.
                if m.from == .owner, let a = SetupThread.Answer(m.text), !a.failed,
                   model.setupThread.components.contains(where: { $0.id == a.id }) {
                    return false
                }
                return true
            case .component(let c):
                if holding { return false }
                if streaming, c.firstAt > (lastOwner ?? .distantPast) { return false }
                return true
            case .drive:
                return true
            }
        }
    }

    /// The empty chat: the question it answers (#82), what Setup does, and ways to start (#58).
    private var starts: some View {
        VStack(alignment: .leading, spacing: 12) {
            startSwitch
            if let taf = model.setupImproving {
                Text(Words.Coach.improveTaf(taf: "\(taf.name)"))
                    .scaledFont(26, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(Words.Coach.improveLine(name: "\(taf.name)"))
                    .scaledFont(15).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            } else {
                // Board 7, Coach with no taf or one yet (docs/ios-app.md › Illustrations): room for more.
                if model.tafs.count <= 1 { Illustration.coachFirst }
                Text(Words.Coach.askAnything)
                    .scaledFont(26, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(Words.Coach.askAnythingLine)
                    .scaledFont(15).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            if model.setupImproving == nil {
                // tafs cloud's recipes, by category (kiff/tafs#476): a tap puts the words in the
                // message box, to edit and send; it never sends.
                ForEach(model.recipes?.byCategory ?? [], id: \.category.id) { group in
                    Text(group.category.title.uppercased())
                        .scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.dim)
                        .padding(.top, 6)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(group.recipes) { recipe in recipeRow(recipe) }
                }
            }
            ForEach(model.setupImproving == nil ? [] : Self.improveExamples, id: \.self) { example in
                Button {
                    Haptics.tap()
                    pinNext = true
                    Task { await model.submitSetup(example) }
                } label: {
                    Text(example).scaledFont(15).foregroundColor(Theme.ink).multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 14).padding(.vertical, 12)
                        .background(Theme.panel)
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Theme.line))
                        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .disabled(model.setupSending)
            }
        }
        .padding(.vertical, 16)
    }

    /// What this conversation is about, as a choice at its top (kiff/tafs#138, item 56): a new
    /// taf, or the taf on screen (or the one being improved). A link under the text read as one
    /// of the suggestions below it. Shown only when there's a taf to choose.
    @ViewBuilder private var startSwitch: some View {
        let improving = model.setupImproving
        let onScreen = model.tafOnScreen.flatMap { id in model.cloudTaf(for: id).map { (id, $0) } }
        if let name = improving?.name ?? onScreen?.1.name {
            HStack(spacing: 0) {
                startChoice(Words.Home.newTaf, selected: improving == nil) { model.newCoachConversation() }
                startChoice(Words.Coach.improveTaf(taf: "\(name)"), selected: improving != nil) {
                    if let id = onScreen?.0 { model.improveTaf(id) }
                }
            }
            .padding(3)
            .background(Theme.panel)
            .overlay(Capsule().stroke(Theme.line))
            .clipShape(Capsule())
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Words.Coach.whatConversationAbout)
        }
    }

    private func startChoice(_ title: String, selected: Bool, _ action: @escaping () -> Void) -> some View {
        Button {
            guard !selected else { return }
            Haptics.tap()
            action()
        } label: {
            Text(title).scaledFont(14, weight: .semibold).oneLineUnlessLarge()
                .foregroundColor(selected ? Theme.onFill : Theme.coach)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .background(selected ? Theme.coach : Color.clear)
                .clipShape(Capsule())
        }
        .buttonStyle(.drivablePlain)
        .disabled(model.setupSending)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    /// A recipe's name on Coach's start list: the one the gallery and Home lead with, its
    /// headline (the problem it ends), else its title, so every list names a job the same way.
    static func recipeName(_ recipe: TafsCloud.Recipes.Recipe) -> String { recipe.lead }

    /// One recipe, as tafs cloud words it: its name, and its line under it.
    private func recipeRow(_ recipe: TafsCloud.Recipes.Recipe) -> some View {
        Button {
            Haptics.tap()
            model.fillRecipe(recipe)
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(Self.recipeName(recipe)).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                    .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                if !recipe.line.isEmpty {
                    Text(recipe.line).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                        .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14).padding(.vertical, 12)
            .background(Theme.panel)
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Theme.line))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.drivablePlain)
        .disabled(model.setupSending)
        .accessibilityHint(Words.Coach.putsWordsMessageBox)
    }

    /// Ways to start improving a taf (kiff/tafs#107).
    static let improveExamples = [
        Words.Coach.Improve.howIsItGoing,
        Words.Coach.Improve.whyRefused,
        Words.Coach.Improve.cantFindWork,
    ]

    /// How the last run ended, when the owner should know (#58): they stopped it, or it
    /// failed part-way, with Retry.
    @ViewBuilder private var ended: some View {
        switch model.setupEnded {
        case .stopped?:
            Label(Words.Taf.State.stopped, systemImage: "stop.circle")
                .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
        case .failed?:
            HStack(spacing: 10) {
                // tafs cloud's words for why when it sent them (a daily AI limit and when it ends, the provider), else the app's.
                Text(model.setupFailedLine)
                    .scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                Spacer()
                // Only where tafs cloud says it's safe to send the message again (`setupRetryLabel`).
                if let label = model.setupRetryLabel {
                    Button(label) { Task { await model.retrySetupRun() } }
                        .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                        .disabled(model.setupSending)
                }
            }
            .padding(12)
            .background(Theme.no.opacity(0.10))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        case nil:
            EmptyView()
        }
    }

    private var composer: some View {
        let key = AppModel.setupFiles
        // While Coach improves a taf, files in the tray wait for the next message: the words go alone.
        let filesWait = model.improvementHoldsFiles
        let ready = !filesWait && model.files(key).contains { $0.ref != nil }
        let uploading = model.filesUploading(key)
        let empty = model.setupDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !ready
        let thinking = model.setupThinking
        // Files go with a message of their own, once Setup is done; and nothing goes while a file
        // is still going up, so a message never leaves one behind (kiff/tafs#209).
        let held = !filesWait && model.holdsSend(key, thinking: thinking)
        return VStack(spacing: 0) {
        FileTray(key: key)
        if filesWait {
            Text(Words.Coach.improveNoFiles)
                .scaledFont(13).foregroundColor(Theme.dim)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 14).padding(.top, 8)
                .accessibilityIdentifier("coach.improve-no-files")
        }
        VStack(alignment: .leading, spacing: 4) {
            ChatField(title: thinking ? Words.Chat.writeNext : Words.Coach.askAnything, text: $model.setupDraft, cursor: { model.dictation.cursor = $0 })
                .focused($typing)
                .scaledFont(16)
                .padding(.horizontal, 14).padding(.vertical, 10)
            HStack(alignment: .center, spacing: 10) {
                if model.filesTarget(key) != nil { AttachButton(key: key) }
                Spacer()
            // Speak instead of typing (kiff/tafs#208): the words wait in the box, unsent.
            MicButton(dictation: model.dictation, text: $model.setupDraft)
            if thinking && empty {
                // While Setup works, Send is Stop: its run is cancelled.
                Button { Task { await model.stopSetup() } } label: {
                    Image(systemName: "stop.fill")
                        .scaledFont(14, weight: .bold)
                        .foregroundColor(Theme.onFill)
                        .frame(width: 40, height: 40)
                        .background(Theme.ink)
                        .clipShape(Circle())
                }
                .accessibilityLabel(Words.Setup.stop)
                .shortcut(.stop)
            } else {
                // While Setup works, what's written waits and is sent once it's done.
                Button(action: send) {
                    Image(systemName: "arrow.up")
                        .scaledFont(16, weight: .bold)
                        .foregroundColor(Theme.onFill)
                        .frame(width: 40, height: 40)
                        .background(Theme.coach)
                        .clipShape(Circle())
                        .opacity(empty || held ? 0.4 : 1)
                }
                .disabled(empty || held)
                .shortcut(.send)
                // While Coach isn't started, Send starts it: that's the person's, as the Start
                // button was, so a drive's touch on it is refused (docs/drive.md).
                .background { if !model.setupStarted { Color.clear.drivable(Words.Common.send).confirming() } }
                .accessibilityLabel(held ? (model.failedFileWords(key) ?? (uploading ? Words.Chat.sendOnceFilesUp : thinking ? Words.Coach.sendWhenAnswerDone : Words.Common.send))
                                    : thinking ? Words.Coach.sendWhenAnswerDone : Words.Common.send)
            }
        }
            }.padding(.horizontal, 8).padding(.bottom, 8)
        .background(Theme.panel)
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Theme.line))
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .padding(.horizontal, 12).padding(.vertical, 10)
        }
        .barBackground()
        // Leaving the chat stops dictating, so its words never land in another chat's box.
        .onDisappear { model.dictation.stop() }
        // Ready to type (#82): the keyboard shows when the chat opens. Just after the
        // push, since a field focused while the view still slides in isn't. Not over a
        // card that waits for the owner: that card is what they came back to answer. Not in
        // Coach's chat for the screenshots (`-screen coach-chat`), which show the thread.
        .task {
            try? await Task.sleep(nanoseconds: 350_000_000)
            if model.setupWaiting == nil && !Screenshots.coachChat { typing = true }
        }
        // A card that comes to wait once the thread loads takes the keyboard down,
        // unless the owner has started writing.
        .onChange(of: model.setupWaiting?.id) { id in
            if id != nil, model.setupDraft.isEmpty { typing = false }
        }
    }

    private func send() {
        // Sending stops dictating: what was heard goes with it, as it stands in the box.
        model.dictation.stop()
        let text = model.setupDraft
        model.setupDraft = ""
        // A sent message goes to the top of the view and stays (kiff/tafs#138), even while
        // Setup works: the message waits there, and the answer fills the space below.
        pinNext = true
        // As the model keeps it: trimmed.
        pinText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        sentBefore = Set(model.setupThread.items.map(\.id))
        following = false
        // The keyboard goes down once it's sent (kiff/tafs#138): the answer gets the screen.
        typing = false
        Haptics.tap()
        let key = AppModel.setupFiles
        // An improvement's first message goes without them: they stay in the tray for the next one.
        let files = model.improvementHoldsFiles ? [] : model.takeFiles(key)
        // The conversation it's written in, taken now: words and files that don't go come back to its box and its tray,
        // never another conversation's, even if that one is on screen by then.
        let box = model.takeSetupBox()
        Task {
            if !(await model.submitSetup(text, files: files.compactMap(\.ref))) {
                model.giveBackSetup(text, files: files, to: box)
            }
        }
    }
}

/// Setup's recent conversations, newest first, each by what the owner asked (#73, #82):
/// one tap reopens it, and messages go on in it. Swiping left archives it, on tafs cloud,
/// so it stays out of the list on every phone, once the owner confirms (#97); Archived,
/// at the end, lists them to reopen or put back.
struct SetupChatsList: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let open: (String) -> Void
    /// Why the last archive didn't go through.
    @State private var notArchived: String?
    /// The conversation waiting for the owner's yes to archive it.
    @State private var confirming: TafsCloud.Chat?
    /// The conversation waiting for the owner's yes to delete it for good, and why the last delete didn't go through.
    @State private var deleting: TafsCloud.Chat?
    @State private var notDeleted: String?
    /// W11: the watch's conversations, one a day.
    @State private var watchDays: WatchDaysModel?

    var body: some View {
        NavStack {
            List {
                if let notArchived {
                    Text(notArchived).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                        .listRowBackground(Color.clear)
                }
                if let notDeleted {
                    Text(notDeleted).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                        .listRowBackground(Color.clear)
                }
                ForEach(model.setupChats) { chat in
                    Button { open(chat.session) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(chat.title).scaledFont(15).foregroundColor(Theme.ink).lineLimit(2)
                            Text(chat.updated.shown(date: .abbreviated, time: .shortened))
                                .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                        }
                    }
                    .listRowBackground(model.setupChat == chat.session ? Theme.raised : Theme.panel)
                    .swipeActions(edge: .trailing) {
                        Button { confirming = chat } label: { Label(Words.Coach.Chats.archive, systemImage: "archivebox") }
                            .tint(Theme.soft)
                        // Only in tafs cloud's words: none sent yet, no Delete.
                        if let words = model.chatDeleteWords {
                            Button { deleting = chat } label: { Label(words.item, systemImage: "trash") }
                                .tint(Theme.no)
                        }
                    }
                }
                if let watchDays { WatchDaysSection(model: watchDays) }
                NavigationLink {
                    ArchivedSetupChats(open: open)
                } label: {
                    Label(Words.Coach.Chats.archived, systemImage: "archivebox").scaledFont(15).foregroundColor(Theme.ink)
                }
                .listRowBackground(Theme.panel)
            }
            .confirmationDialog(Words.Coach.Chats.archiveTitle, isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
                                titleVisibility: .visible, presenting: confirming) { chat in
                Button(Words.Coach.Chats.archive) { archive(chat.session) }
                Button(Words.Common.cancel, role: .cancel) {}
            } message: { _ in
                Text(Words.Coach.Chats.archiveBody)
            }
            .deleteChatDialog(words: model.chatDeleteWords, deleting: $deleting) { delete($0.session) }
            .overlay {
                if model.setupChats.isEmpty {
                    Text(Words.Coach.Chats.none).scaledFont(14).foregroundColor(Theme.dim)
                }
            }
            .hiddenScrollBackground()
            .screenBackground()
            .navigationTitle(Words.Coach.Chats.previous)
            .inlineTitle()
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(Words.Record.Filter.done) { dismiss() }.keyboardShortcut(.cancelAction) } }
            .task {
                await model.loadSetupChats()
                guard model.mode == .kiff else { return }
                let zone = model.kiffAccount?.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
                let days = watchDays ?? WatchDaysModel(reading: model.cloud, zone: zone)
                watchDays = days
                await days.load()
            }
        }
    }

    private func delete(_ session: String) {
        Haptics.tap()
        notDeleted = nil
        notArchived = nil
        Task {
            if case .kept(let why) = await model.deleteSetupChat(session) { notDeleted = why }
        }
    }

    private func archive(_ session: String) {
        Haptics.tap()
        notArchived = nil
        notDeleted = nil
        Task {
            if !(await model.archiveSetupChat(session)) {
                // Said here, under the sheet the app's alert would wait behind.
                notArchived = model.lastError ?? Words.Coach.notArchivedTryAgain
                model.lastError = nil
            }
        }
    }
}

/// Setup's archived conversations (#97): one tap opens it, Put back returns it to the list.
struct ArchivedSetupChats: View {
    @EnvironmentObject private var model: AppModel
    let open: (String) -> Void
    @State private var notPutBack: String?
    /// The conversation waiting for the owner's yes to delete it for good, and why the last delete didn't go through.
    @State private var deleting: TafsCloud.Chat?
    @State private var notDeleted: String?

    var body: some View {
        List {
            if let notPutBack {
                Text(notPutBack).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                    .listRowBackground(Color.clear)
            }
            if let notDeleted {
                Text(notDeleted).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                    .listRowBackground(Color.clear)
            }
            ForEach(model.archivedSetupChats) { chat in
                Button { open(chat.session) } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(chat.title).scaledFont(15).foregroundColor(Theme.ink).lineLimit(2)
                        Text(chat.updated.shown(date: .abbreviated, time: .shortened))
                            .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    }
                }
                .listRowBackground(Theme.panel)
                .swipeActions(edge: .trailing) {
                    Button { putBack(chat.session) } label: { Label(Words.Coach.Chats.putBack, systemImage: "tray.and.arrow.up") }
                        .tint(Theme.soft)
                    if let words = model.chatDeleteWords {
                        Button { deleting = chat } label: { Label(words.item, systemImage: "trash") }
                            .tint(Theme.no)
                    }
                }
            }
        }
        .deleteChatDialog(words: model.chatDeleteWords, deleting: $deleting) { delete($0.session) }
        .overlay {
            if model.archivedSetupChats.isEmpty {
                Text(Words.Coach.Chats.nothingArchived).scaledFont(14).foregroundColor(Theme.dim)
            }
        }
        .hiddenScrollBackground()
        .screenBackground()
        .navigationTitle(Words.Coach.Chats.archived)
        .inlineTitle()
        .task { await model.loadArchivedSetupChats() }
    }

    private func delete(_ session: String) {
        Haptics.tap()
        notDeleted = nil
        notPutBack = nil
        Task {
            if case .kept(let why) = await model.deleteSetupChat(session) { notDeleted = why }
        }
    }

    private func putBack(_ session: String) {
        Haptics.tap()
        notPutBack = nil
        notDeleted = nil
        Task {
            if !(await model.unarchiveSetupChat(session)) {
                notPutBack = model.lastError ?? Words.Coach.notPutBackTryAgain
                model.lastError = nil
            }
        }
    }
}

extension View {
    /// Delete conversation's question, in tafs cloud's words only: the conversation by name, what goes and what stays,
    /// then Delete and Cancel. Nothing is deleted before that yes.
    func deleteChatDialog(words: TafsCloud.DeleteWords?, deleting: Binding<TafsCloud.Chat?>,
                          delete: @escaping (TafsCloud.Chat) -> Void) -> some View {
        confirmationDialog(words?.confirmTitle ?? "",
                           isPresented: Binding(get: { words != nil && deleting.wrappedValue != nil },
                                                set: { if !$0 { deleting.wrappedValue = nil } }),
                           titleVisibility: .visible, presenting: deleting.wrappedValue) { chat in
            Button(words?.confirmButton ?? "", role: .destructive) { delete(chat) }
            Button(Words.Common.cancel, role: .cancel) {}
        } message: { chat in
            Text(chat.title + "\n\n" + (words?.confirmBody ?? ""))
        }
    }
}

/// A message that didn't go through, kept where it was written (#58, kiff/tafs#476):
/// "Not sent" and why, then Edit (back to the composer) and Retry (sent once). Setup's chat
/// and a taf's share it, in the words Android uses.
struct UnsentBubble: View {
    /// The bubble's own words, the same on Android (ChatWords).
    static var notSent: String { Words.Setup.notSent }
    static var retryWord: String { Words.Chat.retry }
    static var editWord: String { Words.Setup.edit }

    let message: AppModel.UnsentMessage
    /// What the bubble shows: the owner's words for the message.
    let words: String
    let busy: Bool
    let retry: () async -> Void
    let discard: () -> Void
    /// Puts its words back in the composer and takes it out of the thread.
    var edit: (() -> Void)? = nil
    /// The taf the chat is with, when it has one: a send refused for its halt says so and
    /// offers Resume, since Retry can't pass a halt (kiff/tafs#236, item 14).
    var taf: (id: UUID, name: String)? = nil
    @EnvironmentObject private var model: AppModel
    /// Halt, opened from a bubble refused for a halt.
    @State private var resuming = false

    /// Whether the send was refused because the taf, or its account, is halted.
    static func halted(_ why: String) -> Bool {
        let w = why.lowercased()
        return w.hasPrefix("halted") || w.contains("is halted")
    }

    /// The halt a refused send names, as tafs cloud says it, and whose Halt screen resumes it:
    /// the account's for a halted account (a Coach chat's refusal included), the taf's own for
    /// a halted taf. Nil when the send wasn't refused for a halt, or names a taf this chat
    /// doesn't have.
    static func halt(_ message: AppModel.UnsentMessage, taf: UUID?) -> (account: Bool, screen: UUID?)? {
        switch message.halted {
        case "account": return (true, nil)
        case "taf": return taf.map { (false, $0) }
        default: return nil
        }
    }

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            ChatBubble(message: TafsCloud.ChatMessage(at: message.at, from: .owner, text: words, session: "unsent"), taf: nil)
                .opacity(0.6)
            if let halt = Self.halt(message, taf: taf?.id) {
                // Refused for a halt, as tafs cloud says, in its words: which is halted and how
                // to resume it. Resume opens Halt, where it's the person's act behind Face ID;
                // nothing here resumes by itself. Retry sends it once that's done.
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: "hand.raised.fill").foregroundColor(Theme.no)
                    Text("\(Self.notSent) · \(message.why)").foregroundColor(Theme.no)
                        .multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
                }
                .scaledFont(13, relativeTo: .footnote)
                HStack(spacing: 14) {
                    // Its word confirms, so a drive's touch on it is refused (docs/drive.md), though it only opens Halt.
                    Button(Words.Taf.resume) { resuming = true }
                        .foregroundColor(Theme.ink).semibold()
                        .accessibilityIdentifier("unsent.resume")
                        .confirming()
                    Button(Self.retryWord) { Task { await retry() } }
                        .foregroundColor(Theme.soft)
                        .disabled(busy)
                }
                .scaledFont(14, relativeTo: .footnote)
                .sheet(isPresented: $resuming) {
                    NavigationStack {
                        HaltScreen(tafID: halt.screen)
                            .environmentObject(model)
                            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(Words.Common.done) { resuming = false } } }
                    }
                }
            } else if let taf, Self.halted(message.why) {
                HStack(spacing: 6) {
                    Image(systemName: "hand.raised.fill").foregroundColor(Theme.no)
                    Text(Words.Coach.tafHalted(taf: "\(taf.name)")).foregroundColor(Theme.no)
                    Text("·").foregroundColor(Theme.dim)
                    NavigationLink { HaltScreen(tafID: taf.id) } label: { Text(Words.Taf.resume).foregroundColor(Theme.ink).semibold() }.confirming()
                }
                .scaledFont(13, relativeTo: .footnote)
                Text(Words.Coach.nothingReachesUntilYouResume)
                    .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                    .multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: "exclamationmark.circle.fill").foregroundColor(Theme.no)
                    Text("\(Self.notSent) · \(message.why)").foregroundColor(Theme.no)
                        .multilineTextAlignment(.trailing).fixedSize(horizontal: false, vertical: true)
                }
                .scaledFont(13, relativeTo: .footnote)
                HStack(spacing: 14) {
                    if let edit {
                        Button(Self.editWord, action: edit).foregroundColor(Theme.soft)
                    }
                    Button(Self.retryWord) { Task { await retry() } }
                        .foregroundColor(Theme.ink).semibold()
                        .disabled(busy)
                        .accessibilityIdentifier("unsent.retry")
                }
                .scaledFont(14, relativeTo: .footnote)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .contextMenu {
            Button(Words.Common.copy) { Clipboard.copy(message.text) }
            Button(Words.Chat.delete, role: .destructive, action: discard)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAction(named: Text(Self.retryWord)) { Task { await retry() } }
        .accessibilityAction(named: Text(Self.editWord)) { edit?() }
    }
}

/// What the owner wrote while the chat's agent works: sent once it's done, or not.
struct QueuedBubble: View {
    /// What waits, held by tafs cloud (docs/chat.md, `hold`): the same words on both apps.
    static var heldWords: String { Words.Chat.held }
    let text: String
    /// Who it waits for: "this answer" in the setup chat, or the taf's name.
    let who: String
    /// Takes it back, while the app holds it; nil once tafs cloud does, which says
    /// `heldWords` under it instead.
    var unqueue: (() -> Void)?

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            ChatBubble(message: TafsCloud.ChatMessage(at: Date(), from: .owner, text: text, session: "queued"), taf: nil)
                .opacity(0.6)
            Text(unqueue == nil ? Self.heldWords : Words.Chat.Queued.sendsWhenDone(who: "\(who)")).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .contextMenu {
            if let unqueue { Button(Words.Chat.Queued.dontSend, role: .destructive, action: unqueue) }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A pinned bar for what waits for the owner, when it's out of view (#58, #64).
struct NeedsYouPill: View {
    let text: String
    let go: () -> Void

    var body: some View {
        Button(action: go) {
            HStack(spacing: 10) {
                Circle().fill(Theme.amber).frame(width: 8, height: 8)
                Text(text).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).oneLineUnlessLarge()
                Spacer(minLength: 4)
                Image(systemName: "chevron.up").scaledFont(13, weight: .bold).foregroundColor(Theme.dim)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(Theme.panel)
            .overlay(Capsule().stroke(Theme.amber.opacity(0.6)))
            .clipShape(Capsule())
            .shadow(color: Theme.ink.opacity(0.12), radius: 6, y: 2)
        }
        .padding(.horizontal, 16)
        .accessibilityHint(Words.Coach.showsIt)
    }
}

/// Setup's card waiting for the owner, as a pinned bar.
struct NeedsYouBar: View {
    @EnvironmentObject private var model: AppModel
    let shown: ShownComponent
    let go: () -> Void

    var body: some View { NeedsYouPill(text: what, go: go) }

    private var what: String {
        let c = shown.component
        let vendor = model.grants.first { $0.id == c.grant }?.vendor ?? c.service
        switch c.type {
        case .approval: return Words.Coach.needsYouApprove + (vendor.map { " \($0)" } ?? "")
        case .signIn: return Words.Coach.SignIn.eyebrow + (vendor.map { " at \($0)" } ?? "")
        case .drive: return Words.Drive.needsYouLetCoachDrive
        default: return Words.Coach.needsYouQuestion
        }
    }
}

/// A message, Setup's revealed as it arrives while the chat is open (kiff/tafs#58): tafs
/// cloud hands over each of Setup's messages whole, and the reveal shows it being read
/// in, not written. Older messages show at once.
struct RevealingBubble: View {
    let message: TafsCloud.ChatMessage
    let reveal: Bool
    @Binding var revealed: Set<String>
    @Binding var grown: Int
    @State private var visible: Int?

    var body: some View {
        ChatBubble(message: message, taf: nil, visible: visible, fullWidth: true)
            .task(id: message.id) {
                guard reveal else { return }
                let total = MarkdownText(message.text, answer: true).length
                // About 400 characters a second, at most two seconds for a long answer.
                let step = max(8, total / 120)
                var shown = 0
                visible = 0
                while shown < total && !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 16_000_000)
                    shown = min(total, shown + step)
                    visible = shown
                    grown &+= 1
                }
                visible = nil
                revealed.insert(message.id)
            }
    }
}

/// The plan, pinned above the thread, with Stop.
struct SetupPlan: View {
    @EnvironmentObject private var model: AppModel
    let shown: ShownComponent
    /// Folded to the step in progress until tapped, so the chat comes first (#73).
    @State private var open = false

    var body: some View {
        let steps = shown.component.steps ?? []
        let done = steps.filter { $0.status == "done" }.count
        let now = SetupPlan.current(steps)
        Panel {
            Button { withMotion(.easeOut(duration: 0.2)) { open.toggle() } } label: {
                HStack(spacing: 10) {
                    if !open, let now { StepMark(status: now.status) }
                    VStack(alignment: .leading, spacing: 2) {
                        Eyebrow(text: Words.Coach.Plan.progress(done: "\(done)", total: "\(steps.count)"))
                        if !open {
                            Text(now?.label ?? (shown.component.title ?? Words.Coach.planTitle))
                                .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).oneLineUnlessLarge()
                        }
                    }
                    Spacer(minLength: 4)
                    Image(systemName: open ? "chevron.up" : "chevron.down")
                        .scaledFont(12, weight: .bold).foregroundColor(Theme.dim)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.drivablePlain)
            .accessibilityHint(open ? Words.Coach.foldsPlan : Words.Coach.showsWholePlan)
            if open {
                ForEach(Array(steps.enumerated()), id: \.offset) { _, step in
                    HStack(spacing: 10) {
                        StepMark(status: step.status)
                        // Text's own strikethrough, before the font.
                        Text(step.label)
                            .strikethrough(step.status == "skipped")
                            .scaledFont(14, weight: step.status == "active" ? .semibold : .regular)
                            .foregroundColor(step.status == "pending" || step.status == "skipped" ? Theme.dim : Theme.ink)
                    }
                }
            }
        }
    }

    /// The step the plan is at: the active one, else the first not yet done, else the last.
    static func current(_ steps: [SetupComponent.Step]) -> SetupComponent.Step? {
        steps.first { $0.status == "active" } ?? steps.first { $0.status == "pending" || $0.status == "failed" } ?? steps.last
    }
}

/// A plan step's mark: done, failed, at work or to do. The plan above the thread and the
/// "Taking shape" panel share it.
struct StepMark: View {
    let status: String

    var body: some View {
        ZStack {
            switch status {
            case "done":
                Circle().fill(Theme.ok)
                Image(systemName: "checkmark").scaledFont(9, weight: .heavy).foregroundColor(Theme.onFill)
            case "failed":
                Circle().fill(Theme.no)
                Image(systemName: "xmark").scaledFont(9, weight: .heavy).foregroundColor(Theme.onFill)
            case "active":
                Circle().stroke(Theme.amber, lineWidth: 2.5)
            default:
                Circle().stroke(Theme.ink.opacity(0.25), lineWidth: 1.5)
            }
        }
        .frame(width: 18, height: 18)
        .accessibilityLabel(Self.words(status))
    }

    /// What VoiceOver reads for the mark: the words, never tafs cloud's raw status ("done").
    static func words(_ status: String) -> String {
        switch status {
        case "done": Words.Coach.Plan.stepDone
        case "failed": Words.Coach.Plan.stepFailed
        case "active": Words.Coach.Plan.stepActive
        case "skipped": Words.Coach.Plan.stepSkipped
        default: Words.Coach.Plan.stepPending
        }
    }
}

/// One component in the thread.
struct SetupComponentView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.horizontalSizeClass) private var sizeClass
    let shown: ShownComponent
    /// A sign-in card's new sign-in (`reconnect: fresh`): its sheet, which lists what it brings back before the yes.
    @State private var freshStart: TafsCloud.ConnectStart?

    var body: some View {
        let c = shown.component
        switch c.type {
        case .notice: notice(c)
        case .confirm: confirm(c)
        case .questions: QuestionsCard(component: c)
        case .approval: SetupApproval(component: c)
        case .signIn: signIn(c)
        case .result: result(c)
        case .knob: KnobDraftCard(component: c)
        // Coach's drafted door "From another application", approved signed (APIDoorViews.swift). tafs cloud offers them,
        // never the app.
        case .door: DoorDraftCard(component: c)
        case .drive: DriveCard(shown: shown)
        case .appEvent: AppEventCard(component: c)
        case .askTaf: AskTafCard(component: c)
        case .steps: EmptyView()
        // A kind this app can't draw: while it waits, it says where to answer it, never nothing (as Android's).
        case .other: if model.setupThread.answer(to: c.id) == nil { OtherDeviceCard(component: c) }
        }
    }

    private func notice(_ c: SetupComponent) -> some View {
        let color: Color = c.tone == "error" ? Theme.no : c.tone == "warning" ? Theme.amber : c.tone == "success" ? Theme.ok : Theme.soft
        return VStack(alignment: .leading, spacing: 4) {
            if let title = c.title { Text(title).scaledFont(14, weight: .semibold).foregroundColor(color) }
            Text(c.text ?? "").scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            // A rules notice: KIFF's own rows for each Card its rules make, the rows an Agree under it stands on.
            if let groups = c.agreeableRows {
                if let cardTitle = TafsCloud.Handling.shown(c.cardTitle) {
                    Text(cardTitle).scaledFont(13, weight: .semibold).foregroundColor(Theme.ink).padding(.top, 6)
                }
                ForEach(Array(groups.enumerated()), id: \.offset) { _, group in
                    VStack(alignment: .leading, spacing: 2) {
                        if let title = group.title { Text(title).scaledFont(13, weight: .semibold).foregroundColor(Theme.ink) }
                        ForEach(Array(group.rows.joined().enumerated()), id: \.offset) { _, line in
                            Text(line).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .padding(.top, 4)
                }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(color.opacity(0.10))
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func confirm(_ c: SetupComponent) -> some View {
        let answer = model.setupThread.answer(to: c.id)
        let chosen = answer.map { a in c.options?.first { $0.value == a.text }?.label ?? a.text }
        return VStack(alignment: .leading, spacing: 8) {
            if let chosen {
                // Answered: one line, with what was chosen (#58).
                OutcomeLine(text: (c.text ?? Words.Coach.Questions.theQuestion) + " · " + chosen, tone: Theme.ok)
            } else {
                Text(c.text ?? "").scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                // An Agree only under its confirm's rules notice, drawn with its words (`SetupThread.mayOffer`): nothing is
                // agreed blind. Its other options ("Change something") always stay, so the owner can get out of the card.
                if model.setupThread.hidesAgree(shown) {
                    // The Agree it offers is hidden: say why, and read the thread again in case the rules arrive.
                    Text(Words.Coach.rulesNotShown).scaledFont(14).foregroundColor(Theme.amberText)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("coach.rules-not-shown." + c.id)
                    Button(Words.Common.tryAgain) {
                        Haptics.tap()
                        Task { await model.loadSetupThread() }
                    }
                    .scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                    .buttonStyle(.borderless)
                    .accessibilityIdentifier("coach.rules-try-again." + c.id)
                }
                WrapRow(spacing: 8) {
                    ForEach((c.options ?? []).filter { model.setupThread.mayOffer($0.value, on: shown) }, id: \.self) { option in
                        Button(option.label) {
                            Haptics.tap()
                            Task { await model.answer(c, option.value) }
                        }
                        .scaledFont(14)
                        .foregroundColor(Theme.ink)
                        .padding(.horizontal, 14).padding(.vertical, 9)
                        .background(Theme.panel)
                        .overlay(Capsule().stroke(Theme.ink.opacity(0.18)))
                        .clipShape(Capsule())
                        // Setup at work doesn't stop a tap: the answer waits for it (kiff/tafs#236, item 2).
                        .disabled(model.isAnswered(c))
                        .opacity(model.isAnswered(c) ? 0.45 : 1)
                        // An answer to Coach's card, Agree on a rules notice among them, carries the confirm mark
                        // (docs/drive.md): only the person's own touch answers it.
                        .drivable(option.label, confirm: true)
                    }
                }
                CardNote(id: c.id)
            }
        }
    }

    @ViewBuilder private func signIn(_ c: SetupComponent) -> some View {
        let state = model.setupCardState(c)
        // The app by name ("Sign in at Gmail"): the card's service, else the connection's app as Connect apps
        // and planque name it; "the vendor" only when neither is known (Android 1.27.8).
        let app = AppModel.signInApp(service: c.service, app: model.grants.first { $0.id == c.grant }.map { model.appName($0) })
        let vendor = app ?? Words.Coach.theVendor
        switch state {
        case .done:
            OutcomeLine(text: Words.Coach.Answer.signedInAt(vendor: "\(vendor)"), tone: Theme.ok)
        case .declined:
            OutcomeLine(text: Words.Coach.notNoSign(vendor: "\(vendor)"), tone: Theme.dim, mark: "minus.circle.fill")
        default:
            let busy = model.connecting != nil
            let answered = model.isAnswered(c)
            let signedOut = model.grants.first { $0.id == c.grant && $0.needsReconnect }
            Panel(stroke: state == .needsYou ? Theme.amber : Theme.ink) {
                Eyebrow(text: state.isFailure ? Words.Coach.didNotGoThroughSign : Words.Coach.SignIn.eyebrow,
                        color: state.isFailure ? Theme.no : Theme.amber)
                // A connection its vendor signed out reads planque's words for it (needs_reconnect).
                Text(signedOut?.signedOutWords ?? AppModel.signInWords(app: app)).scaledFont(20, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                if case .failed(let why) = state {
                    Text(why.map { Words.Coach.Answer.failedWhy(value: "\($0)") } ?? Words.Coach.Answer.failed)
                        .scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                }
                Text(c.note ?? Words.Coach.signInNote)
                    .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                // A sign-in that asks for more than the job, said above the button, in tafs cloud's words.
                if let wider = c.widerWords { WiderLine(words: wider) }
                Button(state == .working ? model.connectStep ?? Words.Connect.openingSignIn : state.isFailure ? Words.Common.tryAgain : signedOut != nil ? Words.Connect.signInAgain : c.yes ?? c.service.map { Words.Coach.SignIn.open(service: $0) } ?? Words.Coach.SignIn.openSignIn) {
                    // A new sign-in brings back the account's other connections: its sheet lists them first, and its yes signs
                    // that list. Every other sign-in goes from the card, as before.
                    if let fresh = model.grants.first(where: { $0.id == c.grant && $0.reconnectsFresh }), let start = model.reconnectStart(fresh) {
                        freshStart = start
                    } else {
                        Task { await model.signInAgain(c) }
                    }
                }
                .reapprovalSheet($freshStart) { await model.answer(c, Words.Coach.Answer.signedInLower) }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(busy || (answered && !state.isFailure))
                // Where it goes is always the app's own words, whatever the button says.
                Text(Words.Coach.SignIn.opens(destination: "\(c.destination)"))
                    .scaledFont(12, design: .monospaced, relativeTo: .caption).foregroundColor(Theme.dim)
                    .frame(maxWidth: .infinity)
                if !state.isFailure {
                    Button(c.no ?? Words.Common.notNow) { Task { await model.answer(c, Words.Coach.Answer.notNowLower) } }
                        .scaledFont(14).foregroundColor(Theme.dim)
                        .frame(maxWidth: .infinity)
                        .disabled(busy || answered)
                }
                CardNote(id: c.id)
            }
        }
    }

    @ViewBuilder
    private func result(_ c: SetupComponent) -> some View {
        if c.taf?.improves != nil { improvement(c) } else { handOver(c) }
    }

    /// An improvement's result (kiff/tafs#107): the taf's next version, which tafs cloud makes
    /// and answers the card with, to try and switch to from its Versions. Nothing goes live.
    /// The card is whole from the start: its button is there while the version is made, and
    /// says what it opens, the version, never the taf (kiff/tafs#138, item 46).
    private func improvement(_ c: SetupComponent) -> some View {
        let tafID = model.improvedTaf(c)
        let name = tafID.flatMap { model.cloudTaf(for: $0) }?.name ?? c.taf?.name ?? ""
        return Panel(stroke: Theme.ok) {
            Eyebrow(text: Words.Coach.Result.newVersion(taf: c.taf?.name ?? ""), color: Theme.ok)
            Text(c.text ?? "").scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if let note = c.taf?.note, !note.isEmpty {
                Text(note).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            switch model.setupThread.improvement(shown.ref) {
            case .made(let n):
                if let tafID {
                    NavigationLink {
                        VersionsScreen(tafID: tafID)
                    } label: {
                        Text(Words.Coach.Result.seeVersion(version: "\(n)")).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                } else {
                    Text(Words.Coach.Result.versionMade(version: "\(n)")).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                }
            case .failed(let why):
                // tafs cloud told Coach, which hands it over again: no Try again here.
                Text(SetupThread.notImproved(name, why)).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                Text(Words.Coach.coachKnows)
                    .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
            case .preparing:
                Button {} label: {
                    HStack(spacing: 8) {
                        ProgressView().tint(.white)
                        Text(Words.Coach.Result.preparing)
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(true)
            }
        }
    }

    private func handOver(_ c: SetupComponent) -> some View {
        // The name the taf got, once started: tafs cloud gives a taken name the first free
        // "<name> 2", "<name> 3"…, so Setup's may name another taf (kiff/tafs#236, item 5).
        let started = c.taf.flatMap { model.taf(forAgent: $0.agent) }.flatMap { model.cloudTaf(for: $0) }
        let name = started?.name ?? c.taf?.name ?? ""
        let renamed = started != nil && started?.name != c.taf?.name
        let open = renamed ? Words.Coach.Result.`open`(taf: "\(name)") : c.yes ?? Words.Coach.Result.seeIt(taf: "\(name)")
        return Panel(stroke: Theme.ok) {
            Eyebrow(text: Words.Coach.Result.setUp(taf: "\(name)"), color: Theme.ok)
            Text(c.text ?? "").scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if let tools = c.tools, !tools.isEmpty {
                // In words, as the approval named them (kiff/tafs#236, item 7).
                Text(tools.map { model.toolTitle($0) ?? KIFFMapping.toolWords($0) }.joined(separator: " · "))
                    .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            switch model.setupThread.handOver(shown.ref, listed: started != nil) {
            case .setUp:
                if let words = model.setupThread.planNeeded(shown.ref) {
                    // Made with no plan, so nothing runs yet: tafs cloud's words say so.
                    Text(words).scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                        .fixedSize(horizontal: false, vertical: true)
                    // Where to do it, one tap away, as on Android: Plan & usage, where a plan is chosen.
                    // Drawn only with tafs cloud's `plan_needed`; it names no plan and no link, so none is made up here.
                    Button { model.usageRequested = true } label: {
                        Text(Words.Usage.choosePlan).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("coach.plan-needed")
                }
                if let agent = c.taf?.agent, let tafID = model.taf(forAgent: agent), model.cloudTaf(for: tafID) != nil {
                    if sizeClass == .regular {
                        // Beside the sidebar: select it there, so the list says which taf is open.
                        Button { model.requestedTaf = tafID; model.coachOpen = false } label: {
                            Text(open).frame(maxWidth: .infinity)
                        }
                        .buttonStyle(PrimaryButtonStyle())
                    } else {
                        NavigationLink {
                            TafDetailView(tafID: tafID)
                        } label: {
                            Text(open).frame(maxWidth: .infinity)
                        }
                        .buttonStyle(PrimaryButtonStyle())
                    }
                } else {
                    // Set up, and the list is being read again for it.
                    Text(Words.Coach.settingUp(name: "\(name)")).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                }
            case .failed(let why):
                // tafs cloud couldn't set it up, and told Coach, which hands it over again: no
                // Try again here, the next result is the one to follow.
                Text(Words.Coach.notSetUp(name: name, why: why.trimmingCharacters(in: CharacterSet(charactersIn: ". "))))
                    .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                Text(Words.Coach.coachKnows)
                    .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
            case .settingUp:
                Text(Words.Coach.settingUp(name: "\(name)")).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
            }
        }
    }
}

/// An approval (contract 1 and 4): planque's own words for the connection, KIFF's draft
/// for the taf's Cards, and one Face ID for what's waiting. Its state shows (#58): needs
/// you, approving, approved, declined, or didn't go through with why and Try again. An
/// answered one folds to a line, which opens again on a tap.
struct SetupApproval: View {
    @EnvironmentObject private var model: AppModel
    let component: SetupComponent
    @State private var open = false
    /// Whether this phone is approving it: only then does finishing tap (not a refresh
    /// that finds it approved elsewhere).
    @State private var approvingHere = false
    /// The key sheet is open: a connection approved with its key takes it there, full screen,
    /// outside the chat. The card itself never holds a field for a secret.
    @State private var givingKey = false

    /// A newer approval in the thread names the same connection (kiff/tafs#138).
    private var replaced: Bool { model.setupThread.replaced(component.id) }

    /// What a replaced card says, folded: what the owner did with it, if anything.
    private var replacedLine: String {
        let answer = model.setupThread.answer(to: component.id)
        // What happened, then where to look (kiff/tafs#138, item 54).
        if let a = answer, !a.failed, a.text.hasPrefix("approved") { return Words.Coach.Answer.approvedMoreBelow }
        if answer?.text == "declined" { return Words.Coach.Answer.declinedAgainBelow }
        return Words.Coach.setupChangedRequestSeeBelow
    }

    var body: some View {
        let state = model.setupCardState(component)
        let grant = model.grants.first { $0.id == component.grant }
        Group {
            if replaced && !open {
                // A newer request for this connection is below (kiff/tafs#138): this one is
                // history, and never shows that connection's live state or its error.
                Button { withMotion(.easeOut(duration: 0.2)) { open = true } } label: {
                    OutcomeLine(text: replacedLine, tone: Theme.dim, mark: "arrow.down.circle.fill", more: true)
                }
                .buttonStyle(.drivablePlain)
                .accessibilityHint(Words.Coach.showsEarlierRequest)
            } else if (state == .done || state == .declined) && !open {
                Button { withMotion(.easeOut(duration: 0.2)) { open = true } } label: {
                    OutcomeLine(text: outcome(state, grant), tone: state == .done ? Theme.ok : Theme.dim,
                                mark: state == .done ? "checkmark.circle.fill" : "minus.circle.fill", more: true,
                                detail: state == .done ? signedCardLines : [])
                }
                .buttonStyle(.drivablePlain)
                .accessibilityHint(Words.Coach.showsApproval)
            } else if state == .askedAgain, !open {
                // Coach put it right and asks again with a new card: tafs cloud's words for it, never as a failed Approve,
                // and nothing left to tap here.
                let said = (model.setupThread.recorded(component.id)?.words ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                OutcomeLine(text: said.isEmpty ? Words.Coach.setupChangedRequestSeeBelow : said, tone: Theme.dim, mark: "arrow.uturn.backward.circle")
            } else if let recorded = model.setupThread.recorded(component.id), recorded.takenBack, !open {
                // Coach took it back: tafs cloud's words for it, or that Coach changed the request where none come, never
                // as approved or declined, and nothing left to tap. It was drawn live before, Approve and all.
                let said = recorded.words.trimmingCharacters(in: .whitespacesAndNewlines)
                OutcomeLine(text: said.isEmpty ? Words.Coach.setupChangedRequestSeeBelow : said, tone: Theme.dim, mark: "arrow.uturn.backward.circle")
            } else if model.setupThread.recorded(component.id)?.state == "wrote", !open {
                // Answered by a message the person typed while it waited: folded, never as approved, nothing to tap.
                OutcomeLine(text: Words.Coach.Answer.wrote, tone: Theme.ok)
            } else if state == .done, !replaced, let signed = signedCard {
                // Opened again, an approval that signed a Card shows that Card in full, KIFF's draft at the version
                // signed, with nothing to answer; a tap on its line folds it. planque's grant isn't shown here: it reads
                // as it is now, and a later approval can widen it past what this one approved. As Android.
                VStack(alignment: .leading, spacing: 8) {
                    Button { withMotion(.easeOut(duration: 0.2)) { open = false } } label: {
                        OutcomeLine(text: outcome(state, grant), tone: Theme.ok, mark: "checkmark.circle.fill")
                    }
                    .buttonStyle(.drivablePlain)
                    signedCardView(signed)
                }
            } else {
                card(state, grant)
            }
        }
        .onChange(of: state) { now in
            // An approval made here ticks as it goes through, and warns as it fails.
            if approvingHere { Haptics.play(AppModel.feel(approving: now)) }
            switch now {
            case .working: approvingHere = true
            case .done, .declined, .failed, .askedAgain: approvingHere = false
            case .needsYou: break // between the approval and the grant's refresh
            }
        }
    }

    /// The line under Approve: KIFF's approval-window words where tafs cloud marks the card a tap and
    /// this phone holds a window (`held`), hidden while an approval runs, as Android hides them; else
    /// that approving asks for Face ID or Touch ID.
    static func approveLine(_ component: SetupComponent, held: String?, approving: Bool) -> String? {
        if let words = component.windowWords(held) { return approving ? nil : words }
        return Words.Coach.approvingAsks(biometry: "\(Biometry.name)")
    }

    /// Whether the card offers Approve at all: always, but for a taf with no app, which offers it only under tafs cloud's
    /// checked words (`noAppWords`). Without them it says it couldn't be read, with Decline and no Approve.
    static func offersApprove(_ component: SetupComponent, kiffDraft: KIFFClient.AgentDraft?) -> Bool {
        !component.isNoApp || component.noAppApprovable(draft: kiffDraft) != nil
    }

    /// KIFF's draft as this phone read it, for a no-app card's second check (`noAppApprovable`).
    private var kiffDraft: KIFFClient.AgentDraft? { component.draft.flatMap { model.setupDrafts[$0] } }

    /// Whether this card's connection is approved by giving its key: planque says it takes one
    /// (`request.kind` "api_key"), and it isn't connected yet. The card then opens the key sheet
    /// and holds no field itself. Once connected, the card is approved as any other.
    static func takesKeyHere(_ grant: PlanqueClient.Grant?) -> Bool {
        guard let grant else { return false }
        return grant.takesKey && !grant.connected
    }

    /// tafs cloud's words for a Card approved next, on a card with no draft (an app's first
    /// sign-in): only what tafs cloud sends, and none when its mark says the Card is signed now or
    /// the connection is already done. As Android's.
    static func cardNextWords(_ component: SetupComponent) -> String? {
        guard component.draft == nil, component.signs?.card != true, component.connection?.doneWords == nil else { return nil }
        return component.signs?.words
    }

    /// tafs cloud's words for the Card this approval signs now (what the taf hands its result to, say), drawn above the
    /// Card, outside it, so they're read before signing and never taken for one of KIFF's lines: only what tafs cloud sends,
    /// on a card with a draft not marked next (that one's words stand in for its title), none that draws nothing, and cut at
    /// `cardNowWordsCap` characters. Plain text: drawn verbatim, nothing in it is a link or an action. Nothing signed reads it.
    static func cardNowWords(_ component: SetupComponent) -> String? {
        guard component.draft != nil, component.signs?.cardNext != true, let words = component.signs?.words,
              !KIFFMapping.showsNothing(words) else { return nil }
        return String(words.prefix(cardNowWordsCap))
    }

    /// The most of tafs cloud's words drawn above a Card: past it they're cut, never wrapped into the Card.
    static let cardNowWordsCap = 160

    /// The Card an approved card signed, as KIFF's own lines for the draft this phone read: what
    /// the folded line says was approved, never the connection's words for its key. None for a
    /// card with no Card, or one whose draft isn't read.
    private var signedCardLines: [String] { signedCard?.lines ?? [] }

    /// The Card an approval signed, as KIFF's draft at the version signed: its title and its lines, as the card drew them
    /// before the fingerprint. Nothing to answer.
    private func signedCardView(_ draft: KIFFClient.AgentDraft) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            CardHeadline(text: draft.shownTitle)
            ForEach(Array(draft.lines.enumerated()), id: \.offset) { _, line in
                Text(line).scaledFont(12, design: .monospaced, relativeTo: .caption).foregroundColor(Theme.ink)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.raised)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityIdentifier("approval.signed-card")
    }

    /// The draft whose Card this card's approval signed: KIFF says it took the signature
    /// (`AgentDraft.signed`), which is stricter than the card reading as answered, and it holds
    /// tools. None otherwise.
    private var signedCard: KIFFClient.AgentDraft? {
        guard let draft = component.draft.flatMap({ model.setupDrafts[$0] }), draft.signed, draft.noTools != true else { return nil }
        return draft
    }

    /// An answered approval, in one line: the answer, then what it was. Coach's title for the
    /// card comes first, so several in a row each say what was approved.
    private func outcome(_ state: AppModel.CardState, _ grant: PlanqueClient.Grant?) -> String {
        // A Card that was signed is named first, before Coach's title for the card: it's what
        // the fingerprint signed, as on Android.
        let signed = state == .done ? signedCard?.cardTitle : nil
        // Signed earlier, not by this tap: said as that.
        if state == .done, model.setupThread.answer(to: component.id)?.text.hasPrefix("already approved") == true {
            let title = component.title?.trimmingCharacters(in: .whitespaces)
            return "\(AppModel.alreadyApproved) · \(signed ?? title.flatMap { $0.isEmpty ? nil : $0 } ?? (grant?.vendor ?? component.service).map(KIFFMapping.vendorWords) ?? Words.Coach.theVendor)"
        }
        if let signed { return Words.Coach.Answer.approvedTitle(title: "\(signed)") }
        if let title = component.title?.trimmingCharacters(in: .whitespaces), !title.isEmpty {
            return state == .declined ? Words.Coach.Answer.declinedTitle(title: "\(title)") : Words.Coach.Answer.approvedTitle(title: "\(title)")
        }
        let vendor = (grant?.vendor ?? component.service).map(KIFFMapping.vendorWords) ?? Words.Coach.theVendor
        // An approval with the taf's Card is the Card's (kiff/tafs#94), not the tool's again.
        if let draft = component.draft.flatMap({ model.setupDrafts[$0] }), draft.noTools != true {
            return state == .declined ? Words.Coach.Answer.declinedTitle(title: "\(draft.cardTitle)") : Words.Coach.Answer.approvedTitle(title: "\(draft.cardTitle)")
        }
        if state == .declined { return Words.Coach.Answer.declinedTitle(title: "\(vendor)") }
        if grant?.connected == true { return Words.Coach.Answer.approvedConnected(vendor: "\(vendor)") }
        return Words.Coach.approvedSigned(vendor: "\(vendor)")
    }

    private func card(_ state: AppModel.CardState, _ grant: PlanqueClient.Grant?) -> some View {
        // A taf with no app draws tafs cloud's checked words, never KIFF's draft as a Card (it has none).
        // planque asks again for Setup's reads on a connection already signed in (a re-ask): its read Card as KIFF previews it
        // stands where a draft's would, with "It only reads" where KIFF offers it. As Android's.
        let reask = model.reask(for: component)
        let reaskCard = reask.flatMap { r in grant.flatMap { model.reaskCards[$0.id] }.flatMap { $0.version == r.digest ? $0 : nil } }
        let draft = component.isNoApp ? nil : component.draft.flatMap { model.setupDrafts[$0] } ?? reaskCard
        let connected = grant?.connected ?? false
        // Connected first (contract 5): signed in, and Setup reads what the vendor offers.
        let listed = grant?.listed ?? false
        let busy = model.connecting != nil
        let answered = model.isAnswered(component)
        let (eyebrow, color): (String, Color) = {
            if replaced { return (Words.Coach.earlierRequest, Theme.dim) }
            switch state {
            case .done: return (Words.Coach.Answer.approvedShort, Theme.ok)
            case .declined: return (Words.Coach.Answer.declinedShort, Theme.dim)
            case .working: return (Words.Approval.approving, Theme.amber)
            case .failed: return (Words.Coach.Answer.failedShort, Theme.no)
            case .needsYou: return (Words.Coach.needsYouApprove, Theme.amber)
            // Coach asks again with a newer card: this one is the earlier request.
            case .askedAgain: return (Words.Coach.earlierRequest, Theme.dim)
            }
        }()
        return Panel(stroke: replaced || state == .askedAgain ? Theme.line : state == .done ? Theme.ok : state.isFailure ? Theme.no : Theme.amber) {
            HStack {
                Eyebrow(text: eyebrow, color: color)
                Spacer()
                if open {
                    Button(Words.Coach.Plan.foldShort) { withMotion(.easeOut(duration: 0.2)) { open = false } }
                        .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                }
            }
            if let grant {
                if let done = component.connection?.doneWords {
                    // Already connected, as tafs cloud marks it: its one line, then Its Card. The
                    // connection's text isn't shown again, as if it still waited.
                    Label(done, systemImage: "checkmark.circle.fill")
                        .scaledFont(14, weight: .semibold).foregroundColor(Theme.ok)
                        .accessibilityIdentifier("approval.connection-done")
                } else if connected {
                    Label(Words.Coach.connectedKeysKeptSealed(vendor: "\(grant.vendor)"), systemImage: "checkmark.circle.fill")
                        .scaledFont(14, weight: .semibold).foregroundColor(Theme.ok)
                } else if listed {
                    Label(Words.Coach.signedReadingWhatOffers(vendor: "\(grant.vendor)"), systemImage: "checkmark.circle.fill")
                        .scaledFont(14, weight: .semibold).foregroundColor(Theme.ok)
                } else {
                    // tafs cloud's own title first, "Connect {app} to {taf}": it names the taf by the grant's own agent, where
                    // planque's line names the app alone. Never Coach's own words for the card: tafs cloud takes them away.
                    if let title = component.title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {
                        Text(title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("approval.title")
                    }
                    // planque's text says when the sign-in is already held (kiff/planque#7).
                    Text(grant.text).scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                        // An open approval's terms are the person's to read: blanked for a drive (docs/drive.md).
                        .driveTerms(grant.vendor)
                    // The whole web in the owner's Chrome (work#924's frame 1): the fences named before Face ID.
                    if grant.asksFullScope {
                        FullScopeAsk(grant: grant, taf: grant.agentName ?? "")
                    }
                    // The exact terms, for the owner who wants them (kiff/tafs#138, item 52).
                    if let terms = grant.terms, !terms.isEmpty {
                        DisclosureGroup {
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(Array(terms.enumerated()), id: \.offset) { _, line in Text(line) }
                            }
                            .scaledFont(11.5, design: .monospaced).foregroundColor(Theme.dim).textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .driveTerms(grant.vendor)
                            .padding(.top, 6)
                        } label: {
                            Text(Words.Common.details).scaledFont(13, weight: .semibold, relativeTo: .footnote).foregroundColor(Theme.blue)
                        }
                    }
                    if grant.profile != nil {
                        ProfileWordsView(words: model.shownWords(for: grant), error: model.profileWordsError[grant.id])
                            .task(id: grant.digest) { await model.loadProfileWords(for: grant) }
                    }
                    if !grant.digestMatches {
                        Text(Words.Connect.requestDoesNotMatchWhat)
                            .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                    }
                }
            } else if let words = component.noAppWords, words.text != nil || (kiffDraft.map(SetupComponent.cardsInLines) ?? false) {
                // A taf with no app: nothing of planque's to draw, so tafs cloud's checked words say what this
                // fingerprint approves ("Set up …", no app and no Card). Only these: never words the card came with.
                VStack(alignment: .leading, spacing: 6) {
                    Text(words.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("approval.no-app-title")
                    if let text = words.text {
                        Text(text).scaledFont(15).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("approval.no-app-text")
                    }
                    // Its Cards, in KIFF's own lines, drawn whole as on any card that signs one (a phone line's number,
                    // price and callers' notice): what the fingerprint approves when no app is named.
                    // A job signed with it stands where KIFF puts it, in KIFF's own title, above its lines.
                    if let draft = kiffDraft, draft.id == component.draft, draft.job != nil, !draft.jobUnshown {
                        let title = draft.shownTitle
                        CardHeadline(text: title).accessibilityIdentifier("approval.no-app-job")
                    }
                    if let draft = kiffDraft, draft.id == component.draft, let lines = SetupComponent.lines(draft) {
                        MayDoLinesView(lines: lines).accessibilityIdentifier("approval.no-app-lines")
                    }
                    // Approve waits for KIFF's own draft to agree (`noAppApprovable`): said, never a silent missing button.
                    if component.noAppApprovable(draft: kiffDraft) == nil, let id = component.draft, !replaced, !answered {
                        if let why = model.setupDraftErrors[id] {
                            Text(Words.Coach.cardDraftNotRead(why: why))
                                .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                            Button(Words.Common.tryAgain) { Task { await model.readCardDraft(id) } }
                                .scaledFont(13, weight: .semibold, relativeTo: .footnote)
                        } else if kiffDraft == nil {
                            Text(Words.Coach.readingKiffWords).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                        } else if kiffDraft?.jobUnshown ?? false {
                            Text(Words.Approval.askCantApproveHere).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                                .fixedSize(horizontal: false, vertical: true)
                        } else {
                            Text(Words.Version.outOfDateCard).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            } else if component.unsignableNoApp {
                // Read, and marked by tafs cloud as nothing this fingerprint can sign: said at once, in tafs cloud's words
                // when it sends some, with Try again for when it names what to approve. Never "Reading…" for a minute.
                VStack(alignment: .leading, spacing: 8) {
                    Text(component.unsignableWords ?? Words.Connect.approveNotRead(why: Words.Error.onOurSide))
                        .scaledFont(14).foregroundColor(Theme.no)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("approval.no-app-unsignable")
                    Button(Words.Common.tryAgain) { Task { await model.retryCards() } }
                        .buttonStyle(.bordered)
                }
            } else {
                // Redrawn every few seconds, so a card still unread a minute after it was shown says so.
                TimelineView(.periodic(from: .now, by: 5)) { _ in
                    if model.cardNotRead(component.id) {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(Words.Connect.approveNotRead(why: Words.Error.onOurSide))
                                .scaledFont(14).foregroundColor(Theme.no)
                                .fixedSize(horizontal: false, vertical: true)
                            Button(Words.Common.tryAgain) { Task { await model.retryCards() } }
                                .buttonStyle(.bordered)
                        }
                    } else {
                        Text(Words.Connect.readingRequest).scaledFont(14).foregroundColor(Theme.dim)
                    }
                }
            }
            // tafs cloud's words for the Card signed now, above it and outside it, read before Approve.
            if let said = Self.cardNowWords(component) {
                Text(verbatim: said).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("approval.card-words")
            }
            // The taf's Card as this fingerprint signs it, or, by tafs cloud's mark (`signs`), as the one
            // approved next: under its words and dimmed, never as if signed now. Marked next with no
            // words, it isn't drawn.
            if let draft, draft.cards != nil, !(component.signs?.cardNext == true && component.signs?.words == nil) {
                let next = component.signs?.cardNext == true
                VStack(alignment: .leading, spacing: 6) {
                    if next, let words = component.signs?.words {
                        Text(words).scaledFont(13, weight: .semibold, relativeTo: .footnote).foregroundColor(Theme.soft)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("approval.card-next")
                    } else {
                        CardHeadline(text: draft.shownTitle)
                    }
                    // With the person's picks, KIFF's preview of the draft: its "You said…" lines are what's drawn, and signed.
                    let picksKey = AppModel.kindPicksKey(draft)
                    let shown = model.kindPreviews[picksKey] ?? draft
                    // KIFF's lines by category when what's signed carries them (design/card-lines-apple-mockup), else its Cards'
                    // lines. Only `shown`'s: with picks, the preview is what's signed, never the un-picked draft's groups.
                    if let mayDo = shown.mayDo, !mayDo.isEmpty {
                        MayDoLinesView(lines: mayDo).opacity(next ? 0.6 : 1)
                    } else {
                        ForEach(Array(shown.lines.enumerated()), id: \.offset) { _, line in
                            Text(line).scaledFont(12, design: .monospaced, relativeTo: .caption).foregroundColor(next ? Theme.dim : Theme.ink)
                        }
                    }
                    // What it may do, by kind, as KIFF classes each tool (design/coach-tool-kinds.md §2).
                    ToolKindsSection(rows: ToolKinds.rows(draft.cards ?? [], picks: model.kindPicks[picksKey] ?? [:],
                                                         preview: model.kindPreviews[picksKey]?.cards),
                                     app: grant.map { model.appName($0) } ?? "",
                                     picks: Binding(get: { model.kindPicks[picksKey] ?? [:] }, set: { model.pickKinds($0, for: draft) }))
                    if let why = model.kindPickWhy[picksKey] {
                        Text(why).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.no)
                            .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("kinds.why")
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.raised)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            } else if let reask, let grant, draft == nil, !replaced, !answered {
                // The re-ask's Card isn't read yet, so Approve waits; it's read from KIFF's preview.
                Text(Words.Coach.readingKiffWords).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                    .task(id: reask.digest) { await model.loadReask(grant) }
            } else if !component.isNoApp, let id = component.draft, draft == nil, !replaced, !answered {
                // The Card isn't read yet, so Approve waits. Said, never a blank: KIFF's reason with
                // Try again when it wouldn't give it, as on Android. It's read again while the card waits.
                if let why = model.setupDraftErrors[id] {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(Words.Coach.cardDraftNotRead(why: why))
                            .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                        Button(Words.Common.tryAgain) { Task { await model.readCardDraft(id) } }
                            .scaledFont(13, weight: .semibold, relativeTo: .footnote)
                            .accessibilityIdentifier("approval.draft-try-again")
                    }
                } else {
                    Text(Words.Coach.readingKiffWords).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                }
            } else if grant != nil, let words = Self.cardNextWords(component) {
                // An app's first sign-in has no draft yet (a Card is drafted over the tools it brings):
                // tafs cloud's words still say a Card comes next, so the owner knows a second approval
                // follows. As on Android.
                Text(words).scaledFont(13, weight: .semibold, relativeTo: .footnote).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("approval.card-next")
            }
            // A sign-in that asks for more than the job, said above the buttons, in tafs cloud's words.
            if !replaced, let wider = component.widerWords { WiderLine(words: wider) }
            if replaced {
                // Opened to read again: its words only. The newer request below is the one to act on.
                Text(Words.Coach.newerRequestConnectionBelow)
                    .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            } else if case .failed(let why) = state {
                // tafs cloud's line for a refused approval, whole; else the phone's own why.
                Text(model.setupThread.answer(to: component.id)?.refused
                     ?? why.map { Words.Coach.Answer.failedWhy(value: "\($0)") } ?? Words.Coach.didNotGoThroughNothing)
                    .scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            }
            if !replaced, state.isFailure && model.requestRefused(component) {
                // Sent again unchanged, it would fail the same way (kiff/tafs#138).
                Text(Words.Coach.coachModeHasChangeRequest)
                    .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            } else if !replaced, state == .needsYou || state == .working || state.isFailure {
                // Its lines changed under the person's eyes: said, and Approve waits a moment (`draftChanged`).
                if model.draftChanged(component) {
                    Text(Words.Version.outOfDateCard).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                        .fixedSize(horizontal: false, vertical: true)
                }
                // A job signed with it that this card can't draw: said, never a silent missing yes (`jobUnshown`).
                if draft?.jobUnshown ?? false {
                    Text(Words.Approval.askCantApproveHere).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                        .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("approval.job-unshown")
                }
                HStack(spacing: 10) {
                    Button(Words.Coach.Approval.decline) { Task { await model.declineUnlessAnswered(component) } }
                        .buttonStyle(OutlineButtonStyle())
                        // Taken at the tap while the chat is read: dimmed, so the press shows.
                        .disabled(answered).opacity(answered ? 0.45 : 1)
                    // A taf with no app offers Approve only under tafs cloud's checked words: no words drawn, no
                    // signature offered, only Decline.
                    if Self.offersApprove(component, kiffDraft: kiffDraft) {
                    ApprovalGate {
                        // A connection approved with its key: the key is given on its own sheet, full
                        // screen, never typed in the chat. This button only opens it.
                        let byKey = Self.takesKeyHere(grant)
                        Button(state == .working ? Words.Approval.approving : byKey ? Words.Connect.giveKeyOnSheet : state.isFailure ? Words.Common.tryAgain : Words.Coach.Answer.approve) {
                            if byKey {
                                givingKey = true
                            } else {
                                // A re-ask shows its own digest: tafs cloud's connect step signs that, never the grant's.
                                Task { await model.approve(component, shown: reask?.digest ?? grant?.digest, shownDraft: reask == nil ? draft?.version : nil) }
                            }
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        // A card with the taf's Card waits until that Card is read and drawn above: what's signed is seen first.
                        // A taf with no app is offered Approve only with its words drawn above (`offersApprove`).
                        .disabled(model.draftChanged(component) || !component.isNoApp && (grant == nil || (!connected && !(grant?.digestMatches ?? false)) || (component.draft != nil && draft == nil) || (connected && draft == nil)
                                  || (!connected && grant.map { $0.profile != nil && model.shownWords(for: $0) == nil } ?? false))
                                  // A job signed with it, and KIFF's title that carries it not drawn: nothing to sign unread.
                                  || (draft?.jobUnshown ?? false))
                        .fullScreenCover(isPresented: $givingKey) {
                            if let grant {
                                // Once the key is given there, the card is approved as any other: tafs cloud
                                // reads the connection, now connected, and answers Coach.
                                ConnectApprovalSheet(start: .init(grant: grant.id, needsKey: true), onGiven: {
                                    Task { await model.approve(component, shown: grant.digest, shownDraft: draft?.version) }
                                }, card: component)
                                .environmentObject(model)
                            }
                        }
                    }
                    }
                }
                .disabled(busy || (answered && !state.isFailure))
                CardNote(id: component.id)
                // Face ID named only where Approve still asks for it: on a card tafs cloud marks a tap, while
                // this phone holds this taf's approval window, KIFF's words for the next tap instead (as Android).
                // Another taf's window doesn't count: the tap would close it and ask for Face ID.
                if let line = Self.approveLine(component, held: model.windowWords(forTaf: model.setupTaf?.id), approving: model.connecting != nil) {
                    Text(line).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim).frame(maxWidth: .infinity)
                }
            }
        }
    }
}

/// Why a card's tap ended without reaching Setup, or that its answer waits for Setup
/// (kiff/tafs#236): a tap always shows something.
struct CardNote: View {
    @EnvironmentObject private var model: AppModel
    let id: String

    var body: some View {
        if let note = model.cardNotes[id] {
            Label(note, systemImage: "info.circle")
                .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// An answered card, folded to one line with its outcome (#58).
struct OutcomeLine: View {
    let text: String
    var tone: Color = Theme.ok
    var mark = "checkmark.circle.fill"
    /// Whether a tap opens the card again.
    var more = false
    /// What was approved, under the line: the signed Card's lines. None draws the line alone.
    var detail: [String] = []

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: mark).foregroundColor(tone)
            VStack(alignment: .leading, spacing: 2) {
                Text(text).foregroundColor(Theme.soft).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                ForEach(Array(detail.enumerated()), id: \.offset) { _, line in
                    Text(line).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                        .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 0)
            if more { Image(systemName: "chevron.down").scaledFont(11, weight: .bold).foregroundColor(Theme.dim) }
        }
        .scaledFont(14)
        .padding(.horizontal, 12).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.raised.opacity(0.6))
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

extension AppModel.CardState {
    var isFailure: Bool { if case .failed = self { return true } else { return false } }
}

/// Buttons that wrap onto as many lines as they need.
@available(iOS 16, *)
struct FlowRow: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0
        for s in subviews {
            let size = Self.size(of: s, within: width)
            if x > 0 && x + size.width > width { x = 0; y += row + spacing; row = 0 }
            x += size.width + spacing
            row = max(row, size.height)
        }
        return CGSize(width: width == .infinity ? x : width, height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for s in subviews {
            let size = Self.size(of: s, within: bounds.width)
            if x > bounds.minX && x + size.width > bounds.maxX { x = bounds.minX; y += row + spacing; row = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            row = max(row, size.height)
        }
    }

    /// A button at its own width, but never wider than the row: a long one wraps its lines
    /// inside the card instead of running off its edge (kiff/tafs#236, item 32).
    private static func size(of s: LayoutSubview, within width: CGFloat) -> CGSize {
        let ideal = s.sizeThatFits(.unspecified)
        guard width.isFinite, ideal.width > width else { return ideal }
        return s.sizeThatFits(ProposedViewSize(width: width, height: nil))
    }
}

private extension View {
    /// The chrome around Setup's chat: no tab bar, and its own navigation bar on a wide screen.
    @ViewBuilder func setupChrome(wide: Bool) -> some View {
        self
            // A focused task (#82): the app's tabs stay out of it.
            .toolbar(.hidden, for: .tabBar)
            // Its own bar on a wide screen (kiff/tafs#96): the chat doesn't run under the title,
            // and the conversations button sits in the bar, not over the panel.
            .toolbarBackground(wide ? Visibility.visible : .automatic, for: .navigationBar)
            .toolbarBackground(Theme.background, for: .navigationBar)
    }
}

/// Coach's one message for what ended while the owner was away (kiff/tafs#210): each
/// taf's line in one sentence, read by VoiceOver as one element.
struct WhileYouWereAway: View {
    let lines: [TafsCloud.CoachLine]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Words.Coach.away).scaledFont(14, weight: .semibold, relativeTo: .subheadline).foregroundColor(Theme.ink)
            ForEach(lines) { line in
                Text("\(line.taf): \(line.said)").scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.raised)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// A sign-in wider than the job, in tafs cloud's words (`wider.words`): above a card's buttons, so no card stands
/// unsaid under a line that calls the sign-in harmless (as Android's `WiderLine`).
struct WiderLine: View {
    let words: String
    var body: some View {
        Text(words)
            .scaledFont(14, weight: .medium).foregroundColor(Theme.amberText)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("card.wider")
    }
}

/// KIFF's words for a connection's profile: each line verbatim, in order. What
/// KIFF can't check, probation and an unpinned vendor are in amber. Until they're read and
/// checked, the card says so and Approve stays off.
struct ProfileWordsView: View {
    let words: ProfileWords?
    let error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Eyebrow(text: Words.Coach.kiffCountsWay)
            if let words {
                ForEach(Array(words.lines.enumerated()), id: \.offset) { _, line in
                    Text(line.text)
                        .scaledFont(13, relativeTo: .footnote)
                        .foregroundColor(line.caution ? Theme.amberText : Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else if let error {
                Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            } else {
                Text(Words.Coach.readingKiffWordsShort).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.raised)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// Coach's dial card (K4): the dial version Coach drafted for a taf, drawn from tafs cloud's
/// words for it, ring by ring (`GET …/knob`'s `draft`), never Coach's. Confirm with Face ID
/// is the usual switch to that version; Change goes back to Coach. A draft replaced since says so.
struct KnobDraftCard: View {
    @EnvironmentObject private var model: AppModel
    let component: SetupComponent
    @State private var reading: TafsCloud.Version?
    @State private var busy = false

    private var tafID: UUID? { component.tafID.flatMap { model.tafID(cloud: $0) } }
    private var draft: TafsCloud.Knob.Draft? { tafID.flatMap { model.knobs[$0]?.draft } }
    private var live: Int? { tafID.flatMap { model.knobs[$0]?.version } }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let tafID, let taf = model.taf(tafID) {
                // A change to a taf that runs says so above the yes, by tafs cloud's word for it (`against`); a first dial as
                // before.
                Eyebrow(text: draft?.isChange == true ? Words.Knob.changeTitle(taf: taf.name) : taf.name + Words.Coach.willWorkLike)
            }
            // Live only at its own version: one turned down, and a later one installed, is replaced, never "live".
            if let version = component.version, let live, live == version {
                Text(Words.Knob.live).scaledFont(14).foregroundColor(Theme.ok)
            } else if let version = component.version, let tafID, let said = model.declinedWords(version, of: tafID) {
                // Its person said no: tafs cloud's word for it, and no yes.
                Text(said).scaledFont(14).foregroundColor(Theme.dim).accessibilityIdentifier("knob.declined")
            } else if let draft, draft.version == component.version {
                if !draft.groups.isEmpty {
                    ForEach(draft.groups) { group in
                        VStack(alignment: .leading, spacing: 6) {
                            // A change's one group is headed by the change itself, already said above: never twice.
                            if !(draft.isChange && draft.groups.count == 1) {
                                Text(group.name).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                            }
                            lines(group.rings)
                        }
                    }
                } else if !draft.rings.isEmpty {
                    lines(draft.rings)
                } else {
                    ForEach(Array(draft.words.enumerated()), id: \.offset) { _, line in
                        Text(line).scaledFont(15).foregroundColor(Theme.ink)
                    }
                }
                // Two versions that couldn't be compared take no yes: what changes isn't known (tafs cloud refuses it too).
                if let tafID, model.manages(tafID), !draft.unchecked {
                    // Its lines moved a moment ago under the person's eyes: said, and the yes waits (`knobsChanged`).
                    let moved = model.knobsChanged[tafID] != nil
                    if moved {
                        Text(Words.Version.outOfDateCard).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    HStack(spacing: 8) {
                        Button(busy ? Words.Common.confirming : Words.Knob.confirmWith(biometry: "\(Biometry.name)")) { confirm(tafID, draft.version) }
                            .buttonStyle(PrimaryButtonStyle()).disabled(busy || moved)
                        Button(Words.Knob.change) { model.openCoach() }.buttonStyle(OutlineButtonStyle())
                    }
                    // A no is said here as the yes is: tafs cloud ends the version, and the card says so.
                    Button(Words.Coach.Approval.decline) { decline(tafID, draft.version) }
                        .buttonStyle(OutlineButtonStyle()).disabled(busy)
                        .accessibilityIdentifier("knob.decline")
                    Text(Words.Knob.oneConfirmation).scaledFont(12).foregroundColor(Theme.dim)
                }
            } else if draft != nil || live != nil {
                Text(Words.Knob.replaced).scaledFont(14).foregroundColor(Theme.dim)
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .padding(14)
        .background(Theme.raised)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        // Keyed on the taf too: on a cold start the taf list can arrive after the chat, and the dial is read then.
        .task(id: KnobRead(taf: tafID, version: component.version)) { if let tafID { await model.loadKnob(tafID) } }
        .sheet(item: $reading) { v in
            if let tafID { VersionCardSheet(version: v, tafID: tafID).environmentObject(model) }
        }
    }

    private func lines(_ rings: [(TafsCloud.Knob.Ring, [String])]) -> some View {
        ForEach(Array(rings.enumerated()), id: \.offset) { _, ring in
            VStack(alignment: .leading, spacing: 2) {
                Text(ring.0.title).scaledFont(11, weight: .semibold).foregroundColor(TafKnobView.color(ring.0))
                ForEach(Array(ring.1.enumerated()), id: \.offset) { _, line in
                    Text(line).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    /// Decline: tafs cloud ends the version, then the card reads it again and says it was declined.
    private func decline(_ tafID: UUID, _ n: Int) {
        busy = true
        Task {
            defer { busy = false }
            await model.declineVersion(n, of: tafID)
        }
    }

    /// The usual switch: the version's Card read first when it changes one, then Face ID.
    private func confirm(_ tafID: UUID, _ n: Int) {
        busy = true
        Task {
            defer { busy = false }
            await model.loadVersions(tafID)
            guard let v = model.versions[tafID]?.first(where: { $0.n == n }),
                  let sw = await model.prepareSwitch(v, of: tafID) else { return }
            if sw.draft == nil { _ = await model.useVersion(v, of: tafID) } else { reading = v }
            await model.loadKnob(tafID)
        }
    }
}

/// A card of a kind this app doesn't draw (a newer tafs cloud's): it says to open it on another device or update the app,
/// and when its ask ends, in the account's clock, if tafs cloud says. Nothing to tap: it's answered where it can be drawn.
struct OtherDeviceCard: View {
    let component: SetupComponent

    var body: some View {
        Panel {
            Text(Words.Coach.cardOtherDevice).scaledFont(15).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let expires = component.expires {
                Text(Words.NeedsYou.answerBy(time: "\(expires.zonedDeadline)")).scaledFont(12).foregroundColor(Theme.soft)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The job, on every screen that signs a draft and heads it its own way: the heading that carries it, or, where it can't be
/// drawn, that this can't be approved here, beside a yes that each such screen holds back (`AgentDraft.jobUnshown`). Nothing
/// for a draft with no job.
struct DraftJobLine: View {
    let draft: KIFFClient.AgentDraft
    var body: some View {
        if draft.jobUnshown {
            Text(Words.Approval.askCantApproveHere).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("draft.job-unshown")
        } else if let heading = draft.jobHeading {
            CardHeadline(text: heading).accessibilityIdentifier("draft.job")
        }
    }
}

/// What heads a card with Approve: KIFF's title, which quotes the taf's job, as written. Never in capitals, as an eyebrow is:
/// the job is its person's own words.
struct CardHeadline: View {
    let text: String
    var body: some View {
        Text(verbatim: text).scaledFont(14, weight: .semibold, relativeTo: .subheadline).foregroundColor(Theme.ink)
            .fixedSize(horizontal: false, vertical: true)
    }
}
