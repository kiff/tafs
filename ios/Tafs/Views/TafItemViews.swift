import SwiftUI

/// What a taf made and keeps up to date, on its Activity (`TafActivityList`'s `.items`): one generic card each
/// (`TafItemCard`), newest change first, drawn from what tafs cloud served and nothing else, as the Mac's
/// `TafItemsPanel`; More while tafs cloud names a next page. Where tafs cloud keeps none, nothing is drawn.
struct TafItemsPanel: View {
    @EnvironmentObject private var model: AppModel
    let tafID: UUID

    var body: some View {
        let kept = model.tafItems[tafID]
        Group {
            if let kept, !kept.items.isEmpty || kept.next != nil {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(kept.items) { TafItemCardView(card: TafsCloud.TafItemCard($0)) }
                    // A short or empty page that still names a next keeps More: the cursor decides, never a count.
                    if kept.next != nil {
                        Button(Words.Common.more) { Task { await model.loadItems(tafID, more: true) } }
                            .buttonStyle(.bordered).tint(Theme.soft).disabled(kept.loading)
                            .accessibilityIdentifier("items.more")
                    }
                }
            }
        }
        .task(id: tafID) { await model.loadItems(tafID) }
    }
}

/// One item as a card that leads with what it holds (design/typed-items-mockup, frame 2): its layout follows the fields
/// the item fills, never its kind, so any kind a taf makes gets it too. The icon, kind and state pill; the title and the
/// state's note; a headline, large; the preview at the card's full width; the steps folded into a bar with tafs cloud's
/// `steps_line` and the step under way; the facts tafs cloud marks for the card, in two columns; the source line last.
/// An item waiting on the person is outlined. A tap opens the whole item (`TafItemOpenedView`, frame 3). Every word is
/// tafs cloud's, drawn as the iPhone draws tafs cloud's words (`KIFFMapping.visible`); each value's `display` is drawn
/// exactly as served. Words the taf quoted from someone else (`by: them`) are set apart by a bar, in italics. An item
/// that fills only a title and a state draws as before.
struct TafItemCardView: View {
    let card: TafsCloud.TafItemCard
    @State private var opened = false

    var body: some View {
        Button { opened = true } label: {
            Panel(stroke: card.waiting ? Self.color(card.tone) : Theme.line) {
                TafItemParts.header(card)
                TafItemParts.said(card.title, size: 16, weight: .semibold)
                if let note = card.note { TafItemParts.said(note, size: 13, weight: .regular, color: Theme.soft) }
                if let headline = card.headline { TafItemParts.headline(headline) }
                if let preview = card.preview { TafItemParts.preview(preview) }
                if !card.steps.isEmpty { TafItemParts.stepsBar(card) }
                if !card.cardFacts.isEmpty { TafItemParts.facts(card.cardFacts) }
                Text(verbatim: KIFFMapping.visible(card.source)).scaledFont(12).foregroundColor(Theme.dim)
            }
            .background(card.waiting ? Self.color(card.tone).opacity(0.06) : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .contain)
        .sheet(isPresented: $opened) { TafItemOpenedView(card: card) }
    }

    /// The contract's icons as SF Symbols, as the Mac's; the generic one for any other (the card's fallback).
    static func symbol(_ icon: String) -> String { TafItemParts.symbol(icon) }

    /// The contract's tones as the app's colours, as the Mac's; `neutral` (dim) for any other.
    static func color(_ tone: String) -> Color { TafItemParts.color(tone) }
}

/// An item opened from its card (design/typed-items-mockup, frame 3): all of it, as `read_item` gives the taf. The
/// preview first, then the headline, every fact, every step with its time, its links and the source line.
struct TafItemOpenedView: View {
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    let card: TafsCloud.TafItemCard

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    TafItemParts.header(card)
                    TafItemParts.said(card.title, size: 22, weight: .bold)
                    if let note = card.note { TafItemParts.said(note, size: 14, weight: .regular, color: Theme.soft) }
                    if let preview = card.preview { TafItemParts.preview(preview) }
                    if let headline = card.headline { TafItemParts.headline(headline) }
                    if !card.facts.isEmpty { TafItemParts.facts(card.facts) }
                    if !card.steps.isEmpty { TafItemParts.everyStep(card) }
                    ForEach(Array(card.links.enumerated()), id: \.offset) { _, link in
                        // https only, to the host the item names, and what opens is the address as it was checked:
                        // anything else draws as text, never opens.
                        if let url = TafsCloud.TafItem.opened(link) {
                            Button { openURL(url) } label: {
                                Label(KIFFMapping.visible(link.text), systemImage: "arrow.up.forward.square").scaledFont(14)
                            }
                            .accessibilityHint(Text(verbatim: link.host))
                        } else {
                            Text(verbatim: KIFFMapping.visible(link.text)).scaledFont(14).foregroundColor(Theme.soft)
                        }
                    }
                    Text(verbatim: KIFFMapping.visible(card.source)).scaledFont(12).foregroundColor(Theme.dim)
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(Theme.background)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(Words.Common.close) { dismiss() } }
            }
        }
        .presentationDetents([.large])
    }
}

