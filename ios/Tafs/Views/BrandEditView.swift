import PhotosUI
import SwiftUI
import UIKit

/// The kit's fields as the owner types them, before tafs cloud checks them (`POST /v1/brand/check`). Never signed as typed:
/// the sign sheet draws tafs cloud's normalised `signed_form`, and that is what's hashed and signed.
struct BrandDraft: Equatable {
    var name = ""
    var signature = ""
    var legalName = ""
    var registry = ""
    var address = ""
    var vat = ""
    /// Each footer line, by language code.
    var footer: [String: String] = [:]
    var accent = ""
    var ink = ""
    /// The named links (shape 2), by slot (`website`, `privacy`, `terms`, `support`, `support_email`), as typed; "" for none.
    var slots: [String: String] = [:]
    /// The other link: its label and URL, as typed.
    var otherLabel = ""
    var otherURL = ""
    /// The logo by the SHA-256 tafs cloud gave it, "" for none.
    var logoSHA256 = ""

    init() {}

    /// From the signed kit, as read (`Kit.readable`: drawn == signed), or empty for a first kit. A kit signed in the earlier
    /// form (shape 1) brings every field but its links, which have no slot of their own: the screen says so (`reshape`),
    /// and the sign sheet shows exactly what the new form signs.
    init(_ kit: TafsCloud.Brand.Kit?) {
        guard let kit else { return }
        name = kit.name
        signature = kit.signature
        legalName = kit.company.legalName
        registry = kit.company.registry
        address = kit.company.address
        vat = kit.company.vat
        footer = kit.footer
        accent = kit.accent
        ink = kit.ink
        if let named = kit.slots {
            for (key, page) in named.pages { slots[key] = page.url }
            if let email = named.supportEmail { slots["support_email"] = email.address }
            otherLabel = named.other?.label ?? ""
            otherURL = named.other?.url ?? ""
        }
        logoSHA256 = kit.logo?.sha256 ?? ""
    }

    /// The fields as `POST /v1/brand/check` takes them: tafs cloud checks and normalises them, and keeps nothing.
    var fields: JCS.Value {
        .object([
            "name": .string(name),
            "signature": .string(signature),
            "company": .object(["legal_name": .string(legalName), "registry": .string(registry),
                                "address": .string(address), "vat": .string(vat)]),
            "footer": .object(footer.mapValues { .string($0) }),
            "colours": .object(["accent": .string(accent), "ink": .string(ink)]),
            "links": links,
            "logo_sha256": .string(logoSHA256),
        ])
    }

    /// The named links as tafs cloud checks them: each slot only when something's typed in it, so an empty one is absent,
    /// and the other link when either its label or its URL is (tafs cloud refuses one half, in its words).
    var links: JCS.Value {
        var o: [String: JCS.Value] = [:]
        for key in TafsCloud.Brand.Slots.pageKeys + ["support_email"] {
            if let value = slots[key], !Self.blank(value) { o[key] = .string(value) }
        }
        if !Self.blank(otherLabel) || !Self.blank(otherURL) {
            o["other"] = .object(["label": .string(otherLabel), "url": .string(otherURL)])
        }
        return .object(o)
    }

    private static func blank(_ s: String) -> Bool { s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
}

/// Account › Brand › Change (docs/api.md): the owner types the kit, tafs cloud checks it, and the sign sheet shows exactly
/// what's signed before Face ID. Every label, button and line is tafs cloud's (`Brand.Words`); only Approve, Cancel and the
/// Face ID line are the app's own, as on every signing sheet. A check the phone can't tie to its form (`signable`) is never
/// offered for signing: the screen says nothing was signed (`check_unread`).
struct BrandEditView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let brand: TafsCloud.Brand
    /// The kit as read again after it was signed.
    let signed: (TafsCloud.Brand) -> Void

    @State private var draft: BrandDraft
    @State private var photo: PhotosPickerItem?
    @State private var busy = false
    /// tafs cloud's words for why a check or an upload was refused, or that nothing could be signed.
    @State private var line: String?
    @State private var check: TafsCloud.BrandCheck?
    @State private var signing = false
    /// The draft drawn as the real mail, read again a moment after each change; none until it's read.
    @State private var preview: TafsCloud.BrandPreview?
    /// tafs cloud's words for why the draft can't be previewed as it is (a field it refuses).
    @State private var previewLine: String?

