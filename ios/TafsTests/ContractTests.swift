import XCTest
@testable import Tafs

/// The contract with tafs cloud (contracts/README.md): tafs cloud's answers, as its own handler
/// writes them (runtime/test/contract_apps.test.ts), read here as the app reads them. An answer
/// whose shape changed fails here, never first on a phone.
@MainActor
final class ContractTests: XCTestCase {
    private func cases(_ file: String) throws -> [[String: Any]] {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(file)")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        return try XCTUnwrap(root?["cases"] as? [[String: Any]], "\(file) has no cases")
    }

    /// One answer kept as a contract file (`{about, answer}`, runtime/test/contract.ts), as the bytes the app would read.
    private func answer(_ file: String) throws -> Data {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(file)")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        return try JSONSerialization.data(withJSONObject: try XCTUnwrap(root?["answer"], "\(file) has no answer"))
    }

    /// Coach's first start as tafs cloud sends it: the pair under one signature, the draft alone, and Coach talking first.
    /// Each is one the phone may sign; the first two carry KIFF's words for the Cards to show first.
    func testCoachsFirstStartReadsAsTafsCloudSendsIt() throws {
        let pair = try XCTUnwrap(TafsCloud.CoachStart.read(try answer("setup-start.json")), "setup-start.json: no start read")
        XCTAssertTrue(pair.together, "the batch and the draft, signed once")
        XCTAssertTrue(pair.startable, "a start the phone may sign")
        XCTAssertFalse(pair.draft?.cards.isEmpty ?? true, "the Cards in KIFF's words, to show before signing")
        let alone = try XCTUnwrap(TafsCloud.CoachStart.read(try answer("setup-start-draft-alone.json")), "setup-start-draft-alone.json: no start read")
        XCTAssertFalse(alone.together)
        XCTAssertNil(alone.connect)
        XCTAssertTrue(alone.startable, "the draft alone, the phone may sign")
        XCTAssertFalse(alone.draft?.cards.isEmpty ?? true)
        // Before Coach exists, a session that approves is offered Coach talking first: its agent alone, no Cards.
        let first = try XCTUnwrap(TafsCloud.CoachStart.read(try answer("setup-time-zone.json")), "setup-time-zone.json: no start read")
        XCTAssertTrue(first.talksFirstStartable(coachAgent: "setup"), "Coach's agent alone, talking first")
        XCTAssertFalse(first.together)
    }

    /// The Card step as tafs cloud sends it (docs/ios-app.md, "The Card step"): every line of its words, for a Face ID phone
    /// and a Touch ID one, and the plain list it shows equal to the draft it signs, compared on the allowlist. A later read of
    /// a Coach that exists, with only tools to connect, marks no tool in a draft and signs no Card (`draftSigns`).
    func testTheCardStepReadsAsTafsCloudSendsItAndItsListIsWhatItSigns() throws {
        for file in ["setup-start.json", "setup-start-draft-alone.json"] {
            let start = try XCTUnwrap(TafsCloud.CoachStart.read(try answer(file)), "\(file): no start read")
            XCTAssertTrue(start.cardStep(face: true), "\(file): the Card step's words, for Face ID")
            XCTAssertTrue(start.cardStep(face: false), "\(file): the Card step's words, for Touch ID")
            XCTAssertFalse(start.words?.locked.isEmpty ?? true, "\(file): the locked line")
            XCTAssertTrue(start.cardStepSigns, "\(file): the plain list is what the draft signs")
            XCTAssertTrue(start.batchSigns(mcp: "https://tafs.test/v1/mcp"), "\(file): the batch connects only the step's tools, at tafs cloud")
            XCTAssertFalse(start.connect != nil && start.batchSigns(mcp: "https://other.test/v1/mcp"), "\(file): never another tafs cloud's")
        }
        let tools = try XCTUnwrap(TafsCloud.CoachTools.read(try answer("setup-coach.json")), "setup-coach.json: no tools read")
        XCTAssertTrue(tools.draftSigns, "tools to connect and Coach's Cards drafted beside them: the list is what the draft signs")
    }

