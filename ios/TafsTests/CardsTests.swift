import XCTest
@testable import Tafs

/// Each KIFF Card drawn on its own (kiff/tafs#211): its figure, its lines, its environment.
@MainActor
final class CardsTests: XCTestCase {
    private let eur = { (minor: Int64) in Money(minor: minor, currency: "EUR", scale: 2) }

    func testEachCardComesFromTafsCloudOnItsOwn() throws {
        let json = #"""
        {"tafs":[{"id":"taf-1","name":"Rae","job":"refunds","kiff_agent":"rae","status":"active","next_run":null,"last_run":null,
          "color":3,"state":"working","waiting":0,
          "card":{"ids":["live","test"],"active":true,"expires":null,"tools":["Refund a payment"],
            "rules":[{"action":"refund","label":"Refund a payment","outside":"hold","per_action":{"minor":5000,"unit":"EUR","scale":2},
                      "per_window":{"minor":80000,"unit":"EUR","scale":2},"count_per_window":null,"window":"day"}],
            "used":{},"usage_unknown":[],
            "cards":[
              {"id":"live","title":"Refund a payment","environment":"production","live":true,"active":true,"expires":null,
               "rules":[{"action":"refund","label":"Refund a payment","outside":"hold","per_action":{"minor":5000,"unit":"EUR","scale":2},
                         "per_window":{"minor":80000,"unit":"EUR","scale":2},"count_per_window":null,"window":"day"}],
               "total":{"limit":{"minor":80000,"unit":"EUR","scale":2},"used":{"minor":18000,"unit":"EUR","scale":2},"remaining":{"minor":62000,"unit":"EUR","scale":2},"window":"day"},
               "calls":null,
               "counted":[{"tool":"refund","title":"Refund a payment","lines":["Refund a payment: moves money in Stripe.","Refund a payment: counted by its amount."]}]},
              {"id":"test","title":"Refund a payment","environment":"test","live":false,"active":true,"expires":null,
               "rules":[],"total":null,"calls":{"limit":200,"used":null,"window":"day"},
               "each_item":["1 call in any 7 days for each invoice id"," "]}]}}],
         "others":[],"removing":[]}
        """#
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(json.utf8))
        let rae = KIFFMapping.taf(home.tafs[0], id: UUID(), owner: "You")
        let cards = try XCTUnwrap(rae.kiffCards)
        XCTAssertEqual(cards.map(\.id), ["live", "test"], "the live Card first, as tafs cloud sends them")
        XCTAssertEqual(cards[0].total, CardTotal(limit: eur(80000), used: eur(18000), window: .day, remaining: eur(62000)))
        XCTAssertNil(cards[0].environmentLabel, "a Card that acts for real says no environment")
        XCTAssertEqual(cards[0].rules.first?.perAction, eur(5000))
        XCTAssertEqual(cards[1].environmentLabel, "TEST")
        XCTAssertEqual(cards[1].calls, CardTotal(limit: 200, used: nil, window: .day))
        XCTAssertEqual(rae.shownCards.map(\.id), ["live", "test"])
        // How this is counted: KIFF's words, as tafs cloud passes them on; none on the test Card.
        XCTAssertEqual(cards[0].counted, [CardCounted(tool: "refund", title: "Refund a payment",
                                                      lines: ["Refund a payment: moves money in Stripe.", "Refund a payment: counted by its amount."])])
        XCTAssertNil(cards[1].counted)
        // Its totals for each item apart: tafs cloud's lines, a blank one left out; none on the live Card.
        XCTAssertEqual(cards[1].eachItem, ["1 call in any 7 days for each invoice id"])
        XCTAssertNil(cards[0].eachItem)
    }

    /// The Card in force in KIFF's own words, as its owner signed it (its purchase rule included), as tafs cloud
    /// passes them on (`cards[].lines`): kept as sent but `visible` (no direction character), a blank line left out.
    /// All or nothing: a list with an entry that isn't text, or a field of another shape, is none, and the Card is
    /// still read.
    func testTheCardInForceCarriesKIFFsLines() throws {
        let json = #"""
        {"tafs":[{"id":"taf-1","name":"Pens","job":"buys pens","kiff_agent":"pens","status":"active","next_run":null,"last_run":null,
          "color":1,"state":"working","waiting":0,
          "card":{"ids":["buy","old"],"active":true,"expires":null,"tools":["Pay a checkout"],"rules":[],"used":{},"usage_unknown":[],
            "cards":[
              {"id":"buy","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":{"limit":10000,"used":null,"window":"day"},
               "lines":["May move money","Buys: asks you each time · up to €5 a purchase · €15 a day · 3 a day"," ","\u202EPays shop.example"]},
              {"id":"old","title":"Pay a checkout","environment":"","live":true,"active":false,"expires":null,"rules":[],"total":null,
               "calls":null,"lines":"not a list"},
              {"id":"draft","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":null,"ids":["c1","c2"],
               "cards":[{"id":"c1","lines":["Buys: 1 purchase a day"]},{"id":"c2","lines":["Buys: 1 purchase a day"," "]},{"id":"c3","lines":[]},"odd"]},
              {"id":"half","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":null,"ids":["c1","c2"],"cards":[{"id":"c1","lines":["Buys: 1 purchase a day"]}]},
              {"id":"single","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":null,"cards":[{"id":"c9","lines":["Buys: 1 purchase a day"]}]},
              {"id":"mixed","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":null,"lines":["May move money",null,{"x":1},"Buys: up to €5 a purchase",7]},
              {"id":"badline","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":null,"ids":["c1","c2"],"cards":[{"id":"c1","lines":["Buys: 1 purchase a day"]},{"id":"c2","lines":["Buys: 1 purchase a day",7]}]},
              {"id":"badids","title":"Pay a checkout","environment":"","live":true,"active":true,"expires":null,"rules":[],"total":null,
               "calls":null,"ids":["c1",3],"lines":["Buys: 1 purchase a day"],"cards":[{"id":"c1","lines":["Buys: 1 purchase a day"]}]}]}}],
         "others":[],"removing":[]}
        """#
        let home = try KIFFClient.decoder.decode(TafsCloud.Home.self, from: Data(json.utf8))
        let cards = try XCTUnwrap(KIFFMapping.taf(home.tafs[0], id: UUID(), owner: "You").kiffCards)
        XCTAssertEqual(cards.map(\.id), ["buy", "old", "draft", "half", "single", "mixed", "badline", "badids"],
                       "a malformed lines field leaves the Card read")
        XCTAssertEqual(cards[0].lines, [["May move money", "Buys: asks you each time \u{00B7} up to \u{20AC}5 a purchase \u{00B7} \u{20AC}15 a day \u{00B7} 3 a day",
                                         "Pays shop.example"]])
        XCTAssertNil(cards[1].lines, "lines of another shape are none")
        // A draft's several Cards shown as one: each Card's lines apart, the same line on each kept on each; a Card
        // with none, or an entry of another shape, adds no block.
        XCTAssertEqual(cards[2].lines, [["Buys: 1 purchase a day"], ["Buys: 1 purchase a day"]])
        // A grouped view where one of its Cards has no KIFF lines: none drawn, so the app's words show every Card's limits,
        // never one worded Card in place of the group.
        XCTAssertNil(cards[3].lines, "one Card unworded: KIFF's blocks aren't drawn")
        // No `ids`: a single Card, read from its own `lines` only (none here).
        XCTAssertNil(cards[4].lines)
        // All or nothing: one entry that isn't text and none of a Card's lines are drawn, so the app's words show its
        // every limit; never the Card minus one line.
        XCTAssertNil(cards[5].lines, "a null, an object or a number among the lines: none drawn")
        XCTAssertNil(cards[6].lines, "one grouped Card's lines with a number: that Card unworded, so the group too")
        XCTAssertNil(cards[7].lines, "a grouped view's ids with a number: none, never its top-level lines in the group's place")
        // A grouped view's cards of another shape: none, and the view still read.
        let odd = try KIFFClient.decoder.decode(TafsCloud.HomeTaf.CardView.Grouped.self, from: Data(#"{"c1":1}"#.utf8))
        XCTAssertEqual(odd.values, [])
    }

    func testTheBigFigureIsWhatIsLeft() {
        let card = TafCard(id: "c", title: "Refunds", rules: [CardRule(action: "refund", label: "Refunds", perAction: eur(5000))],
                           total: CardTotal(limit: eur(80000), used: eur(18000), window: .day, remaining: eur(62000)))
        XCTAssertEqual(card.hero?.figure, eur(62000).formatted)
        XCTAssertEqual(card.hero?.words, "left today of \(eur(80000).formatted)")
        XCTAssertEqual(card.facts, ["up to \(eur(5000).formatted) each; more asks you first"])
    }

    /// kiff/tafs#309: a total with no currency (the tool that tells it gone) read "30 000 left
    /// today of 30 000", like money. Its face, its edge in the stack, its limit lines and what
    /// VoiceOver says each say it has no currency.
    func testAnAmountWithNoCurrencyNeverReadsLikeMoney() {
        let card = TafCard(id: "c", title: "Refunds", rules: [CardRule(action: "refund", label: "Refunds", perAction: .bare(5000))],
                           total: CardTotal(limit: .bare(30000), used: .bare(0), window: .day, remaining: .bare(30000)))
        let thirty = Money.bare(30000).figure
        XCTAssertEqual(card.hero?.figure, thirty)
        XCTAssertEqual(card.hero?.words, "left today of \(thirty) · no currency")
        XCTAssertEqual(card.leftLine, "\(thirty) (no currency) left")
        XCTAssertEqual(card.facts, ["up to \(Money.bare(5000).figure) (no currency) each; more asks you first"])
        let said = TafCardFace.spoken(card, issuedBy: "Ana", revoked: false)
        XCTAssertTrue(said.contains("no currency"), said)

        let unknown = TafCard(id: "c", title: "Refunds", rules: [], total: CardTotal(limit: .bare(30000), used: nil, window: .day))
        XCTAssertEqual(unknown.hero?.words, "a day · use unavailable · no currency")
        // An amount with a currency reads as before.
        XCTAssertEqual(Money.usd(300).formatted, Money.usd(300).figure)
    }

    /// A revoked Card: VoiceOver says "Revoked", never "No end date" or what's
    /// "left today" on a Card nothing can use; a live one keeps both.
    func testARevokedCardSaysRevokedAloneWithNoBalance() {
        let card = TafCard(id: "c", title: "Replies", rules: [], calls: CardTotal(limit: 20, used: 0, window: .day, remaining: 20))
        let revoked = TafCardFace.spoken(card, issuedBy: "Ana", revoked: true)
        XCTAssertTrue(revoked.contains(Words.Card.revoked), revoked)
        XCTAssertFalse(revoked.contains(Words.Card.noEndDate), revoked)
        if let line = card.heroLine { XCTAssertFalse(revoked.contains(line), revoked) }
        let live = TafCardFace.spoken(card, issuedBy: "Ana", revoked: false)
        XCTAssertTrue(live.contains(Words.Card.noEndDate), live)
        if let line = card.heroLine { XCTAssertTrue(live.contains(line), live) }
    }

    /// kiff/tafs#309, where else a Card shows: the Overview's Card line, and the edge of a Card
    /// behind the front one in the stack.
    func testAnAmountWithNoCurrencyReadsSoOnTheOverviewAndTheStack() {
        let front = TafCard(id: "calls", title: "Reads", rules: [], calls: CardTotal(limit: 1000, used: 2, window: .day, remaining: 998))
        let back = TafCard(id: "money", title: "Refunds", rules: [], total: CardTotal(limit: .bare(30000), used: .bare(0), window: .day, remaining: .bare(30000)))
        var taf = Taf(name: "Refunds", job: "Refunds", tools: [], colorIndex: 0, card: Card(rules: [], issuedBy: "You"))
        taf.kiffCards = [front, back]
        let thirty = Money.bare(30000).figure
        // tafs cloud puts the Card in front: the app keeps its order, so here the Overview reads the money Card
        // once it's sent first, saying it has no currency.
        taf.kiffCards = [back, front]
        XCTAssertEqual(OverviewView.cardLine(taf), "\(thirty) left today of \(thirty) · no currency")
        // Behind another in the stack, a Card with no currency still says so on its edge.
        taf.kiffCards = [TafCard(id: "money2", title: "Refunds", rules: [], total: CardTotal(limit: .usd(300), used: .usd(0), window: .day, remaining: .usd(300))), back]
        XCTAssertEqual(taf.shownCards.last?.id, "money")
        XCTAssertEqual(taf.shownCards.last?.leftLine, "\(thirty) (no currency) left")
    }

    func testUseKIFFCouldNotReadIsNeverShownAsZero() {
        let money = TafCard(id: "c", title: "Refunds", rules: [], total: CardTotal(limit: eur(80000), used: nil, window: Window("lifetime")))
        XCTAssertEqual(money.hero?.figure, eur(80000).formatted)
        XCTAssertEqual(money.hero?.words, "in total · use unavailable")
        let calls = TafCard(id: "c", title: "Reads", rules: [], calls: CardTotal(limit: 200, used: nil, window: .day))
        XCTAssertEqual(calls.hero?.figure, "200")
        XCTAssertEqual(calls.hero?.words, "calls a day · use unavailable")
    }

    func testACardWithNoMoneyTotalShowsItsCallsLeft() {
        let reads = TafCard(id: "r", title: "Read Stripe",
                            rules: [CardRule(action: "list", label: "List charges"), CardRule(action: "get", label: "Look up a charge")],
                            calls: CardTotal(limit: 200, used: 20, window: .day, remaining: 180))
        XCTAssertEqual(reads.hero?.figure, "180")
        XCTAssertEqual(reads.hero?.words, "calls left today of 200")
        XCTAssertEqual(reads.facts, ["2 tools"])
        let last = TafCard(id: "r", title: "Read Stripe", rules: [], calls: CardTotal(limit: 200, used: 199, window: .day, remaining: 1))
        XCTAssertEqual(last.hero?.words, "call left today of 200")
    }

    /// Where the figure isn't drawn apart (a Card's row, its share line, VoiceOver), calls left are one line in the
    /// language's own order (`card.calls_left_line`): in English as before, figure first; in Korean "오늘 200회 중
    /// 180회 남음", never "180 오늘 200회 중 남은 호출". A money Card keeps its figure, then its words.
    func testCallsLeftReadAsOneLineInTheLanguagesOrder() {
        let reads = TafCard(id: "r", title: "Read Stripe", rules: [], calls: CardTotal(limit: 200, used: 20, window: .day, remaining: 180))
        XCTAssertEqual(reads.heroLine, "180 calls left today of 200")
        XCTAssertEqual(reads.heroLine, "\(reads.hero!.figure) \(reads.hero!.words)", "English reads as it did")
        let last = TafCard(id: "r", title: "Read Stripe", rules: [], calls: CardTotal(limit: 200, used: 199, window: .day, remaining: 1))
        XCTAssertEqual(last.heroLine, "1 call left today of 200")
        let unread = TafCard(id: "c", title: "Reads", rules: [], calls: CardTotal(limit: 200, used: nil, window: .day))
        XCTAssertEqual(unread.heroLine, "200 calls a day · use unavailable")
        let money = TafCard(id: "m", title: "Refunds", rules: [], total: CardTotal(limit: .usd(300), used: .usd(0), window: .day, remaining: .usd(300)))
        XCTAssertEqual(money.heroLine, "\(money.hero!.figure) \(money.hero!.words)")
    }

    /// A Card bar says the Card's name once. With a figure, the figure is the first line and the
    /// name the second; with none (a Card with no daily limit), the name is the first line, so the
    /// second leaves it out, and is gone when nothing else is left ("Tea email replies" twice).
    /// Fails when the second line starts with the name again (plant: `[card.title]` as the start of
    /// `CardBar.details`).
    func testACardBarSaysTheCardsNameOnce() {
        let money = TafCard(id: "m", title: "Refunds", rules: [], total: CardTotal(limit: .usd(300), used: .usd(0), window: .day, remaining: .usd(300)))
        XCTAssertEqual(CardBar.details(money, count: 1), "Refunds")
        let plain = TafCard(id: "t", title: "Tea email replies", rules: [])
        XCTAssertNil(plain.heroLine)
        XCTAssertNil(CardBar.details(plain, count: 1))
        XCTAssertEqual(CardBar.details(plain, count: 3), Words.Card.count(count: 3))
    }

    /// A calls Card's figures are written as the line's language writes numbers, the
    /// limit too, so a 10,000-call Card never reads "9,999 … of 10000".
    func testACallsCardsFiguresAreAllWrittenAsNumbers() {
        let big = TafCard(id: "b", title: "Reads", rules: [], calls: CardTotal(limit: 10000, used: 1, window: .day, remaining: 9999))
        XCTAssertEqual(big.heroLine, "\(Words.number(9999)) calls left today of \(Words.number(10000))")
        XCTAssertEqual(big.hero?.figure, Words.number(9999))
        XCTAssertEqual(big.hero?.words, "calls left today of \(Words.number(10000))")
        let unread = TafCard(id: "u", title: "Reads", rules: [], calls: CardTotal(limit: 10000, used: nil, window: .day))
        XCTAssertEqual(unread.hero?.figure, Words.number(10000))
    }

    func testACardWithNeitherShowsItsFirstLines() {
        let card = TafCard(id: "c", title: "Lookups", rules: [
            CardRule(action: "a", label: "Look up", perAction: eur(1000)),
            CardRule(action: "b", label: "Payouts", never: true),
            CardRule(action: "c", label: "Notes"),
        ])
        XCTAssertNil(card.hero)
        XCTAssertEqual(card.facts.count, 3)
        XCTAssertEqual(card.facts[1], "payouts never")
        XCTAssertEqual(card.facts[2], "1 more")
    }

    /// What's left is KIFF's own figure (tafs#3725 passes `remaining` on), never the limit less the use: a refused call's
    /// pending use can take the use past the limit, and KIFF still says 0. Without KIFF's figure, the use is unavailable.
    func testWhatsLeftIsKIFFsRemainingNeverLimitLessUsed() {
        let over = TafCard(id: "m", title: "Refunds", rules: [],
                           total: CardTotal(limit: eur(80000), used: eur(90000), window: .day, remaining: eur(0)))
        XCTAssertEqual(over.hero?.figure, eur(0).formatted, "KIFF's 0, never below")
        let unsaid = TafCard(id: "m", title: "Refunds", rules: [], total: CardTotal(limit: eur(80000), used: eur(18000), window: .day))
        XCTAssertEqual(unsaid.hero?.figure, eur(80000).formatted, "no remaining from KIFF: the limit alone")
        XCTAssertNotEqual(unsaid.hero?.figure, eur(62000).formatted, "never worked out")
        let calls = TafCard(id: "c", title: "Reads", rules: [], calls: CardTotal(limit: 200, used: 20, window: .day))
        XCTAssertEqual(calls.hero?.words, Words.Card.Hero.callsUseUnavailable(window: "\(Window.day.label)"), "calls with no remaining")
        // A figure in another unit than the limit's says nothing: the limit alone, never a USD figure under a EUR limit.
        let usd = Money(minor: 5000, currency: "USD", scale: 2)
        let otherUnit = TafCard(id: "m", title: "Refunds", rules: [],
                                total: CardTotal(limit: eur(80000), used: eur(18000), window: .day, remaining: usd))
        XCTAssertEqual(otherUnit.hero?.figure, eur(80000).formatted, "a USD remaining on a EUR limit")
        XCTAssertNotEqual(otherUnit.hero?.figure, usd.formatted)
        // KIFF never serves below zero; a figure that is reads as none, never "-€5 left" or "-3 calls left".
        let negative = TafCard(id: "m", title: "Refunds", rules: [],
                               total: CardTotal(limit: eur(80000), used: eur(80500), window: .day, remaining: eur(-500)))
        XCTAssertEqual(negative.hero?.figure, eur(80000).formatted, "a negative remaining is no figure")
        let negativeCalls = TafCard(id: "c", title: "Reads", rules: [], calls: CardTotal(limit: 10, used: 13, window: .day, remaining: -3))
        XCTAssertEqual(negativeCalls.hero?.words, Words.Card.Hero.callsUseUnavailable(window: "\(Window.day.label)"))
        XCTAssertFalse(negativeCalls.heroLine?.contains("-3") ?? false)
        // The edge of the stack says nothing either: never "10 calls left" from the limit drawn alone.
        XCTAssertNil(negativeCalls.leftLine, "a negative calls figure leaves the Card's edge blank")
        // The same currency at another scale is another unit: the limit alone, never 50 read as cents or euros.
        let otherScale = TafCard(id: "m", title: "Refunds", rules: [],
                                 total: CardTotal(limit: eur(80000), used: eur(18000), window: .day,
                                                  remaining: Money(minor: 620, currency: "EUR", scale: 0)))
        XCTAssertEqual(otherScale.hero?.figure, eur(80000).formatted, "a remaining at scale 0 under a scale-2 limit")
        // Above the limit (extra room) is drawn as KIFF says it, never capped.
        let above = TafCard(id: "m", title: "Refunds", rules: [],
                            total: CardTotal(limit: eur(80000), used: eur(0), window: .day, remaining: eur(83000)))
        XCTAssertEqual(above.hero?.figure, eur(83000).formatted, "not capped at the limit")
        let said = TafCard(id: "c", title: "Reads", rules: [], calls: CardTotal(limit: 200, used: 20, window: .day, remaining: 7))
        XCTAssertEqual(said.hero?.figure, Words.number(7), "KIFF's count, whatever the use says")
    }

    func testOneCardFromATafsLinesWhenTafsCloudSendsNoCards() {
        var taf = Taf(name: "Refunds", job: "", tools: [], colorIndex: 0,
                      card: Card(rules: [CardRule(action: "refund", label: "Refunds", perAction: eur(5000), perWindow: eur(80000))],
                                 issuedBy: "You", expires: nil))
        taf.used = ["refund": eur(30000)]
        XCTAssertEqual(taf.shownCards.count, 1)
        XCTAssertEqual(taf.shownCards[0].title, "Refunds")
        XCTAssertEqual(taf.shownCards[0].total, CardTotal(limit: eur(80000), used: eur(30000), window: .day, remaining: eur(50000)))
        XCTAssertTrue(taf.shownCards[0].live)

        taf.used = [:]
        XCTAssertEqual(taf.shownCards[0].total?.used, eur(0), "nothing used yet")
        taf.usageUnknown = ["refund"]
        XCTAssertNil(taf.shownCards[0].total?.used, "KIFF couldn't read it: unknown, not zero")
    }

    func testOneCardCountsCallsAsItCountsMoney() {
        var taf = Taf(name: "Reads", job: "", tools: [], colorIndex: 0,
                      card: Card(rules: [CardRule(action: "list", label: "List charges", countPerWindow: 200)], issuedBy: "You", expires: nil))
        XCTAssertEqual(taf.shownCards[0].calls?.used, 0, "nothing counted yet: none used")
        taf.counted = ["list": 20]
        XCTAssertEqual(taf.shownCards[0].hero?.figure, "180")
        taf.counted = [:]
        taf.usageUnknown = ["list"]
        XCTAssertNil(taf.shownCards[0].calls?.used, "KIFF couldn't read it: unknown, not zero")
    }

    /// An Arabic owner's Card: tafs cloud speaks no Arabic and sends "today" and "a day" in English, and the window still
    /// reads in Arabic, the app's own words (the owner's RTL review: "9989 … today من 10000").
    func testAWindowReadsInTheAppsLanguageWhateverTafsCloudSent() {
        Words.bundle = AppLanguage.bundle(for: "ar")
        defer { Words.bundle = .main }
        let day = Window("calendar_day", each: "a day", now: "today")
        XCTAssertEqual(day.current, Words.Card.Window.today)
        XCTAssertEqual(day.label, Words.Card.Window.aDay)
        XCTAssertNotEqual(day.current, "today", "tafs cloud's English never stands in for the app's Arabic")
        XCTAssertNotEqual(day.label, "a day")
    }

    /// A window made before the app's language changed reads in the new one (Account › Language applies at once): its words
    /// are read when shown, never kept from when it was made, and neither are the shared ones (`Window.day`).
    func testAWindowFollowsALanguagePickedWhileTheAppRuns() {
        Words.bundle = .main
        let made = Window("rolling_1h", each: "in any hour", now: "in the last hour")
        _ = (made.label, Window.day.label)
        Words.bundle = AppLanguage.bundle(for: "ar")
        defer { Words.bundle = .main }
        XCTAssertEqual(made.label, Words.Card.Window.anyHour)
        XCTAssertEqual(made.current, Words.Card.Window.lastHour)
        XCTAssertEqual(Window.day.label, Words.Card.Window.aDay)
        XCTAssertNotEqual(Window.day.current, "today")
    }

    /// KIFF's five windows read exactly, in the app's own words even when tafs cloud sends its own (it speaks fewer
    /// languages: English for an Arabic owner); tafs cloud's words name only a window the app doesn't know, and one nobody
    /// names reads as sent: a lifetime or hourly total never reads as a day's again.
    func testEachOfKIFFsWindowsHasItsOwnWords() throws {
        XCTAssertEqual([Window("calendar_day"), Window("rolling_24h"), Window("rolling_7d"), Window("rolling_1h"), Window("lifetime")].map(\.label),
                       ["a day", "in any 24 hours", "in any 7 days", "in any hour", "in total"])
        XCTAssertEqual([Window("calendar_day"), Window("rolling_24h"), Window("rolling_7d"), Window("rolling_1h"), Window("lifetime")].map(\.current),
                       ["today", "in the last 24 hours", "in the last 7 days", "in the last hour", "so far"])
        XCTAssertEqual(Window("calendar_week").label, "calendar_week")
        // The app's words for a window it knows, whatever tafs cloud sent (here its English, for an owner in another language).
        let known = Window("rolling_1h", each: "each hour", now: "this hour")
        XCTAssertEqual(known.label, Words.Card.Window.anyHour)
        XCTAssertEqual(known.current, Words.Card.Window.lastHour)
        XCTAssertEqual(Window("calendar_day", each: "a day", now: "today").current, Words.Card.Window.today)
        // tafs cloud's words for a window the app doesn't know.
        let other = Window("calendar_week", each: "a week", now: "this week")
        XCTAssertEqual(other.label, "a week")
        XCTAssertEqual(other.current, "this week")
        XCTAssertEqual(Window("lifetime").sumLabel, "in total")
        XCTAssertEqual(Window.day.sumLabel, "in total a day")
        // Kept as KIFF's name, and an older cache's "day" reads as a calendar day.
        let decoded = try JSONDecoder().decode([Window].self, from: Data(#"["day","rolling_1h"]"#.utf8))
        XCTAssertEqual(decoded, [.day, Window("rolling_1h")])
        XCTAssertEqual(String(data: try JSONEncoder().encode(Window.day), encoding: .utf8), #""calendar_day""#)
    }
}
