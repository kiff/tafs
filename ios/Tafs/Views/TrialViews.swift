import SwiftUI

/// Before a trial starts (kiff/tafs#173): what the version changes, the Card it runs under,
/// and what trying it means for the live taf. One Face ID starts it. A version tried with no
/// Card of its own (a taf that works only from its doors) shows tafs cloud's lines instead,
/// and starts with no Face ID: there is nothing to confirm in KIFF.
struct TrialStartSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let version: TafsCloud.Version
    let tafID: UUID
    /// Started: its chat, which opens next (kiff/tafs#247).
    var onStarted: (UUID) -> Void = { _ in }
    @State private var draft: KIFFClient.AgentDraft?
    @State private var loaded = false
    /// Tried with no Card, as tafs cloud's Try said: its lines, never the app's, which speak of a Card of its own.
    @State private var cardless: [String]?

    var body: some View {
        NavStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(AppModel.askNote(version.note).map { Words.Version.tryNumberNote(version: "\(version.n)", note: $0) } ?? Words.Version.tryNumber(version: "\(version.n)"))
                        .scaledFont(17, weight: .semibold).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let cardless {
                        if !cardless.isEmpty {
                            Panel {
                                Eyebrow(text: Words.Version.whileTrying)
                                ForEach(Array(cardless.enumerated()), id: \.offset) { line($0.element) }
                            }
                        }
                    } else {
                        Panel {
                            Eyebrow(text: Words.Version.whileTrying)
                            line(Words.Version.WhileYouTry.chat(n: "\(version.n)"))
                            line(Words.Version.WhileYouTry.liveKeepsWorking)
                            line(Words.Version.WhileYouTry.countsFromZero)
                            line(Words.Version.WhileYouTry.ends)
                        }
                    }
                    if cardless != nil {
                        if let error = model.trialErrors[tafID] {
                            Text(error).scaledFont(13).foregroundColor(Theme.no)
                        }
                    } else if let draft, draft.cards != nil {
                        Eyebrow(text: Words.Card.itsCard)
                        DraftCardsView(draft: draft)
                        ApprovalNotice()
                    } else if loaded {
                        Text(model.trialErrors[tafID] ?? Words.Version.trialCardUnreadable)
                            .scaledFont(13).foregroundColor(Theme.no)
                    } else {
                        ProgressView().tint(Theme.amber)
                    }
                    if let error = model.trialErrors[tafID], draft != nil {
                        Text(error).scaledFont(13).foregroundColor(Theme.no)
                    }
                }
                .padding(16)
            }
            .screenBackground()
            .navigationTitle(Words.Version.tryIt)
            .inlineTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(Words.Common.cancel) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(model.trialBusy.contains(tafID) ? Words.Common.starting : Words.Version.startTrying) {
                        // No Card to read and confirm: nothing was shown to sign ("").
                        guard let shown = cardless != nil ? "" : draft?.version else { return }
                        Task {
                            // Started: its chat opens at once (kiff/tafs#247); later it opens from
                            // Versions, the taf's header and the menu.
                            if let chat = await model.startTrying(version, of: tafID, shownDraft: shown) {
                                dismiss()
                                onStarted(chat)
                            } else if let changed = model.changedVersionCards[tafID], changed.id == draft?.id {
                                // Changed since it was shown: the new terms, to read again.
                                draft = changed
                            } else if (cardless != nil) != (model.cardlessTry(tafID, version: version.n) != nil) {
                                // Try now answers otherwise than the sheet showed (a Card, or none): read again, so
                                // what starts is what's on screen, and a Card is shown before Face ID.
                                await read()
                            }
                        }
                    }
                    .disabled((cardless == nil && (draft?.cards == nil || model.approvalBlocked)) || model.trialBusy.contains(tafID))
                }
            }
        }
        .task {
            model.trialErrors[tafID] = nil
            await read()
        }
    }

    /// Try's answer: the trial Card's draft, or no Card with tafs cloud's lines.
    private func read() async {
        let error = model.trialErrors[tafID]
        draft = await model.trialCard(version, of: tafID)
        cardless = draft == nil ? model.cardlessTry(tafID, version: version.n) : nil
        // Why it was read again stays said.
        if model.trialErrors[tafID] == nil { model.trialErrors[tafID] = error }
        loaded = true
    }

    private func line(_ text: String) -> some View {
        Text(text).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
    }
}

