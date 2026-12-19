import WebKit
import XCTest
@testable import Tafs

/// Account › Brand with named links (shape 2, contracts/brand-kit-v2*.json): the kit read and drawn exactly as signed,
/// the draft sent as tafs cloud checks it, the hosts and prompt tied to the form, the sign sheet listing every slot, and
/// the preview drawn with no script and no network.
@MainActor
final class BrandSlotsTests: XCTestCase {
    private func answer(_ file: String) throws -> JCS.Value {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(file)")
        return try XCTUnwrap(try JCS.parse(Data(contentsOf: url))["answer"])
    }

    private func brand(_ value: JCS.Value) throws -> TafsCloud.Brand { try TafsCloud.Brand.read(try JCS.canonical(value)) }

    /// The signed kit with named links reads as the contract pins it: each slot by its value and its host in ASCII, drawn
    /// exactly as signed (`readable`), and the words beside each field and slot as data.
    func testAKitWithNamedLinksReadsAsSigned() throws {
        let read = try brand(try answer("brand-kit-v2.json"))
        let kit = try XCTUnwrap(read.kit, "readable: drawn is signed")
        XCTAssertFalse(read.kitUnread)
        XCTAssertEqual(kit.shape, 2)
        XCTAssertEqual(kit.links, [])
        let slots = try XCTUnwrap(kit.slots)
        XCTAssertEqual(slots.pages["website"]?.url, "https://acme.example")
        XCTAssertEqual(slots.pages["support"]?.hostASCII, "help.acme.example")
        XCTAssertEqual(slots.supportEmail?.address, "Support@acme.example")
        XCTAssertEqual(slots.supportEmail?.domain, "acme.example")
        XCTAssertEqual(slots.other?.label, "Status")
        XCTAssertTrue(slots.hostsSigned)
        XCTAssertEqual(kit.drawnForm, kit.signedForm)
        XCTAssertEqual(read.words.slots["support_email"], "Support email")
        XCTAssertEqual(read.words.whereSlots["website"], "In the footer of every mail, as 'Website'.")
        XCTAssertEqual(read.words.whereLines["accent"], "The line above the footer, and the button in mails to you.")
        XCTAssertNotNil(read.words.previewTitle)
        XCTAssertNotNil(read.words.reshape)
        // The read screen lists each slot in tafs cloud's order, by its name and the host it names.
        XCTAssertEqual(BrandView.slotRows(kit, words: read.words).map(\.value),
                       ["acme.example", "acme.example", "acme.example", "help.acme.example", "Support@acme.example", "status.acme.example"])
    }

    /// A kit that isn't exactly as signed, or in a form this app doesn't know, is unread: never drawn half.
    func testAKitNotDrawnAsSignedIsUnread() throws {
        let good = try answer("brand-kit-v2.json")
        func edited(_ change: (inout [String: JCS.Value]) -> Void) throws -> TafsCloud.Brand {
            guard case .object(var a) = good, case .object(var k)? = a["kit"] else { throw XCTSkip("shape") }
            change(&k)
            a["kit"] = .object(k)
            return try brand(.object(a))
        }
        // A slot whose host isn't its value's own.
        XCTAssertTrue(try edited { k in
            guard case .object(var links)? = k["links"], case .object(var site)? = links["website"] else { return }
            site["host_ascii"] = .string("elsewhere.example")
            links["website"] = .object(site)
            k["links"] = .object(links)
        }.kitUnread)
        // A slot this app doesn't know.
        XCTAssertTrue(try edited { k in
            guard case .object(var links)? = k["links"] else { return }
            links["careers"] = .object(["url": .string("https://acme.example/jobs"), "host_ascii": .string("acme.example")])
            k["links"] = .object(links)
        }.kitUnread)
        // A form this app doesn't know.
        XCTAssertTrue(try edited { k in k["shape"] = .number("3") }.kitUnread)
        // Shape 2 with links as a list.
        XCTAssertTrue(try edited { k in k["links"] = .array([]) }.kitUnread)
    }

