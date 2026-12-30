import SwiftUI

/// A taf's thread: what it reports and asks, and what the owner tells it. A message
/// steers the taf within its job; it can't widen its Card, and KIFF still checks
/// every action it takes. Like Setup's chat (#58, #64): the answer streams as it's
/// written, a held call shows where it was held, and nothing the owner writes is lost.
struct TafChatView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    let tafID: UUID
    /// The owner scrolled the thread: down (true), toward what's newer, or back up. The taf's
    /// page folds its header's second line away going down, so the chat has the screen.
    var onScroll: ((Bool) -> Void)? = nil
    /// Where a running-list row goes (its case, or the taf's activity): the taf's own screen switches to it.
    var onOpenHandling: ((TafsCloud.Handling.Open) -> Void)? = nil
    /// The running list's full page, open over the chat.
    @State private var handlingPage = false
    /// What's typed and not sent: kept by the model for this taf (`AppModel.tafDraft`), never by this view, so another
    /// conversation opened in between finds it here on the way back.
    private var draft: String {
        get { model.tafDraft(tafID) }
        nonmutating set { model.setTafDraft(newValue, for: tafID) }
    }
    private var draftBinding: Binding<String> { Binding(get: { draft }, set: { draft = $0 }) }
    @FocusState private var typing: Bool
    /// Whether the bottom of the thread shows, and whether the thread follows what arrives.
    @State private var atBottom = true
    @State private var following = true
    /// Something arrived below while the owner read back: the ↓ button shows a dot.
    @State private var unseen = false
    /// The held calls on screen, so the "Needs you" bar shows only when the waiting one isn't.
    @State private var heldInView: Set<UUID> = []
    @State private var landed = false
    /// As in ChatGPT and Claude (#73): a sent message moves to the top and stays while
    /// the answer grows below it.
    @State private var pinNext = false
    @State private var pinned: String?
    /// The answer being reported, from its menu (kiff/tafs#421).
    @State private var reporting: ReportedAnswer?
    /// The words of the pinned message: when tafs cloud's copy takes the place of the one
    /// shown on sending, the pin moves to it, and the view doesn't move (kiff/tafs#206).
    @State private var pinnedWords: String?
    /// The owner has scrolled since the chat opened: a late landing leaves them where they are.
    @State private var touched = false
    /// What the owner just sent, while it isn't in the thread yet (steering a run, or queued
    /// behind one): its bubble is pinned, then the thread's copy, without the view moving.
    @State private var pinText: String?
    /// The thread's ids when the owner sent it: the pin goes only to a message that wasn't
    /// there, so the same words sent again never pin the older copy (kiff/tafs#138, item 34).
    @State private var sentBefore: Set<String> = []
    @State private var viewport: CGFloat = 600
    /// The pinned message's turn: from its top to the thread's foot, as laid out (the 845 test).
    /// The room under it is the screen less this, so the answer growing below never moves it.
    @State private var turn = PinnedTurn()

    /// The empty chat's line: a live taf's, a trial's with a Card of its own, or a trial's with none.
    static func emptyLine(trial: TafsCloud.OpenTrial?, taf: String) -> String {
        guard let trial else { return Words.Chat.emptyNamed(taf: taf) }
        return trial.isCardless ? Words.Chat.emptyCardless(taf: taf) : Words.Chat.emptyTrial(taf: taf)
    }

    var body: some View {
        VStack(spacing: 0) {
            // Talk floats over the chat's foot, at its end side above the box (`design/voice-f-mockup`'s chat frames): no
            // band of its own, and the chat scrolls under it, with room under its last message (`talkRoom`).
            thread
                .overlay(alignment: .bottom) {
                    // In the messages' column (`readable`), so on an iPad it sits by the box, not at the screen's far edge.
                    if let cloudID = talkCloudID {
                        HStack {
                            Spacer()
                            TalkButton(voice: model.voice, cloudID: cloudID, name: model.taf(tafID)?.name ?? Words.Chat.yourTaf)
                        }
                        .frame(maxWidth: Self.readable)
                        .padding(.horizontal, 14).padding(.bottom, 8)
                        .frame(maxWidth: .infinity)
                    }
                }
            VStack(spacing: 0) {
                if let words = model.planPrompt(tafID) {
                    // Refused for want of a plan: a prompt that stays, with Choose a plan (kiff/tafs#2190).
                    PlanPrompt(words: words, choose: { model.dismissPlanPrompt(tafID); model.plansRequested = true },
                               notNow: { model.dismissPlanPrompt(tafID) })
                } else if let error = model.chatErrors[tafID] {
                    Text(error).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.no)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 4)
                } else if let line = OfflineLine.words(offline: model.offline, waiting: model.waiting(in: tafID).count) {
                    // No internet: one quiet line, never an error (design/no-internet-mockup).
                    Text(line).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.dim)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 4)
                        .accessibilityIdentifier("chat.offline")
                } else {
                    // A call that didn't start says why, in tafs cloud's words (docs/voice.md).
                    VoiceErrorLine(voice: model.voice, cloudID: model.cloudTaf(for: tafID)?.id)
                }
                composer
                DictationBar(dictation: model.dictation)
            }
        }
        // Leaving this chat, or picking another taf, never ends a call: made small, its bar
        // stays at the top of the app, over every screen (`VoiceSurfaces`).
        // A call takes the microphone: dictation already listening stops as it starts.
        .onChange(of: model.voice.call != nil) { calling in if calling { model.dictation.stop() } }
        .task(id: tafID) {
            await model.followChat(tafID)
        }
        // Back in front: the thread is read once, at once, so a run that ended while the phone was away shows now, not after the
        // next wait of the slowed-down poll.
        .onChange(of: scenePhase) { phase in
            if phase == .active { Task { await model.loadChat(tafID) } }
        }
        .sheet(item: $reporting) { ReportAnswerSheet(answer: $0).environmentObject(model) }
        .sheet(isPresented: $handlingPage) {
            if let taf = model.cloudTaf(for: tafID)?.id {
                HandlingPageView(taf: taf) { open in onOpenHandling?(open) }.environmentObject(model)
            }
        }
        // Talking to the taf (docs/voice.md): whether calls are on and consent A, read as the chat opens. Consent A's sheet
        // and the call's screen are the app's (TafsApp).
        .task {
            if model.mode == .kiff { await model.voice.load() }
            if Screenshots.voice { model.voice.sample(name: model.taf(tafID)?.name ?? Words.Chat.yourTaf, call: Screenshots.call) }
        }
    }

    /// Talk to the taf (docs/voice.md): the call goes to tafs cloud's id for the taf, as its chat's reads send it. Only where
    /// this chat's read says the taf can take a call (`voice.available` true): a read with no `voice`, or a chat not read yet,
    /// draws no Talk, as on Android, Linux and Windows.
    /// tafs cloud's id for this chat's taf, as a call to it is keyed (the screenshots' sample call has none).
    private var talkCloudID: String? {
        guard model.chatStates[tafID]?.voiceAvailable == true || Screenshots.voice else { return nil }
        return model.mode == .kiff ? model.cloudTaf(for: tafID)?.id : (Screenshots.voice ? "" : nil)
    }

    /// The room under the chat's last message for Talk floating over it (the mockup's 72), so the last line scrolls clear.
    private var talkRoom: CGFloat { talkCloudID != nil && model.voice.talkable ? Self.talkRoom : 0 }
    static let talkRoom: CGFloat = 72

    private var thread: some View {
        let taf = model.taf(tafID)
        let items = model.chatItems(tafID)
        let state = model.chatState(tafID)
        let thinking = model.chatThinking(tafID)
        // The held call waiting, when its card is in the chat: one still waiting for the taf's
        // words isn't, and landing on or jumping to a card that isn't there showed blank space
        // (the 793 retest).
        let waiting = model.chatWaiting(tafID).flatMap { w in items.contains { $0.id == "k|" + AppModel.heldKey(w) } ? w : nil }
        return ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    // Not lazy (the 845 test): a thread is at most 100 messages, and a lazy stack
                    // only estimates the rows it hasn't drawn, so a sent message scrolled to the top
                    // landed short until the run ended, and coming back from another app the rows
                    // went blank. Every row is laid out, so a scroll lands where it says.
                    VStack(alignment: .leading, spacing: 12) {
                        // The taf's running list, its own block: drawn only when tafs cloud serves it (its switch on).
                        // tafs cloud's one line when it sends `handling_count`, a tap opening the full page; else the block,
                        // from a tafs cloud of before it.
                        if let line = state.handlingCount?.line, state.handlingCount?.open ?? 0 > 0 {
                            HandlingLine(line: line) { handlingPage = true }
                        } else if let handling = state.handling, !handling.isEmpty {
                            HandlingBlock(handling: handling)
                        }
                        // tafs cloud's word on a question that ran out and was over already; and the list it couldn't read, said
                        // here, where those questions are drawn, never as none.
                        if let note = model.ranOutNote {
                            Text(note).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        }
                        if model.ranOutUnread {
                            Text(Words.Common.couldNotReadWhy(what: Words.NeedsYou.RanOut.label, why: PlainError.words(status: 502)))
                                .scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                                .accessibilityIdentifier("chat.ran-out-unread")
                        }
                        if items.isEmpty && state.unsent.isEmpty {
                            // A trial with no Card of its own: never "It stays inside its Card", which isn't true of it. A trial
                            // with one: what its Card allows really happens, and a step that would ask isn't done and says so
                            // here (the owner's (A), 9 Dec), never "shows here too", since nothing waits on it.
                            Text(Self.emptyLine(trial: model.tafOfTrialChat(tafID).flatMap { model.openTrials[$0] },
                                                taf: taf?.name ?? Words.Chat.itLower))
                                .scaledFont(14).foregroundColor(Theme.dim)
                                .frame(maxWidth: .infinity).multilineTextAlignment(.center).padding(.vertical, 30)
                        }
                        // The answer streaming now starts at its first words in the items; the work
                        // block goes just before them, under the owner's message, so the answer streams
                        // below it and it folds in place when the run ends (the 845 test).
                        let firstWords = items.firstIndex { if case .streaming = $0 { return true }; return false }
                        ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                            if i == firstWords, let live = state.live {
                                LiveWork(live: live).id("work")
                            }
                            // A header where a day starts (row 44, C): Today, Yesterday, then the date.
                            if ChatTime.startsDay(items.map(\.at), at: i, calendar: AccountTime.calendar) {
                                ChatDayHeader(date: item.at)
                            }
                            Group {
                                switch item {
                                case .message(let m) where m.from == .owner && m.kind != .kickoff && m.door == nil:
                                    VStack(alignment: .trailing, spacing: 4) {
                                        ChatBubble(message: m, taf: taf)
                                            .contextMenu { askAgain(m.text) }
                                        // Written while a card waited: these words were its answer (`answers`).
                                        if m.answers != nil { AnsweredCardLine() }
                                        ChatSentTime(date: m.at)
                                    }
                                case .message(let m) where m.from == .said || m.from == .voice:
                                    // A call's turn: the person's or the voice's, marked as said in a call (docs/voice.md).
                                    VStack(alignment: m.from == .said ? .trailing : .leading, spacing: 4) {
                                        SpokenTurn(message: m)
                                        ChatSentTime(date: m.at)
                                    }
                                case .message(let m):
                                    VStack(alignment: .leading, spacing: 6) {
                                        // What it did before writing it, folded (kiff/tafs#285).
                                        if m.from == .taf, let work = m.work { WorkSummary(work: work) }
                                        // Where the run's result went: tafs cloud's line, above the taf's words.
                                        if let line = m.runLines.above { RunLine(text: line).accessibilityIdentifier("taf-delivered") }
                                        // The stored answer, apart from the one streaming, which the
                                        // same bubble draws under its own id (ChatPinUITests).
                                        if m.from == .taf {
                                            ChatBubble(message: m, taf: taf, fullWidth: true).accessibilityIdentifier("taf-message")
                                                .reportable(m, in: tafID, model: model, reporting: $reporting)
                                        } else {
                                            ChatBubble(message: m, taf: taf, fullWidth: false)
                                        }
                                        // What the run did, counted from the record: tafs cloud's line, under them.
                                        if let line = m.runLines.under { RunLine(text: line).accessibilityIdentifier("taf-counted") }
                                        // A connection its work asked for that was refused: tafs cloud's lines, never folded.
                                        if let refused = m.refusedLines { RefusedLines(refused: refused).accessibilityIdentifier("taf-refused") }
                                        ChatSentTime(date: m.at)
                                    }
                                case .held(let call):
                                    HeldCallCard(call: call, inChat: true)
                                        .onAppear { heldInView.insert(call.id) }
                                        .onDisappear { heldInView.remove(call.id) }
                                case .outcome(let entry):
                                    OutcomeLine(text: Self.outcomeText(entry), tone: Self.outcomeTone(entry.kind), mark: Self.outcomeMark(entry.kind))
                                case .streaming(_, let m):
                                    ChatBubble(message: m, taf: taf, fullWidth: true, steady: true)
                                case .knock(let knock):
                                    // Someone wrote through a door (docs/doors.md): the owner decides here.
                                    if let doors = model.doors(for: tafID) { KnockCard(knock: knock, taf: taf, doors: doors) }
                                case .askCoach(let card):
                                    AskCoachCardView(text: card.text, ask: model.mode == .kiff && model.mayUseCoach && model.manages(tafID)
                                                     ? { model.askCoachAbout(tafID, words: card.text) } : nil)
                                case .loopCard(let card):
                                    LoopCardView(card: card, taken: state.loopTaken.contains(card.id)) { value in
                                        Task { await model.answerLoopCard(tafID, card: card, value: value) }
                                    }
                                case .question(let card):
                                    TafQuestionCardView(card: card, taken: state.questionTaken.contains(card.id)) { value in
                                        Task { await model.answerTafQuestion(tafID, card: card, value: value) }
                                    }
                                case .result(let run):
                                    // What a run no person's chat started found: its card, replaced in place as the run goes on.
                                    if let card = TafsCloud.ResultCard(run) {
                                        ResultCardView(card: card, taf: model.cloudTaf(for: tafID)?.id ?? "")
                                    }
                                case .ranOut(let r):
                                    // A question that ran out, where it ran out: Do it now or Leave it (docs/api.md).
                                    RanOutCard(item: r)
                                }
                            }
                            .id(item.id)
                            .pinnedTop(item.id == pinned)
                        }
                        ForEach(state.unsent) { unsent in
                            UnsentBubble(message: unsent, words: unsent.text, busy: model.chatSending.contains(tafID),
                                         retry: { await model.retryChat(unsent, to: tafID) },
                                         discard: { model.discardUnsentChat(unsent, from: tafID) },
                                         edit: {
                                             if let words = model.editUnsentChat(unsent, from: tafID) { draft = words; typing = true }
                                         },
                                         taf: (tafID, taf?.name ?? Words.Knob.thisTaf))
                                .id(unsent.id.uuidString)
                                .pinnedTop(unsent.id.uuidString == pinned)
                        }
                        // The answer streaming now is in the items, in the order it came (kiff/tafs#206).
                        // Under it, what the taf is doing and thinking, and the steps it took
                        // (kiff/tafs#285); the dots while nothing streams yet.
                        if let live = state.live {
                            if firstWords == nil { LiveWork(live: live).id("work") }
                        } else if thinking {
                            TypingBubble(taf: taf, fullWidth: true).id("thinking")
                        }
                        // Written to the run while it goes, not read yet, as kiff/agents says (#64).
                        if let steering = state.steering, !steering.over {
                            ForEach(Array(steering.untaken.enumerated()), id: \.offset) { i, m in
                                VStack(alignment: .trailing, spacing: 4) {
                                    ChatBubble(message: TafsCloud.ChatMessage(at: m.at, from: .owner, text: m.text, session: "steered"), taf: nil)
                                        .opacity(0.8)
                                    Text(taf.map { steering.status == "PAUSED" ? Words.Chat.Steer.tafReadsPaused(taf: $0.name) : Words.Chat.Steer.tafReadsNext(taf: $0.name) } ?? (steering.status == "PAUSED" ? Words.Chat.Steer.itReadsPaused : Words.Chat.Steer.itReadsNext))
                                        .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                                }
                                .frame(maxWidth: .infinity, alignment: .trailing)
                                .accessibilityElement(children: .combine)
                                .id("steer|\(i)")
                                .pinnedTop("steer|\(i)" == pinned)
                            }
                        }
                        if !thinking { ended(taf) }
                        if let queued = state.queued {
                            // tafs cloud holds it, and sends it once the taf is done (docs/chat.md).
                            QueuedBubble(text: queued, who: taf?.name ?? Words.Chat.yourTaf)
                                .id("queued")
                                .pinnedTop(pinned == "queued")
                        }
                        // Written with no internet: here until it goes, in the order it was written (`WaitingMessage`).
                        ForEach(model.waiting(in: tafID)) { w in
                            WaitingBubble(text: w.text, dontSend: { model.dontSend(w.id) })
                                .id("waiting|\(w.id.uuidString)")
                        }
                        // Talk's room, above the end the chat scrolls to: at its newest, the last message ends above Talk,
                        // and only scrolled up does text pass under it (`design/voice-f-mockup`, "After the call").
                        // None during a call: Talk is hidden then, and the room would be an empty foot.
                        CallWatch(voice: model.voice) { voice in Color.clear.frame(height: voice.call == nil ? talkRoom : 0) }
                        Color.clear.frame(height: 1).id(Self.bottom)
                            .threadFoot()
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
                    .padding(.top, 12)
                    .padding(.bottom, pinned == nil ? 12 : 0)
                    // Room under a pinned message, so a short one reaches the top at once, not once
                    // the answer has grown below it (kiff/tafs#243): the screen less the turn it
                    // starts (the 845 test), so as the answer grows the room shrinks by as much, and
                    // nothing moves. It stays once the run ends, until the next message is pinned.
                    // Talk's room is inside the turn, above its foot, so a long answer's last line still ends clear of Talk.
                    if pinned != nil { Color.clear.frame(height: turn.room(viewport)) }
                }
                .coordinateSpace(name: PinnedTurn.space)
                .onPreferenceChange(PinnedTopKey.self) { turn.top = $0 }
                .onPreferenceChange(ThreadFootKey.self) { turn.foot = $0 }
                // A readable column on a wide screen (kiff/tafs#102): the owner's words and the
                // taf's sit together, not at the screen's far edges.
                .frame(maxWidth: Self.readable)
                .frame(maxWidth: .infinity)
            }
            .accessibilityIdentifier("chat-thread")
            // The taf's doors are read with its thread, so their knocks sit among the messages.
            .task(id: model.chats[tafID]?.count ?? 0) {
                if model.mode == .kiff, !model.doorsOffered.isEmpty { await model.doors(for: tafID)?.load() }
            }
            // What the pin is doing, for the UI test that keeps the 845 test from coming back.
            .accessibilityValue(pinState)
            .dismissesKeyboardInteractively()
            .background(GeometryReader { g in
                Color.clear.onAppear { viewport = g.size.height }.onChange(of: g.size.height) { height in
                    let shorter = height < viewport
                    viewport = height
                    // Shorter from below (a red line or a prompt under it): a thread at its newest stays there, so the last
                    // message's Edit and Retry never end up under Talk (the owner, on 1.3.7).
                    if shorter, pinned == nil, following || atBottom { proxy.scrollTo(Self.bottom, anchor: .bottom) }
                }
            })
            .simultaneousGesture(DragGesture().onChanged { drag in
                following = false
                touched = true
                if abs(drag.translation.height) > 24 { onScroll?(drag.translation.height < 0) }
            })
            .overlay(alignment: .bottom) {
                VStack(spacing: 8) {
                    // The held call waiting for the owner, when it's out of view.
                    if let waiting, !heldInView.contains(waiting.id) {
                        NeedsYouPill(text: Words.Chat.needsYou + waiting.proposed.summary) {
                            following = false
                            withMotion(.easeOut(duration: 0.25)) { proxy.scrollTo("k|" + AppModel.heldKey(waiting), anchor: .center) }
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
                // The thread as it is now, from the model: the `items` this closure captured can
                // be the body's before the change, without the message just sent, so the pin
                // waited for the next change, the answer, and landed at the run's end (the 845 test).
                let items = model.chatItems(tafID)
                if let p = pinned, p.hasPrefix("m|"), !ids.contains(p) {
                    if let words = pinnedWords,
                       let copy = items.last(where: { if case .message(let m) = $0 { return m.from == .owner && SetupThread.matchesSent(m.text, words) } else { return false } })?.id {
                        pinned = copy
                    } else {
                        // The pinned message is gone and nothing took its place: the chat goes to
                        // the latest rather than stay scrolled past the end of the thread, blank.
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
                // The thread changed under a pinned message (the run ended and tafs cloud's copy
                // took the place of the one shown while it worked, or the reload brought more or
                // fewer messages above it): it's put back at the top, unless the owner has scrolled.
                // Left where it was, the view could end past the thread's end, blank, with only the
                // down arrow (the 859 test).
                if pinned != nil {
                    repin(proxy)
                    return
                }
                if !following && !ids.isEmpty { unseen = true }
                land(proxy, items: ids, waiting: waiting)
                follow(proxy)
            }
            // Sending puts the keyboard down, and the screen grows as the pin scrolls: the pinned
            // message is put back at the top once it has (the 755 retest).
            .onChange(of: viewport) { _ in repin(proxy) }
            .onChange(of: thinking) { _ in follow(proxy) }
            .onChange(of: state.live) { _ in if following && pinned == nil { proxy.scrollTo(Self.bottom, anchor: .bottom) } }
            .onChange(of: state.queued) { _ in pinBubble(proxy) }
            .onChange(of: state.steering?.untaken.count) { _ in pinBubble(proxy) }
            .onChange(of: state.unsent) { unsent in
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
            // A call that ends lands the chat at its end (docs/voice.md): the words sent in the call are this chat's
            // messages, and the voice says the rest is in the chat, so the chat opens where that rest is.
            .onReceive(model.voice.$call.map { $0 == nil }.removeDuplicates().dropFirst()) { ended in
                guard ended else { return }
                pinned = nil
                pinText = nil
                following = true
                unseen = false
                withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
            }
            .onAppear { land(proxy, items: items.map(\.id), waiting: waiting) }
            // Back from another app, nothing is changed (the 845 test): taking the room under a
            // pinned message away left the view scrolled past the end of a shorter thread, blank,
            // until a reload. The pin and its room, sized to the turn, stay where they were.
        }
        // Back here after an approval made elsewhere: how many more need the person.
        .overlay(alignment: .top) { MoreNeedYouPill() }
    }

    private static let bottom = "bottom"

    /// The pin as laid out, in screenshots mode only: what ChatPinUITests reports on a failure.
    private var pinState: String {
        guard Screenshots.enabled else { return "" }
        let top = turn.top.map { String(Int($0)) } ?? "-"
        let foot = turn.foot.map { String(Int($0)) } ?? "-"
        let room = Int(turn.room(viewport))
        return "pinned \(pinned ?? "none"), turn \(top)…\(foot), room \(room), viewport \(Int(viewport)), following \(following), touched \(touched)"
    }

    /// The bubble of what the owner just sent, while the taf works: steering its run, or
    /// queued behind it. It goes to the top at once (kiff/tafs#138).
    private func pinBubble(_ proxy: ScrollViewProxy) {
        guard pinNext, let text = pinText else { return }
        let state = model.chatState(tafID)
        let id: String?
        if let queued = state.queued, SetupThread.matchesSent(queued, text) {
            id = "queued"
        } else if let untaken = state.steering?.untaken, let i = untaken.lastIndex(where: { SetupThread.matchesSent($0.text, text) }) {
            id = "steer|\(i)"
        } else {
            id = nil
        }
        guard let id else { return }
        pinNext = false
        pinned = id
        touched = false
        proxy.pinToTop(id, animated: true) { touched }
    }

    /// The pinned message back at the top, unless the owner has scrolled since.
    private func repin(_ proxy: ScrollViewProxy) {
        guard let pinned, !touched else { return }
        proxy.pinToTop(pinned, animated: false) { touched }
    }

    private func follow(_ proxy: ScrollViewProxy) {
        guard following, pinned == nil else { return }
        withMotion(.easeOut(duration: 0.2)) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
    }

    /// Opening the chat lands at the held call waiting for the owner, or at the latest.
    private func land(_ proxy: ScrollViewProxy, items: [String], waiting: HeldCall?) {
        // Only once the thread is in: landing on an empty chat would count as landed.
        guard !landed, !items.isEmpty else { return }
        landed = true
        // A card among the last few items is in view at the latest: it lands there, at the bottom,
        // which the lazy rows reach reliably. Centring a card near the end landed on rows not
        // laid out yet, blank, with the Needs you pill and the arrow over them (the 793 retest).
        let card = waiting.map { "k|" + AppModel.heldKey($0) }
        let nearEnd = card.flatMap { c in items.lastIndex(of: c) }.map { items.count - $0 <= 3 } ?? true
        if card != nil, !nearEnd { following = false }
        let (target, anchor): (String, UnitPoint) = nearEnd ? (Self.bottom, .bottom) : (card ?? Self.bottom, .center)
        landAgain(proxy, target, anchor)
    }

    /// Coming back to the app rebuilds the chat, and its lazy rows aren't laid out on the
    /// first pass, so one scroll lands nowhere and the chat opens at its top (kiff/tafs#138).
    /// It lands now and again once they're laid out, unless the owner has scrolled meanwhile.
    private func landAgain(_ proxy: ScrollViewProxy, _ target: String, _ anchor: UnitPoint) {
        proxy.scrollTo(target, anchor: anchor)
        // A long thread's rows are laid out over several passes: it lands again as they are,
        // so it opens at the latest and not part-way up (the 755 retest).
        for delay in [0.05, 0.3, 0.6, 1.0] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                if !touched { proxy.scrollTo(target, anchor: anchor) }
            }
        }
    }

    /// How the last run ended, when the owner should know: it failed part-way, with Retry.
    @ViewBuilder private func ended(_ taf: Taf?) -> some View {
        switch model.chatState(tafID).ended {
        case .failed?:
            HStack(spacing: 10) {
                Text(model.failedWords(tafID, taf: taf?.name ?? Words.Chat.theTaf))
                    .scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                Spacer()
                // Only where tafs cloud says it's safe to send the message again (`chatRetryLabel`).
                if let label = model.chatRetryLabel(tafID) {
                    Button(label) { Task { await model.retryChatRun(tafID) } }
                        .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                        .disabled(model.chatSending.contains(tafID))
                }
            }
            .padding(12)
            .background(Theme.no.opacity(0.10))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        // Stopped needs no line: the chat is simply ready again (the owner's call, 755 retest).
        case .stopped?, nil:
            // Stopped at its own cap, with no words: the chat says why (the 793 retest).
            if let stop = model.chatState(tafID).capped, let words = AppModel.capWords(stop, taf: taf?.name ?? Words.Chat.theTaf) {
                Text(words)
                    .scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12)
                    .background(Theme.amber.opacity(0.12))
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            }
        }
    }

    private var composer: some View {
        let key = tafID.uuidString
        let files = model.files(key)
        let ready = files.contains { $0.ref != nil }
        let uploading = model.filesUploading(key)
        let empty = draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !ready
        let thinking = model.chatThinking(tafID) && model.mode == .kiff
        // Files go with a message of their own, once the taf is done; and nothing goes while a file
        // is still going up, so a message never leaves one behind (kiff/tafs#209).
        let held = model.holdsSend(key, thinking: thinking)
        let name = model.taf(tafID)?.name ?? Words.Chat.yourTaf
        return VStack(spacing: 0) {
        FileTray(key: key)
        VStack(alignment: .leading, spacing: 4) {
            ChatField(title: thinking ? Words.Chat.writeNext : Words.Chat.messageTaf(taf: "\(name)"), text: draftBinding, cursor: { model.dictation.cursor = $0 })
                .accessibilityIdentifier("chat-field")
                .focused($typing)
                .scaledFont(16)
                .padding(.horizontal, 14).padding(.vertical, 10)
            HStack(alignment: .center, spacing: 10) {
                if model.filesTarget(key) != nil { AttachButton(key: key) }
                Spacer()
            // Speak instead of typing (kiff/tafs#208): the words wait in the box, unsent. Off and dimmed while a call holds
            // the microphone; typing stays on.
            CallWatch(voice: model.voice) { voice in
                MicButton(dictation: model.dictation, text: draftBinding)
                    .disabled(voice.call != nil)
                    .opacity(voice.call != nil ? 0.4 : 1)
            }
            if thinking && empty {
                // While the taf works, Send is Stop: its run is cancelled.
                Button { Task { await model.stopChat(tafID) } } label: {
                    Image(systemName: "stop.fill")
                        .scaledFont(14, weight: .bold)
                        .foregroundColor(Theme.onFill)
                        .frame(width: 40, height: 40)
                        .background(Theme.ink)
                        .clipShape(Circle())
                }
                .accessibilityLabel(Words.Chat.stop)
                .shortcut(.stop)
            } else {
                // While the taf works, what's written goes to its run, which reads it at its
                // next step; or, behind a queued message, waits for it to be done.
                Button { send() } label: {
                    Image(systemName: "arrow.up")
                        .scaledFont(16, weight: .bold)
                        .foregroundColor(.white)
                        .frame(width: 40, height: 40)
                        .background(Theme.brand)
                        .clipShape(Circle())
                        .opacity(empty || held ? 0.4 : 1)
                }
                .disabled(empty || held)
                .accessibilityIdentifier("chat-send")
                .shortcut(.send)
                .accessibilityLabel(held ? (model.failedFileWords(key) ?? (uploading ? Words.Chat.sendOnceFilesUp : Words.Chat.sendFilesOnceDone(taf: "\(name)")))
                                    : thinking ? Words.Chat.sendWhileWorks(taf: "\(name)") : Words.Common.send)
            }
            if Screenshots.sampleReplyStepped {
                // For the UI test only: the sample taf goes to its next part when the test has seen the one before.
                Button { model.sampleNextStep() } label: {
                    Image(systemName: "forward.frame").frame(width: 40, height: 40)
                }
                .accessibilityIdentifier("sample-next")
            }
        }
            }.padding(.horizontal, 8).padding(.bottom, 8)
        .background(Theme.panel)
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Theme.line))
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .padding(.horizontal, 12).padding(.vertical, 10)
        }
        .frame(maxWidth: Self.readable)
        .frame(maxWidth: .infinity)
        .barBackground()
        // Leaving the chat stops dictating, so its words never land in another chat's box.
        .onDisappear { model.dictation.stop() }
    }

    /// The chat's widest column: about 75 characters of text.
    static let readable: CGFloat = 720

    /// A sent message's menu (kiff/tafs#285): send it again, change it first, or copy it.
    @ViewBuilder private func askAgain(_ text: String) -> some View {
        // Its words only: files picked for the next message stay in the tray (kiff/tafs#209).
        Button { draft = text; send(files: false) } label: { Label(Words.Chat.sendAgain, systemImage: "arrow.clockwise") }
        Button { draft = text; typing = true } label: { Label(Words.Chat.editAndSend, systemImage: "pencil") }
        Button { Clipboard.copy(text) } label: { Label(Words.Common.copy, systemImage: "doc.on.doc") }
    }

    /// Sends what's in the box; with `files`, the tray's ready files go with it.
    private func send(files withFiles: Bool = true) {
        // Sending stops dictating: what was heard goes with it, as it stands in the box.
        model.dictation.stop()
        let text = draft
        draft = ""
        // A sent message goes to the top of the view and stays (kiff/tafs#138): the reply,
        // and a card with it, fill the space below without the view moving, even while the
        // taf is still at work.
        pinNext = true
        // The earlier message's pin goes now: the keyboard going down re-pins, and it scrolled
        // back to the earlier message instead of up to this one (the 789 retest).
        pinned = nil
        touched = false
        // As the model keeps it: trimmed.
        pinText = text.trimmingCharacters(in: .whitespacesAndNewlines)
        sentBefore = Set(model.chatItems(tafID).map(\.id))
        following = false
        Haptics.tap()
        // The keyboard goes down once it's sent (kiff/tafs#138, the owner's call, which
        // reverses #102): the reply and its card get the screen.
        typing = false
        let key = tafID.uuidString
        let files = withFiles ? model.takeFiles(key) : []
        Task {
            if !(await model.submitChat(text, to: tafID, files: files.compactMap(\.ref))) {
                model.giveBackTafDraft(text, to: tafID)
                model.putBackFiles(files, key)
            }
        }
    }
}