/// The parts a card and an opened item share, drawn from what tafs cloud served and nothing else. On the main actor, as
/// the views that draw them.
@MainActor
enum TafItemParts {
    /// The item's icon on a tinted square, its kind, and its state pill in the state's tone.
    static func header(_ card: TafsCloud.TafItemCard) -> some View {
        HStack(alignment: .center, spacing: 10) {
            Image(systemName: symbol(card.icon)).scaledFont(14, weight: .semibold).foregroundColor(color(card.tone))
                .frame(width: 30, height: 30)
                .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Theme.raised))
                .accessibilityHidden(true)
            said(card.kindLabel, size: 13, weight: .semibold, color: Theme.dim)
            Spacer(minLength: 8)
            if let label = card.stateLabel {
                Text(verbatim: KIFFMapping.visible(label)).scaledFont(12, weight: .semibold).foregroundColor(color(card.tone))
                    .padding(.horizontal, 10).padding(.vertical, 4)
                    .background(Capsule().fill(color(card.tone).opacity(0.14)))
            }
        }
    }

    /// The headline: its label small, its `display` large under it, as served.
    static func headline(_ value: TafsCloud.TafItem.Value) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            said(value.label, size: 13, weight: .regular, color: Theme.soft)
            quotation(value.quoted) {
                Text(verbatim: value.display).italic(value.quoted).scaledFont(26, weight: .bold).foregroundColor(Theme.ink)
            }
        }
    }

    /// Facts in two columns, each its label small over its `display`.
    static func facts(_ facts: [TafsCloud.TafItem.Value]) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), alignment: .topLeading), GridItem(.flexible(), alignment: .topLeading)],
                  alignment: .leading, spacing: 10) {
            ForEach(Array(facts.enumerated()), id: \.offset) { _, fact in
                VStack(alignment: .leading, spacing: 2) {
                    said(fact.label, size: 12, weight: .regular, color: Theme.soft)
                    quotation(fact.quoted) {
                        Text(verbatim: fact.display).italic(fact.quoted).scaledFont(15).foregroundColor(Theme.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    /// The steps folded: one segment a step in its state's tone, then `steps_line` and the step under way.
    static func stepsBar(_ card: TafsCloud.TafItemCard) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 4) {
                ForEach(Array(card.steps.enumerated()), id: \.offset) { _, step in
                    Capsule().fill(color(TafsCloud.TafItem.drawnTone(step.state.tone))).frame(height: 4)
                }
            }
            .accessibilityHidden(true)
            let parts = [card.stepsLine.map { KIFFMapping.visible($0) }, card.currentStep.map { KIFFMapping.visible($0.text) }]
                .compactMap { $0 }
            if !parts.isEmpty {
                Text(verbatim: parts.joined(separator: " · ")).scaledFont(12, weight: .semibold).foregroundColor(Theme.dim)
            }
        }
    }

    /// Every step with its time, as the opened item shows them.
    static func everyStep(_ card: TafsCloud.TafItemCard) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let line = card.stepsLine {
                Text(verbatim: KIFFMapping.visible(line)).scaledFont(12, weight: .semibold).foregroundColor(Theme.dim)
            }
            ForEach(Array(card.steps.enumerated()), id: \.offset) { _, step in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Circle().fill(color(TafsCloud.TafItem.drawnTone(step.state.tone))).frame(width: 7, height: 7)
                        .accessibilityHidden(true)
                    said(TafsCloud.TafItem.Said(text: step.text, by: step.by), size: 14, weight: step.current ? .semibold : .regular)
                    Spacer(minLength: 8)
                    if let at = step.atDisplay { Text(verbatim: at).scaledFont(12).foregroundColor(Theme.dim) }
                }
            }
        }
    }

    /// Someone else's words, set apart by a bar; anything else as it is.
    @ViewBuilder
    static func quotation<Content: View>(_ quoted: Bool, @ViewBuilder _ content: () -> Content) -> some View {
        if quoted {
            HStack(alignment: .top, spacing: 8) {
                RoundedRectangle(cornerRadius: 1).fill(Theme.line).frame(width: 2).accessibilityHidden(true)
                content()
            }
        } else {
            content()
        }
    }

    /// A line as its words are: the taf's own plainly, someone else's (`them`) as a quotation.
    static func said(_ line: TafsCloud.TafItem.Said, size: CGFloat, weight: Font.Weight, color: Color = Theme.ink) -> some View {
        quotation(line.quoted) {
            Text(verbatim: KIFFMapping.visible(line.text)).italic(line.quoted).scaledFont(size, weight: weight).foregroundColor(color)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder
    static func preview(_ preview: TafsCloud.TafItem.Preview) -> some View {
        switch preview {
        case .text(let line):
            said(line, size: 13, weight: .regular, color: Theme.soft)
        case .table(let columns, let rows, let by):
            quotation(by == "them") {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        ForEach(Array(columns.enumerated()), id: \.offset) { _, c in
                            Text(verbatim: KIFFMapping.visible(c)).scaledFont(12, weight: .semibold).foregroundColor(Theme.dim)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                        HStack {
                            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                                Text(verbatim: KIFFMapping.visible(cell)).scaledFont(13).foregroundColor(Theme.ink)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                    }
                }
            }
        case .picture(_, let alt):
            // The picture's bytes come through tafs cloud's preview route; until it's read here, its words stand for it.
            Label(KIFFMapping.visible(alt), systemImage: "photo").scaledFont(13).foregroundColor(Theme.soft)
        case .products(let picks, let how):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(picks.enumerated()), id: \.offset) { _, pick in
                    HStack(alignment: .top, spacing: 10) {
                    // Its picture, as frame 2 draws one on each pick: tafs cloud's own thumb, its words standing for it
                    // until the bytes are read here, as an item's other pictures. None when tafs cloud serves none.
                    if let alt = pick.pictureAlt {
                        RoundedRectangle(cornerRadius: 8).fill(Theme.background)
                            .frame(width: 56, height: 56)
                            .overlay(Image(systemName: "photo").foregroundColor(Theme.dim))
                            .accessibilityLabel(Text(verbatim: alt))
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            // Its place, as frame 2 numbers the picks, written as each language writes one; a late find has none.
                            if let rank = pick.rank {
                                Text(verbatim: Words.Commerce.rank(rank: String(rank))).scaledFont(13, weight: .bold).foregroundColor(Theme.dim)
                            }
                            // The shop's own title, as frame 2 draws it: plain bold, no quotation bar (the shop is named under it).
                            Text(verbatim: KIFFMapping.visible(pick.title.text)).scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                        }
                        HStack(spacing: 6) {
                            Text(verbatim: pick.from ? Words.Commerce.priceFrom(price: pick.price) : pick.price)
                                .scaledFont(14, weight: .semibold).foregroundColor(Theme.ink)
                            Text(verbatim: KIFFMapping.visible(pick.shop)).scaledFont(13).foregroundColor(Theme.soft)
                        }
                        if let was = pick.was {
                            Text(verbatim: Words.Commerce.priceWas(price: was)).scaledFont(12).foregroundColor(Theme.dim)
                        }
                    }
                    }
                    // Each pick its own rounded card, as frame 2 draws them.
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    // Panel with a line, as frame 2: the secondary lines keep their 4.5:1 on it, light and dark.
                    .background(RoundedRectangle(cornerRadius: 12).fill(Theme.panel))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line))
                    .accessibilityElement(children: .combine)
                }
                if let how { said(how, size: 12, weight: .regular, color: Theme.dim) }
            }
            .accessibilityIdentifier("item-products")
        case .unknown:
            EmptyView()
        }
    }

    /// The contract's icons as SF Symbols, as the Mac's; the generic one for any other (the card's fallback).
    nonisolated static func symbol(_ icon: String) -> String {
        switch icon {
        case "receipt": return "doc.text"
        case "cart": return "cart"
        case "plane": return "airplane"
        case "train": return "tram"
        case "car": return "car"
        case "bed": return "bed.double"
        case "calendar": return "calendar"
        case "clock": return "clock"
        case "document": return "doc"
        case "signature": return "signature"
        case "person": return "person"
        case "people": return "person.2"
        case "chat": return "bubble.left"
        case "mail": return "envelope"
        case "phone": return "phone"
        case "ticket": return "ticket"
        case "chart": return "chart.bar"
        case "image": return "photo"
        case "money": return "banknote"
        case "box": return "shippingbox"
        case "truck": return "box.truck"
        case "pin": return "mappin"
        case "star": return "star"
        case "bell": return "bell"
        case "check": return "checkmark.circle"
        case "flag": return "flag"
        case "tag": return "tag"
        case "link": return "link"
        case "folder": return "folder"
        default: return "square.stack"
        }
    }

    /// The contract's tones as the app's colours, as the Mac's; `neutral` (dim) for any other.
    nonisolated static func color(_ tone: String) -> Color {
        switch tone {
        case "done": return Theme.ok
        case "waiting_on_you": return Theme.amberText
        case "in_progress": return Theme.blue
        case "failed": return Theme.no
        default: return Theme.dim
        }
    }
}
