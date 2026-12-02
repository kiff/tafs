import CryptoKit
import Foundation

/// Account > Brand (docs/api.md, contracts/brand-kit*.json): the account's brand kit as tafs cloud keeps it, read leniently,
/// and the check before it's signed. The phone hashes by no rule of its own: `signed_form` is exactly the object tafs cloud
/// hashed, and the phone recomputes `kit_sha256` as SHA-256 of its JCS form (RFC 8785, `JCS`), so Face ID approves only what
/// was drawn. As Android and the Mac, on the same contract files.
extension TafsCloud {
    struct Brand: Equatable {
        struct Company: Equatable {
            let legalName: String
            let registry: String
            let address: String
            let vat: String
        }

        /// A link as signed: its label and URL, and its host in ASCII (punycode), which is the signed URL's own host. The
        /// screen draws that host only, never the Unicode form tafs cloud sends beside it, so a link can't be drawn as one
        /// site and signed to another.
        struct Link: Equatable {
            let label: String
            let url: String
            let hostASCII: String

            /// The signed URL's host, lower case, as it resolves: https only.
            var urlHost: String? { Brand.httpsHost(url) }
        }

        /// A kit's named links (shape 2, contracts/brand-kit-v2.json), each optional and absent when empty: the four pages,
        /// the support email and one other link, each with the host it names in ASCII. As with shape 1's links, the screen
        /// draws that host only, and a slot whose host isn't its signed value's own is never drawn.
        struct Slots: Equatable {
            struct Page: Equatable {
                let url: String
                let hostASCII: String
                var urlHost: String? { Brand.httpsHost(url) }
            }
            struct Email: Equatable {
                let address: String
                let hostASCII: String
                /// The address's domain, lower case, ASCII only.
                var domain: String? { Brand.emailDomain(address) }
            }
            struct Other: Equatable {
                let label: String
                let url: String
                let hostASCII: String
                var urlHost: String? { Brand.httpsHost(url) }
            }

            /// The page slots, in tafs cloud's order.
            static let pageKeys = ["website", "privacy", "terms", "support"]
            /// Every slot, in tafs cloud's order: the order the mail's footer, the hosts and the prompt name them in.
            static let order = pageKeys + ["support_email", "other"]

            var pages: [String: Page] = [:]
            var supportEmail: Email? = nil
            var other: Other? = nil

            /// As `signed_form` holds them: each present slot's value, and nothing more.
            var form: JCS.Value {
                var o: [String: JCS.Value] = [:]
                for (key, page) in pages { o[key] = .string(page.url) }
                if let e = supportEmail { o["support_email"] = .string(e.address) }
                if let x = other { o["other"] = .object(["label": .string(x.label), "url": .string(x.url)]) }
                return .object(o)
            }

            /// Every slot's host is its signed value's own: a page's or the other link's https host, the email's domain.
            var hostsSigned: Bool {
                pages.values.allSatisfy { $0.urlHost != nil && $0.urlHost == $0.hostASCII.lowercased() }
                    && (supportEmail.map { $0.domain != nil && $0.domain == $0.hostASCII.lowercased() } ?? true)
                    && (other.map { $0.urlHost != nil && $0.urlHost == $0.hostASCII.lowercased() } ?? true)
            }

            /// Every line the screen draws for them.
            var lines: [String] {
                var lines: [String] = []
                for page in pages.values { lines += [page.url, page.hostASCII] }
                if let e = supportEmail { lines += [e.address, e.hostASCII] }
                if let x = other { lines += [x.label, x.url, x.hostASCII] }
                return lines
            }
        }

        /// The kit's logo, by the SHA-256 that's signed: a PNG tafs cloud drew again from what was uploaded. It's read only
        /// from `/v1/brand/logo/<sha256>` (`BrandView.logoPath`); the `url` tafs cloud sends beside it isn't kept, since it
        /// isn't signed.
        struct Logo: Equatable {
            let sha256: String
            var width: Int? = nil
            var height: Int? = nil
        }

