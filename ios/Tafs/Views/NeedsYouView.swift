import SwiftUI

/// A computer this phone added asks it to sign an act (design/add-this-mac.md), as on Android; and, when they couldn't be read,
/// that said with Try again, so a computer's request is never left unseen in silence. The first thing inside the scroll of
/// whichever screen the Needs you tab shows (the brief, or Needs you's list, opened from the brief too), so a request runs
/// out under no brief, and a tall one scrolls with its page, its Approve always within reach.
struct ComputerAsks: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        // Nothing at all with no request, so a screen that starts with it keeps its own first line where it was.
        if !model.asks.isEmpty || model.asksUnread {
            VStack(alignment: .leading, spacing: 14) {
                // What came of the last "This wasn't me", once its ask has left the list.
                if let outcome = model.notMeOutcome {
                    Text(outcome).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("ask.not-me-outcome")
                }
                ForEach(model.asks) { ask in ComputerAskCard(ask: ask).id("ask|" + ask.id) }
                if model.asksUnread {
                    Panel(stroke: Theme.amber.opacity(0.4)) {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(Words.NeedsYou.asksUnread).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                            Button(Words.Common.tryAgain) { Task { await model.loadAsks() } }
                                .buttonStyle(OutlineButtonStyle())
                                .accessibilityIdentifier("needs-you.asks-unread.again")
                        }
                    }
                    .accessibilityIdentifier("needs-you.asks-unread")
                }
            }
            .accessibilityIdentifier("needs-you.asks")
        }
    }
}

/// How far a list is read. An empty one says "nothing" only once it was.
enum ListRead {
    case reading, unread, read

    /// What an empty list says in place of "nothing"; nil once it's read.
    var words: String? {
        switch self {
        case .reading: return Words.Common.loading
        case .unread: return Words.Home.couldntLoadFromKiff
        case .read: return nil
        }
    }
}

/// In an empty list's place until it's read: that it's being read, or that it couldn't be, with Try again.
struct NotRead: View {
    @EnvironmentObject private var model: AppModel
    let list: ListRead

    var body: some View {
        if let words = list.words {
            Panel {
                Text(words).scaledFont(15, weight: .semibold).foregroundColor(list == .reading ? Theme.dim : Theme.ink)
                if list == .unread {
                    Button(Words.Common.tryAgain) { Task { await model.refresh() } }
                        .buttonStyle(OutlineButtonStyle())
                        .accessibilityIdentifier("list.unread.again")
                }
            }
        }
    }
}

extension View {
    /// A computer's requests read as the screen opens, and every 30 seconds while it's open, as Android does: a request lives
    /// five minutes, and somebody is looking at this page for it. On the screen, never on `ComputerAsks`, which draws nothing
    /// with no request, and a view that draws nothing never starts its task.
    func readsComputerAsks(_ model: AppModel) -> some View {
        task {
            while !Task.isCancelled {
                await model.loadAsks()
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            }
        }
    }
}