    /// The draft sends the named links as tafs cloud checks them: each slot only when typed, the other link whole.
    func testTheDraftSendsTheCheckRequestOfTheContract() throws {
        let vector = try answer("brand-kit-v2-check.json")
        let request = try XCTUnwrap(vector["request"])
        var draft = BrandDraft(nil)
        draft.name = "Acme support"
        draft.signature = "Acme support"
        draft.legalName = "Acme Ltd"
        draft.registry = "12345678"
        draft.address = "1 Main St, Tallinn, Estonia"
        draft.vat = "EE100000000"
        draft.footer = ["en": "Reply to this email to write back.", "fr": "Répondez à cet e-mail pour nous écrire."]
        draft.accent = "#FF9A1A"
        draft.ink = "#111318"
        draft.slots = ["website": "https://acme.example", "privacy": "https://acme.example/privacy",
                       "terms": "https://acme.example/terms", "support": "https://help.acme.example",
                       "support_email": "Support@ACME.example"]
        draft.otherLabel = "Status"
        draft.otherURL = "https://status.acme.example"
        XCTAssertEqual(draft.fields, request)
        // An empty or blank slot is absent; half an other link is sent for tafs cloud to refuse in its words.
        draft.slots["terms"] = "  "
        draft.otherURL = ""
        guard case .object(let links)? = draft.fields["links"] else { return XCTFail() }
        XCTAssertNil(links["terms"])
        XCTAssertEqual(links["other"], .object(["label": .string("Status"), "url": .string("")]))
    }

