import SwiftUI

/// tafs cloud's Cards built from what the owner agreed (`built_cards`, docs/secure-connection.md), drawn after the card's
/// Approve on a sheet of their own: KIFF's own preview of exactly the request the approval key signs, never Coach's draft,
/// each Card's lines as KIFF wrote them (blank lines dropped, no direction character). Only this Approve signs, behind a Face
/// ID or Touch ID of its own; Cancel, or the sheet closed, sends nothing (`AppModel.askBuiltCards`). As Android's.
struct BuiltCardsSheet: View {
    @EnvironmentObject private var model: AppModel
    let preview: AppModel.BuiltCardsPreview

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Panel {
                        Eyebrow(text: preview.cardTitle ?? Words.Version.newCard)
                        ForEach(Array(preview.lines.enumerated()), id: \.offset) { _, lines in
                            VStack(alignment: .leading, spacing: 2) {
                                ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                                    Text(line).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .accessibilityIdentifier("built-cards.preview")
                    ApprovalGate {
                        Button(Words.Coach.Answer.approve) { model.answerBuiltCards(true) }
                            .buttonStyle(PrimaryButtonStyle())
                            .accessibilityIdentifier("built-cards.approve")
                    }
                    Text(Words.Coach.approvingAsks(biometry: "\(Biometry.name)"))
                        .scaledFont(12, relativeTo: .caption).foregroundColor(Theme.dim).frame(maxWidth: .infinity)
                }
                .padding(16)
            }
            .background(Theme.coachWash.ignoresSafeArea())
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { model.answerBuiltCards(false) } }
            }
        }
        .tint(Theme.coach)
        // Closed any other way (a swipe, Coach closed under it): nothing is signed, and the approval doesn't wait on it.
        .onDisappear { model.answerBuiltCards(false) }
    }
}