struct NeedsYouView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ScrollViewReader { reader in
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ComputerAsks()
                Text(Words.NeedsYou.title).scaledFont(34, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                if model.mode == .kiff, model.sessionHasKey, model.canAnswerHolds != false, model.alertsReady != true {
                    AlertsCard()
                }
                // Coach's Set all aside, tafs cloud's, above the list: only with two or more, and one ask that names the count.
                if let clear = model.setAllAside { SetAllAsideButton(clear: clear) }
                // Every card that waits, in one list, in Home's one order (`needs_you_order`), newest first; with none from Home, in
                // the page's own order, as before (`NeedsYouOrder.arrange`, as the Mac, Windows and Android draw it).
                ForEach(parts) { part($0) }
                // Questions that ran out, of the last week (docs/api.md): nothing was done; Do it now or Leave it. tafs cloud's word
                // on one that was over already stands above them; a list it couldn't read says so, never none.
                if let note = model.ranOutNote {
                    Text(note).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                }
                ForEach(model.ranOut) { r in RanOutCard(item: r).id("ran-out|" + r.id) }
                if model.ranOutUnread {
                    Panel {
                        Text(Words.Common.couldNotReadWhy(what: Words.NeedsYou.RanOut.label, why: PlainError.words(status: 502)))
                            .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityIdentifier("needs-you.ran-out-unread")
                }
                // A reply its taf wrote that waits for the owner to send it (its row is in the list above); a knock waits on nothing of
                // the owner's: it stays on the door's light and in its doors (`Taf.waitsInNeedsYou`).
                let replying = model.tafs.filter(\.waitsInNeedsYou)
                // A held call that couldn't be read still waits: never "Nothing is waiting" while one does, nor before the
                // held calls are read, whatever else is listed above.
                if model.heldRead != .read {
                    NotRead(list: model.heldRead)
                } else if model.held.isEmpty && model.heldUnread == 0 && replying.isEmpty && model.unproven.isEmpty && model.cardUnitExceptions.isEmpty && model.yourSteps.isEmpty && model.asks.isEmpty && !model.asksUnread && model.signInNeeds.isEmpty && model.reconnects.isEmpty && model.ranOut.isEmpty && !model.ranOutUnread && model.coachWaiting.isEmpty && model.repliesWaiting.isEmpty && model.homeRead == .read {
                    // Board 6, nothing waiting (docs/ios-app.md › Illustrations), above its words.
                    Illustration.nothingWaiting.frame(maxWidth: .infinity)
                    Panel {
                        Text(Words.NeedsYou.nothingWaiting).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                        Text(Words.NeedsYou.emptyHint)
                            .scaledFont(14).foregroundColor(Theme.soft)
                    }
                } else if model.homeRead != .read && model.held.isEmpty && model.heldUnread == 0 && replying.isEmpty && model.unproven.isEmpty && model.cardUnitExceptions.isEmpty && model.yourSteps.isEmpty && model.asks.isEmpty && !model.asksUnread && model.signInNeeds.isEmpty && model.reconnects.isEmpty && model.ranOut.isEmpty && !model.ranOutUnread && model.coachWaiting.isEmpty && model.repliesWaiting.isEmpty {
                    // Home's parts (steps, sign-ins, replies) aren't read yet: not yet, or couldn't load, never "nothing".
                    NotRead(list: model.homeRead)
                }
                // Held calls KIFF listed that this app couldn't read: they still wait, and nothing goes ahead without the
                // owner, so the count is said, even when nothing else is shown.
                if model.heldUnread > 0 {
                    Panel(stroke: Theme.amber.opacity(0.4)) {
                        Text(Words.NeedsYou.heldUnread(count: model.heldUnread))
                            .scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityIdentifier("needs-you.held-unread")
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .pageColumn(PageWidth.reading)
        }
        // A hold opened from its notification is brought into view (kiff/tafs#210).
        .onChange(of: model.requestedHold) { request in scroll(to: request, reader) }
        .onChange(of: model.held) { _ in scroll(to: model.requestedHold, reader) }
        .onChange(of: model.cardUnitExceptions) { _ in scroll(to: model.requestedHold, reader) }
        // A step opened from its notification too, once Home has listed it.
        .onChange(of: model.requestedStep) { _ in scroll(toStep: reader) }
        .onChange(of: model.yourSteps) { _ in scroll(toStep: reader) }
        .onAppear { scroll(to: model.requestedHold, reader); scroll(toStep: reader) }
        }
        .refreshable {
            await model.refresh()
            await model.loadUnproven()
            await model.loadAsks()
        }
        // Opened, it reads KIFF's held calls again, as a pull does: a hold that came while the app was open, with no
        // alert delivered, shows here.
        .task {
            await model.refresh()
            await model.loadUnproven()
        }
        .readsComputerAsks(model)
        .screenBackground()
    }

    /// One card that waits, by its kind.
    enum Part: Identifiable {
        case step(TafsCloud.YourStep), coach(TafsCloud.CoachWaiting), reply(TafsCloud.ReplyWaiting), signIn(SignInNeed)
        case reconnect(Reconnect), unproven(KIFFClient.Unproven), cardUnit(TafsCloud.CardUnitException), held(HeldCall), replying(Taf)

        var id: String {
            switch self {
            case .step(let s): return "step|" + s.id
            case .coach(let c): return "coach|" + c.id
            case .reply(let r): return "reply|" + r.id
            case .signIn(let n): return "sign_in|" + n.id
            case .reconnect(let r): return "reconnect|" + r.id
            case .unproven(let u): return "unproven|" + u.proposal
            case .cardUnit(let a): return "card_unit|" + a.id
            case .held(let h): return "held|" + h.id.uuidString
            case .replying(let t): return "replying|" + t.id.uuidString
            }
        }

        /// Where Home's order names it (tafs cloud's lists and ids); none for what the order doesn't name.
        var refs: [NeedsYouRef] {
            switch self {
            case .step(let s): return [NeedsYouRef(list: "your_steps", id: s.handoff)]
            case .coach(let c): return [NeedsYouRef(list: "coach_waiting", id: c.session)]
            case .reply(let r): return [NeedsYouRef(list: "replies_waiting", id: r.run)]
            case .signIn(let n): return [NeedsYouRef(list: "sign_ins", id: n.orderID)]
            case .reconnect(let r): return [NeedsYouRef(list: "reconnects", id: r.id)]
            case .unproven: return []
            case .cardUnit(let a): return [NeedsYouRef(list: "card_unit_exceptions", id: a.id)]
            case .held(let h): return h.kiffID.map { [NeedsYouRef(list: NeedsYouOrder.kiffHeld, id: $0)] } ?? []
            // A taf's held-reply row stands for each of its held replies, by its run: placed at the first the order names.
            case .replying(let t): return (t.doors ?? []).compactMap(\.replyRun).map { NeedsYouRef(list: "doors", id: $0) }
            }
        }

        /// KIFF's own and the newest, drawn first when the order doesn't name it yet: "Did this happen?", and a held call.
        var newest: Bool {
            switch self {
            case .unproven, .held: return true
            default: return false
            }
        }
    }

    /// Every card that waits, in the page's own order (steps, Coach, the taf's questions, sign-ins, what to sign in to again,
    /// "Did this happen?", currency requests, KIFF's held calls once read, the doors' held replies), put in Home's order where it
    /// sends one.
    private var parts: [Part] {
        var drawn: [Part] = model.yourSteps.map(Part.step) + model.coachWaiting.map(Part.coach) + model.repliesWaiting.map(Part.reply)
        drawn += model.signInNeeds.map(Part.signIn) + model.reconnects.map(Part.reconnect) + model.unproven.map(Part.unproven)
        drawn += model.cardUnitExceptions.map(Part.cardUnit)
        if model.heldRead == .read { drawn += model.held.map(Part.held) }
        drawn += model.tafs.filter(\.waitsInNeedsYou).map(Part.replying)
        return NeedsYouOrder.arrange(model.needsYouOrder, drawn.map { (refs: $0.refs, newest: $0.newest, item: $0) })
    }

    @ViewBuilder private func part(_ p: Part) -> some View {
        switch p {
        case .step(let s): YourStepCard(step: s).id(s.id)
        case .coach(let c): CoachWaitingCard(waiting: c).id(c.id)
        case .reply(let r): ReplyWaitingCard(waiting: r).id("reply|" + r.id)
        case .signIn(let n): SignInNeedCard(need: n).id(n.id)
        case .reconnect(let r): ReconnectCard(reconnect: r).id("reconnect|" + r.id)
        case .unproven(let u): DidThisHappenCard(call: u)
        case .cardUnit(let a): CardUnitExceptionPanel(ask: a).id(a.id)
        case .held(let h): HeldCallCard(call: h).id(h.id)
        case .replying(let t): HeldReplyRow(taf: t)
        }
    }

    private func scroll(toStep reader: ScrollViewProxy) {
        guard let handoff = model.requestedStep, model.yourSteps.contains(where: { $0.handoff == handoff }) else { return }
        withMotion { reader.scrollTo(handoff, anchor: .top) }
        model.requestedStep = nil
    }

    private func scroll(to request: AppModel.HoldRequest?, _ reader: ScrollViewProxy) {
        guard let request else { return }
        if let call = model.held.first(where: { $0.kiffID == request.kiffID }) { withMotion { reader.scrollTo(call.id, anchor: .top) } }
        else if let exception = model.cardUnitExceptions.first(where: { $0.id == request.kiffID }) { withMotion { reader.scrollTo(exception.id, anchor: .top) } }
    }
}

/// "Did this happen?" (A5): a money call whose outcome KIFF can't prove, its answer lost or
/// refused with nothing proving no effect, or one of the first outcomes of a money operation
/// on probation. The owner says: No gives the Card its room back,
/// Yes keeps it counted. Signed like an approval; the first answer stands.
struct DidThisHappenCard: View {
    @EnvironmentObject private var model: AppModel
    let call: KIFFClient.Unproven
    @State private var sending = false