/// A refused connection's lines, each as tafs cloud wrote it: the step's in the failure
/// colour, then why and what to do next (docs/chat.md).
struct RefusedLines: View {
    let refused: TafsCloud.ChatMessage.Refused

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(refused.words).scaledFont(13, weight: .medium, relativeTo: .footnote).foregroundColor(Theme.no)
            if let why = refused.why { Text(why).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft) }
            Text(refused.next).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
        .accessibilityElement(children: .combine)
    }
}

/// One of tafs cloud's lines about a run, beside the taf's own words: small and secondary, drawn
/// as written. The app adds no word of its own and counts nothing.
struct RunLine: View {
    let text: String

    var body: some View {
        Text(text)
            .scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .textSelection(.enabled)
    }
}

/// One message. The taf's on the left with its avatar; the owner's on the right in the
/// mascot's colours. A run's kickoff shows as a small note, not a bubble.
struct ChatBubble: View {
    let message: TafsCloud.ChatMessage
    let taf: Taf?
    /// How much of the taf's message shows, while it is revealed; nil shows it all.
    var visible: Int? = nil
    /// The taf's words full width, with no bubble, as Setup's are (#58).
    var fullWidth = false
    /// Words streaming in: shown at an even pace, with formatting still open closed (kiff/tafs#285).
    var steady = false
    /// Coach's answer still arriving: a clean https link in it asks before opening, with the live line (`PageLinks.Ask.live`).
    var live = false

