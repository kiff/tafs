import SwiftUI

/// The account a held new sign-in landed on, before its yes (`fresh_landed`, as Android's `LandedAccountSheet`): the app and
/// the account, by its name where the app gave one and else by the id or login it binds; whether it's live or in test mode,
/// as planque read it (none for an app without modes); and each connection a yes brings back onto it, by its taf's name in
/// planque's order. Every line is the shared words. Yes goes on to Face ID; Not this account sends nothing.
struct LandedAccountSheet: View {
    let ask: AppModel.LandedAsk
    let onAnswer: (Bool) -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(Words.Connect.landedSignedInAs(app: ask.vendor, account: Self.accountName(ask.view)))
                        .scaledFont(18, weight: .bold).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let mode = AppModel.landedModeLine(ask.view.mode) {
                        Text(mode).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(Words.Connect.landedBringsBack).scaledFont(14).foregroundColor(Theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    ForEach(ask.view.list) { move in
                        Text("· " + (move.taf.isEmpty ? Words.Connect.freshNoTaf : move.taf))
                            .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                    }
                    Button { onAnswer(true) } label: {
                        Text(Words.Connect.landedYes).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .accessibilityIdentifier("connect.landed-yes")
                    Button { onAnswer(false) } label: {
                        Text(Words.Connect.landedNotThis).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("connect.landed-not-this")
                }
                .padding()
            }
        }
    }

    /// The account as the person reads it: the name the app gave, else the id or login it binds (what the yes hashes).
    static func accountName(_ view: FreshLandedView) -> String {
        let name = view.accountName.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? view.vendorAccount : name
    }
}
