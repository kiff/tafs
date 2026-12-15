import SwiftUI

/// One row of a taf's mail threads on Activity (docs/doors.md, "Cases"): who wrote and the subject, as tafs cloud sends
/// them. A thread waiting on the owner has the amber edge every "needs you" has; a tap opens `CaseThreadView` (as Android's
/// `CaseRowCard`).
struct CaseRowCard: View {
    let row: TafsCloud.DoorCaseRow
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            Panel(stroke: row.status == "waiting_on_you" ? Theme.amber.opacity(0.45) : Theme.line) {
                Text(row.who).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).lineLimit(1)
                if let subject = row.subject, !subject.isEmpty {
                    Text(subject).scaledFont(13).foregroundColor(Theme.soft).lineLimit(1)
                }
                // How long it has waited, in tafs cloud's words ("Since 24 Oct"), as every app draws it.
                if let since = row.sinceLine {
                    Text(since).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim).lineLimit(1)
                }
            }
        }
        .buttonStyle(.drivablePlain)
        .accessibilityIdentifier("case-\(row.id)")
    }
}

/// One case's thread, as tafs cloud serves it: each message as mail, then the taf's proposal (its reason, labelled as the
/// taf's, and the draft that would go), then the buttons tafs cloud offers now and no others. Edit opens the draft in a
/// field, and Send then goes with the edited text and its own hash. Send and Reply myself are signed behind Face ID with
/// tafs cloud's prompt. Do it opens the owner's words for the taf first, as a knock's does. Connect an app opens the apps
/// screen, for someone who manages the account's Cards (as Android's `CaseThread`).
struct CaseThreadView: View {
    let view: TafsCloud.DoorCase
    @ObservedObject var doors: DoorsModel
    @EnvironmentObject private var model: AppModel
    @State private var editing = false
    @State private var edited = ""
    @State private var replying = false
    @State private var own = ""
    @State private var asking = false
    @State private var say = Words.Door.DoIt.`default`
    @State private var connect = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(view.who).scaledFont(16, weight: .bold).foregroundColor(Theme.ink)
            if let subject = view.subject, !subject.isEmpty {
                Text(subject).scaledFont(14).foregroundColor(Theme.soft)
            }
            if let since = view.sinceLine {
                Text(since).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim).accessibilityIdentifier("case-since")
            }
            ForEach(Array(view.messages.enumerated()), id: \.offset) { _, m in CaseMessageCard(message: m) }
            // The taf's own one-line reason: its words, under its label, plain; never the app's voice, never deciding a button.
            if let reason = view.proposal?.reason, reason.shown {
                Panel {
                    // tafs cloud's heading, its short form on a phone ("Note from Refunds · not sent"); else the label.
                    Text(reason.heading).scaledFont(12, weight: .semibold).foregroundColor(Theme.soft)
                    Text(reason.text).scaledFont(14).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityIdentifier("case-reason")
            }
            // Why the draft was held, in tafs cloud's words, before the draft and Send: one tap would send what they name.
            ForEach(Array((view.proposal?.concerns ?? []).enumerated()), id: \.offset) { _, concern in
                Text(concern).scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("case-concern")
            }
            if view.proposal?.concernsUnread == true {
                Text(Words.Door.heldReasonUnread).scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("case-concern-unread")
            }
            if let draft = view.proposal?.draft {
                Panel(stroke: Theme.amber.opacity(0.45)) {
                    // Where it would go, in tafs cloud's short words ("Not sent yet").
                    if let heading = draft.heading {
                        Text(heading).scaledFont(12, weight: .semibold).foregroundColor(Theme.amberText).accessibilityIdentifier("case-draft-line")
                    }
                    if !draft.subject.isEmpty {
                        Text(draft.subject).scaledFont(13, weight: .medium).foregroundColor(Theme.soft)
                    }
                    if editing {
                        DriveField(draft.subject, text: $edited, kind: .editor)
                            .scaledFont(14).frame(minHeight: 120).padding(6)
                            .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 10))
                            .accessibilityIdentifier("case-draft-edit")
                    } else {
                        // The exact text Send signs the hash of, and all that goes.
                        Text(draft.text).scaledFont(14).foregroundColor(Theme.ink).textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("case-draft-text")
                    }
                }
            }
            if replying {
                DriveField("", text: $own, kind: .editor)
                    .scaledFont(14).frame(minHeight: 90).padding(6)
                    .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("case-own-reply")
            }
            if asking {
                Text(Words.Door.whatShouldItDo).scaledFont(13).foregroundColor(Theme.soft)
                DriveField(Words.Door.whatShouldItDo, text: $say, kind: .editor)
                    .scaledFont(14).frame(minHeight: 70).padding(6)
                    .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("case-say")
            }
            if let error = doors.error {
                Text(error).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("case-error")
            }
            ForEach(view.drawnActions) { action in actionButton(action) }
        }
        .accessibilityIdentifier("case-thread")
        .onAppear { edited = view.proposal?.draft?.text ?? "" }
        .sheet(isPresented: $connect) { NavStack { ConnectAppsView().environmentObject(model) } }
    }

    @ViewBuilder private func actionButton(_ action: TafsCloud.DoorCase.Action) -> some View {
        let enabled = !doors.busy
            && (action.id != "reply_myself" || !replying || !own.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            && (action.id != "do_it" || !asking || !say.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            && (action.id != "send" || !editing || !edited.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        if action.isSigned {
            ApprovalGate {
                Button(action.label) { tap(action) }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!enabled)
                    .accessibilityIdentifier("case-action-\(action.id)")
            }
        } else if action.id != "connect_app" || model.canManageCards {
            Button(action.label) { tap(action) }
                .buttonStyle(OutlineButtonStyle())
                .disabled(!enabled)
                .accessibilityIdentifier("case-action-\(action.id)")
        }
    }

    private func tap(_ action: TafsCloud.DoorCase.Action) {
        switch action.id {
        case "edit":
            editing.toggle()
        case "connect_app":
            connect = true
        case "reply_myself":
            if !replying { replying = true; return }
            Task { if await doors.act(view, action, text: own) { replying = false; own = "" } }
        case "do_it":
            if !asking { asking = true; return }
            Task { if await doors.act(view, action, text: say.trimmingCharacters(in: .whitespacesAndNewlines)) { asking = false } }
        case "send":
            Task { if await doors.act(view, action, text: editing ? edited : nil) { editing = false } }
        default:
            Task { await doors.act(view, action, text: nil) }
        }
    }
}

/// One message on the thread: who wrote it, its text as kept, and its attachments by name, or by count when tafs cloud
/// names none.
struct CaseMessageCard: View {
    let message: TafsCloud.DoorCase.Message

    var body: some View {
        Panel {
            Text(message.name.flatMap { $0.isEmpty ? nil : $0 } ?? message.from)
                .scaledFont(13, weight: .semibold).foregroundColor(Theme.ink).lineLimit(1)
            // A reply sent: whose it was, in tafs cloud's words ("Sent by Refunds", "Sent by a person").
            if message.dir == "out", let by = TafsCloud.DoorCase.served(message.byLine) {
                Text(by).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim).accessibilityIdentifier("case-sent-by")
            }
            if let text = message.text, !text.isEmpty {
                Text(text).scaledFont(14).foregroundColor(Theme.ink).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
            }
            if let names = message.attachmentNames, !names.isEmpty {
                ForEach(Array(names.enumerated()), id: \.offset) { _, name in
                    Text(name).scaledFont(12).foregroundColor(Theme.soft).lineLimit(1)
                }
            } else if let count = message.attachments, count > 0 {
                Text(Words.Door.Knock.attachments(count: count)).scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim)
            }
        }
        .accessibilityIdentifier(message.dir == "in" ? "case-message-in" : "case-message-out")
    }
}