    var body: some View {
        Group {
            if let door = message.door, message.kind != .kickoff {
                // A door's message, or its answer: marked with where it came from and how it went back.
                VStack(alignment: message.from == .owner ? .trailing : .leading, spacing: 4) {
                    if message.from == .owner { DoorStamp(mark: door, fromOwner: true) }
                    bubble
                    if message.from == .taf { DoorStamp(mark: door, fromOwner: false) }
                }
            } else {
                bubble
            }
        }
        // An answer's link that won't open says so; one from a page turn, or in Coach's answer still arriving, shows its
        // whole address first, then Open or Cancel (`PageLinks`). The owner's own words open their links as before.
        .modifier(PageLinkGuard(answer: message.from != .owner, pageTurn: message.pageTurn, live: live, taf: taf != nil))
    }

    @ViewBuilder
    private var bubble: some View {
        if message.kind == .kickoff {
            Text(Words.Chat.runStartedWith(time: "\(message.at.shortTime)", text: "\(message.text)"))
                .scaledFont(12).foregroundColor(Theme.dim).lineLimit(2)
                .frame(maxWidth: .infinity).multilineTextAlignment(.center).padding(.vertical, 4)
        } else if message.from == .owner {
            HStack {
                Spacer(minLength: 48)
                VStack(alignment: .trailing, spacing: 6) {
                    // The files sent with it (kiff/tafs#209), each opening full size.
                    if !message.attachments.isEmpty {
                        MessageFiles(files: message.attachments, key: taf?.id.uuidString ?? AppModel.setupFiles, sentAt: message.at)
                            .opacity(message.session == "pending" ? 0.7 : 1)
                    }
                    if !message.text.isEmpty {
                        Text(message.text)
                            .accessibilityIdentifier("owner-message")
                            .scaledFont(15).foregroundColor(.white)
                            .padding(.horizontal, 14).padding(.vertical, 10)
                            .background(Theme.brand)
                            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                            .opacity(message.session == "pending" ? 0.7 : 1)
                            // Copied from its menu, with Send again and Edit (kiff/tafs#285), where the chat
                            // gives one; selectable elsewhere.
                            .textSelection(.enabled)
                    }
                }
            }
        } else if fullWidth {
            // Full width, with no bubble, as Claude and ChatGPT write (#58).
            Group {
                if steady { SteadyMarkdown(text: message.text, size: 16, answer: true) } else { MarkdownText(message.text, visible: visible, size: 16, answer: true) }
            }
                .foregroundColor(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 2)
                .textSelection(.enabled)
        } else {
            HStack(alignment: .bottom, spacing: 8) {
                if let taf { TafAvatar(taf: taf, size: 28) } else { Mascot(size: 28) }
                // The taf writes Markdown: drawn as formatted text, never as symbols (#58).
                MarkdownText(message.text, visible: visible, answer: true)
                    .foregroundColor(Theme.ink)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Theme.panel)
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.line))
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .textSelection(.enabled)
                Spacer(minLength: 48)
            }
        }
    }
}

