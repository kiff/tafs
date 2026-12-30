import SwiftUI

/// Coach's `ask_taf {taf_id, text}`: the person's words for one taf, and "Open in the taf's chat", which opens that taf's own
/// chat with them in its box and sends nothing. The taf's name comes from the list, never from Coach. A taf this phone can't
/// chat with, or may not use, has no button; one the list doesn't hold, once read, or a card that names none, says it's gone.
struct AskTafCard: View {
    @EnvironmentObject private var model: AppModel
    let component: SetupComponent

    var body: some View {
        let words = component.text ?? ""
        let tafID = component.tafID.flatMap { model.tafID(forCloud: $0) }
        Panel {
            if let tafID, let name = model.taf(tafID)?.name {
                Text(name).scaledFont(13, weight: .semibold).foregroundColor(Theme.soft)
            }
            Text(words).scaledFont(15).foregroundColor(Theme.ink).fixedSize(horizontal: false, vertical: true)
            if let tafID, model.canChat(tafID), model.uses(tafID) {
                Button(Words.Record.openTafChat) { model.openTafChat(tafID, with: words, card: component.id) }
                    .buttonStyle(OutlineButtonStyle())
                    .accessibilityIdentifier("ask-taf.open")
            } else if tafID == nil, component.tafID == nil || model.homeRead == .read {
                Text(Words.Taf.gone).scaledFont(13).foregroundColor(Theme.soft)
            }
        }
        .accessibilityElement(children: .contain)
    }
}
