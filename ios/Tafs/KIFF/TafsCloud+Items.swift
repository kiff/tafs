import Foundation

extension TafsCloud {
    /// A taf's item (contracts/taf-item.json, `served`): what a taf made and keeps up to date, as tafs cloud serves it to
    /// every app. The iPhone draws it with one generic card (`TafItemCard`) and decides nothing: every word and every
    /// value's `display` comes in the viewer's language. `kind` and `look` are kept as read and never used to pick a
    /// drawing (the contract's "no kind switch"; `TafItemsTests` checks it on the sources).
    struct TafItem: Decodable, Equatable, Identifiable {
        /// A line and whose words it is: `taf` (the taf's own), `them` (someone else's, which the taf quoted) or `tafs`
        /// (tafs cloud's own word).
        struct Said: Decodable, Equatable {
            var text: String
            var by: String = "taf"
            /// Someone else's words the taf quoted: drawn as a quotation, never in a state's place.
            var quoted: Bool { by == "them" }
            init(text: String, by: String = "taf") { self.text = text; self.by = by }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                text = try c.decode(String.self, forKey: .text)
                guard !text.isEmpty else { throw DecodingError.dataCorruptedError(forKey: .text, in: c, debugDescription: "empty") }
                by = (try? c.decodeIfPresent(String.self, forKey: .by)) ?? "taf"
            }
            enum CodingKeys: String, CodingKey { case text, by }
        }

