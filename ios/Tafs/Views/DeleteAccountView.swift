import SwiftUI

/// Deleting the account (kiff/tafs#185, App Store Review Guideline 5.1.1(v)): its own sheet,
/// opened from Settings. It says what goes, then deletes everything behind Face ID:
/// tafs cloud and kiff/agents, planque, then KIFF, and signs out.
struct DeleteAccountView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var deleting = false

    var body: some View {
        NavStack {
            List {
                Section {
                    Text(Words.Settings.DeleteAccount.warning)
                        .scaledFont(15, weight: .semibold)
                }
                // Their data first, above what goes (the mockup's frame 1): none of it can be had once the account is deleted.
                // Download my data's line where it's offered; else today's, for Export my chats.
                Section {
                    Text(model.dataExportOn ? Words.Settings.DeleteAccount.downloadFirst : Words.Settings.DeleteAccount.exportFirst)
                        .scaledFont(13).foregroundColor(Theme.dim)
                }
                YourDataSection()
                Section(Words.Settings.DeleteAccount.whatGoes) {
                    Label(Words.Settings.DeleteAccount.goesTafs, systemImage: "person.2")
                    Label(Words.Settings.DeleteAccount.goesSignIns, systemImage: "link")
                    Label(Words.Settings.DeleteAccount.goesCards, systemImage: "creditcard")
                    Label(Words.Settings.DeleteAccount.goesRecords, systemImage: "doc.text")
                }
                .scaledFont(14)
                if let why = model.deleteAccountError {
                    Section {
                        Text(why).scaledFont(14).foregroundColor(Theme.no)
                    }
                }
                Section {
                    Button(role: .destructive) {
                        deleting = true
                        Task {
                            let done = await model.deleteAccount()
                            deleting = false
                            if done { dismiss() }
                        }
                    } label: {
                        HStack {
                            Text(model.deleteAccountError == nil ? Words.Settings.DeleteAccount.title : Words.Common.tryAgain)
                            if deleting {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .confirming()
                    .disabled(deleting)
                } footer: {
                    Text(Words.Settings.DeleteAccount.confirmWith(biometry: "\(Biometry.name)"))
                }
            }
            .hiddenScrollBackground()
            .screenBackground()
            .navigationTitle(Words.Settings.DeleteAccount.title)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() }.disabled(deleting).keyboardShortcut(.cancelAction) } }
            .onAppear { model.deleteAccountError = nil }
        }
        // While it deletes, the sheet stays: a step that fails says so here, never on a sheet already swiped away (as on
        // Android and Windows).
        .interactiveDismissDisabled(deleting)
    }
}