    /// Coach's drafted door as tafs cloud sends it (`doors-api-draft.json`): drawn from `body`, whose canonical bytes are what
    /// the owner signs, with the draft's own id inside them.
    func testCoachsDraftedDoorReadsAsTafsCloudSendsIt() throws {
        let draft = try XCTUnwrap(TafsCloud.DoorDraft.read(try answer("doors-api-draft.json")), "doors-api-draft.json: no draft read")
        XCTAssertFalse(draft.draft.name.isEmpty)
        XCTAssertFalse(draft.draft.job.isEmpty)
        let body = try JCS.parse(draft.body)
        XCTAssertEqual(body["kind"]?.string, "api")
        XCTAssertEqual(body["draft_id"]?.string, draft.id, "the draft's id is signed with it")
    }

    /// Home's part of the recipes answer, for someone who manages the tafs, with no live taf.
    func testHomesRecipesReadAsTafsCloudSendsThem() throws {
        let read = try JSONDecoder().decode(TafsCloud.Recipes.self, from: try answer("recipes-home.json"))
        XCTAssertEqual(read.home?.shown, true)
        XCTAssertNotNil(read.homeWords, "Home's line")
        XCTAssertNotNil(read.labels, "the sheet's words")
        // The first taf to try, as tafs cloud names it (first-run v2).
        XCTAssertEqual(read.firstToTry?.title, "Chase overdue invoices")
        XCTAssertEqual(read.firstToTry?.say.isEmpty, false)
    }

    /// A held call's arguments under Details, every case of contracts/held-arguments.json: the lines every app writes,
    /// exactly. Nothing is ever shortened to "…" (red-team, 27 Nov: a held browse_act's steps showed as "steps: …").
    func testAHeldCallsArgumentsAreTheContractsLinesExactly() throws {
        // The vector read as KIFF's bytes are read (`HeldArgumentsReader`), each number as written: JSONSerialization
        // would read it through NSNumber and round the long ones (case 6).
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/held-arguments.json")
        guard case .object(let file)? = HeldArgumentsReader.parse(try Data(contentsOf: url)), case .list(let cases)? = file["cases"]
        else { return XCTFail("held-arguments.json doesn't read") }
        XCTAssertFalse(cases.isEmpty)
        for case .object(let c) in cases {
            guard case .text(let name)? = c["name"], case .object(let arguments)? = c["arguments"], case .list(let lines)? = c["lines"]
            else { return XCTFail("a case of held-arguments.json doesn't read") }
            let held = #"{"exceptions":[{"id":"ce_c","subject":"a","action":"x","entity_id":"e","status":"held","breaches":[],"created_at":"2026-11-27T16:00:00Z","arguments":{}}]}"#
            var e = try XCTUnwrap(KIFFClient.heldRead(Data(held.utf8)).calls.first)
            e.arguments = arguments
            let want = lines.compactMap { line -> String? in if case .text(let t) = line { return t }; return nil }
            XCTAssertEqual(KIFFMapping.details(of: e), want, name)
        }
    }

    /// One contract, decoded with the app's decoder as the type its read decodes; a failure names the file and why.
    private func decodes<T: Decodable>(_ type: T.Type, _ file: String, line: UInt = #line) -> T? {
        do {
            return try KIFFClient.decoder.decode(T.self, from: try answer(file))
        } catch {
            XCTFail("\(file) doesn't read as \(T.self): \(error)", line: line)
            return nil
        }
    }

    /// A taf's Activity as tafs cloud sends it: each entry's call comes without `held`, which only KIFF's own read
    /// sends, so it reads as not held. It was required, and the page never loaded (found while porting).
    func testATafsActivityReadsAsTafsCloudSendsIt() throws {
        let page = try XCTUnwrap(decodes(TafsCloud.ActivityPage.self, "taf-activity.json"))
        XCTAssertFalse(page.entries.isEmpty)
        XCTAssertTrue(page.entries.allSatisfy { !$0.call.held })
        let raw = try JSONSerialization.jsonObject(with: try answer("taf-activity.json")) as? [String: Any]
        let calls = (raw?["entries"] as? [[String: Any]] ?? []).compactMap { $0["call"] as? [String: Any] }
        XCTAssertTrue(calls.allSatisfy { $0["held"] == nil }, "the case this reads: no held at all")
    }