        /// An item's state, or a step's: its code, its label in the viewer's language, its tone, and a note.
        struct State: Decodable, Equatable {
            var code: String
            var label: String?
            var tone: String
            var note: Said?
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                code = try c.decode(String.self, forKey: .code)
                tone = try c.decode(String.self, forKey: .tone)
                guard !code.isEmpty, !tone.isEmpty else { throw DecodingError.dataCorruptedError(forKey: .code, in: c, debugDescription: "empty") }
                label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? nil
                note = (try? c.decodeIfPresent(Said.self, forKey: .note)) ?? nil
            }
            enum CodingKeys: String, CodingKey { case code, label, tone, note }
        }

        /// A labelled value: tafs cloud's `display` is drawn exactly as served, never formatted here.
        struct Value: Decodable, Equatable {
            var label: Said
            var display: String
            var by: String?
            /// tafs cloud's mark on the facts a card shows (`card: true`, the first four); the rest show once it's opened.
            var card: Bool?
            var quoted: Bool { by == "them" }
        }

        struct Step: Decodable, Equatable {
            var text: String
            var by: String
            var state: State
            var atDisplay: String?
            /// tafs cloud's mark on the step under way (`current: true`): the first not done, none once all are.
            var current = false
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                text = try c.decode(String.self, forKey: .text)
                by = (try? c.decodeIfPresent(String.self, forKey: .by)) ?? "taf"
                state = try c.decode(State.self, forKey: .state)
                atDisplay = (try? c.decodeIfPresent(String.self, forKey: .atDisplay)) ?? nil
                current = ((try? c.decodeIfPresent(Bool.self, forKey: .current)) ?? nil) == true
            }
            enum CodingKeys: String, CodingKey { case text, by, state, atDisplay = "at_display", current }
        }

        struct Link: Decodable, Equatable {
            var text: String
            var host: String
            var url: String
        }

        /// A producer's action (a case's, a purchase's), from tafs cloud's own list. A taf's item never has one.
        struct Action: Decodable, Equatable {
            var id: String
            var label: String
        }

        /// What an item shows under its facts: plain text, a small table, a picture the taf made, or a type this app
        /// doesn't know, which is drawn as nothing.
        enum Preview: Equatable {
            case text(Said)
            case table(columns: [String], rows: [[String]], by: String)
            case picture(src: String, alt: String)
            /// A product search's picks (`type: "products"`, the purchase companion's): the ranked ones by rank, then the
            /// late finds, with the line on how they were picked. No pick buys: buying starts with the taf's offer.
            case products(picks: [Pick], how: Said?)
            case unknown
        }

        /// One pick as the contract allows it (contracts/items-products.json): a product, its title, its price as the shop
        /// gives it, the shop; a rank from 1 to 8 or a late find, never both; the earlier price only where the shop states
        /// one, in the price's own currency.
        struct Pick: Equatable {
            var product: String
            var rank: Int?
            var title: Said
            var price: String
            var from: Bool
            var shop: String
            var was: String?
            /// The pick's picture, as its words (`thumb.alt`): kept only when tafs cloud serves it at its own
            /// `/v1/thumbs/` (contracts/taf-item.json), never a shop's address, so no request ever goes to a shop.
            var pictureAlt: String? = nil
        }

        /// A picture's address as the contract allows it: tafs cloud's own thumbs route and a ref, nothing else.
        static func thumbAllowed(_ src: String) -> Bool {
            src.range(of: #"^/v1/thumbs/[A-Za-z0-9_-]{1,128}$"#, options: .regularExpression) != nil
        }

        struct RawPick: Decodable {
            struct Thumb: Decodable { var src: String?; var alt: String? }
            struct Money: Decodable { var currency: String? }
            struct Price: Decodable { var value: Money?; var display: String?; var from: Bool? }
            var product: String?
            var rank: Int?
            var late: Bool?
            var title: Said?
            var price: Price?
            var shop_domain: String?
            var was: Price?
            var thumb: Thumb?

            /// The pick, or nil for one the contract doesn't allow.
            var pick: Pick? {
                guard let product, !product.isEmpty, let title, !title.text.isEmpty, let price, let display = price.display,
                      !display.isEmpty, let currency = price.value?.currency, !currency.isEmpty, let shop = shop_domain, !shop.isEmpty
                else { return nil }
                let isLate = late == true
                if let rank { guard (1...8).contains(rank), !isLate else { return nil } } else { guard isLate else { return nil } }
                // The earlier price only in the price's own currency, as the shop states it. Both prices are the shop's
                // words, so they're drawn as KIFF's lines are (`KIFFMapping.visible`): no direction character can
                // reorder how an amount looks (€399 as €993).
                let was = was.flatMap { w -> String? in
                    guard let d = w.display, !KIFFMapping.showsNothing(d), w.value?.currency == currency else { return nil }
                    return KIFFMapping.visible(d)
                }
                guard !KIFFMapping.showsNothing(display) else { return nil }
                let shown = KIFFMapping.visible(display)
                let picture = thumb.flatMap { t -> String? in
                    guard let src = t.src, TafItem.thumbAllowed(src), let alt = t.alt, !KIFFMapping.showsNothing(alt) else { return nil }
                    return KIFFMapping.visible(alt)
                }
                return Pick(product: product, rank: rank, title: title, price: shown, from: price.from == true, shop: shop, was: was,
                            pictureAlt: picture)
            }
        }

        /// At most this many picks are drawn, as Android draws them.
        static let picksDrawn = 12

        /// The picks drawn: ranked by rank, then the late finds as served, at most `picksDrawn`. Nil when none is left.
        static func picks(_ raw: [RawPick?]) -> [Pick]? {
            let all = raw.compactMap { $0?.pick }
            // Each rank drawn once: the first pick served with it, as on Android.
            var seen = Set<Int>()
            let ranked = all.filter { pick in pick.rank.map { seen.insert($0).inserted } ?? false }
                .sorted { ($0.rank ?? 0) < ($1.rank ?? 0) }
            let late = all.filter { $0.rank == nil }
            let picks = Array((ranked + late).prefix(picksDrawn))
            return picks.isEmpty ? nil : picks
        }

        var id: String
        var kind: String
        var kindLabel: Said
        var icon: String
        var look: String?
        var taf: String
        var title: Said
        var state: State
        var sourceLine: String
        var headline: Value?
        var facts: [Value] = []
        var preview: Preview?
        var steps: [Step] = []
        var stepsLine: String?
        var links: [Link] = []
        var actions: [Action] = []

        enum CodingKeys: String, CodingKey {
            case id, kind, kindLabel = "kind_label", icon, look, taf, title, state, source
            case headline, facts, preview, steps, stepsLine = "steps_line", links, actions
        }
        private struct Source: Decodable { let line: String }
        private struct RawPreview: Decodable {
            let type: String
            var text: String?
            var by: String?
            var columns: [JSONText]?
            var rows: [[JSONText]]?
            var src: String?
            var alt: String?
            var items: [Lenient<RawPick>]?
            var how: Said?
        }
        /// One element of a list read on its own: one that doesn't read is nil, never a failed list.
        struct Lenient<T: Decodable>: Decodable {
            let value: T?
            init(from decoder: Decoder) throws { value = try? T(from: decoder) }
        }
        /// A table cell as text: a cell that isn't a string reads as empty, never a failed read.
        private struct JSONText: Decodable {
            let text: String
            init(from decoder: Decoder) throws { text = (try? decoder.singleValueContainer().decode(String.self)) ?? "" }
        }

        /// As tafs cloud serves one item. What every card needs (its id, title, state and source line) must be there;
        /// anything else that doesn't read is left out of the card, and a list it leaves out is empty.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = try c.decode(String.self, forKey: .id)
            title = try c.decode(Said.self, forKey: .title)
            state = try c.decode(State.self, forKey: .state)
            sourceLine = try c.decode(Source.self, forKey: .source).line
            guard !id.isEmpty, !sourceLine.isEmpty else { throw DecodingError.dataCorruptedError(forKey: .id, in: c, debugDescription: "empty") }
            kind = (try? c.decodeIfPresent(String.self, forKey: .kind)) ?? ""
            kindLabel = (try? c.decodeIfPresent(Said.self, forKey: .kindLabel)) ?? Said(text: "", by: "tafs")
            icon = (try? c.decodeIfPresent(String.self, forKey: .icon)) ?? ""
            look = (try? c.decodeIfPresent(String.self, forKey: .look)) ?? nil
            taf = (try? c.decodeIfPresent(String.self, forKey: .taf)) ?? ""
            headline = (try? c.decodeIfPresent(Value.self, forKey: .headline)) ?? nil
            facts = Self.each(c, .facts)
            if let raw = (try? c.decodeIfPresent(RawPreview.self, forKey: .preview)) ?? nil {
                let by = raw.by ?? "taf"
                switch raw.type {
                case "text":
                    if let text = raw.text, !text.isEmpty { preview = .text(Said(text: text, by: by)) } else { preview = .unknown }
                case "table": preview = .table(columns: (raw.columns ?? []).map(\.text), rows: (raw.rows ?? []).map { $0.map(\.text) }, by: by)
                case "products":
                    // The line on how the picks were made is always there (contracts/taf-item.json): it would say if a
                    // shop paid to be placed. Without it nothing is drawn, as on Android.
                    if let how = raw.how, !how.text.isEmpty, let picks = Self.picks((raw.items ?? []).map(\.value)) {
                        preview = .products(picks: picks, how: how)
                    } else { preview = .unknown }
                case "image", "chart":
                    if let src = raw.src, !src.isEmpty, let alt = raw.alt, !alt.isEmpty { preview = .picture(src: src, alt: alt) } else { preview = .unknown }
                default: preview = .unknown
                }
            }
            steps = Self.each(c, .steps)
            stepsLine = (try? c.decodeIfPresent(String.self, forKey: .stepsLine)) ?? nil
            links = Self.each(c, .links)
            actions = Self.each(c, .actions)
        }

        /// A list's entries that read; one that doesn't is left out, never the list.
        private static func each<T: Decodable>(_ c: KeyedDecodingContainer<CodingKeys>, _ key: CodingKeys) -> [T] {
            ((try? c.decodeIfPresent([ItemEntry<T>].self, forKey: key)) ?? nil)?.compactMap(\.value) ?? []
        }

        /// The icons the contract names (`icons`); any other is drawn as `item`, the generic card's fallback.
        static let icons: Set<String> = ["item", "receipt", "cart", "plane", "train", "car", "bed", "calendar", "clock", "document",
                                         "signature", "person", "people", "chat", "mail", "phone", "ticket", "chart", "image",
                                         "money", "box", "truck", "pin", "star", "bell", "check", "flag", "tag", "link", "folder"]
        /// The tones the contract names (`tones`); any other is drawn as `neutral`.
        static let tones: Set<String> = ["done", "waiting_on_you", "in_progress", "failed", "neutral"]
        /// The action ids this app answers. None yet: a taf's item never carries one, and a producer's is answered on its
        /// own screen. An id outside this list draws no button.
        static let knownActions: Set<String> = []

        static func drawnIcon(_ icon: String) -> String { icons.contains(icon) ? icon : "item" }
        static func drawnTone(_ tone: String) -> String { tones.contains(tone) ? tone : "neutral" }

        /// The address a link opens, as it was checked: https, to exactly the host the item names, with no user info
        /// or port. Anything else is nil: drawn as text, never opened. What opens is this checked address, never the
        /// served string, so the check and the launch read it the same way.
        static func opened(_ link: Link) -> URL? {
            guard let u = URLComponents(string: link.url), u.scheme?.lowercased() == "https", u.port == nil,
                  u.user == nil, u.password == nil, let host = u.host, !host.isEmpty,
                  host.caseInsensitiveCompare(link.host) == .orderedSame else { return nil }
            return u.url
        }

        /// Whether a link opens (`opened`).
        static func opens(_ link: Link) -> Bool { opened(link) != nil }
    }

    /// An entry of a list that reads, or nil: one bad entry is left out, never the list.
    struct ItemEntry<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) throws { value = try? T(from: decoder) }
    }

    /// One page of a taf's items, newest change first, and the cursor of the next page when there is one. An item that
    /// doesn't read is left out, never the page.
    struct TafItemPage: Decodable, Equatable {
        var items: [TafItem] = []
        var next: String?
        init(items: [TafItem] = [], next: String? = nil) { self.items = items; self.next = next }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            items = ((try? c.decodeIfPresent([ItemEntry<TafItem>].self, forKey: .items)) ?? nil)?.compactMap(\.value) ?? []
            next = ((try? c.decodeIfPresent(String.self, forKey: .next)) ?? nil).flatMap { $0.isEmpty ? nil : $0 }
        }
        enum CodingKeys: String, CodingKey { case items, next }

        /// The items to draw once this page, the next, is read after `drawn`: those already drawn, then this page's
        /// others. Items come newest change first, so one that changed between the reads can come back here though it's
        /// drawn: it's left out, as on the Mac, so no id is drawn twice.
        func after(_ drawn: [TafItem]) -> [TafItem] {
            let ids = Set(drawn.map(\.id))
            return drawn + items.filter { !ids.contains($0.id) }
        }
    }

    /// What the generic card draws, in order, made from a served item and nothing else: the one place an item becomes
    /// the card's parts. `kind` and `look` are never read here, so two items that differ only there make the same card.
    /// An icon or tone the contract doesn't name falls back, a preview of a type this app doesn't know is drawn as
    /// nothing, and an action id this app doesn't answer draws no button.
    struct TafItemCard: Equatable {
        let icon: String
        let tone: String
        let kindLabel: TafItem.Said
        let title: TafItem.Said
        let stateLabel: String?
        let note: TafItem.Said?
        let source: String
        let headline: TafItem.Value?
        let facts: [TafItem.Value]
        let preview: TafItem.Preview?
        let steps: [TafItem.Step]
        let stepsLine: String?
        let links: [TafItem.Link]
        let actions: [TafItem.Action]
        /// The facts the card shows: those tafs cloud marks `card`, or every fact while it marks none (as before the
        /// mark). The opened item shows `facts`, all of them.
        var cardFacts: [TafItem.Value] { facts.contains { $0.card == true } ? facts.filter { $0.card == true } : facts }
        /// The step under way, as tafs cloud marks it; none when it marks none. The app never picks one.
        var currentStep: TafItem.Step? { steps.first { $0.current } }
        /// An item waiting on the person (its state's tone `waiting_on_you`) outlines its card.
        var waiting: Bool { tone == "waiting_on_you" }

        init(_ item: TafItem) {
            icon = TafItem.drawnIcon(item.icon)
            tone = TafItem.drawnTone(item.state.tone)
            kindLabel = item.kindLabel
            title = item.title
            stateLabel = item.state.label
            note = item.state.note
            source = item.sourceLine
            headline = item.headline
            facts = item.facts
            preview = item.preview == .unknown ? nil : item.preview
            steps = item.steps
            stepsLine = item.stepsLine
            links = item.links
            actions = item.actions.filter { TafItem.knownActions.contains($0.id) }
        }
    }

    /// `GET /v1/tafs/{id}/items`, and with a cursor the page after it: the id as a path part, the cursor as a query
    /// value.
    nonisolated static func itemsPath(_ taf: String, after cursor: String? = nil) -> String {
        let id = taf.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? taf
        return "/v1/tafs/\(id)/items" + (cursor.map {
            "?cursor=" + ($0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+:/?#"))) ?? $0)
        } ?? "")
    }

    /// A taf's items, one page. Where tafs cloud keeps none (its switch off, an older tafs cloud) the route is 404,
    /// read as no items: the taf's page draws as before.
    func items(_ taf: String, after cursor: String? = nil) async throws -> TafItemPage {
        do {
            return try await send("GET", Self.itemsPath(taf, after: cursor))
        } catch let e as CloudError where e.status == 404 {
            return TafItemPage()
        }
    }
}
