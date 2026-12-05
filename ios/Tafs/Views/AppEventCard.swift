import SwiftUI

/// Coach's app event card (docs/coach.md, "approvals in Coach"): once a version is live, tafs cloud's Coach shows
/// `{type: "app_event", taf_id, version, trigger}` for each app event the live version still waits on, and the person
/// approves it where they are. Everything is the live dial's stop named by `trigger`: its label, its words, and its state
/// once approved; the card carries no words of Coach's. Approve is the dial's own approval (`AppEventApprovalSheet` and
/// `AppModel.approveKnobEvent`, as the Starts when stop runs it: the live dial read again, Face ID, planque, then tafs
/// cloud's record), and only once that went through is the card answered `approved`. Not now answers `declined`. A card
/// whose version isn't the live dial's, or whose stop isn't on it, says a newer dial replaced it and approves nothing.
/// As Android's `AppEventCard`.
struct AppEventCard: View {
    @EnvironmentObject private var model: AppModel
    let component: SetupComponent
    @State private var approving: TafsCloud.Knob.Item?
    /// The owed `approved` was tried while this card is drawn: once per draw, so a refusal or no network never loops.
    @State private var triedOwed = false

    private var tafID: UUID? { component.tafID.flatMap { model.tafID(cloud: $0) } }
    private var knob: TafsCloud.Knob? { tafID.flatMap { model.knobs[$0] } }

    /// The card's stop, only while its version is the live dial's.
    nonisolated static func stop(of component: SetupComponent, on knob: TafsCloud.Knob) -> TafsCloud.Knob.Item? {
        guard let version = component.version, knob.version == version, let trigger = component.trigger else { return nil }
        return knob.wakes.first { $0.id == trigger && $0.kind == "app_event" }
    }

    /// Whether the card still owes Coach its `approved`: the live dial says the event is approved (here, from the taf's
    /// Starts when, or on another device) and the card has no answer yet, recorded or on its way. As when an approval
    /// went through and its answer didn't reach tafs cloud: Coach hears it the next time the card is drawn.
    nonisolated static func owesApproved(_ stop: TafsCloud.Knob.Item, answered: Bool) -> Bool {
        stop.approval?.state == "approved" && !answered
    }

    /// Whether to send the owed answer now: owed, and not tried yet while this card is drawn. A failed send takes the card
    /// out of `answered` again, so without this it would be owed again at once and sent without end.
    nonisolated static func sendsOwed(owed: Bool, tried: Bool) -> Bool { owed && !tried }

    /// The card's stop's approval state on the live dial, nil before the dial is read or off it.
    private var stopApproval: String? {
        knob.flatMap { Self.stop(of: component, on: $0) }?.approval?.state
    }

    private var owedAnswer: Bool {
        guard let knob, let stop = Self.stop(of: component, on: knob) else { return false }
        let answered = model.setupThread.answer(to: component.id) != nil || model.answered.contains(model.cardRef(component.id))
        return Self.owesApproved(stop, answered: answered)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let tafID, let knob, let taf = model.taf(tafID) {
                if let stop = Self.stop(of: component, on: knob) {
                    Eyebrow(text: stop.label)
                    // Which taf this wakes, by its own name: Coach names the taf by id, and the person sees whose event
                    // they approve.
                    Text(taf.name).scaledFont(15, weight: .bold).foregroundColor(Theme.ink)
                    Text(stop.words).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                    if stop.approval?.state != "needed" {
                        // Approved, in tafs cloud's word for it.
                        if let state = stop.state, !state.isEmpty {
                            Text(state).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft)
                        }
                    } else if model.setupThread.answer(to: component.id)?.text == "declined" {
                        Text(Words.Common.notNow).scaledFont(13).foregroundColor(Theme.dim)
                    } else if model.manages(tafID) {
                        HStack(spacing: 10) {
                            ApprovalGate {
                                Button(stop.tap.flatMap { $0.isEmpty ? nil : $0 } ?? Words.Knob.approveOnce) { approving = stop }
                                    .buttonStyle(PrimaryButtonStyle())
                                    .accessibilityIdentifier("app_event.approve")
                            }
                            Button(Words.Common.notNow) { Task { await model.answer(component, "declined") } }
                                .buttonStyle(OutlineButtonStyle())
                                .accessibilityIdentifier("app_event.not_now")
                        }
                    }
                } else {
                    Text(Words.Knob.replaced).scaledFont(14).foregroundColor(Theme.dim)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.raised)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        // Keyed on the taf too: on a cold start the taf list can arrive after the chat, and the dial is read then.
        .task(id: KnobRead(taf: tafID, version: component.version)) { if let tafID { await model.loadKnob(tafID) } }
        // The dial's own answer, given to Coach once: an approval whose `approved` never reached tafs cloud is answered now.
        // Keyed on the stop's approval state, which the send doesn't change: keyed on `owedAnswer`, the answer's own
        // `answered.insert` would change the key and cancel the task, and the POST with it.
        .task(id: stopApproval) {
            guard Self.sendsOwed(owed: owedAnswer, tried: triedOwed) else { return }
            triedOwed = true
            await model.answer(component, "approved")
        }
        .sheet(item: $approving) { item in
            AppEventApprovalSheet(item: item, approve: {
                guard let tafID, await model.approveKnobEvent(tafID, item: item) else { return false }
                await model.answer(component, "approved")
                return true
            })
            .environmentObject(model)
        }
    }
}

/// What a card's dial read hangs on: the taf, once the app knows it, and the card's version.
struct KnobRead: Hashable {
    let taf: UUID?
    let version: Int?
}
