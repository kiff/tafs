import SwiftUI

/// A computer's ask in Needs you (design/add-this-mac.md): what it asks for, in the words the phone already shows for that act,
/// what's signed drawn as the phone's own screen draws it, and the computer it comes from, by the name the person gave it.
/// Approve sends the stored request behind Face ID or Touch ID, only when the phone draws its frame; otherwise it says it
/// can't be approved here, and offers Decline only. As Android's `AskPanel`.
struct ComputerAskCard: View {
    @EnvironmentObject private var model: AppModel
    let ask: Ask
    /// Pressed once, until the list moves on or the answer fails: never sent twice.
    @State private var sending = false

    var body: some View {
        let frame = model.askFrames[ask.id]
        let title = frame.flatMap { Self.heading($0, act: model.askAct(ask), model: model) }
        let reason = title ?? Words.Coach.Approval.decline
        Panel(stroke: Theme.amber.opacity(0.45)) {
            VStack(alignment: .leading, spacing: 8) {
                Text(title ?? Words.Approval.askCantApproveHere).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if frame == nil, let why = model.askLandedWhy[ask.id] {
                    // A computer's landed yes this phone draws no Approve for: why, in the shared words, and nothing approved.
                    Text(why).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("ask.landed-why." + ask.id)
                }
                if frame == nil, model.askUnchecked.contains(ask.id) {
                    // Its digest couldn't be worked out here over planque's own words: nothing is shown, and nothing approved.
                    Text(Words.Approval.digestUnchecked).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("ask.unchecked." + ask.id)
                }
                switch frame {
                case .draft(let draft):
                    if let mayDo = draft.mayDo, !mayDo.isEmpty {
                        // KIFF's lines by category when the draft carries them, each app it connects first, as the phone's own
                        // approval card draws them: what Face ID approves here is what it approves there.
                        MayDoLinesView(lines: mayDo).accessibilityIdentifier("ask.frame." + ask.id)
                    } else if Self.noApp(draft) {
                        // No app and no Card: what's approved is said in words, as the phone's own no-app card says it, under
                        // the job where one is signed with it.
                        DraftJobLine(draft: draft)
                        Text(Words.Approval.NoApp.text).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("ask.frame." + ask.id)
                    } else {
                        lines(draft.lines)
                    }
                case .held(let call):
                    Text(call.proposed.summary).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    Text(call.reason).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                case .version(let note, let draft):
                    if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(KIFFMapping.visibleLines(note)).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    if let draft {
                        // The job, where this version signs one, above what it allows.
                        DraftJobLine(draft: draft)
                        lines(draft.lines)
                    }
                case .versionCardNext(let note):
                    // Signed alone: none of its Card's lines above this yes, which doesn't sign them.
                    if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(KIFFMapping.visibleLines(note)).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    Text(Words.Version.cardComesNext).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("ask.card-next." + ask.id)
                case .versionKept(let note, let kept):
                    if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(KIFFMapping.visibleLines(note)).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    // What the yes leaves as it is: every Card in force KIFF holds for the taf, in KIFF's own lines.
                    Text(Words.Version.unchanged).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft)
                        .accessibilityIdentifier("ask.kept." + ask.id)
                    ForEach(Array(kept.enumerated()), id: \.offset) { _, card in lines(card) }
                case .versionRefused(let note, let words):
                    if let note, !note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(KIFFMapping.visibleLines(note)).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    // tafs cloud's own words for why this version can't be made ready, as it sent them.
                    Text(words).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("ask.refused." + ask.id)
                case .lines(let shown):
                    lines(shown)
                case .grant(let grant):
                    // The words' language, when it isn't this phone's: the computer read planque in another, and its words are
                    // what's signed, so they're shown as they are, never translated, and said to be in that language.
                    if let language = Self.otherLanguage(grant.wordsLang) {
                        Text(Words.Approval.digestLang(language: language)).scaledFont(13).foregroundColor(Theme.soft)
                            .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("ask.language." + ask.id)
                    }
                    // planque's own words for the request, from this phone's own read: what Face ID approves.
                    Text(grant.text).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    // KIFF's words for its profile, as this phone's own approval card draws them: what's signed with it.
                    if grant.profile != nil {
                        ProfileWordsView(words: model.shownWords(for: grant), error: model.profileWordsError[grant.id])
                    }
                case .fresh(let grant, let moves):
                    // planque's own words for the request, then what the new sign-in brings back, as this phone's own sheet
                    // draws it (`ConnectAppsView.freshList`): from this phone's read, never the computer's.
                    Text(grant.text).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    if grant.profile != nil {
                        ProfileWordsView(words: model.shownWords(for: grant), error: model.profileWordsError[grant.id])
                    }
                    Text(Words.Connect.freshNotCompared).scaledFont(14).foregroundColor(Theme.dim).fixedSize(horizontal: false, vertical: true)
                    let others = moves.filter { $0.id != grant.id }
                    if !others.isEmpty {
                        Text(Words.Connect.freshBringsBack).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                        ForEach(others) { move in
                            Text("· " + (move.taf.isEmpty ? Words.Connect.freshNoTaf : move.taf)).scaledFont(14).foregroundColor(Theme.ink)
                        }
                    }
                case .landed(let grant, let view):
                    // The account the computer's sign-in landed on, as this phone's own sheet draws it (`LandedAccountSheet`):
                    // from this phone's read, never the computer's.
                    Text(Words.Connect.landedSignedInAs(app: grant.vendor, account: LandedAccountSheet.accountName(view)))
                        .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    if let mode = AppModel.landedModeLine(view.mode) {
                        Text(mode).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    }
                    if grant.profile != nil {
                        ProfileWordsView(words: model.shownWords(for: grant), error: model.profileWordsError[grant.id])
                    }
                    Text(Words.Connect.landedBringsBack).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    ForEach(view.list) { move in
                        Text("· " + (move.taf.isEmpty ? Words.Connect.freshNoTaf : move.taf)).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    }
                case nil:
                    EmptyView()
                }
                if ask.unpaired {
                    // A computer this phone never let in: said so, by its name and since when it's signed in.
                    Text(Words.Approval.Unpaired.asked).scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                        .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("ask.unpaired." + ask.id)
                    Text(ask.signedInSince.map { Words.Approval.Unpaired.computer(computer: ask.from, when: $0.shown(date: .abbreviated, time: .shortened)) } ?? ask.from)
                        .scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                } else {
                    Text(Words.Approval.askedFromDevice(device: ask.from)).scaledFont(14).foregroundColor(Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let error = model.askError {
                    Text(error).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                }
                if title != nil {
                    ApprovalGate {
                        Button(sending ? Words.Approval.approving : Words.Approval.approveWith(biometry: Biometry.name)) {
                            answer(true, reason)
                        }
                        .buttonStyle(PrimaryButtonStyle()).disabled(sending)
                        .accessibilityIdentifier("ask.approve." + ask.id)
                    }
                }
                Button(Words.Coach.Approval.decline) { answer(false, reason) }
                    .buttonStyle(OutlineButtonStyle()).disabled(sending)
                    .accessibilityIdentifier("ask.decline." + ask.id)
                if ask.unpaired {
                    // Declines and signs that computer out, signed as a decline is.
                    Button(Words.Approval.Unpaired.notMe) { notMe(reason) }
                        .buttonStyle(OutlineButtonStyle()).disabled(sending)
                        .accessibilityIdentifier("ask.not-me." + ask.id)
                }
            }
        }
        .accessibilityIdentifier("ask." + ask.id)
    }

    /// The name, in this phone's language, of `lang` when it isn't this phone's (by its base code); nil when it is, or none.
    static func otherLanguage(_ lang: String?, phone: String = KIFFClient.appLanguage) -> String? {
        func base(_ tag: String) -> String { String(tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first ?? "").lowercased() }
        guard let lang, !base(lang).isEmpty, base(lang) != base(phone) else { return nil }
        return Locale(identifier: phone).localizedString(forLanguageCode: base(lang)) ?? lang
    }

    /// Each app the draft's one approval connects has its line of KIFF's (`category: "connection"`, put first): as many of
    /// those as connections. A draft that connects nothing needs none.
    static func connectionsNamed(_ draft: KIFFClient.AgentDraft) -> Bool {
        let connects = draft.connects?.count ?? 0
        return connects == 0 || (draft.mayDo?.lines.filter { $0.category == "connection" }.count ?? 0) >= connects
    }

    /// A taf with no app: its Cards read and none, and no line of KIFF's to draw (no app it connects).
    static func noApp(_ draft: KIFFClient.AgentDraft) -> Bool {
        draft.cards?.isEmpty == true && (draft.mayDo?.isEmpty ?? true)
    }

    private func lines(_ lines: [String]) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                Text(line).scaledFont(13, design: .monospaced, relativeTo: .caption).foregroundColor(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityIdentifier("ask.frame." + ask.id)
    }

    private func notMe(_ reason: String) {
        sending = true
        Task { if !(await model.declineAskNotMe(ask, reason: reason)) { sending = false } }
    }

    private func answer(_ approve: Bool, _ reason: String) {
        sending = true
        Task {
            let done = approve ? await model.approveAsk(ask, reason: reason) : await model.declineAsk(ask, reason: reason)
            if !done { sending = false }
        }
    }

    /// The card's heading, or nil (Decline only). A draft is headed by KIFF's own title for it (`card_title`), else by the
    /// name it was submitted with (`cardTitle`), never "a new Card" and never a look in this phone's own list, which has no taf that nobody has approved yet; a taf with no app by its
    /// own title, as the phone's own no-app card says it. A draft whose one approval connects apps is approved only with as
    /// many of KIFF's `connection` lines as it has connections, each naming its app: fewer, no Approve, since a yes that connects
    /// an app is given only on a card that names it (the one rule on both phones).
    static func heading(_ frame: AppModel.AskFrame, act: AskAct?, model: AppModel) -> String? {
        // A job signed with the draft that can't be drawn: no Approve, whatever the frame (`DraftJobLine` says why).
        // What the model never sends has no heading either (`AppModel.askSignable`): a job that can't be drawn, a card that names
        // no taf, a version tafs cloud can't make ready.
        if !AppModel.askSignable(frame) { return nil }
        if case .draft(let draft) = frame {
            // Whatever card it is, a no-app one included: each connection named, or no Approve.
            if !connectionsNamed(draft) { return nil }
            if noApp(draft) { return Words.Approval.NoApp.title }
            // KIFF's own title, or before KIFF served its own, or where it draws nothing: the Card by the name it was submitted with.
            return draft.shownTitle
        }
        return act.flatMap(title(model: model))
    }

    /// What an act asks for, in the words the phone already shows for it; nil when it names a taf this phone doesn't know,
    /// so it's drawn as one a phone can't approve. As Android's `askTitle`.
    static func title(model: AppModel) -> (AskAct) -> String? {
        { act in
            switch act {
            case .confirmDraft, .newCard: return Words.Version.newCard
            case .extraRoom: return Words.NeedsYou.extraRoom
            case .approveOnce: return Words.NeedsYou.approveOnce
            case .coachTools: return Words.Coach.Prompt.connectTools
            case .planqueGrant, .planqueFresh, .planqueLanded: return Words.Connect.approveTitle
            case .switchTo(let taf, let n), .live(let taf, let n):
                return model.askTafName(taf).map { Words.Version.Prompt.use(n: "\(n)", taf: $0) }
            case .trialInstall(let taf):
                return model.askTafName(taf).map { _ in Words.Version.startTrying }
            }
        }
    }
}