    /// Every other answer the iPad reads that tafs cloud keeps as a contract, as the app's own read decodes it.
    func testEveryContractTheIPadReadsDecodes() {
        for file in ["taf-setup.json", "taf-setup-connected.json", "taf-setup-reconnect.json"] {
            _ = decodes(TafsCloud.SetupView.self, file)
        }
        struct Runs: Decodable { let runs: [TafsCloud.Run] }
        XCTAssertFalse(decodes(Runs.self, "taf-runs.json")?.runs.isEmpty ?? true)
        struct Reported: Decodable { let report: TafsCloud.Report }
        for file in ["taf-run-report.json", "taf-run-report-running.json", "taf-run-report-terminated.json"] {
            _ = decodes(Reported.self, file)
        }
        struct Listed: Decodable { let tafs: [TafsCloud.CloudTaf]; let removing: [TafsCloud.PendingRemoval]? }
        for file in ["tafs.json", "tafs-paused.json"] {
            XCTAssertFalse(decodes(Listed.self, file)?.tafs.isEmpty ?? true, file)
        }
        for file in ["home.json", "home-paused.json"] {
            _ = decodes(TafsCloud.Home.self, file)
        }
        struct Setup: Decodable { let setup: TafsCloud.CloudTaf? }
        XCTAssertNotNil(decodes(Setup.self, "setup-coach.json")?.setup, "Coach as a taf")
        struct Chats: Decodable { let chats: [TafsCloud.Chat] }
        XCTAssertFalse(decodes(Chats.self, "coach-chats.json")?.chats.isEmpty ?? true)
        do {
            let thread = try TafsCloud.setupThread(decoding: try answer("coach-conversation.json"))
            XCTAssertFalse(thread.messages.isEmpty)
            XCTAssertFalse(thread.components.isEmpty)
        } catch {
            XCTFail("coach-conversation.json doesn't read as Coach's thread: \(error)")
        }
        // A card whose sign-in planque couldn't narrow carries tafs cloud's wider line: the card is where it's said.
        do {
            let thread = try TafsCloud.setupThread(decoding: try answer("coach-wider.json"))
            let wider = thread.components.compactMap(\.component.widerWords)
            XCTAssertFalse(wider.isEmpty, "coach-wider.json: no card reads its wider line")
            XCTAssertFalse(wider.contains { $0.isEmpty })
        } catch {
            XCTFail("coach-wider.json doesn't read as Coach's thread: \(error)")
        }
        for file in ["connect-apps.json", "connect-apps-search.json", "connect-apps-next.json", "connect-apps-removed.json"] {
            XCTAssertFalse(decodes(TafsCloud.ConnectApps.self, file)?.apps.isEmpty ?? true, file)
        }
    }

    func testTheAIConsentReadsAsTafsCloudAnswersIt() throws {
        let all = try cases("ai-consent.json")
        XCTAssertGreaterThanOrEqual(all.count, 5)
        struct Answer: Decodable { let consent: TafsCloud.AIConsent }
        for c in all {
            let name = c["name"] as? String ?? "?"
            let status = try XCTUnwrap(c["status"] as? Int, name)
            let body = try JSONSerialization.data(withJSONObject: try XCTUnwrap(c["body"], name))
            switch status {
            case 200:
                let consent = try JSONDecoder().decode(Answer.self, from: body).consent
                XCTAssertTrue(consent.drawable, "\(name): the screen has its words")
                XCTAssertEqual(consent.given, name == "given" || name.hasPrefix("an earlier yes"), name)
            case 403:
                let refused = TafsCloud.refusal(status, body)
                XCTAssertEqual(refused.code, TafsCloud.aiConsentRequired, name)
                XCTAssertEqual(refused.consent?.drawable, true, "\(name): the refusal brings the screen up")
            case 409:
                let refused = TafsCloud.refusal(status, body)
                XCTAssertEqual(refused.consent?.drawable, true, "\(name): the newer words come with it")
                XCTAssertEqual(refused.consent?.given, false, name)
            default:
                XCTFail("\(name): an answer the app doesn't read (\(status))")
            }
        }
    }

    // MARK: Brand kit (contracts/brand-kit*.json)