/// Opens a taf's trial (kiff/tafs#253): beside a sidebar, by selecting the trial's row, so
/// the sidebar always shows what's open; on a phone, by pushing its screen.
struct OpenTrialLink<Label: View>: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.sidebarSelects) private var sidebarSelects
    let chatID: UUID
    let tafID: UUID
    @ViewBuilder var label: () -> Label

    var body: some View {
        if sidebarSelects || model.sidebarShown {
            Button { model.requestedTaf = chatID } label: { label() }
        } else {
            NavigationLink { TrialScreen(chatID: chatID, tafID: tafID) } label: { label() }
        }
    }
}

/// A trial, open like a taf (kiff/tafs#173): the version's chat under a bar that says it
/// isn't live, with Go back and Install. The chat is the taf's chat view, on the trial's
/// own chat: one universal chat.
struct TrialScreen: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let chatID: UUID
    let tafID: UUID
    @State private var confirmBack = false
    @State private var confirmInstall = false
    @Environment(\.sidebarSelects) private var sidebarSelects

    /// The trial ended (Install or Go back): back to its taf, never a screen saying it's gone
    /// (kiff/tafs#253). Beside a sidebar, the taf's row is selected.
    private func ended() {
        if sidebarSelects || model.sidebarShown { model.requestedTaf = tafID } else { dismiss() }
    }

    var body: some View {
        VStack(spacing: 0) {
            if let trial = model.openTrials[tafID], let taf = model.taf(tafID) {
                bar(trial, name: taf.name)
                // Before its first message, what this trial is and what to try (kiff/tafs#247).
                if model.chatItems(chatID).isEmpty { guide(trial, name: taf.name) }
                TafChatView(tafID: chatID)
            } else {
                LateNote(text: Words.Version.trialHasEnded)
            }
        }
        .screenBackground()
        .navigationTitle(model.taf(chatID)?.name ?? Words.Version.Trial.badge)
        .inlineTitle()
        .task(id: tafID) { await model.loadTrial(tafID) }
    }

    /// What the trial is, in tafs cloud's words: what the version changes, the task to try
    /// it with, that the live taf keeps working, and when the trial ends.
    private func guide(_ trial: TafsCloud.OpenTrial, name: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let changed = trial.changed {
                Text(Words.Version.Guide.whatsNew(changed: "\(changed)")).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            }
            if trial.isCardless {
                // A trial with no Card: what it is, in tafs cloud's words, never the app's line about a Card of its own.
                ForEach(Array((trial.words ?? []).enumerated()), id: \.offset) { i, line in
                    Text(line).scaledFont(i == 0 ? 14 : 13).foregroundColor(i == 0 ? Theme.ink : Theme.soft).fixedSize(horizontal: false, vertical: true)
                }
            } else {
                guideLines(trial, name: name)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func guideLines(_ trial: TafsCloud.OpenTrial, name: String) -> some View {
        if let tryWith = trial.`try` {
            Text(Words.Version.Guide.tryWith(tryWith: "\(tryWith)")).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
        } else {
            Text(Words.Version.Guide.giveTask(name: "\(name)"))
                .scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
        }
        Text([Words.Version.Guide.keepsWorking(name: "\(name)"),
              trial.ends.map { Words.Version.Guide.trialEnds(date: "\($0.shown(date: .abbreviated, time: .omitted))") },
              Words.Version.Guide.installOrBack].compactMap { $0 }.joined(separator: " "))
            .scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
    }

    private func bar(_ trial: TafsCloud.OpenTrial, name: String) -> some View {
        let busy = model.trialBusy.contains(tafID)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(Words.Version.Trial.trying(n: "\(trial.n)")).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                Text(Words.Version.notLiveTag).scaledFont(11, weight: .bold).foregroundColor(.white)
                    .padding(.horizontal, 7).padding(.vertical, 2)
                    .background(Theme.amber).clipShape(Capsule())
                Spacer(minLength: 0)
            }
            HStack(spacing: 8) {
                Button(Words.Version.goBack) { confirmBack = true }
                    .buttonStyle(OutlineButtonStyle(color: Theme.no))
                    .confirming()
                    .disabled(busy)
                    .confirmationDialog(Words.Version.goBackTitle, isPresented: $confirmBack, titleVisibility: .visible) {
                        Button(Words.Version.goBack, role: .destructive) { Task { if await model.goBackFromTrial(tafID) { ended() } } }
                    } message: {
                        Text(trial.isCardless ? Words.Version.goBackBodyCardless(version: "\(trial.n)", taf: "\(name)")
                                              : Words.Version.goBackBody(version: "\(trial.n)", taf: "\(name)"))
                    }
                Button(busy ? Words.Version.working : Words.Version.install) { confirmInstall = true }
                    .buttonStyle(OutlineButtonStyle())
                    .confirming()
                    .disabled(busy || model.approvalBlocked || model.approvalViewOnly)
                    // A try with a Card asks on a sheet that draws that Card, as its yes signs it (`TrialInstallSheet`).
                    .sheet(isPresented: Binding(get: { confirmInstall && !trial.isCardless }, set: { confirmInstall = $0 })) {
                        TrialInstallSheet(trial: trial, tafID: tafID) { ended() }
                    }
                    .confirmationDialog(Words.Version.installTitle(version: "\(trial.n)"),
                                        isPresented: Binding(get: { confirmInstall && trial.isCardless }, set: { confirmInstall = $0 }),
                                        titleVisibility: .visible) {
                        Button(Words.Version.installWith(biometry: "\(Biometry.name)")) { Task { if await model.installTrial(tafID) { ended() } } }
                    } message: {
                        // What its check will read once installed, when that moves onto a new connection (tafs cloud's
                        // words from its Try), read before Face ID.
                        Text((trial.isCardless ? Words.Version.installBodyCardless(version: "\(trial.n)") : Words.Version.installBody(version: "\(trial.n)"))
                             + (model.trialChecks[tafID].flatMap { $0.n == trial.n ? "\n\n" + $0.moved.words : nil } ?? ""))
                    }
            }
            ApprovalNotice()
            if let error = model.trialErrors[tafID] {
                Text(error).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(Theme.amber.opacity(0.08))
    }
}

/// Install after a try with a Card of its own: the question draws that Card as KIFF holds it now, with its job, and its yes signs
/// that version alone. One that can't be read, or that carries a job it can't draw, offers no Install, and says why.
struct TrialInstallSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let trial: TafsCloud.OpenTrial
    let tafID: UUID
    var onInstalled: () -> Void
    @State private var draft: KIFFClient.AgentDraft?
    @State private var loaded = false

    var body: some View {
        let busy = model.trialBusy.contains(tafID)
        NavStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    // What its check will read once installed, when that moves onto a new connection (tafs cloud's words from
                    // its Try), read before Face ID.
                    Text(Words.Version.installBody(version: "\(trial.n)")
                         + (model.trialChecks[tafID].flatMap { $0.n == trial.n ? "\n\n" + $0.moved.words : nil } ?? ""))
                        .scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    if let draft {
                        DraftCardsView(draft: draft)
                    } else if loaded {
                        Text(Words.Coach.cardDraftNotRead(why: Words.Error.onOurSide))
                            .scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("trial.install.not-read")
                    } else {
                        ProgressView()
                    }
                    if let error = model.trialErrors[tafID] {
                        Text(error).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(16)
            }
            .screenBackground()
            .navigationTitle(Words.Version.installTitle(version: "\(trial.n)"))
            .inlineTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(Words.Version.installWith(biometry: "\(Biometry.name)")) {
                        let shown = draft?.version
                        Task {
                            if await model.installTrial(tafID, shownDraft: shown) {
                                dismiss()
                                onInstalled()
                            } else if model.trialErrors[tafID] == Words.Version.outOfDateCard {
                                // "Read it again": the Card as KIFF holds it now, so what's drawn is what the next yes signs.
                                draft = await model.trialInstallDraft(tafID)
                            }
                        }
                    }
                    .confirming()
                    .disabled(busy || draft == nil || (draft?.jobUnshown ?? false) || model.approvalBlocked || model.approvalViewOnly)
                    .accessibilityIdentifier("trial.install.confirm")
                }
            }
        }
        .task {
            draft = await model.trialInstallDraft(tafID)
            loaded = true
        }
    }
}

/// A screen whose taf or trial just went (it ended, or was removed): nothing for a moment,
/// while the app goes back to the taf, then a note that fades in only if it's still there
/// (the 755 retest: "This taf is gone" flashed on every Go back and Install).
struct LateNote: View {
    let text: String
    @State private var shown = false

    var body: some View {
        Text(text).foregroundColor(Theme.dim)
            .opacity(shown ? 1 : 0)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .task {
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                withMotion(.easeIn(duration: 0.3)) { shown = true }
            }
    }
}