/// The taf is working on an answer.
struct TypingBubble: View {
    let taf: Taf?
    var fullWidth = false

    var body: some View {
        if fullWidth {
            // The dots sit where the words will, with no bubble.
            dots.padding(.vertical, 8).frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement().accessibilityLabel(Words.Chat.answering)
        } else {
            bubble
        }
    }

    private var dots: some View {
        TimelineView(.animation) { context in
            let phase = context.date.timeIntervalSinceReferenceDate * 4
            HStack(spacing: 5) {
                ForEach(0..<3, id: \.self) { i in
                    Circle().fill(Theme.dim).frame(width: 7, height: 7)
                        .opacity(0.35 + 0.65 * max(0, sin(phase - Double(i) * 0.9)))
                }
            }
        }
    }

    private var bubble: some View {
        HStack(alignment: .bottom, spacing: 8) {
            if let taf { TafAvatar(taf: taf, size: 28) } else { Mascot(size: 28) }
            dots
            .padding(.horizontal, 14).padding(.vertical, 14)
            .background(Theme.panel)
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.line))
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            Spacer()
        }
        .accessibilityLabel(Words.Chat.tafIsAnswering(taf: taf?.name ?? Words.Chat.theTaf))
    }
}

extension TafChatView {
    /// A call the owner answered, in the chat: what became of it (kiff/tafs#115).
    static func outcomeText(_ entry: RecordEntry) -> String {
        switch entry.kind {
        // Why, as the Record says it: a vendor's refusal still counts (kiff/tafs#206 6.13).
        case .notDone: return Words.Chat.Outcome.notDone(title: entry.title, detail: entry.detail)
        case .sending: return Words.Chat.Outcome.sending(title: "\(entry.title)")
        case .unknown: return Words.Chat.Outcome.unknown(title: "\(entry.title)")
        // KIFF's own record of a held call, after a restart: what the owner decided (kiff/tafs#138).
        // The phone's own line is shown as it is; KIFF's, titled by the action, gets the outcome.
        case .refused where entry.byYou != true: return Words.Chat.Outcome.refused(title: entry.title)
        // "By you" only when KIFF says the reader answered it (`answer.you`); anyone else's, or one
        // KIFF doesn't say, reads as approved.
        case .approved where entry.byYou != true:
            return entry.answer?.you == true ? Words.Chat.Outcome.approved(title: entry.title) : Words.Chat.Outcome.approvedDone(title: entry.title)
        default: return entry.title
        }
    }