        /// The last signed kit.
        struct Kit: Equatable {
            /// The form it was signed in: 1, free links (`links` as a list); 2, named links (`slots`). Mail draws either.
            var shape = 1
            let version: Int?
            let name: String
            let signature: String
            let company: Company
            /// Each footer line, by language code.
            let footer: [String: String]
            let accent: String
            let ink: String
            /// Shape 1's links; none in shape 2.
            let links: [Link]
            /// Shape 2's named links; none in shape 1.
            var slots: Slots? = nil
            let logo: Logo?
            /// Exactly the object tafs cloud hashed.
            let signedForm: JCS.Value
            let kitSHA256: String
            let signedAt: String?
            /// tafs cloud's line for when it was signed and its version, in the person's language and the account's zone
            /// ("Signed Dec 1, 2026 · version 1"): drawn as sent, never formatted here.
            var signedWords: String? = nil

            /// The phone's own recompute: SHA-256 of `signed_form`'s JCS form is `kit_sha256`. A kit for which it isn't is
            /// shown as unread, never as the kit the mail uses.
            var hashMatches: Bool { Brand.sha256(signedForm) == kitSHA256 }

            /// What the screen draws, as the form it would sign: every member, and nothing more. The drawn kit is the
            /// signed one only when this equals `signed_form` exactly.
            var drawnForm: JCS.Value {
                .object([
                    "name": .string(name),
                    "signature": .string(signature),
                    "company": .object(["legal_name": .string(company.legalName), "registry": .string(company.registry),
                                        "address": .string(company.address), "vat": .string(company.vat)]),
                    "footer": .object(footer.mapValues { .string($0) }),
                    "colours": .object(["accent": .string(accent), "ink": .string(ink)]),
                    "links": shape == 2 ? (slots ?? Slots()).form : .array(links.map { .object(["label": .string($0.label), "url": .string($0.url)]) }),
                    "logo_sha256": .string(logo?.sha256 ?? ""),
                ])
            }

            /// Every link's host is its signed URL's own (shape 1), or every slot's its signed value's (shape 2).
            var hostsSigned: Bool {
                links.allSatisfy { $0.urlHost != nil && $0.urlHost == $0.hostASCII.lowercased() } && (slots?.hostsSigned ?? true)
            }

            /// Every line the screen draws, hosts included.
            var drawnLines: [String] {
                var lines: [String] = [name, signature, company.legalName, company.registry, company.address, company.vat, accent, ink]
                lines.append(contentsOf: Array(footer.keys))
                lines.append(contentsOf: Array(footer.values))
                for link in links { lines.append(contentsOf: [link.label, link.url, link.hostASCII]) }
                lines.append(contentsOf: slots?.lines ?? [])
                return lines
            }

            /// Readable as the kit the mail uses: its hash rebuilds, what's drawn is exactly what was hashed, each link's host
            /// is its signed URL's, and no line
            /// holds a character `visible` would change (tafs cloud refuses them when a kit is signed, so one here is never drawn).
            var readable: Bool {
                hashMatches && drawnForm == signedForm && hostsSigned && drawnLines.allSatisfy { KIFFMapping.visible($0) == $0 }
            }
        }

        /// The caps and the logo's types, bytes and pixels, as data: the screen draws them, it holds none of its own.
        struct Limits: Equatable {
            var nameChars: Int? = nil
            var signatureChars: Int? = nil
            var lineChars: Int? = nil
            var linksMax: Int? = nil
            var labelChars: Int? = nil
            var logoTypes: [String] = []
            var logoMaxBytes: Int? = nil
            var logoMaxPx: Int? = nil
            var logoSourceMaxPx: Int? = nil
            /// The drawn PNG's cap, when tafs cloud gives it.
            var logoDrawnMaxBytes: Int? = nil
            /// The languages a footer line may be written in.
            var languages: [String] = []
        }

