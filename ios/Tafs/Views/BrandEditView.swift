import PhotosUI
import SwiftUI
import UIKit

/// The kit's fields as the owner types them, before tafs cloud checks them (`POST /v1/brand/check`). Never signed as typed:
/// the sign sheet draws tafs cloud's normalised `signed_form`, and that is what's hashed and signed.
struct BrandDraft: Equatable {
    struct Link: Equatable, Identifiable {
        let id = UUID()
        var label = ""
        var url = ""
        static func == (a: Link, b: Link) -> Bool { a.label == b.label && a.url == b.url }
    }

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
    var links: [Link] = []
    /// The logo by the SHA-256 tafs cloud gave it, "" for none.
    var logoSHA256 = ""

    init() {}

    /// From the signed kit, as read (`Kit.readable`: drawn == signed), or empty for a first kit.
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
        links = kit.links.map { Link(label: $0.label, url: $0.url) }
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
            "links": .array(links.map { .object(["label": .string($0.label), "url": .string($0.url)]) }),
            "logo_sha256": .string(logoSHA256),
        ])
    }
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

    init(brand: TafsCloud.Brand, signed: @escaping (TafsCloud.Brand) -> Void) {
        self.brand = brand
        self.signed = signed
        _draft = State(initialValue: BrandDraft(brand.kit))
    }

    private var w: TafsCloud.Brand.Words { brand.words }

    var body: some View {
        Form {
            // Who the mail is from (the name, signature and company lines), apart from how it looks (the logo and colours).
            Section {
                field("name", $draft.name, help: w.help["name"])
                field("signature", $draft.signature, help: w.help["signature"])
                field("legal_name", $draft.legalName, help: w.help["legal_name"])
                field("registry", $draft.registry, help: w.help["registry"])
                field("address", $draft.address, help: w.help["address"])
                field("vat", $draft.vat, help: w.help["vat"])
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
            }
            Section {
                ForEach($draft.links) { $link in
                    VStack(alignment: .leading, spacing: 6) {
                        DriveField(w.fields["links"] ?? "", text: $link.label)
                        DriveField("https://", text: $link.url)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        if let remove = w.actions["link_remove"] {
                            Button(remove, role: .destructive) { draft.links.removeAll { $0.id == link.id } }
                                .scaledFont(13)
                        }
                    }
                }
                if let add = w.actions["link_add"], draft.links.count < (brand.limits.linksMax ?? 4) {
                    Button(add) { draft.links.append(BrandDraft.Link()) }.accessibilityIdentifier("brand.link-add")
                }
            } header: {
                Text(w.fields["links"] ?? "")
            } footer: {
                if let help = w.help["links"] { Text(help) }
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
    }

    private func field(_ key: String, _ text: Binding<String>, help: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            DriveField(w.fields[key] ?? "", text: text).accessibilityIdentifier("brand.field.\(key)")
            if let help { Text(help).scaledFont(13).foregroundColor(Theme.dim) }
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
                // Every signed link, by its label and URL, as it goes into each mail.
                if let links = check.signedForm["links"]?.array, !links.isEmpty {
                    Section(words.fields["links"] ?? "") {
                        ForEach(Array(links.enumerated()), id: \.offset) { _, link in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(link["label"]?.string ?? "").scaledFont(15)
                                Text(link["url"]?.string ?? "").scaledFont(13, design: .monospaced).foregroundColor(Theme.soft)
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
    static func footers(_ form: JCS.Value) -> [(String, String)] {
        guard case .object(let o)? = form["footer"] else { return [] }
        return o.keys.sorted().compactMap { k in o[k]?.string.map { (k, $0) } }
    }
}