    static func outcomeTone(_ kind: RecordEntry.Kind) -> Color {
        switch kind {
        case .approved: return Theme.ok
        case .notDone: return Theme.no
        case .sending, .unknown: return Theme.amber
        default: return Theme.dim
        }
    }

    static func outcomeMark(_ kind: RecordEntry.Kind) -> String {
        switch kind {
        case .approved: return "checkmark.circle.fill"
        case .sending: return "clock.fill"
        case .unknown: return "questionmark.circle.fill"
        default: return "xmark.circle.fill"
        }
    }
}

extension ScrollViewProxy {
    /// Puts a pinned message at the top of a chat (kiff/tafs#138). The space under a pinned
    /// message is laid out only once `pinned` is set, so a scroll in that same pass clamped
    /// to the old bottom and left the view in the empty space under it: the whole chat went
    /// white (the owner's iPad, 21 Oct). It scrolls on the next pass, once that space is
    /// there, and again as the lazy rows settle, unless the owner has scrolled meanwhile.
    @MainActor func pinToTop<ID: Hashable>(_ id: ID, animated: Bool, touched: @escaping () -> Bool) {
        DispatchQueue.main.async {
            if animated {
                withMotion(.easeOut(duration: 0.25)) { self.scrollTo(id, anchor: .top) }
            } else {
                self.scrollTo(id, anchor: .top)
            }
            for delay in [0.1, 0.35, 0.7] {
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                    if !touched() { self.scrollTo(id, anchor: .top) }
                }
            }
        }
    }
}