        /// Every label, help line, button and heading the screen draws, in the person's language: the app writes none.
        struct Words: Equatable {
            var title: String? = nil
            var none: String? = nil
            var fields: [String: String] = [:]
            var help: [String: String] = [:]
            /// The buttons: `edit`, `check`, `logo_add`, `logo_change`, `logo_remove`, `link_add`, `link_remove`, `footer_add`.
            var actions: [String: String] = [:]
            var signHeading: String? = nil
            var signFooters: String? = nil
            var signHosts: String? = nil
            /// What the screen says when tafs cloud's kit can't be shown here (`kitUnread`).
            var unread: String? = nil
            /// What the edit screen says when a check came back that the phone can't sign (not `signable`): nothing was signed.
            var checkUnread: String? = nil
            /// Where each part shows in the mail, by field (`name`, `signature`, `company`, `footer`, `accent`, `ink`, `logo`,
            /// `links`), and by slot (`whereSlots`).
            var whereLines: [String: String] = [:]
            var whereSlots: [String: String] = [:]
            /// Each slot's name ("Website", "Support email").
            var slots: [String: String] = [:]
            /// The preview's heading and the line under it ("A preview: nothing is sent or kept.").
            var previewTitle: String? = nil
            var previewNote: String? = nil
            /// What's said over a kit signed in the earlier form (shape 1): sign it again to use the named links.
            var reshape: String? = nil
        }

        /// The last signed kit; none when there is none (mail stays plain) or when it can't be read (`kitUnread`).
        let kit: Kit?
        /// tafs cloud sent a kit this app can't read, one whose hash doesn't rebuild, or one whose drawn members aren't
        /// exactly what was hashed: said, never drawn as "no kit" nor as the kit the mail uses.
        let kitUnread: Bool
        let ownHosts: [String]
        let limits: Limits
        let words: Words

        /// Read from `GET /v1/brand`, leniently: a field of another shape is none, and a kit missing a part it needs is
        /// unread, never a kit with blanks.
        static func read(_ data: Data) throws -> Brand {
            let answer = try JCS.parse(data)
            let kitValue = answer["kit"]
            var kitUnread = false
            var kit: Kit? = nil
            if let kitValue, kitValue != .null {
                kit = Self.kit(kitValue)
                kitUnread = kit?.readable != true
                if kitUnread { kit = nil }
            }
            return Brand(kit: kit, kitUnread: kitUnread, ownHosts: strings(answer["own_hosts"]),
                         limits: limits(answer["limits"]), words: words(answer["words"]))
        }

        /// An `https` URL's host, lower case; none for another scheme, no host, or a URL that doesn't parse.
        static func httpsHost(_ url: String) -> String? {
            guard let u = URL(string: url), u.scheme == "https", let h = u.host, !h.isEmpty else { return nil }
            return h.lowercased()
        }

        /// An email address's domain, lower case: what follows its one `@`, ASCII only (an address on another form of a
        /// domain is never matched to a host); none for anything else.
        static func emailDomain(_ address: String) -> String? {
            let parts = address.split(separator: "@", omittingEmptySubsequences: false)
            guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty,
                  parts[1].unicodeScalars.allSatisfy({ $0.isASCII && $0.value > 0x20 && $0.value < 0x7f }) else { return nil }
            return parts[1].lowercased()
        }

        /// SHA-256 of a value's JCS form, in lowercase hex; none for a value JCS refuses.
        static func sha256(_ value: JCS.Value) -> String? {
            guard let bytes = try? JCS.canonical(value) else { return nil }
            return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        }