    /// A contract file's `answer`, read as the phone reads tafs cloud's bytes (`JCS.parse`), never through JSONSerialization.
    private func brandAnswer(_ file: String) throws -> JCS.Value {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/\(file)")
        return try XCTUnwrap(try JCS.parse(Data(contentsOf: url))["answer"], "\(file) has no answer")
    }

    /// The signed kit as tafs cloud sends it: every part read, the hosts in ASCII and as read, the limits and words as data,
    /// and `kit_sha256` rebuilt here from `signed_form` alone.
    func testTheBrandKitReadsAndItsHashIsRebuiltHere() throws {
        let brand = try TafsCloud.Brand.read(try JCS.canonical(try brandAnswer("brand-kit.json")))
        let kit = try XCTUnwrap(brand.kit, "brand-kit.json: no kit read")
        XCTAssertFalse(brand.kitUnread)
        XCTAssertTrue(kit.hashMatches, "SHA-256 of signed_form's JCS form is kit_sha256")
        XCTAssertEqual(kit.drawnForm, kit.signedForm, "what's drawn is exactly what was hashed")
        XCTAssertEqual(kit.kitSHA256, "00f61da91422458b37a1155b39d4b8cc34f18aec55e35375ed88eca7b0e95bc7")
        XCTAssertEqual(kit.name, "Acme support")
        XCTAssertEqual(kit.company.vat, "EE100000000")
        XCTAssertEqual(kit.footer["fr"], "Répondez à cet e-mail pour nous écrire.")
        XCTAssertEqual(kit.links.map(\.hostASCII), ["acme.example", "play.google.com"])
        XCTAssertEqual(kit.links.map(\.urlHost), ["acme.example", "play.google.com"], "each host is its signed URL's")
        XCTAssertNil(kit.logo)
        XCTAssertEqual(brand.ownHosts, ["acme.example"])
        XCTAssertEqual(brand.limits.logoTypes, ["image/png", "image/jpeg"])
        XCTAssertEqual(brand.limits.logoMaxPx, 512)
        XCTAssertEqual(brand.limits.linksMax, 4)
        XCTAssertTrue(brand.limits.languages.contains("zh-Hant"))
        XCTAssertEqual(brand.words.fields["vat"], "VAT number")
        XCTAssertNotNil(brand.words.help["sign"])
        XCTAssertEqual(brand.words.actions["check"], "Check and sign")
        XCTAssertEqual(brand.words.actions.count, 8, "every button the screen draws")
        XCTAssertNotNil(brand.words.signHeading)
        XCTAssertNotNil(brand.words.signFooters)
        XCTAssertNotNil(brand.words.signHosts)
        XCTAssertTrue(brand.words.unread?.contains("last one you signed") ?? false)
        XCTAssertTrue(brand.words.checkUnread?.contains("nothing was signed") ?? false, "the edit screen's line for a check it can't sign")
        XCTAssertEqual(kit.signedWords, "Signed Dec 1, 2026 · version 1")

        // A kit whose signed form was changed after it was hashed: unread, never drawn as the kit mail uses.
        guard case .object(var answer) = try brandAnswer("brand-kit.json"), case .object(var k)? = answer["kit"],
              case .object(var form)? = k["signed_form"] else { return XCTFail("brand-kit.json: no signed form") }
        form["name"] = .string("Someone else")
        k["signed_form"] = .object(form)
        answer["kit"] = .object(k)
        let changed = try TafsCloud.Brand.read(try JCS.canonical(.object(answer)))
        XCTAssertNil(changed.kit)
        XCTAssertTrue(changed.kitUnread)

        // What's drawn differs from what was hashed (a top-level name, a link's label): unread, though the hash rebuilds.
        for change in [("name", JCS.Value.string("Someone else")), ("links", JCS.Value.array([]))] {
            guard case .object(var a) = try brandAnswer("brand-kit.json"), case .object(var k2)? = a["kit"] else { return XCTFail() }
            k2[change.0] = change.1
            a["kit"] = .object(k2)
            let drawnElsewhere = try TafsCloud.Brand.read(try JCS.canonical(.object(a)))
            XCTAssertNil(drawnElsewhere.kit, "drawn \(change.0) isn't the signed one")
            XCTAssertTrue(drawnElsewhere.kitUnread)
        }

        // A link whose host is sent as another site than its signed URL's: unread, never drawn as that site.
        guard case .object(var a4) = try brandAnswer("brand-kit.json"), case .object(var k4)? = a4["kit"],
              case .array(var links4)? = k4["links"], case .object(var first)? = links4.first else { return XCTFail() }
        first["host_ascii"] = .string("evil.example")
        links4[0] = .object(first)
        k4["links"] = .array(links4)
        a4["kit"] = .object(k4)
        let elsewhere = try TafsCloud.Brand.read(try JCS.canonical(.object(a4)))
        XCTAssertNil(elsewhere.kit, "a host that isn't the signed URL's")
        XCTAssertTrue(elsewhere.kitUnread)

        // A direction character in a line, hashed and drawn alike: never drawn.
        guard case .object(var a) = try brandAnswer("brand-kit.json"), case .object(var k3)? = a["kit"],
              case .object(var f3)? = k3["signed_form"] else { return XCTFail() }
        let reordered = "Acme\u{202E} support"
        k3["name"] = .string(reordered)
        f3["name"] = .string(reordered)
        k3["signed_form"] = .object(f3)
        k3["kit_sha256"] = .string(try XCTUnwrap(TafsCloud.Brand.sha256(.object(f3))))
        a["kit"] = .object(k3)
        let hidden = try TafsCloud.Brand.read(try JCS.canonical(.object(a)))
        XCTAssertNil(hidden.kit)
        XCTAssertTrue(hidden.kitUnread)

        // No kit: none, and not unread.
        answer["kit"] = .null
        let none = try TafsCloud.Brand.read(try JCS.canonical(.object(answer)))
        XCTAssertNil(none.kit)
        XCTAssertFalse(none.kitUnread)
    }