    /// The check's hosts are the slots' own, once each, in tafs cloud's order, so the check signs; any slot it can't tie
    /// to a host (an address with no domain, one on a non-ASCII domain, a slot this app doesn't know) is never signed.
    func testTheCheckSignsOnlyWhenItsHostsAreTheSlotsOwn() throws {
        let answered = try XCTUnwrap(try answer("brand-kit-v2-check.json")["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(answered)))
        // A prompt that draws nothing is none: there's nothing to sign under.
        if case .object(var unseen) = answered {
            unseen["prompt"] = .string("\u{200B}")
            XCTAssertNil(try TafsCloud.BrandCheck.read(try JCS.canonical(.object(unseen))), "a prompt that draws nothing")
        } else { XCTFail("the answer is an object") }
        XCTAssertEqual(check.formHosts, ["acme.example", "help.acme.example", "status.acme.example"])
        XCTAssertTrue(check.consistent)
        XCTAssertTrue(check.signable)
        func with(_ links: [String: JCS.Value], hosts: [String]) throws -> TafsCloud.BrandCheck {
            guard case .object(var form) = check.signedForm else { throw XCTSkip("form") }
            form["links"] = .object(links)
            let jcs = String(decoding: try JCS.canonical(.object(form)), as: UTF8.self)
            return TafsCloud.BrandCheck(signedForm: .object(form), jcs: jcs, kitSHA256: TafsCloud.Brand.sha256(.object(form)) ?? "",
                                        hostsASCII: hosts, prompt: "Use this brand kit? \"Acme support\": " + hosts.joined(separator: ", "))
        }
        XCTAssertTrue(try with(["support_email": .string("help@acme.example")], hosts: ["acme.example"]).signable)
        XCTAssertFalse(try with(["support_email": .string("help@acme.example")], hosts: []).signable, "the email's domain is listed")
        XCTAssertFalse(try with(["support_email": .string("acme.example")], hosts: ["acme.example"]).signable, "no @")
        XCTAssertFalse(try with(["support_email": .string("a@b@acme.example")], hosts: ["acme.example"]).signable, "two @")
        XCTAssertFalse(try with(["support_email": .string("help@ácme.example")], hosts: ["xn--cme-fla.example"]).signable,
                       "a domain in another form than the listed host")
        XCTAssertFalse(try with(["careers": .string("https://acme.example/jobs")], hosts: ["acme.example"]).signable, "unknown slot")
        // The other link is exactly a label and a URL: a member beside them would be signed and never drawn.
        XCTAssertTrue(try with(["other": .object(["label": .string("Status"), "url": .string("https://status.acme.example")])],
                               hosts: ["status.acme.example"]).signable)
        XCTAssertFalse(try with(["other": .object(["label": .string("Status"), "url": .string("https://status.acme.example"),
                                                   "url2": .string("https://elsewhere.example")])],
                                hosts: ["status.acme.example"]).signable, "a member beside label and url")
        XCTAssertFalse(try with(["other": .string("https://status.acme.example")], hosts: ["status.acme.example"]).signable,
                       "other as a bare URL")
        XCTAssertFalse(try with(["website": .string("http://acme.example")], hosts: ["acme.example"]).signable, "https only")
        // Hosts in another order than the slots' own.
        XCTAssertFalse(try with(["website": .string("https://a.example"), "support": .string("https://b.example")],
                                hosts: ["b.example", "a.example"]).signable)
    }

    /// The sign sheet lists every signed slot, in tafs cloud's order, by its name and value; the other link by its signed
    /// label with the slot's name beside it.
    func testTheSignSheetListsEverySlotSigned() throws {
        let read = try brand(try answer("brand-kit-v2.json"))
        let answered = try XCTUnwrap(try answer("brand-kit-v2-check.json")["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(answered)))
        let rows = BrandSignSheet.links(check.signedForm, words: read.words)
        XCTAssertEqual(rows.map(\.name), ["Website", "Privacy policy", "Terms", "Support page", "Support email", "Status (Other link)"])
        XCTAssertEqual(rows.map(\.value), ["https://acme.example", "https://acme.example/privacy", "https://acme.example/terms",
                                           "https://help.acme.example", "Support@acme.example", "https://status.acme.example"])
        // An earlier kit's links still list by label and URL.
        let earlier = try XCTUnwrap(try answer("brand-kit-check.json")["answer"])
        let old = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(earlier)))
        XCTAssertEqual(BrandSignSheet.links(old.signedForm, words: read.words).count, old.signedForm["links"]?.array?.count)
    }

    /// The preview loads only its own HTML: every link, form and redirect is cancelled, and every URL but `data:` blocked.
    func testThePreviewLoadsNothingButItsOwnHTML() throws {
        XCTAssertTrue(MailPreviewView.allows(.other, url: URL(string: "about:blank")))
        XCTAssertTrue(MailPreviewView.allows(.other, url: nil))
        XCTAssertFalse(MailPreviewView.allows(.linkActivated, url: URL(string: "https://acme.example")))
        XCTAssertFalse(MailPreviewView.allows(.linkActivated, url: URL(string: "about:blank")))
        XCTAssertFalse(MailPreviewView.allows(.formSubmitted, url: URL(string: "about:blank")))
        XCTAssertFalse(MailPreviewView.allows(.other, url: URL(string: "https://acme.example")), "a redirect")
        XCTAssertFalse(MailPreviewView.allows(.other, url: URL(string: "mailto:help@acme.example")))
        let rules = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(MailPreviewView.rules.utf8)) as? [[String: Any]])
        XCTAssertEqual(rules.count, 2)
        XCTAssertEqual((rules[0]["trigger"] as? [String: Any])?["url-filter"] as? String, ".*")
        XCTAssertEqual((rules[0]["action"] as? [String: Any])?["type"] as? String, "block")
        XCTAssertEqual((rules[1]["trigger"] as? [String: Any])?["url-filter"] as? String, "^data:")
        XCTAssertEqual((rules[1]["action"] as? [String: Any])?["type"] as? String, "ignore-previous-rules")
    }
}