        private static func kit(_ v: JCS.Value) -> Kit? {
            guard let name = v["name"]?.string, let signature = v["signature"]?.string,
                  let c = v["company"], let legal = c["legal_name"]?.string, let registry = c["registry"]?.string,
                  let address = c["address"]?.string, let vat = c["vat"]?.string,
                  let accent = v["colours"]?["accent"]?.string, let ink = v["colours"]?["ink"]?.string,
                  let signedForm = v["signed_form"], case .object = signedForm,
                  let sha = v["kit_sha256"]?.string else { return nil }
            var footer: [String: String] = [:]
            if case .object(let lines)? = v["footer"] {
                for (lang, line) in lines {
                    guard let text = line.string else { return nil }
                    footer[lang] = text
                }
            }
            // A form this app doesn't know is never drawn: unread.
            let shape = int(v["shape"]) ?? 1
            guard shape == 1 || shape == 2 else { return nil }
            var links: [Link] = []
            var slots: Slots? = nil
            if shape == 1 {
                if let l = v["links"], l.array == nil { return nil }
                for l in v["links"]?.array ?? [] {
                    guard let label = l["label"]?.string, let url = l["url"]?.string, let ascii = l["host_ascii"]?.string else { return nil }
                    links.append(Link(label: label, url: url, hostASCII: ascii))
                }
            } else {
                guard case .object(let named) = v["links"] ?? .object([:]), Set(named.keys).isSubset(of: Slots.order) else { return nil }
                var read = Slots()
                for (key, slot) in named {
                    guard let ascii = slot["host_ascii"]?.string else { return nil }
                    switch key {
                    case "support_email":
                        guard let address = slot["address"]?.string else { return nil }
                        read.supportEmail = .init(address: address, hostASCII: ascii)
                    case "other":
                        guard let label = slot["label"]?.string, let url = slot["url"]?.string else { return nil }
                        read.other = .init(label: label, url: url, hostASCII: ascii)
                    default:
                        guard let url = slot["url"]?.string else { return nil }
                        read.pages[key] = .init(url: url, hostASCII: ascii)
                    }
                }
                slots = read
            }
            var logo: Logo? = nil
            if let lv = v["logo"], lv != .null {
                guard let s = lv["sha256"]?.string else { return nil }
                logo = Logo(sha256: s, width: int(lv["width"]), height: int(lv["height"]))
            }
            return Kit(shape: shape, version: int(v["version"]), name: name, signature: signature,
                       company: Company(legalName: legal, registry: registry, address: address, vat: vat),
                       footer: footer, accent: accent, ink: ink, links: links, slots: slots, logo: logo,
                       signedForm: signedForm, kitSHA256: sha, signedAt: v["signed"]?["at"]?.string,
                       signedWords: v["signed"]?["words"]?.string)
        }

        private static func limits(_ v: JCS.Value?) -> Limits {
            guard let v else { return Limits() }
            let logo = v["logo"]
            return Limits(nameChars: int(v["name_chars"]), signatureChars: int(v["signature_chars"]),
                          lineChars: int(v["line_chars"]), linksMax: int(v["links_max"]), labelChars: int(v["label_chars"]),
                          logoTypes: strings(logo?["types"]), logoMaxBytes: int(logo?["max_bytes"]),
                          logoMaxPx: int(logo?["max_px"]), logoSourceMaxPx: int(logo?["source_max_px"]),
                          logoDrawnMaxBytes: int(logo?["drawn_max_bytes"]), languages: strings(v["languages"]))
        }

        private static func words(_ v: JCS.Value?) -> Words {
            guard let v else { return Words() }
            return Words(title: v["title"]?.string, none: v["none"]?.string,
                         fields: stringMap(v["fields"]), help: stringMap(v["help"]), actions: stringMap(v["actions"]),
                         signHeading: v["sign_heading"]?.string, signFooters: v["sign_footers"]?.string,
                         signHosts: v["sign_hosts"]?.string, unread: v["unread"]?.string,
                         checkUnread: v["check_unread"]?.string, whereLines: stringMap(v["where"]),
                         whereSlots: stringMap(v["where"]?["slots"]), slots: stringMap(v["slots"]),
                         previewTitle: v["preview"]?["title"]?.string, previewNote: v["preview"]?["note"]?.string,
                         reshape: v["reshape"]?.string)
        }
    }

    /// `POST /v1/brand/check`: the fields checked and never kept. What the phone asks Face ID for: `prompt`, over
    /// `kit_sha256`, once it has rebuilt both from `signed_form` itself (`consistent`).
    struct BrandCheck: Equatable {
        /// Exactly the object to hash and sign, as tafs cloud normalised it (a colour in lowercase, say): what the
        /// sheet draws before Face ID, so what's drawn is what's signed.
        let signedForm: JCS.Value
        let jcs: String
        let kitSHA256: String
        let hostsASCII: [String]
        let prompt: String