    var body: some View {
        Panel(stroke: Theme.amber.opacity(0.4)) {
            VStack(alignment: .leading, spacing: 10) {
                Text(Words.Record.DidThisHappen.title).scaledFont(13, weight: .semibold, relativeTo: .footnote).foregroundColor(Theme.amberText)
                // KIFF's own words for the call and for why it asks, as they are; before KIFF
                // sent them, its title and amount.
                Text(call.words ?? call.title).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                if call.words == nil, let money = call.money {
                    Text(money.formatted).scaledFont(15).foregroundColor(Theme.ink)
                }
                if let why = call.statusWords {
                    Text(why).scaledFont(13, relativeTo: .footnote).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                }
                if model.mayAnswerHolds {
                    // One gate for both answers: when the device can't approve, its words and
                    // buttons show once, at full width, not once per answer. The line about No
                    // goes with the buttons: without them it names a button that isn't there.
                    ApprovalGate {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(spacing: 10) {
                                Button(Words.Record.DidThisHappen.no) { answer(false) }.buttonStyle(OutlineButtonStyle())
                                Button(Words.Record.DidThisHappen.yes) { answer(true) }.buttonStyle(PrimaryButtonStyle())
                            }
                            .disabled(sending)
                            Text(Words.NeedsYou.noGivesCardRoomBack(biometry: "\(Biometry.name)"))
                                .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
        }
        .accessibilityIdentifier("happened.\(call.proposal)")
    }

    private func answer(_ happened: Bool) {
        sending = true
        Task {
            _ = await model.answerHappened(call, happened: happened)
            sending = false
        }
    }
}

struct HeldCallCard: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.layoutDirection) private var direction
    let call: HeldCall
    /// In the chat that asked, or on its taf's own page: an approval here stays here. On Needs you, it goes back to that chat.
    var inChat = false
    @State private var sending = false
    /// A purchase's lines, opened with Show more: closed each time the card is drawn (Thune).
    @State private var purchaseOpen = false
    /// Coach's install, its switch begun, while its Card is read (kiff/tafs#206).
    @State private var installing: AppModel.CoachInstall?
    /// Change's sheet, on a held mail send.
    @State private var changing = false
    @Environment(\.openURL) private var openURL
    /// At the accessibility text sizes the choices stack, so every one, Refuse included, stays in the card (book page 3).
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    /// Whether the card leads with money: KIFF's amount, its "couldn't read the amount" line, or the proposed amount. Then the
    /// summary under it names the action; without one, the summary leads, at an action's size (book page 3), so an
    /// identifier never reads as supporting text. The same branches as the amount itself, below.
    private var leadsWithMoney: Bool {
        if let moves = call.moves, moves.read, moves.text != nil { return true }
        if call.moves?.read == false { return true }
        return call.proposed.amount != nil
    }

    /// Approve, extra room, next steps and Refuse, while the call can still be answered.
    /// refuseOnly: KIFF takes this person's refusal but not their approval (they asked for
    /// the call): Refuse and the next steps stay, approving and extra room go.
    @ViewBuilder private func answers(refuseOnly: Bool) -> some View {
        if !model.mayAnswerHolds {
            // A viewer uses the taf but doesn't answer for the account (the 870 test).
            Text(Words.NeedsYou.someoneAnswers)
                .scaledFont(13).foregroundColor(Theme.soft)
                .fixedSize(horizontal: false, vertical: true)
        } else if model.canAnswer(call) {
            if refuseOnly {
                if !call.approvableOnce, model.mayImproveInCoach(call.tafID) {
                    Button {
                        model.improveTaf(call.tafID)
                        model.coachOpen = true
                    } label: {
                        Label(Words.NeedsYou.changeLimit, systemImage: "sparkle")
                    }
                    .buttonStyle(OutlineButtonStyle())
                    .disabled(sending)
                }
            } else if call.partlyRead == true {
                // Something the owner must see didn't read: never approved here, Refuse only, below.
                Text(Words.NeedsYou.heldUnreadable)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("held.unreadable")
            } else if model.holderName(call.tafID) == nil {
                // Its taf isn't named here ("A taf"): a yes to nobody its person can tell, so Refuse only, below, until the name
                // is read, the rule on every app.
                Text(Words.NeedsYou.heldUnnamed)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("held.unnamed")
            } else if model.showsApprovalKeyLost, call.kiffID != nil {
                // Approving or extra room would fail: the way out instead. Refuse stays below.
                ApprovalKeyLostLine()
            } else if call.purchaseUnreadable == true {
                // A purchase this app can't read is never approved here: Refuse only, below, when its case reads.
                EmptyView()
            } else if call.needsRelease == true {
                // A sign-in fill takes a release this app can't make yet: never an allowing answer without it.
                Text(Words.Chrome.releaseUnreadable)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
            } else if call.heldInstall == true, call.install == nil {
                // A held install that isn't Coach's read whole (another agent's, or arguments that don't read): it's
                // installed from its taf's card, never approved here.
                Text(Words.NeedsYou.installFromCard)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
            } else if call.approvableOnce {
                ApprovalGate {
                    Button {
                        if call.install != nil { install() } else { send(.approveOnce) }
                    } label: {
                        Label(call.install == nil ? Words.NeedsYou.approveOnceWith(biometry: "\(Biometry.name)") : Words.Version.installWith(biometry: "\(Biometry.name)"), systemImage: Biometry.symbol)
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(sending)
                }
            } else {
                // Over a total the Card keeps across calls: approving once can't pass it
                // (kiff/tafs#138, item 49). Extra room can, for this call, until that total
                // resets (kiff/tafs#211, 6.13); a lasting change is Coach's.
                Text(model.canManageCards
                     ? Words.NeedsYou.overTotalManager
                     : Words.NeedsYou.overTotal)
                    .scaledFont(13).foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
                // What of the total is from calls the tool refused, in KIFF's words.
                ForEach(model.pendingLines(call.tafID), id: \.self) { line in
                    Text(line)
                        .scaledFont(13).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if model.canManageCards, call.purchase == nil, call.heldInstall != true {
                    ApprovalGate {
                        Button { send(.extraRoom) } label: {
                            Label(Words.NeedsYou.extraRoomWith(biometry: "\(Biometry.name)"), systemImage: Biometry.symbol)
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(sending)
                    }
                }
                if model.mayImproveInCoach(call.tafID) {
                    Button {
                        model.improveTaf(call.tafID)
                        model.coachOpen = true
                    } label: {
                        Label(Words.NeedsYou.changeLimit, systemImage: "sparkle")
                    }
                    .buttonStyle(OutlineButtonStyle())
                    .disabled(sending)
                }
            }

            // A third answer, for someone who manages Cards: change the Card so calls like this
            // go on their own (docs/allow-from-now-on.md). Shown from the held call itself.
            if !refuseOnly, !model.showsApprovalKeyLost, model.offersAllow(call) {
                Button { model.openAllow(call, inChat: inChat) } label: {
                    Text(Words.NeedsYou.allowFromNowOn)
                }
                .buttonStyle(OutlineButtonStyle())
                .disabled(sending)
                .accessibilityIdentifier("held.allow")
                .sheet(item: Binding(get: { model.allow?.call.id == call.id ? model.allow : nil },
                                     set: { if $0 == nil, model.allow?.call.id == call.id { model.allow = nil } })) { open in
                    AllowSheetView(open: open).environmentObject(model)
                }
            }

            // A purchase is approved or refused, nothing else; one whose case can't be signed as sent isn't answered here.
            // A call read only in part is refused, nothing else (`HeldCall.offersRefuse`).
            // The other choices: side by side, stacked at the accessibility text sizes, so Refuse stays in the card.
            (dynamicTypeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))) {
                // A call whose taf isn't named here is refused, nothing else (`AppModel.answer` sends no other answer for it).
                if call.offersNextSteps, model.holderName(call.tafID) != nil {
                    ForEach(call.nextSteps, id: \.self) { step in
                        Button(step) { send(.nextStep(step)) }
                            .buttonStyle(OutlineButtonStyle())
                    }
                }
                // A held mail send: Change refuses it with the person's words for the taf, which drafts again.
                if call.offersChange, model.holderName(call.tafID) != nil {
                    Button(Words.NeedsYou.change) { changing = true }
                        .buttonStyle(OutlineButtonStyle())
                        .accessibilityIdentifier("held.change")
                        .sheet(isPresented: $changing) { ChangeSheet { send(.change($0)) } }
                }
                if call.offersRefuse {
                    Button(Words.NeedsYou.refuse) { send(.refuse) }
                        .buttonStyle(OutlineButtonStyle(color: Theme.no))
                        .confirming()
                        .accessibilityIdentifier("held.refuse")
                }
            }
            .disabled(sending)
        } else {
            Text(Words.NeedsYou.answerInKiffUntil)
                .scaledFont(13).foregroundColor(Theme.soft)
            if let page = model.answerPage(for: call) {
                Button {
                    openURL(page)
                } label: {
                    Label { Text(Words.NeedsYou.answerInKiffButton) } icon: { Image(systemName: "arrow.up.right.square").flipsForRightToLeftLayoutDirection(true) }
                }
                .buttonStyle(PrimaryButtonStyle())
            }
        }
    }

    var body: some View {
        let taf = model.taf(call.tafID)
        Panel(stroke: Theme.amber.opacity(0.4)) {
            // One sentence for VoiceOver (kiff/tafs#210): the taf, what it asks, when it lapses.
            VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                if let taf {
                    TafAvatar(taf: taf, size: 32)
                } else if model.isCoach(call.tafID) {
                    // Coach's own hold, with Coach's mark.
                    Image(systemName: "sparkle").font(.system(size: 15, weight: .semibold)).foregroundColor(Theme.onFill)
                        .frame(width: 32, height: 32).background(Circle().fill(Theme.coach))
                }
                // A long name wraps, never shortened with an ellipsis (book page 3).
                Text(model.holderName(call.tafID) ?? Words.NeedsYou.aTaf).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer()
                // The system counts it down, every second, wherever the card is (kiff/tafs#236,
                // item 8); the timeline only turns it to "expired" at the end.
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    remaining(at: context.date)
                        .scaledFont(12, design: .monospaced)
                        .foregroundColor(Theme.amberText)
                }
            }
            if call.purchase != nil {
                // A purchase's card is KIFF's own words, drawn below.
            } else if call.purchaseUnreadable == true {
                // A purchase this app can't read: its name only, and nothing approved here.
                Text(Words.shown(call.proposed.summary, direction)).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
            } else {
                // A money call's amount is KIFF's own (`moves`): its words when KIFF read it in a currency; when KIFF couldn't,
                // that's said in its place, never a figure worked out here. With no `moves`, as before (as Android's).
                if let moves = call.moves, moves.read, let text = moves.text {
                    Text(Words.shown(text, direction)).scaledFont(44, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                        .accessibilityIdentifier("held.amount")
                } else if call.moves?.read == false {
                    Text(Words.NeedsYou.movesUnread).scaledFont(16, weight: .semibold).foregroundColor(Theme.amberText)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("held.amount-unread")
                } else if let amount = call.proposed.amount {
                    Text(amount.formatted).scaledFont(44, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                }
                // The whole summary, wrapped as long as it is: an identifier is exact and never shortened (book page 3).
                Text(Words.shown(call.proposed.summary, direction))
                    .scaledFont(leadsWithMoney ? 16 : 22, weight: leadsWithMoney ? .semibold : .bold, relativeTo: leadsWithMoney ? .body : .title2)
                    .foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if !call.proposed.context.isEmpty {
                    Text(Words.shown(call.proposed.context, direction)).scaledFont(14).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Self.sentence(call, taf: model.holderName(call.tafID)))

            if let purchase = call.purchase { purchaseBody(purchase) }
            // A held mail send, as it will leave: To, Subject, the body and the files, KIFF's from the call itself.
            if let mail = call.mail { HeldMailView(mail: mail) }

            // What the call is on and why, in the taf's own words (wave 1 item 4). They may come
            // from a customer's text, so they sit under their own heading, drawn verbatim (no
            // markup, no link), and never stand in for KIFF's amount, rule or action above.
            if call.tafAbout != nil || call.tafReason != nil {
                VStack(alignment: .leading, spacing: 4) {
                    Text(Words.NeedsYou.tafSays)
                        .scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.soft)
                    if let about = call.tafAbout {
                        Text(verbatim: about).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let reason = call.tafReason {
                        Text(verbatim: reason).scaledFont(14).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(10)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.soft.opacity(0.08)))
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("held.taf-says")
            }

            if let step = call.browser { BrowserStepBlock(step: step) }

            // What it's on, as KIFF keeps the call (kiff/tafs#102), under Details: ids and
            // a vendor's own values aren't words for the card's face (kiff/tafs#236, item 7). A purchase's own lines say it.
            if call.purchase == nil, let details = call.details, !details.isEmpty {
                DisclosureGroup {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(details, id: \.self) { line in
                            Text(line).scaledFont(12, design: .monospaced).foregroundColor(Theme.soft).textSelection(.enabled)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4)
                } label: {
                    Text(Words.Common.details).scaledFont(13, weight: .semibold, relativeTo: .footnote).foregroundColor(Theme.blue)
                }
            }

            // KIFF's ask, every line of it, in its own amber band beside the answers (book page 3), not up with the amount.
            // A mail KIFF named whole is drawn above as it leaves, so its ask stays one line here. The card's one sentence
            // for VoiceOver already says it, so the band isn't read twice.
            if call.purchase == nil, call.purchaseUnreadable != true {
                Text(Words.shown(call.mail != nil ? call.reason : (call.reasonLines ?? call.reason), direction))
                    .scaledFont(14, weight: .medium)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12).padding(.vertical, 10)
                    .foregroundColor(Theme.amberText)
                    .background(Theme.amber.opacity(0.14))
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .accessibilityHidden(true)
            }

            // Expired, or KIFF says this person may not answer it: words, not buttons that can't
            // work (the 789 retest).
            TimelineView(.periodic(from: .now, by: 1)) { context in
                if context.date >= call.expiresAt {
                    Text(Words.NeedsYou.expiredLine)
                        .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                } else if let code = model.unanswerable[call.id], !AppModel.refusesOnly(code) {
                    Text(AppModel.refusalWords(code) ?? Words.NeedsYou.answerNotTaken)
                        .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                } else {
                    VStack(alignment: .leading, spacing: 12) {
                        // Said here, where the owner answers, so the taf's words needn't say it. A purchase says it in KIFF's words.
                        if call.purchase == nil {
                            Text(HeldCallCard.nothingSent)
                                .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        }
                        // They asked for it: someone else approves, and they can still refuse it.
                        if let code = model.unanswerable[call.id], let words = AppModel.refusalWords(code) {
                            Text(words).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        }
                        answers(refuseOnly: model.unanswerable[call.id].map(AppModel.refusesOnly) ?? false)
                    }
                }
            }
        }
        .sheet(item: $installing) { ready in
            VersionCardSheet(version: ready.version, tafID: ready.tafID, approving: ready.call)
        }
        // The answer chosen on its notification (kiff/tafs#210): Approve asks for Face ID now.
        .onAppear { takeRequest() }
        .onChange(of: model.requestedHold) { _ in takeRequest() }
    }

    /// A held purchase, as the approved design draws it (Thune): the shop, the total and what it includes, where it's
    /// delivered, the lines behind Show more (closed each time), then the price rule, what the card allows and when it
    /// buys, and why the Card asks, every word KIFF's. Approving signs exactly these lines, open or closed.
    @ViewBuilder private func purchaseBody(_ p: Purchase) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: p.words.title).scaledFont(16, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let subtitle = p.words.subtitle { Text(verbatim: subtitle).scaledFont(13).foregroundColor(Theme.soft) }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: p.words.total).scaledFont(34, weight: .bold, design: .rounded, relativeTo: .title).foregroundColor(Theme.ink)
                    .accessibilityIdentifier("purchase.total")
                if let note = p.words.totalNote { Text(verbatim: note).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim) }
            }
            Text(verbatim: p.words.delivery).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            // Who sells it and who buys it, the Card it's under, and what the statement will show: KIFF's words, read before
            // approving, so under the delivery line and never behind Show more, as Android and the Mac draw them.
            ForEach([p.words.boughtFor, p.words.card, p.words.statement].compactMap { $0 }, id: \.self) { said in
                Text(verbatim: said).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("purchase.said")
            }
            if !p.words.lines.isEmpty || !p.words.charges.isEmpty {
                Button { purchaseOpen.toggle() } label: {
                    HStack(spacing: 4) {
                        Text(verbatim: (purchaseOpen ? p.words.showLess : p.words.showMore) ?? (p.words.showMore ?? ""))
                        Image(systemName: purchaseOpen ? "chevron.up" : "chevron.down").scaledFont(11, weight: .semibold).accessibilityHidden(true)
                    }
                    .scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("purchase.show_more")
                if purchaseOpen {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(Array(p.words.lines.enumerated()), id: \.offset) { _, line in
                            HStack(alignment: .firstTextBaseline) {
                                Text(verbatim: line.name).scaledFont(13, weight: .medium).foregroundColor(Theme.ink)
                                Spacer(minLength: 8)
                                Text(verbatim: [line.quantity, line.amount].compactMap { $0 }.joined(separator: " · ")).scaledFont(13).foregroundColor(Theme.soft)
                            }
                        }
                        ForEach(Array(p.words.charges.enumerated()), id: \.offset) { _, charge in
                            HStack(alignment: .firstTextBaseline) {
                                Text(verbatim: charge.name).scaledFont(13, weight: .medium).foregroundColor(Theme.ink)
                                Spacer(minLength: 8)
                                Text(verbatim: charge.amount).scaledFont(13).foregroundColor(Theme.soft)
                            }
                        }
                    }
                    .padding(.top, 2)
                    .accessibilityIdentifier("purchase.lines")
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                ForEach([p.words.priceRule, p.words.grant, p.words.buysNow].compactMap { $0 }, id: \.self) { fact in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Circle().fill(Theme.dim.opacity(0.6)).frame(width: 5, height: 5).accessibilityHidden(true)
                        Text(verbatim: fact).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            if let reason = p.words.reason {
                Text(verbatim: reason).scaledFont(12, weight: .medium).foregroundColor(Theme.amberText)
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(Capsule().fill(Theme.amber.opacity(0.14)))
            }
            if let nothing = p.words.nothingUntil {
                Text(verbatim: nothing).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("purchase")
    }

    /// While a call waits: nothing the call asks for happens until someone approves it. The
    /// card, its alert and VoiceOver say it, so the taf's own words don't have to.
    static var nothingSent: String { Words.NeedsYou.nothingSent }

    /// The hold as VoiceOver reads it: "Rae asks: Refund order 42, €150.00. Over €50 each.
    /// It lapses at 14:05. Nothing is sent until you approve."
    /// The amount as the card draws it, said as Android's label: "Amount: …" for KIFF's own, that it couldn't read it, or the
    /// numbers as before with no `moves`. Never a figure worked out here over KIFF's.
    static func spokenAmount(_ call: HeldCall) -> String? {
        if let moves = call.moves {
            if moves.read, let text = moves.text { return Words.NeedsYou.moves(amount: text) }
            if !moves.read { return Words.NeedsYou.movesUnread }
        }
        return call.proposed.amount?.formatted
    }

    static func sentence(_ call: HeldCall, taf: String?) -> String {
        // A purchase reads as KIFF names it: the shop and the total.
        let what = call.purchase.map { "\($0.words.title), \($0.words.total)" }
            ?? [call.proposed.summary, spokenAmount(call)].compactMap { $0 }.joined(separator: ", ")
        return Words.NeedsYou.asksLapses(taf: taf ?? Words.NeedsYou.aTaf, what: what, reason: call.reason, time: call.expiresAt.shortTime, nothingSent: nothingSent)
    }

    private func takeRequest() {
        guard let request = model.requestedHold, request.kiffID == call.kiffID, !sending else { return }
        model.requestedHold = nil
        guard model.canAnswer(call) else { return }
        switch request.answer {
        // A purchase is approved only from its own card, read first: an Approve chosen on its notification just opens it.
        case AlertAnswers.approve? where call.purchase != nil || call.purchaseUnreadable == true || call.partlyRead == true:
            break
        case AlertAnswers.approve? where call.approvableOnce:
            if call.install != nil { install() } else { send(.approveOnce, fromNotification: true) }
        case AlertAnswers.refuse?:
            send(.refuse)
        default:
            break
        }
    }

    /// Approving Coach's install is installing it (kiff/tafs#206): the switch begins, what's in
    /// the way stopped; a Card to change is read first; then one Face ID confirms it, makes the
    /// version live, and approves the held call, in that order.
    private func install() {
        sending = true
        Task {
            if let ready = await model.beginCoachInstall(call) {
                if ready.hasCard { installing = ready } else { await model.useVersion(ready.version, of: ready.tafID, approving: call) }
            }
            sending = false
        }
    }

    private func send(_ answer: Answer, fromNotification: Bool = false) {
        sending = true
        Task {
            await model.answer(call, with: answer, fromNotification: fromNotification, inChat: inChat)
            sending = false
        }
    }

    private func remaining(at date: Date) -> Text {
        let seconds = Int(call.expiresAt.timeIntervalSince(date))
        guard seconds >= 1 else { return Text(Words.NeedsYou.expired) }
        if #available(iOS 16, *) {
            // The line's own words sit around the live timer, in the order its language puts them.
            let parts = Words.NeedsYou.left(time: "\u{1}").components(separatedBy: "\u{1}")
            return Text(parts.first ?? "") + Text(timerInterval: date...call.expiresAt, countsDown: true) + Text(parts.dropFirst().joined())
        }
        return Text(Words.NeedsYou.left(time: String(format: "%d:%02d", seconds / 60, seconds % 60)))
    }
}

/// Offers alerts that reach a closed app: KIFF tells tafs cloud when a call is held, and
/// tafs cloud tells this phone. One Face ID turns it on for the account.
struct AlertsCard: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Panel {
            Text(Words.NeedsYou.knowMomentTafNeedsYou).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
            Text(Words.NeedsYou.getAlertWhenCallWaits)
                .scaledFont(14).foregroundColor(Theme.soft)
            Button(model.turningOnAlerts ? Words.NeedsYou.turningOn : Words.NeedsYou.turnAlerts) {
                Task { await model.turnOnAlerts() }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(model.turningOnAlerts)
        }
    }
}

/// Alerts offered up front, right after signing in (the 755 retest), over the screen: one line, as
/// on Android, then iOS's own question. Not now keeps tafs usable; Needs you offers it again.
struct AlertsOfferSheet: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Image(systemName: "bell.badge").scaledFont(40, weight: .semibold).foregroundColor(Theme.amber)
                .accessibilityHidden(true)
            Text(Words.Alert.prompt).scaledFont(24, weight: .bold, relativeTo: .title2).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let error = model.lastError, !model.turningOnAlerts {
                Text(error).scaledFont(14, relativeTo: .footnote).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            }
            Button(model.turningOnAlerts ? Words.NeedsYou.turningOn : Words.NeedsYou.turnAlerts) {
                Task { if await model.turnOnAlerts() { model.answerAlertsOffer() } }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(model.turningOnAlerts)
            Button(Words.Common.notNow) { model.answerAlertsOffer() }
                .scaledFont(15).foregroundColor(Theme.soft)
                .frame(maxWidth: .infinity, minHeight: 44)
                .disabled(model.turningOnAlerts)
        }
        .padding(24)
        .background(Theme.background)
    }
}