    /// The check before signing: the phone rebuilds tafs cloud's exact JCS string from `signed_form`, on a field holding a
    /// quote and a backslash, and its SHA-256, and takes the prompt and ASCII hosts as sent. A check that doesn't rebuild,
    /// or names a host that isn't ASCII, is never signed.
    func testTheBrandCheckIsRebuiltByteForByteBeforeFaceID() throws {
        let vector = try brandAnswer("brand-kit-check.json")
        let sent = try XCTUnwrap(vector["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(sent)))
        XCTAssertTrue(check.consistent, "jcs and kit_sha256 rebuilt here")
        XCTAssertEqual(check.kitSHA256, "88fc8125f27f8f293dd7a30506f030d69dbf98e17f665effda81dd860e250e19")
        XCTAssertEqual(String(decoding: try JCS.canonical(check.signedForm), as: UTF8.self), check.jcs)
        XCTAssertTrue(check.jcs.contains(#"Acme \"support\" \\ team"#), "a quote and a backslash, escaped as RFC 8785 writes them")
        XCTAssertTrue(check.jcs.contains("https://acme.example/privacy"), "a plain /")
        XCTAssertEqual(check.hostsASCII, ["acme.example", "play.google.com"])
        XCTAssertTrue(check.prompt.contains("acme.example, play.google.com"))
        // The request as drawn and the form signed differ only by tafs cloud's normalising: the sheet draws the signed form.
        XCTAssertEqual(vector["request"]?["colours"]?["accent"]?.string, "#FF9A1A")
        XCTAssertEqual(check.signedForm["colours"]?["accent"]?.string, "#ff9a1a")

        guard case .object(var answer) = sent else { return XCTFail("brand-kit-check.json: no answer") }
        var wrong = answer
        wrong["kit_sha256"] = .string(String(repeating: "0", count: 64))
        XCTAssertFalse(try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(.object(wrong)))).consistent, "a hash that isn't the form's")
        wrong = answer
        wrong["jcs"] = .string(check.jcs.replacingOccurrences(of: "Acme Ltd", with: "Acme Ltd "))
        XCTAssertFalse(try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(.object(wrong)))).consistent, "a JCS string that isn't the form's")
        answer["hosts_ascii"] = .array([.string("acme.example"), .string("аcme.example")])
        XCTAssertNil(try TafsCloud.BrandCheck.read(try JCS.canonical(.object(answer))), "a host that isn't ASCII")
    }

