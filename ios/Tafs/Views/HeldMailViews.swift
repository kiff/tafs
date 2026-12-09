import SwiftUI

/// A held mail send as it will leave (docs/approvals.md, the held mail card): KIFF's `mail`, read from the call's own
/// arguments. Every line is KIFF's as sent: To, Cc, Bcc and From whole, the subject on one line, the body with its breaks
/// (HTML shown as written, never rendered), and each file as the taf's own label beside the file it actually sends.
struct HeldMailView: View {
    let mail: HeldMail

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            field(Words.NeedsYou.Mail.to, mail.to.joined(separator: ", "), id: "to")
            if !mail.cc.isEmpty { field(Words.NeedsYou.Mail.cc, mail.cc.joined(separator: ", "), id: "cc") }
            if !mail.bcc.isEmpty { field(Words.NeedsYou.Mail.bcc, mail.bcc.joined(separator: ", "), id: "bcc") }
            if let from = mail.from { field(Words.NeedsYou.Mail.from, from, id: "from") }
            if let subject = mail.subject { field(Words.NeedsYou.Mail.subject, subject, id: "subject") }
            ForEach(flags, id: \.self) { line in
                Text(line).scaledFont(12).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
            }
            // The body as it goes, the disclosure line included: plain text, never a link or markup.
            Text(verbatim: mail.body)
                .scaledFont(14).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.soft.opacity(0.08)))
                .accessibilityIdentifier("held.mail.body")
            // Each file: the taf's own label, then the file it sends, whole. Never drawn as a checked file.
            ForEach(Array(mail.attachments.enumerated()), id: \.offset) { _, file in
                VStack(alignment: .leading, spacing: 2) {
                    Text(Words.Drawn.NeedsYou.Mail.attachedByTaf(name: file.name)).scaledFont(13).foregroundColor(Theme.ink)
                    if let sent = file.file {
                        Text(Self.withSize(Words.NeedsYou.Mail.attachedFile(file: sent), file.size))
                            .scaledFont(12).foregroundColor(Theme.soft)
                    } else if let size = file.size {
                        Text(Self.size(size)).scaledFont(12).foregroundColor(Theme.soft)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("held.mail.file")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("held.mail")
    }

    /// What the call does besides send, in the card's words, when KIFF says so.
    private var flags: [String] {
        [mail.reply ? Words.NeedsYou.Mail.reply : nil,
         mail.draft ? Words.NeedsYou.Mail.draft : nil,
         mail.signature ? Words.NeedsYou.Mail.signature : nil].compactMap { $0 }
    }

    private func field(_ label: String, _ value: String, id: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).scaledFont(11, weight: .semibold).foregroundColor(Theme.soft)
            Text(verbatim: value).scaledFont(14).foregroundColor(Theme.ink)
                .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("held.mail." + id)
    }

    nonisolated static func size(_ bytes: Int) -> String { ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file) }
    nonisolated static func withSize(_ line: String, _ bytes: Int?) -> String { bytes.map { line + " · " + size($0) } ?? line }
}

/// Change on a held send: the person's own words for the taf, at most 280 characters. Shown back as they'll be signed before
/// Face ID; sending refuses this call with them, and the taf drafts again as a new hold.
struct ChangeSheet: View {
    @Environment(\.dismiss) private var dismiss
    let send: (String) -> Void
    @State private var typed = ""
    @State private var confirming: String?

    private var note: String? { KIFFClient.changeNote(typed) }
    private var tooLong: Bool { typed.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count > KIFFClient.noteLimit }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    // The Drive wrapper, as every field: an editor, since the words may run to a few lines.
                    DriveField(Words.NeedsYou.changeLabel, text: $typed, kind: .editor)
                        .frame(minHeight: 90)
                        .accessibilityIdentifier("held.change.field")
                } header: {
                    Text(Words.Drawn.NeedsYou.changeLabel)
                } footer: {
                    Text(tooLong ? Words.NeedsYou.changeTooLong : Words.NeedsYou.changeHint)
                        .foregroundColor(tooLong ? Theme.no : Theme.soft)
                }
            }
            .navigationTitle(Words.NeedsYou.change)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(Words.Drawn.NeedsYou.changeSend) { confirming = note }
                        .disabled(note == nil)
                        .confirming()
                        .accessibilityIdentifier("held.change.send")
                }
            }
            // The words shown back exactly as they'll be signed, before Face ID.
            .confirmationDialog(Words.NeedsYou.change, isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }),
                                titleVisibility: .visible, presenting: confirming) { words in
                Button(Words.Drawn.NeedsYou.changeSend) { dismiss(); send(words) }.confirming()
                Button(Words.Common.cancel, role: .cancel) {}
            } message: { words in
                Text(Words.NeedsYou.changeConfirm(words: words))
            }
        }
    }
}