    init(brand: TafsCloud.Brand, signed: @escaping (TafsCloud.Brand) -> Void) {
        self.brand = brand
        self.signed = signed
        _draft = State(initialValue: BrandDraft(brand.kit))
    }

    private var w: TafsCloud.Brand.Words { brand.words }

    var body: some View {
        Form {
            // A kit signed in the earlier form: its links have no slot here, and signing again uses the named ones.
            if brand.kit?.shape == 1, let reshape = w.reshape {
                Section {
                    Text(reshape).scaledFont(14).foregroundColor(Theme.soft).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("brand.reshape")
                }
            }
            // Who the mail is from (the name, signature and company lines), apart from how it looks (the logo and colours).
            Section {
                field("name", $draft.name, help: w.help["name"], shows: w.whereLines["name"])
                field("signature", $draft.signature, help: w.help["signature"], shows: w.whereLines["signature"])
                field("legal_name", $draft.legalName, help: w.help["legal_name"])
                field("registry", $draft.registry, help: w.help["registry"])
                field("address", $draft.address, help: w.help["address"])
                field("vat", $draft.vat, help: w.help["vat"], shows: w.whereLines["company"])
            }
            Section {
                logoRow
                colourField("accent", $draft.accent)
                colourField("ink", $draft.ink)
            }
            Section(w.fields["footer"] ?? "") {
                ForEach(draft.footer.keys.sorted(), id: \.self) { lang in
                    DriveField(lang, text: Binding(get: { draft.footer[lang] ?? "" }, set: { draft.footer[lang] = $0 }))
                        .accessibilityLabel("\(w.fields["footer"] ?? "") \(lang)")
                }
                let unused = brand.limits.languages.filter { draft.footer[$0] == nil }
                if let add = w.actions["footer_add"], !unused.isEmpty {
                    Menu(add) {
                        ForEach(unused, id: \.self) { lang in Button(lang) { draft.footer[lang] = "" } }
                    }
                    .accessibilityIdentifier("brand.footer-add")
                }
                if let shows = w.whereLines["footer"] { Text(shows).scaledFont(13).foregroundColor(Theme.dim) }
            }
            // The named links: each slot by its name, where it shows, and the keyboard its value takes.
            Section {
                ForEach(TafsCloud.Brand.Slots.pageKeys, id: \.self) { key in
                    slotField(key, "https://", keyboard: .URL)
                }
                slotField("support_email", "", keyboard: .emailAddress)
                VStack(alignment: .leading, spacing: 4) {
                    DriveField(w.slots["other"] ?? "", text: $draft.otherLabel).accessibilityIdentifier("brand.slot.other.label")
                    DriveField("https://", text: $draft.otherURL)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .accessibilityIdentifier("brand.slot.other.url")
                    if let shows = w.whereSlots["other"] { Text(shows).scaledFont(13).foregroundColor(Theme.dim) }
                }
            } header: {
                Text(w.fields["links"] ?? "")
            } footer: {
                if let help = w.help["links"] { Text(help) }
            }
            // The draft as the real mail, drawn by tafs cloud a moment after each change: no script, no network.
            if let title = w.previewTitle {
                Section {
                    if let preview {
                        MailPreviewView(html: preview.replyHTML)
                            .frame(height: 460)
                            .accessibilityIdentifier("brand.preview")
                    } else if previewLine == nil {
                        ProgressView().frame(maxWidth: .infinity)
                    }
                    if let previewLine {
                        Text(previewLine).scaledFont(13).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("brand.preview-line")
                    }
                } header: {
                    Text(title)
                } footer: {
                    if let note = w.previewNote { Text(note) }
                }
            }
            if let line {
                Section {
                    Text(line).scaledFont(14).foregroundColor(Theme.no).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("brand.edit-line")
                }
            }
            if let label = w.actions["check"] {
                Section {
                    Button(label) { Task { await runCheck() } }
                        .disabled(busy)
                        .accessibilityIdentifier("brand.check")
                } footer: {
                    if let help = w.help["sign"] { Text(help) }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .screenBackground()
        .navigationTitle(w.actions["edit"] ?? w.title ?? "")
        .task(id: draft) { await readPreview() }
        .onChange(of: photo) { item in
            guard let item else { return }
            Task { await upload(item) }
        }
        .sheet(isPresented: $signing) {
            if let check {
                BrandSignSheet(check: check, words: w, busy: busy) { await sign(check) }.environmentObject(model)
            }
        }
    }

    @ViewBuilder private var logoRow: some View {
        HStack {
            Text(w.fields["logo"] ?? "")
            Spacer()
            if draft.logoSHA256.isEmpty {
                if let add = w.actions["logo_add"] { PhotosPicker(add, selection: $photo, matching: .images) }
            } else {
                if let change = w.actions["logo_change"] { PhotosPicker(change, selection: $photo, matching: .images) }
                if let remove = w.actions["logo_remove"] {
                    Button(remove, role: .destructive) { draft.logoSHA256 = "" }.buttonStyle(.borderless)
                }
            }
        }
        .disabled(busy)
        if let help = w.help["logo"] { Text(help).scaledFont(13).foregroundColor(Theme.dim) }
        if let shows = w.whereLines["logo"] { Text(shows).scaledFont(13).foregroundColor(Theme.dim) }
    }

    /// A field, with tafs cloud's line for what it is and, beside it, where it shows in the mail.
    private func field(_ key: String, _ text: Binding<String>, help: String? = nil, shows: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            DriveField(w.fields[key] ?? "", text: text).accessibilityIdentifier("brand.field.\(key)")
            if let help { Text(help).scaledFont(13).foregroundColor(Theme.dim) }
            if let shows { Text(shows).scaledFont(13).foregroundColor(Theme.dim) }
        }
    }

    /// A named link: the slot's name over its value, with the keyboard it takes and where it shows.
    private func slotField(_ key: String, _ prompt: String, keyboard: UIKeyboardType) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(w.slots[key] ?? "").scaledFont(13).foregroundColor(Theme.soft)
            DriveField(prompt, text: Binding(get: { draft.slots[key] ?? "" }, set: { draft.slots[key] = $0 }))
                .keyboardType(keyboard).textInputAutocapitalization(.never).autocorrectionDisabled()
                .accessibilityLabel(w.slots[key] ?? "")
                .accessibilityIdentifier("brand.slot.\(key)")
            if let shows = w.whereSlots[key] { Text(shows).scaledFont(13).foregroundColor(Theme.dim) }
        }
    }