/// Where a pinned message's turn sits in a chat's thread (the 845 test): its top and the
/// thread's foot, as laid out, in the thread's own space.
struct PinnedTurn: Equatable {
    static let space = "thread"
    var top: CGFloat?
    var foot: CGFloat?

    /// The room under the turn: the screen less the turn, so the pinned message sits at the top
    /// and the answer grows into the room. A whole screen until the turn is measured.
    func room(_ viewport: CGFloat) -> CGFloat {
        guard let top, let foot, foot >= top else { return max(0, viewport) }
        return max(0, viewport - (foot - top))
    }
}

struct PinnedTopKey: PreferenceKey {
    static let defaultValue: CGFloat? = nil
    static func reduce(value: inout CGFloat?, nextValue: () -> CGFloat?) { value = nextValue() ?? value }
}

struct ThreadFootKey: PreferenceKey {
    static let defaultValue: CGFloat? = nil
    static func reduce(value: inout CGFloat?, nextValue: () -> CGFloat?) { value = nextValue() ?? value }
}

extension View {
    /// Reports this row's top while it's the pinned message.
    func pinnedTop(_ pinned: Bool) -> some View {
        background(GeometryReader { g in
            Color.clear.preference(key: PinnedTopKey.self, value: pinned ? g.frame(in: .named(PinnedTurn.space)).minY : nil)
        })
    }