        /// The phone's own check: `jcs` is `signed_form`'s JCS form, byte for byte, and `kit_sha256` is its SHA-256. A
        /// check for which either fails is never signed.
        var consistent: Bool {
            guard let bytes = try? JCS.canonical(signedForm), Data(jcs.utf8) == bytes else { return false }
            return Brand.sha256(signedForm) == kitSHA256
        }

        /// The hosts `signed_form`'s links name, lower case, each once, in tafs cloud's order (`kitHosts`): shape 1's links
        /// in turn; shape 2's slots in their order (`Slots.order`), a page's https host and the support email's domain. None
        /// when a link or slot isn't one, or a slot is one this app doesn't know, so it's never signed undrawn.
        var formHosts: [String]? {
            var hosts: [String] = []
            func add(_ host: String) { if !hosts.contains(host) { hosts.append(host) } }
            switch signedForm["links"] {
            case nil:
                break
            case .array(let links)?:
                for link in links {
                    guard let host = link["url"]?.string.flatMap(Brand.httpsHost) else { return nil }
                    add(host)
                }
            case .object(let named)?:
                guard Set(named.keys).isSubset(of: Brand.Slots.order) else { return nil }
                for key in Brand.Slots.order {
                    guard let slot = named[key] else { continue }
                    switch key {
                    case "support_email":
                        guard let domain = slot.string.flatMap(Brand.emailDomain) else { return nil }
                        add(domain)
                    case "other":
                        // Exactly a label and a URL: a member beside them would be signed and never drawn.
                        guard case .object(let parts) = slot, Set(parts.keys) == ["label", "url"], slot["label"]?.string != nil,
                              let host = slot["url"]?.string.flatMap(Brand.httpsHost) else { return nil }
                        add(host)
                    default:
                        guard let host = slot.string.flatMap(Brand.httpsHost) else { return nil }
                        add(host)
                    }
                }
            default:
                return nil
            }
            return hosts
        }

        /// May be signed: `consistent`, and the prompt and hosts Face ID shows are tied to what's signed. `hosts_ascii` is
        /// exactly the form's link hosts, in order; the prompt names the sender and every host; and no line of the form or
        /// the prompt holds a character `visible` would change. A check that fails any of these is never drawn or signed,
        /// so a prompt can't name one site over a form that links to another.
        var signable: Bool {
            guard consistent, let hosts = formHosts, hostsASCII.map({ $0.lowercased() }) == hosts,
                  let name = signedForm["name"]?.string, !name.isEmpty, prompt.contains(name),
                  hosts.allSatisfy({ prompt.contains($0) }) else { return false }
            return (Self.lines(signedForm) + [prompt]).allSatisfy { KIFFMapping.visible($0) == $0 }
        }

        /// What `PUT /v1/brand` sends: the signed form's members and `kit_sha256` beside them, as exact JCS bytes, which
        /// the approval key signs over.
        func putBody() throws -> Data {
            guard case .object(var members) = signedForm else { throw TafsCloud.CloudError(status: 0, message: Words.Error.badPath) }
            members["kit_sha256"] = .string(kitSHA256)
            return try JCS.canonical(.object(members))
        }

        static func lines(_ value: JCS.Value) -> [String] {
            switch value {
            case .string(let s): return [s]
            case .array(let a): return a.flatMap { lines($0) }
            case .object(let o): return o.values.flatMap { lines($0) }
            default: return []
            }
        }

        /// Read from the check's answer; none for one missing a part, or whose prompt or hosts can't be drawn.
        static func read(_ data: Data) throws -> BrandCheck? {
            let answer = try JCS.parse(data)
            guard let form = answer["signed_form"], case .object = form, let jcs = answer["jcs"]?.string,
                  let sha = answer["kit_sha256"]?.string, let prompt = answer["prompt"]?.string,
                  !prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  case .array(let hosts)? = answer["hosts_ascii"] else { return nil }
            var ascii: [String] = []
            for h in hosts {
                // A host in a prompt is drawn as it resolves: ASCII only (punycode for any other).
                guard let s = h.string, !s.isEmpty, s.unicodeScalars.allSatisfy({ $0.isASCII && $0.value > 0x20 && $0.value < 0x7f }) else { return nil }
                ascii.append(s)
            }
            return BrandCheck(signedForm: form, jcs: jcs, kitSHA256: sha, hostsASCII: ascii, prompt: prompt)
        }
    }