/// A Coach chat waiting on its person (docs/api.md › Coach waiting): tafs cloud's line, and its way in,
/// which opens Coach on that chat. When tafs cloud sends `words.set_aside`, the row can be swiped
/// away either way to set it aside, its "not now", and has a button with the same words, so a swipe
/// isn't the only way. One call per gesture: the row asks once, and the model sends nothing for a chat
/// already being set aside.
struct CoachWaitingCard: View {
    @EnvironmentObject private var model: AppModel
    let waiting: TafsCloud.CoachWaiting
    /// How far the row is dragged sideways now.
    @State private var dragged: CGFloat = 0
    /// This row asked to be set aside, and tafs cloud hasn't answered yet.
    @State private var asked = false
    /// How far a swipe goes before it sets the chat aside.
    static let swipeDistance: CGFloat = 96

    var body: some View {
        if model.canSetAside(waiting) {
            ZStack(alignment: dragged < 0 ? .trailing : .leading) {
                // Behind the row as it moves: tafs cloud's words for what the swipe does.
                Text(waiting.words.setAside).scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                    .padding(.horizontal, 16)
                    .opacity(min(1, abs(dragged) / Self.swipeDistance))
                    .accessibilityHidden(true)
                panel.offset(x: dragged)
            }
            .accessibilityAction(named: Text(waiting.words.setAside)) { setAside() }
            // The swipe and its accessibility action set the chat aside: the person's to confirm, never Coach's
            // (docs/drive.md), whether or not a drive can reach them. Inside, only Set aside confirms.
            .confirming()
        } else {
            panel
        }
    }