    /// Reports where the thread's rows end.
    func threadFoot() -> some View {
        background(GeometryReader { g in
            Color.clear.preference(key: ThreadFootKey.self, value: g.frame(in: .named(PinnedTurn.space)).maxY)
        })
    }
}

/// Under an owner's message written while a card waited: their words were the card's answer.
struct AnsweredCardLine: View {
    var body: some View {
        Text(Words.Chat.answeredCardAbove).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
            .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

/// A taf's card handing a setting to Coach (kiff/tafs#476, gap 15): the owner's request in the
/// taf's words, and Ask Coach, which opens Coach on this taf with them in the box to send, as
/// written or changed. Nothing is sent. Someone who can't change the taf reads it alone.
/// The loop card (docs/chat.md): a run that read page after page of one list asks whether to read on. tafs cloud's words, as
/// sent: its title, its line, and its two answers (Read on, Stop here). Once answered, or tapped here, it says how and offers
/// nothing more.
struct LoopCardView: View {
    let card: TafsCloud.LoopCard
    let taken: Bool
    let answer: (String) -> Void

    /// What an answered card says: tafs cloud's words for the answer, else "Answered.", so an answered card never shows
    /// nothing where its buttons were.
    static func answeredLine(_ words: String) -> String {
        let said = words.trimmingCharacters(in: .whitespacesAndNewlines)
        return said.isEmpty ? Words.Coach.answered : said
    }

    var body: some View {
        Panel {
            if !card.title.isEmpty {
                Text(card.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if !card.text.isEmpty {
                Text(card.text).scaledFont(14).foregroundColor(Theme.soft)
                    .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
            }
            if let answered = card.answered {
                Text(Self.answeredLine(answered)).scaledFont(13).foregroundColor(Theme.dim)
            } else {
                ForEach(Array(card.options.enumerated()), id: \.offset) { i, option in
                    if i == 0 {
                        Button(option.label) { answer(option.value) }.buttonStyle(PrimaryButtonStyle()).disabled(taken)
                    } else {
                        Button(option.label) { answer(option.value) }.buttonStyle(OutlineButtonStyle()).disabled(taken)
                    }
                }
            }
        }
    }
}

/// A taf's own question to the person its run acts for (`ask_owner`, docs/chat.md › A taf's question), as Android's
/// `AskOwnerCard`: the taf's words, then one button per choice with the taf's own label. With no choices, the reply typed in
/// this chat answers it. Answered, it says how and offers nothing more.
struct TafQuestionCardView: View {
    let card: TafsCloud.TafQuestionCard
    let taken: Bool
    let answer: (String) -> Void

    var body: some View {
        Panel(stroke: Theme.amber.opacity(0.45)) {
            Text(card.text).scaledFont(15).foregroundColor(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
            if let answered = card.answered {
                Text(LoopCardView.answeredLine(answered)).scaledFont(13).foregroundColor(Theme.dim)
            } else {
                ForEach(Array(card.options.enumerated()), id: \.offset) { _, option in
                    Button(option.label) { answer(option.value) }.buttonStyle(OutlineButtonStyle()).disabled(taken)
                        .accessibilityIdentifier("taf-question.option." + option.value)
                }
            }
        }
        .accessibilityIdentifier("taf-question." + card.id)
    }
}

struct AskCoachCardView: View {
    /// Its button, the same as Android's.
    static var askWord: String { Words.Coach.ask }
    let text: String
    let ask: (() -> Void)?
    var body: some View {
        Panel {
            Text(text).scaledFont(15).foregroundColor(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
            if let ask {
                Button(Self.askWord, action: ask).buttonStyle(OutlineButtonStyle())
            }
        }
    }
}

/// What the chat draws from its call. The chat watches the app's model, and a call's changes are the calls' own (`VoiceCalls`, not
/// passed on by the model), so what follows them is drawn in here, where they're watched: making the call small, or its end, then
/// shows at once, never at the chat's next redraw.
struct CallWatch<Content: View>: View {
    @ObservedObject var voice: VoiceCalls
    @ViewBuilder let content: (VoiceCalls) -> Content

    var body: some View { content(voice) }
}