    /// A refusal tafs cloud writes for the brand kit (`brand_*`): its words and code, as the screen shows them.
    struct BrandRefusal: Equatable {
        let error: String
        let code: String

        static func read(_ data: Data) -> BrandRefusal? {
            guard let v = try? JCS.parse(data), let error = v["error"]?.string, let code = v["code"]?.string,
                  code.hasPrefix("brand_") else { return nil }
            return BrandRefusal(error: error, code: code)
        }
    }

    func brand() async throws -> Brand {
        try Brand.read(try await sendData("GET", "/v1/brand", body: Optional<[String: String]>.none))
    }

    /// A logo tafs cloud drew again from what was uploaded: its SHA-256 (64 lowercase hex, or the answer isn't taken) and size.
    struct UploadedLogo: Equatable {
        let sha256: String
        let width: Int?
        let height: Int?
    }

    /// `POST /v1/brand/logo`: the picked PNG or JPEG, as base64. Kept a day unless a signed kit names it.
    func uploadBrandLogo(_ data: Data) async throws -> UploadedLogo {
        let answer = try JCS.parse(try await sendData("POST", "/v1/brand/logo", body: ["data": data.base64EncodedString()]))
        guard let sha = answer["sha256"]?.string, sha.utf8.count == 64,
              sha.utf8.allSatisfy({ (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }) else {
            throw CloudError(status: 0, message: Words.Error.badPath)
        }
        return UploadedLogo(sha256: sha, width: int(answer["width"]), height: int(answer["height"]))
    }

    /// `PUT /v1/brand`, signed: only a check that's `signable`, its body built here (`putBody`), and `sign` makes the
    /// `KIFF-Device-Signature` over `PUT`, the path and those exact bytes with the approval key (Face ID or Touch ID). A
    /// cancelled signature sends nothing. Answers the kit as read again afterwards.
    func putBrand(_ check: BrandCheck, sign: (_ method: String, _ path: String, _ body: Data) async throws -> String) async throws -> Brand {
        guard check.signable else { throw CloudError(status: 0, message: Words.Error.badPath) }
        let body = try check.putBody()
        let signature = try await sign("PUT", "/v1/brand", body)
        _ = try await sendData("PUT", "/v1/brand", body: KIFFClient.RawJSON(data: body), headers: ["KIFF-Device-Signature": signature])
        return try await brand()
    }

    /// A draft drawn as the real mail (`POST /v1/brand/preview`): the same fields as the check, never kept. Only its HTML
    /// is drawn, in a view with no script and no network (`MailPreviewView`).
    struct BrandPreview: Equatable {
        let replyHTML: String
        var ownerHTML: String? = nil
    }

    /// The draft as the real mail, or none for an answer with no HTML.
    func brandPreview(_ fields: JCS.Value) async throws -> BrandPreview? {
        let answer = try JCS.parse(try await sendData("POST", "/v1/brand/preview", body: KIFFClient.RawJSON(data: try JCS.canonical(fields))))
        guard let html = answer["reply"]?["html"]?.string, !html.isEmpty else { return nil }
        return BrandPreview(replyHTML: html, ownerHTML: answer["owner"]?["html"]?.string)
    }

    /// The fields as drawn, checked: never kept. Sent as their exact bytes.
    func brandCheck(_ fields: JCS.Value) async throws -> BrandCheck? {
        try BrandCheck.read(try await sendData("POST", "/v1/brand/check", body: KIFFClient.RawJSON(data: try JCS.canonical(fields))))
    }
}

private func int(_ v: JCS.Value?) -> Int? {
    guard case .number(let literal)? = v else { return nil }
    return Int(literal)
}

private func strings(_ v: JCS.Value?) -> [String] {
    (v?.array ?? []).compactMap(\.string)
}

private func stringMap(_ v: JCS.Value?) -> [String: String] {
    guard case .object(let o)? = v else { return [:] }
    return o.compactMapValues(\.string)
}