    private var panel: some View {
        Panel(stroke: Theme.amber.opacity(0.4)) {
            line
            // Its way in only for someone who may use Coach: else the line alone, never a button that does nothing.
            if model.mayUseCoach {
                Button(waiting.words.open) { Task { await model.openCoachWaiting(waiting) } }
                    .buttonStyle(PrimaryButtonStyle())
                    // Opening the chat confirms nothing, inside a row whose swipe does.
                    .environment(\.driveConfirm, false)
                    .accessibilityIdentifier("needs-you.coach-waiting." + waiting.session)
            }
            // The swipe's words as a button too, only when tafs cloud sent them.
            if model.canSetAside(waiting) {
                Button(waiting.words.setAside) { setAside() }
                    .buttonStyle(OutlineButtonStyle(color: Theme.soft))
                    .disabled(asked || model.settingAside.contains(waiting.session))
                    // Coach driving the app never sets a chat aside: it's the person's to confirm (docs/drive.md).
                    .confirming()
                    .driveID("needs-you.set-aside." + waiting.session)
                    .driveWords(waiting.words.setAside)
                    .accessibilityIdentifier("needs-you.coach-waiting.set-aside." + waiting.session)
            }
        }
    }

    /// tafs cloud's line. The swipe is on it alone, never over the row's buttons: a drag recognizer
    /// beside the scroll and around "Open Coach" could take the first tap's touch, and the person
    /// had to tap twice. One tap on the way in opens the chat; a swipe on the line sets it aside.
    @ViewBuilder private var line: some View {
        let row = HStack(alignment: .center, spacing: 10) {
            Image(systemName: "sparkle").foregroundColor(Theme.amberText).accessibilityHidden(true)
            Text(waiting.words.line).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
        if model.canSetAside(waiting) {
            row.simultaneousGesture(swipe)
        } else {
            row
        }
    }

    /// Beside the scroll, never instead of it: only a mostly sideways drag moves the row.
    private var swipe: some Gesture {
        // Measured on the screen: the line moves with the row, and its own space would move under the finger.
        DragGesture(minimumDistance: 20, coordinateSpace: .global)
            .onChanged { drag in
                guard !asked, abs(drag.translation.width) > abs(drag.translation.height) else { return }
                dragged = drag.translation.width
            }
            .onEnded { drag in
                let sideways = abs(drag.translation.width) > abs(drag.translation.height)
                if sideways, abs(drag.translation.width) >= Self.swipeDistance { setAside() }
                withMotion { dragged = 0 }
            }
    }

    /// Asks once: a gesture, a tap or an accessibility action while it's on its way sends nothing more.
    private func setAside() {
        guard !asked, !model.settingAside.contains(waiting.session) else { return }
        asked = true
        Haptics.tap()
        Task {
            await model.setAsideCoach(waiting.session)
            asked = false
        }
    }
}

/// "Set all aside" (`coach_waiting_clear`), above two or more waiting Coach chats: it asks once, in
/// tafs cloud's words (the title names the count it ends), then sets every one aside in one call.
struct SetAllAsideButton: View {
    @EnvironmentObject private var model: AppModel
    let clear: TafsCloud.CoachWaitingClear
    @State private var confirming = false

