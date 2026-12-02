import CryptoKit
import SwiftUI

/// Account › Brand (docs/api.md, "The account"): the account's signed brand kit, as tafs cloud reads it, in tafs cloud's
/// words. Every label, heading and line comes with the read (`TafsCloud.Brand.Words`): the app writes none of its own.
/// What's drawn is exactly what was signed (`Brand.Kit.readable`): a kit that isn't is said to be unread, never drawn.
/// Changing and signing a kit open from here (`BrandEditView`), on the same read.
struct BrandView: View {
    @EnvironmentObject private var model: AppModel
    /// The kit as read, and as read again once a new one is signed here.
    @State private var brand: TafsCloud.Brand

    init(brand: TafsCloud.Brand) {
        _brand = State(initialValue: brand)
    }
    /// The logo, once its bytes are read and hash to the signed `logo_sha256`; never another picture.
    @State private var logo: UIImage?

    var body: some View {
        List {
            // Changing and signing the kit: for the people who manage the account's tafs, in tafs cloud's words.
            if model.canManageCards, let edit = brand.words.actions["edit"] {
                Section {
                    NavigationLink(edit) { BrandEditView(brand: brand) { brand = $0 }.environmentObject(model) }
                        .accessibilityIdentifier("brand.edit")
                }
            }
            if let kit = brand.kit {
                // Signed in the earlier form: drawn as signed, with tafs cloud's line that signing again uses the named links.
                if kit.shape == 1, let reshape = brand.words.reshape {
                    Section {
                        Text(reshape).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("brand.reshape")
                    }
                }
                kitSections(kit)
            } else if let line = brand.kitUnread ? brand.words.unread : brand.words.none {
                Section {
                    Text(line).scaledFont(15).foregroundColor(brand.kitUnread ? Theme.no : Theme.soft)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier(brand.kitUnread ? "brand.unread" : "brand.none")
                }
            }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.reading)
        .screenBackground()
        .navigationTitle(brand.words.title ?? "")
        .task(id: brand.kit?.logo?.sha256) { await readLogo() }
    }

