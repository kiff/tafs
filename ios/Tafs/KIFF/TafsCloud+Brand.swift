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
            var urlHost: String? {
                guard let u = URL(string: url), u.scheme == "https", let h = u.host, !h.isEmpty else { return nil }
                return h.lowercased()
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
            let version: Int?
            let name: String
            let signature: String
            let company: Company
            /// Each footer line, by language code.
            let footer: [String: String]
            let accent: String
            let ink: String
            let links: [Link]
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
                    "links": .array(links.map { .object(["label": .string($0.label), "url": .string($0.url)]) }),
                    "logo_sha256": .string(logo?.sha256 ?? ""),
                ])
            }

            /// Every link's host is its signed URL's own.
            var hostsSigned: Bool { links.allSatisfy { $0.urlHost != nil && $0.urlHost == $0.hostASCII.lowercased() } }

            /// Every line the screen draws, hosts included.
            var drawnLines: [String] {
                var lines: [String] = [name, signature, company.legalName, company.registry, company.address, company.vat, accent, ink]
                lines.append(contentsOf: Array(footer.keys))
                lines.append(contentsOf: Array(footer.values))
                for link in links { lines.append(contentsOf: [link.label, link.url, link.hostASCII]) }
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
            var links: [Link] = []
            for l in v["links"]?.array ?? [] {
                guard let label = l["label"]?.string, let url = l["url"]?.string, let ascii = l["host_ascii"]?.string else { return nil }
                links.append(Link(label: label, url: url, hostASCII: ascii))
            }
            var logo: Logo? = nil
            if let lv = v["logo"], lv != .null {
                guard let s = lv["sha256"]?.string else { return nil }
                logo = Logo(sha256: s, width: int(lv["width"]), height: int(lv["height"]))
            }
            return Kit(version: int(v["version"]), name: name, signature: signature,
                       company: Company(legalName: legal, registry: registry, address: address, vat: vat),
                       footer: footer, accent: accent, ink: ink, links: links, logo: logo,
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
                         checkUnread: v["check_unread"]?.string)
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

        /// The https hosts of `signed_form`'s links, lower case, each once, in the order the links first name them: what
        /// the kit's mail will link to, as tafs cloud lists them (`kitHosts`). None when a link isn't an https URL with a host.
        var formHosts: [String]? {
            var hosts: [String] = []
            for link in signedForm["links"]?.array ?? [] {
                guard let url = link["url"]?.string.flatMap(URL.init(string:)), url.scheme == "https",
                      let host = url.host?.lowercased(), !host.isEmpty else { return nil }
                if !hosts.contains(host) { hosts.append(host) }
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