    var body: some View {
        Button(clear.words.button) { confirming = true }
            .buttonStyle(OutlineButtonStyle(color: Theme.amberText))
            .disabled(!model.settingAside.isEmpty)
            .confirming()
            .driveID("needs-you.set-all-aside")
            .driveWords(clear.words.button)
            .accessibilityIdentifier("needs-you.coach-waiting.set-all-aside")
            .confirmationDialog(clear.words.title, isPresented: $confirming, titleVisibility: .visible) {
                Button(clear.words.yes, role: .destructive) { Task { await model.setAsideCoach(nil) } }.confirming()
                Button(clear.words.no.isEmpty ? Words.Common.cancel : clear.words.no, role: .cancel) {}
            } message: {
                if !clear.words.text.isEmpty { Text(clear.words.text) }
            }
    }
}

/// A held browser step's place on the card (docs/chrome.md, "The approval card"): the site large and its exact origin
/// small, the paired Chrome it would run in, then under "On the page" the act with the element's own label, the page's
/// title and what it showed around the element, and the basket's lines when it's a checkout (its total is KIFF's
/// amount, at the top of the card). Every line is planque's or the page's, drawn verbatim: never markup, never a link,
/// and never the card's summary, which stays KIFF's.
struct BrowserStepBlock: View {
    let step: BrowserStep

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: step.site).scaledFont(20, weight: .bold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let origin = step.origin {
                    Text(verbatim: origin).scaledFont(12, design: .monospaced).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let chrome = step.chromeName {
                    Label(Words.Chrome.heldIn(name: chrome), systemImage: "globe")
                        .scaledFont(13).foregroundColor(Theme.soft)
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(Words.Chrome.heldPage)
                    .scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.soft)
                Text(verbatim: step.actionWords).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("held.browser.act")
                if let title = step.pageTitle {
                    Text(verbatim: title).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let text = step.pageText {
                    Text(verbatim: text).scaledFont(13).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if !step.basket.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text(Words.Chrome.heldBasket)
                        .scaledFont(12, weight: .semibold, relativeTo: .caption).foregroundColor(Theme.soft)
                    ForEach(Array(step.basket.enumerated()), id: \.offset) { _, line in
                        Text(verbatim: line).scaledFont(13).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.soft.opacity(0.08)))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("held.browser")
    }
}

/// A taf's question waiting on its person (`replies_waiting`), as Android's `ReplyWaitingPanel`: tafs cloud's line and its way
/// in, which opens the taf on its chat, where a reply or a choice answers it.
struct ReplyWaitingCard: View {
    @EnvironmentObject private var model: AppModel
    let waiting: TafsCloud.ReplyWaiting

    var body: some View {
        Panel(stroke: Theme.amber.opacity(0.4)) {
            Text(waiting.words.line).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                .frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
            Button(waiting.words.open) { model.openReplyWaiting(waiting) }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("needs-you.reply-waiting." + waiting.run)
        }
    }
}

/// A taf with a reply waiting for its owner to send, in Needs you: its newest reply's line, opening the taf's door page,
/// where the reply is with Send and Don't send (as Android's opens its doors; Activity is the record, with no buttons). When tafs cloud serves its words (`reply_set_aside`), Set aside sits under it: tafs
/// cloud's "not now", which sends nothing, signs nothing, and keeps the reply in the taf's doors.
struct HeldReplyRow: View {
    @EnvironmentObject private var model: AppModel
    let taf: Taf

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            // Its door requests are answered on the door page, so it opens there; on the taf's Setup, where its doors are
            // listed, before its doors are read.
            NavigationLink {
                if let doors = model.doors(for: taf.id) {
                    DoorsView(taf: taf, doors: doors, manages: true, myEmail: model.kiffAccount?.email)
                } else {
                    TafDetailView(tafID: taf.id, opensOn: TafDetailView.setupSection)
                }
            } label: {
                Panel(stroke: Theme.amber.opacity(0.4)) {
                    HStack(spacing: 10) {
                        TafAvatar(taf: taf, size: 32)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(taf.name).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                            if let line = taf.heldReplyLine {
                                Text(line)
                                    .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        Spacer()
                        Image(systemName: "chevron.forward").scaledFont(13, weight: .semibold).foregroundColor(Theme.dim)
                    }
                    .contentShape(Rectangle())
                }
            }
            .buttonStyle(.drivablePlain)
            .accessibilityHint(Words.NeedsYou.opensWhereYouAnswer(taf: "\(taf.name)"))
            if let aside = taf.heldReplyAside {
                Button(aside.words) { Task { await model.setAsideHeldReply(taf) } }
                    .buttonStyle(OutlineButtonStyle(color: Theme.soft))
                    .disabled(model.settingReplyAside.contains(aside.run))
                    // Coach driving the app never sets a reply aside: it's the person's to confirm (docs/drive.md).
                    .confirming()
                    .driveID("needs-you.reply-set-aside." + aside.run)
                    .driveWords(aside.words)
                    .accessibilityIdentifier("needs-you.reply-set-aside." + aside.run)
            }
        }
    }
}