    @ViewBuilder private func kitSections(_ kit: TafsCloud.Brand.Kit) -> some View {
        let w = brand.words
        Section {
            if kit.logo != nil, let logo {
                Image(uiImage: logo).resizable().scaledToFit().frame(maxHeight: 96)
                    .accessibilityLabel(w.fields["logo"] ?? "")
                    .accessibilityIdentifier("brand.logo")
            }
            row(w.fields["name"], kit.name)
            row(w.fields["signature"], kit.signature)
            if let signed = kit.signedWords {
                Text(signed).scaledFont(13).foregroundColor(Theme.dim).accessibilityIdentifier("brand.signed")
            }
        }
        Section {
            row(w.fields["legal_name"], kit.company.legalName)
            row(w.fields["registry"], kit.company.registry)
            row(w.fields["address"], kit.company.address)
            row(w.fields["vat"], kit.company.vat)
        }
        // Every language's footer, since the signature covers them all.
        Section(w.fields["footer"] ?? "") {
            ForEach(kit.footer.keys.sorted(), id: \.self) { lang in
                row(lang, kit.footer[lang] ?? "")
            }
        }
        Section {
            colourRow(w.fields["accent"], kit.accent)
            colourRow(w.fields["ink"], kit.ink)
        }
        if !kit.links.isEmpty {
            // Each link by its label and the host its signed URL names, in ASCII: never another form of it.
            Section(w.fields["links"] ?? "") {
                ForEach(Array(kit.links.enumerated()), id: \.offset) { _, link in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(link.label).scaledFont(15).foregroundColor(Theme.ink)
                        Text(link.hostASCII).scaledFont(13, design: .monospaced).foregroundColor(Theme.soft)
                    }
                    .accessibilityElement(children: .combine)
                }
                if let help = w.help["links"] { Text(help).scaledFont(13).foregroundColor(Theme.dim) }
            }
        }
        // Shape 2's named links: each slot by its name and the host it names, in ASCII (the support email by its address).
        let named = Self.slotRows(kit, words: w)
        if !named.isEmpty {
            Section(w.fields["links"] ?? "") {
                ForEach(Array(named.enumerated()), id: \.offset) { _, slot in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(slot.name).scaledFont(15).foregroundColor(Theme.ink)
                        Text(slot.value).scaledFont(13, design: .monospaced).foregroundColor(Theme.soft)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    /// A shape 2 kit's slots as the read screen lists them, in tafs cloud's order: a page by the slot's name and its host
    /// in ASCII; the support email by its address; the other link by its signed label and its host.
    static func slotRows(_ kit: TafsCloud.Brand.Kit, words: TafsCloud.Brand.Words) -> [(name: String, value: String)] {
        guard let slots = kit.slots else { return [] }
        return TafsCloud.Brand.Slots.order.compactMap { key in
            switch key {
            case "support_email": return slots.supportEmail.map { (name: words.slots[key] ?? "", value: $0.address) }
            case "other": return slots.other.map { (name: $0.label, value: $0.hostASCII) }
            default: return slots.pages[key].map { (name: words.slots[key] ?? "", value: $0.hostASCII) }
            }
        }
    }

    @ViewBuilder private func row(_ label: String?, _ value: String) -> some View {
        if !value.isEmpty {
            LabeledContent(label ?? "", value: value)
        }
    }

    @ViewBuilder private func colourRow(_ label: String?, _ hex: String) -> some View {
        LabeledContent(label ?? "") {
            HStack(spacing: 8) {
                if let colour = Self.colour(hex) {
                    RoundedRectangle(cornerRadius: 4).fill(colour).frame(width: 20, height: 20)
                        .overlay(RoundedRectangle(cornerRadius: 4).stroke(Theme.line))
                }
                Text(hex).scaledFont(14, design: .monospaced)
            }
        }
    }

    /// A kit colour (`#rrggbb`, as tafs cloud keeps it), or none for any other shape.
    static func colour(_ hex: String) -> Color? {
        guard hex.count == 7, hex.hasPrefix("#"), let v = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return Color(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }

    /// The logo from tafs cloud's own route, with the session (contracts/brand-kit.json): its path is built from the signed
    /// `logo_sha256`, never the `url` sent beside it (which isn't signed), and it's drawn only when its bytes hash to that
    /// same value, so the picture shown is the one signed and the session goes nowhere else.
    private func readLogo() async {
        logo = nil
        guard let sha = brand.kit?.logo?.sha256, let path = Self.logoPath(sha),
              let data = try? await model.cloud.sendData("GET", path, body: Optional<[String: String]>.none),
              Self.logoMatches(data, sha256: sha) else { return }
        logo = UIImage(data: data)
    }

    /// tafs cloud's route for a signed logo: `/v1/brand/logo/` and its SHA-256 as 64 lowercase hex digits; none for any
    /// other value, so nothing taken from an answer becomes a path.
    static func logoPath(_ sha256: String) -> String? {
        guard sha256.utf8.count == 64, sha256.utf8.allSatisfy({ (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }) else { return nil }
        return "/v1/brand/logo/\(sha256)"
    }

    static func logoMatches(_ data: Data, sha256: String) -> Bool {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() == sha256.lowercased()
    }
}

/// The Brand row in Account: shown once tafs cloud's read gives its title, and opens the kit as read.
struct BrandRow: View {
    @EnvironmentObject private var model: AppModel
    @State private var brand: TafsCloud.Brand?

    var body: some View {
        Group {
            if let brand, let title = brand.words.title {
                NavigationLink { BrandView(brand: brand).environmentObject(model) } label: {
                    LabeledContent(title, value: brand.kit?.name ?? "")
                }
                .accessibilityIdentifier("settings.brand")
            }
        }
        .task(id: model.kiffTenant) { brand = try? await model.cloud.brand() }
    }
}