    /// Face ID's prompt and hosts are tied to the form it signs: the vector is signable; hosts that aren't the form's, a prompt
    /// that leaves a host or the sender out, or a form link that isn't https are never signed. The PUT body is the form's
    /// members with `kit_sha256` beside them.
    func testABrandCheckIsSignedOnlyWhenItsPromptAndHostsAreTheForms() throws {
        let sent = try XCTUnwrap(try brandAnswer("brand-kit-check.json")["answer"])
        let check = try XCTUnwrap(try TafsCloud.BrandCheck.read(try JCS.canonical(sent)))
        XCTAssertEqual(check.formHosts, ["acme.example", "play.google.com"])
        XCTAssertTrue(check.signable)

        guard case .object(let answer) = sent else { return XCTFail() }
        func variant(_ change: (inout [String: JCS.Value]) -> Void) throws -> TafsCloud.BrandCheck? {
            var a = answer
            change(&a)
            return try TafsCloud.BrandCheck.read(try JCS.canonical(.object(a)))
        }
        let elsewhere = try XCTUnwrap(try variant { $0["hosts_ascii"] = .array([.string("evil.example"), .string("play.google.com")]) })
        XCTAssertFalse(elsewhere.signable, "a host that isn't the form's link")
        let reordered = try XCTUnwrap(try variant { $0["hosts_ascii"] = .array([.string("play.google.com"), .string("acme.example")]) })
        XCTAssertFalse(reordered.signable, "the form's hosts, in its order")
        let silent = try XCTUnwrap(try variant { $0["prompt"] = .string("Use this brand kit? Mail will come from \"Acme support\".") })
        XCTAssertFalse(silent.signable, "a prompt that leaves the hosts out")
        let nameless = try XCTUnwrap(try variant { $0["prompt"] = .string("Use this brand kit? It links to acme.example, play.google.com.") })
        XCTAssertFalse(nameless.signable, "a prompt that leaves the sender out")
        let hidden = try XCTUnwrap(try variant { $0["prompt"] = .string((check.prompt) + "\u{202E}") })
        XCTAssertFalse(hidden.signable, "a prompt with a direction character")

        // Two links on one host: the host is named once, as tafs cloud's `kitHosts` lists it, and the check is still signable.
        guard case .object(var form) = check.signedForm, case .array(var links)? = form["links"] else { return XCTFail() }
        links.append(.object(["label": .string("Terms"), "url": .string("https://acme.example/terms")]))
        form["links"] = .array(links)
        let twice = try XCTUnwrap(try variant {
            $0["signed_form"] = .object(form)
            $0["jcs"] = .string(String(decoding: try! JCS.canonical(.object(form)), as: UTF8.self))
            $0["kit_sha256"] = .string(TafsCloud.Brand.sha256(.object(form))!)
        })
        XCTAssertEqual(twice.formHosts, ["acme.example", "play.google.com"], "each host once, in the links' order")
        XCTAssertTrue(twice.signable, "two links on one host can still be signed")

        let body = try JCS.parse(try check.putBody())
        XCTAssertEqual(body["kit_sha256"]?.string, check.kitSHA256)
        guard case .object(var members) = body else { return XCTFail() }
        members["kit_sha256"] = nil
        XCTAssertEqual(JCS.Value.object(members), check.signedForm, "the form's members, as signed, and nothing more")
    }

    /// The two refusals as the screen shows them: tafs cloud's words and its `brand_*` code.
    func testBrandRefusalsReadAsTafsCloudSendsThem() throws {
        let refused = try brandAnswer("brand-kit-refused.json")
        let field = try XCTUnwrap(TafsCloud.BrandRefusal.read(try JCS.canonical(try XCTUnwrap(refused["field"]))))
        XCTAssertEqual(field.code, "brand_contrast")
        XCTAssertFalse(field.error.isEmpty)
        let logo = try XCTUnwrap(TafsCloud.BrandRefusal.read(try JCS.canonical(try XCTUnwrap(refused["logo"]))))
        XCTAssertEqual(logo.code, "brand_logo_type")
        XCTAssertNil(TafsCloud.BrandRefusal.read(Data(#"{"error":"x","code":"held_full"}"#.utf8)), "only the brand kit's own codes")
    }
}