    /// The draft as the real mail, read a moment after the last change (tafs cloud allows a few a minute): its HTML, or
    /// tafs cloud's words for a field it refuses. An earlier preview stays while the next is read.
    private func readPreview() async {
        guard w.previewTitle != nil else { return }
        try? await Task.sleep(nanoseconds: 900_000_000)
        guard !Task.isCancelled else { return }
        do {
            let read = try await model.cloud.brandPreview(draft.fields)
            guard !Task.isCancelled else { return }
            preview = read
            previewLine = nil
        } catch {
            guard !Task.isCancelled else { return }
            preview = nil
            previewLine = Self.refusalLine(error)
        }
    }

    /// A colour: its hex, as tafs cloud keeps and signs it, and beside it the system colour picker on the same value. Picking
    /// writes `#rrggbb` into the field (sRGB, lowercase, no opacity), so what's checked and signed is always the hex drawn;
    /// a hex that isn't one shows the picker on black until a colour is picked or typed.
    private func colourField(_ key: String, _ hex: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                DriveField(w.fields[key] ?? "", text: hex)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .scaledFont(15, design: .monospaced)
                ColorPicker(w.fields[key] ?? "", selection: Binding(
                    get: { BrandView.colour(hex.wrappedValue.lowercased()) ?? .black },
                    set: { if let picked = Self.hex(UIColor($0)) { hex.wrappedValue = picked } }
                ), supportsOpacity: false)
                .labelsHidden()
                .accessibilityIdentifier("brand.colour.\(key)")
            }
            if let help = w.help[key] { Text(help).scaledFont(13).foregroundColor(Theme.dim) }
            if let shows = w.whereLines[key] { Text(shows).scaledFont(13).foregroundColor(Theme.dim) }
        }
    }

    /// A picked colour as tafs cloud keeps one: `#rrggbb` in sRGB, lowercase. A colour outside sRGB (Display P3, say) is
    /// clamped to it, never sent as another space's numbers; none for a colour that has no RGB form.
    static func hex(_ colour: UIColor) -> String? {
        guard let srgb = CGColorSpace(name: CGColorSpace.sRGB),
              let c = colour.cgColor.converted(to: srgb, intent: .defaultIntent, options: nil),
              let parts = c.components, parts.count >= 3 else { return nil }
        let byte = { (v: CGFloat) in Int((min(max(v, 0), 1) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", byte(parts[0]), byte(parts[1]), byte(parts[2]))
    }

    /// tafs cloud's words for a refusal, as it sent them (`brand_*`), else the error's own line.
    static func refusalLine(_ error: Error) -> String {
        if let refused = error as? TafsCloud.CloudError { return refused.words ?? refused.message }
        return error.localizedDescription
    }

    private func upload(_ item: PhotosPickerItem) async {
        busy = true
        line = nil
        defer { busy = false; photo = nil }
        do {
            guard let data = try await item.loadTransferable(type: Data.self) else { return }
            // tafs cloud reads the bytes, refuses what it doesn't take in its own words, and draws the logo again as a PNG.
            draft.logoSHA256 = try await model.uploadBrandLogo(data).sha256
        } catch {
            line = Self.refusalLine(error)
        }
    }

    private func runCheck() async {
        busy = true
        line = nil
        defer { busy = false }
        do {
            guard let answer = try await model.cloud.brandCheck(draft.fields), answer.signable else {
                // A check the phone can't rebuild, or whose prompt or hosts aren't its form's: nothing is offered to sign.
                line = w.checkUnread
                return
            }
            check = answer
            signing = true
        } catch {
            line = Self.refusalLine(error)
        }
    }

    private func sign(_ check: TafsCloud.BrandCheck) async {
        busy = true
        defer { busy = false }
        do {
            let read = try await model.signBrand(check)
            signing = false
            signed(read)
            dismiss()
        } catch {
            signing = false
            line = Self.refusalLine(error)
        }
    }
}

/// What a brand kit's signature covers, drawn from tafs cloud's `signed_form` (never what was typed), before Face ID: the
/// sender, signature and company lines, the logo itself (verified against `logo_sha256`), the colours, every link by its
/// label and URL, every language's footer, the hosts the mail will link to (ASCII), and tafs cloud's prompt, word for
/// word. Approve is offered only for a check that's `signable` with its logo verified.
struct BrandSignSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let check: TafsCloud.BrandCheck
    let words: TafsCloud.Brand.Words
    let busy: Bool
    let approve: () async -> Void
    /// The signed logo, drawn only once its bytes hash to the form's `logo_sha256`.
    @State private var logo: UIImage?
    /// Whether what the logo shows is verified: no logo, or one whose bytes hash to the signed value.
    @State private var logoVerified = false

    var body: some View {
        NavigationStack {
            List {
                Section(words.signHeading ?? "") {
                    line("name", check.signedForm["name"]?.string)
                    line("signature", check.signedForm["signature"]?.string)
                    line("legal_name", check.signedForm["company"]?["legal_name"]?.string)
                    line("registry", check.signedForm["company"]?["registry"]?.string)
                    line("address", check.signedForm["company"]?["address"]?.string)
                    line("vat", check.signedForm["company"]?["vat"]?.string)
                    line("accent", check.signedForm["colours"]?["accent"]?.string)
                    line("ink", check.signedForm["colours"]?["ink"]?.string)
                    // The logo itself, as signed: drawn only from bytes that hash to `logo_sha256`, never its hash alone.
                    if Self.logoSHA(check.signedForm) != nil {
                        LabeledContent(words.fields["logo"] ?? "") {
                            if let logo {
                                Image(uiImage: logo).resizable().scaledToFit().frame(maxHeight: 64)
                                    .accessibilityIdentifier("brand.sign-logo")
                            } else {
                                ProgressView()
                            }
                        }
                    }
                }
                // Every signed link, by its name (a slot's, or the label signed with it) and its value, as it goes into each mail.
                let links = Self.links(check.signedForm, words: words)
                if !links.isEmpty {
                    Section(words.fields["links"] ?? "") {
                        ForEach(Array(links.enumerated()), id: \.offset) { _, link in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(link.name).scaledFont(15)
                                Text(link.value).scaledFont(13, design: .monospaced).foregroundColor(Theme.soft)
                            }
                            .accessibilityElement(children: .combine)
                            .accessibilityIdentifier("brand.sign-link")
                        }
                    }
                }
                // The signature covers every language's footer, so each is listed.
                Section(words.signFooters ?? "") {
                    ForEach(Self.footers(check.signedForm), id: \.0) { lang, text in
                        LabeledContent(lang, value: text)
                    }
                }
                if !check.hostsASCII.isEmpty {
                    Section(words.signHosts ?? "") {
                        ForEach(check.hostsASCII, id: \.self) { host in
                            Text(host).scaledFont(15, design: .monospaced).accessibilityIdentifier("brand.sign-host")
                        }
                    }
                }
                Section {
                    Text(check.prompt).scaledFont(15, weight: .semibold).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("brand.sign-prompt")
                    ApprovalGate {
                        Button(Words.Approval.approve) { Task { await approve() } }
                            .buttonStyle(PrimaryButtonStyle())
                            .disabled(!Self.approvable(check, logoVerified: logoVerified, busy: busy))
                            .accessibilityIdentifier("brand.sign-approve")
                    }
                    Text(Words.Coach.approvingAsks(biometry: "\(Biometry.name)")).scaledFont(12).foregroundColor(Theme.dim)
                }
            }
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() } } }
            .task(id: Self.logoSHA(check.signedForm)) { await readLogo() }
        }
    }

    /// Approve is offered only for a check that's `signable`, whose logo (if any) is drawn from verified bytes.
    static func approvable(_ check: TafsCloud.BrandCheck, logoVerified: Bool, busy: Bool) -> Bool {
        !busy && check.signable && logoVerified
    }

    /// The signed form's logo hash, or none for a kit with no logo.
    static func logoSHA(_ form: JCS.Value) -> String? {
        guard let sha = form["logo_sha256"]?.string, !sha.isEmpty else { return nil }
        return sha
    }

    /// Reads the signed logo by its hash only (`BrandView.logoPath`) and keeps it only when its bytes hash to that value.
    private func readLogo() async {
        logo = nil
        guard let sha = Self.logoSHA(check.signedForm) else { logoVerified = true; return }
        logoVerified = false
        guard let path = BrandView.logoPath(sha),
              let data = try? await model.cloud.sendData("GET", path, body: Optional<[String: String]>.none),
              BrandView.logoMatches(data, sha256: sha), let image = UIImage(data: data) else { return }
        logo = image
        logoVerified = true
    }

    @ViewBuilder private func line(_ key: String, _ value: String?) -> some View {
        if let value, !value.isEmpty { LabeledContent(words.fields[key] ?? "", value: value) }
    }

    /// The signed form's footers, by language code, in a stable order.
    /// Every link `signed_form` holds, as the sheet lists it: shape 1's by its label and URL; shape 2's by slot, in tafs
    /// cloud's order, each by its name in tafs cloud's words and its value (the other link by its signed label and its
    /// name beside it). A slot this app doesn't know is listed by its key, so nothing signed goes unlisted (and
    /// `signable` refuses such a form anyway).
    static func links(_ form: JCS.Value, words: TafsCloud.Brand.Words) -> [(name: String, value: String)] {
        switch form["links"] {
        case .array(let links)?:
            return links.map { (name: $0["label"]?.string ?? "", value: $0["url"]?.string ?? "") }
        case .object(let named)?:
            let known = TafsCloud.Brand.Slots.order
            return (known + named.keys.filter { !known.contains($0) }.sorted()).compactMap { key in
                guard let slot = named[key] else { return nil }
                if key == "other" {
                    let label = slot["label"]?.string ?? ""
                    let name = words.slots["other"].map { "\(label) (\($0))" } ?? label
                    return (name: name, value: slot["url"]?.string ?? "")
                }
                return (name: words.slots[key] ?? key, value: slot.string ?? ((try? JCS.canonical(slot)).flatMap { String(data: $0, encoding: .utf8) } ?? ""))
            }
        default:
            return []
        }
    }

    static func footers(_ form: JCS.Value) -> [(String, String)] {
        guard case .object(let o)? = form["footer"] else { return [] }
        return o.keys.sorted().compactMap { k in o[k]?.string.map { (k, $0) } }
    }
}
