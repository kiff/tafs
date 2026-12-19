import SwiftUI

/// A reply the taf wrote to someone outside that tafs cloud held for the owner (docs/doors.md, "Answering someone
/// outside"): tafs cloud's line, why it was held (`concerns`), the subject, the exact text that would go, and Send and
/// Don't send, every word tafs cloud's. Send signs over tafs cloud's hash of the text drawn, behind Face ID with tafs cloud's prompt.
struct HeldReplyCard: View {
    let reply: TafsCloud.HeldReply
    @ObservedObject var doors: DoorsModel

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(reply.words.line)
                .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            // Why it waits, in tafs cloud's words, before the text and Send: one tap would send what they name.
            ForEach(Array(reply.concerns.enumerated()), id: \.offset) { _, concern in
                Text(concern)
                    .scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("held-reply-concern")
            }
            if reply.concernsUnread {
                Text(Words.Door.heldReasonUnread)
                    .scaledFont(13, weight: .semibold).foregroundColor(Theme.amberText).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("held-reply-concern-unread")
            }
            if let subject = reply.subject, !subject.isEmpty {
                Text(subject).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            // The exact text that would go: nothing of the app's own around it.
            Text(reply.text)
                .scaledFont(14).foregroundColor(Theme.ink).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 10))
                .accessibilityIdentifier("held-reply-text")
            HStack(spacing: 8) {
                if reply.words.signable {
                    Button(reply.words.send) { Task { await doors.send(reply) } }
                        .buttonStyle(.drivablePlain)
                        .scaledFont(14, weight: .semibold).foregroundColor(.white)
                        .padding(.horizontal, 14).padding(.vertical, 8)
                        .background(Theme.amber).clipShape(Capsule())
                        .disabled(doors.busy)
                        .accessibilityIdentifier("held-reply-send")
                }
                Button(reply.words.discard) { Task { await doors.discard(reply) } }
                    .buttonStyle(OutlineButtonStyle())
                    .disabled(doors.busy)
            }
        }
        .padding(.vertical, 4)
    }
}

/// A writer the taf couldn't do anything for (docs/doors.md): tafs cloud's line and the subject, no text since nothing
/// was drafted. Connect an app (only for `no_app`, to someone who manages the account's Cards), Add to the setup (only
/// for `needs_setup`: Coach on the taf with tafs cloud's words in the box, nothing sent on the tap), Answer them yourself
/// (the owner's own text, exactly as typed, signed with its hash) and Ignore.
struct UnansweredCard: View {
    let writer: TafsCloud.Unanswered
    let taf: Taf?
    @ObservedObject var doors: DoorsModel
    @EnvironmentObject private var model: AppModel
    @State private var answering = false
    @State private var text = ""
    @State private var connect = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(writer.words.line)
                .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if let subject = writer.subject, !subject.isEmpty {
                Text(subject).scaledFont(13).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            if answering {
                // The drive's own field (DriveFields.swift), as the knock's Do it box: the text goes exactly as typed.
                DriveField(writer.words.reply, text: $text, kind: .editor)
                    .scaledFont(14)
                    .frame(minHeight: 90)
                    .padding(6)
                    .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("unanswered-text")
                HStack(spacing: 8) {
                    // tafs cloud sends no word for this button yet: the app's own Send stands in.
                    Button(Words.Common.send) {
                        Task { if await doors.answer(writer, text: text) { text = ""; answering = false } }
                    }
                    .buttonStyle(.drivablePlain)
                    .scaledFont(14, weight: .semibold).foregroundColor(.white)
                    .padding(.horizontal, 14).padding(.vertical, 8)
                    .background(Theme.amber).clipShape(Capsule())
                    .disabled(doors.busy || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityIdentifier("unanswered-send")
                    Button(Words.Common.cancel) { answering = false }.buttonStyle(OutlineButtonStyle())
                }
            } else {
                FlowRow(spacing: 8) {
                    if let words = writer.words.connect, model.canManageCards {
                        Button(words) { connect = true }.buttonStyle(OutlineButtonStyle(inset: 12))
                    }
                    if let words = writer.words.setup, let setupText = writer.words.setupText, let taf {
                        Button(words) { model.askCoachAbout(taf.id, words: setupText) }.buttonStyle(OutlineButtonStyle(inset: 12))
                    }
                    // Sized to their words in a flowing row, so each needs room inside its outline (`inset`).
                    if writer.words.signable {
                        Button(writer.words.reply) { answering = true }.buttonStyle(OutlineButtonStyle(inset: 12))
                    }
                    Button(writer.words.ignore) { Task { await doors.ignore(writer) } }
                        .buttonStyle(OutlineButtonStyle(inset: 12))
                        .disabled(doors.busy)
                }
            }
        }
        .padding(.vertical, 4)
        .sheet(isPresented: $connect) { NavStack { ConnectAppsView().environmentObject(model) } }
    }
}
