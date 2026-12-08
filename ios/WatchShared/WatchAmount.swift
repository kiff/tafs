import Foundation

/// Amounts out of words a watch keeps (its Inbox, watch v2): any figure with a currency beside it goes, a figure with no
/// currency never does. The currencies are the shared vector's (`vectors/watch-amounts.json`, which Wear OS's `Amounts`
/// reads too): every currency sign (Unicode's Sc), ISO 4217's codes in capitals, marks written with letters (R$, Kč, Ft,
/// лв.), and the names of currencies in the apps' languages, with those that are also everyday words ("real", "lei",
/// "won") and those written against the figure in scripts without spaces (円, 원, 元, บาท) only after their figure. They're
/// joined with what Foundation knows of each country's currency (`PlatformCurrencies`, the vector's `platform` part, as Wear
/// OS reads java.util.Currency), the lists staying the floor. Both apps compile this file: the phone strips a held call's summary with it (`WatchRelay.withoutAmount`, after the call's
/// own amount), and the watch strips Coach's replies before it keeps them. What's on screen, in memory, keeps its amounts.
enum WatchAmount {
    /// ISO 4217's current codes, in any case ("99 usd" is an amount); ALL, BOB, CUP, MAD, MOP, PEN, SOS and TOP are left
    /// out as words (the vector's `codes_left_out`), and `codesCapitalsOnly` count only in capitals.
    static let codes: [String] = [
        "AED", "AFN", "AMD", "ANG", "AOA", "ARS", "AUD", "AWG", "AZN", "BAM", "BBD", "BDT", "BGN", "BHD", "BIF",
        "BMD", "BND", "BRL", "BSD", "BTN", "BWP", "BYN", "BZD", "CAD", "CDF", "CHF", "CLP", "CNY", "COP", "CRC",
        "CVE", "CZK", "DJF", "DKK", "DOP", "DZD", "EGP", "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS",
        "GIP", "GMD", "GNF", "GTQ", "GYD", "HKD", "HNL", "HRK", "HTG", "HUF", "IDR", "ILS", "INR", "IQD", "IRR",
        "ISK", "JMD", "JOD", "JPY", "KES", "KGS", "KHR", "KMF", "KPW", "KRW", "KWD", "KYD", "KZT", "LAK", "LBP",
        "LKR", "LRD", "LSL", "LYD", "MDL", "MGA", "MKD", "MMK", "MNT", "MRU", "MUR", "MVR", "MWK", "MXN", "MYR",
        "MZN", "NAD", "NGN", "NIO", "NOK", "NPR", "NZD", "OMR", "PAB", "PGK", "PHP", "PKR", "PLN", "PYG", "QAR",
        "RON", "RSD", "RUB", "RWF", "SAR", "SBD", "SCR", "SDG", "SEK", "SGD", "SHP", "SLE", "SRD", "SSP", "STN",
        "SVC", "SYP", "SZL", "THB", "TJS", "TMT", "TND", "TRY", "TTD", "TWD", "TZS", "UAH", "UGX", "USD", "UYU",
        "UZS", "VED", "VES", "VND", "VUV", "WST", "XAF", "XCD", "XCG", "XOF", "XPF", "YER", "ZAR", "ZMW", "ZWG",
    ]

    /// Codes that are also everyday words in lower case, money only in capitals: "Try 3 times", "500 TRY".
    static let codesCapitalsOnly: [String] = ["TRY"]

    /// ISO 4217 codes that are everyday words in capitals ("SEND ALL 3", "TOP 5"): never a currency, from any source.
    static let codesLeftOut: [String] = ["ALL", "BOB", "CUP", "MAD", "MOP", "PEN", "SOS", "TOP"]

    /// Marks some platforms' data lacks or writes another way (the vector's `platform.marks`): the Maldives' "ރ.", and
    /// Tajikistan's "смн" beside the "сом." older data writes. Part of the floor, as `marks`.
    static let platformMarks: [String] = ["ރ.", "смн"]

    /// A currency as written with letters or points, case as written ("5 ft" is feet, "5 Ft" forints).
    static let marks: [String] = [
        "R$", "US$", "C$", "CA$", "A$", "AU$", "NZ$", "HK$", "NT$", "S$", "MX$", "RD$", "S/", "Rp", "RM", "Rs",
        "Rs.", "Kč", "Ft", "TL", "VNĐ", "đ", "лв", "лв.", "ден", "дин.", "din.", "रु", "रु.", "د.إ", "ر.س",
        "ر.ق", "د.ك", "ج.م", "د.ب", "ر.ع", "ש\"ח", "ש״ח",
    ]

    /// A currency's name in the apps' languages, any case, before or after its figure.
    static let words: [String] = [
        "euro", "euros", "eur", "dollar", "dollars", "pound", "pounds", "franc", "francs", "franken", "yen",
        "yuan", "rupee", "rupees", "peso", "pesos", "zloty", "zlotys", "zł", "złoty", "złote", "złotych", "kr",
        "kr.", "Fr.", "krona", "kronor", "krone", "kroner", "forint", "forints", "koruna", "koruny", "korun",
        "ruble", "rubles", "rouble", "roubles", "shekel", "shekels", "dirham", "dirhams", "riyal", "riyals",
        "dinar", "dinars", "baht", "rupiah", "ringgit", "lira", "liras", "lire", "hryvnia", "tenge", "manat",
        "manats", "lari", "taka", "dólar", "dólares", "dòlar", "dòlars", "dollari", "dollaro", "dolar", "dolary",
        "dolarów", "dolarů", "dolár", "dolárov", "evro", "evra", "evrov", "evri", "dolarjev", "eura", "kuna",
        "kune", "dinara", "dinari", "lekë", "dollarë", "dolari", "евро", "лева", "долар", "долара", "долари",
        "денар", "денари", "евра", "eurot", "dollarit", "eurų", "eurai", "dolerių", "doleriai", "eiro", "dolāri",
        "euró", "dollár", "avro", "đồng", "դրամ", "եվրո", "դոլար", "ლარი", "ევრო", "დოლარი", "төгрөг", "دولار",
        "دولارات", "يورو", "ريال", "ريالات", "درهم", "دراهم", "دينار", "دنانير", "جنيه", "جنيهات", "ليرة",
        "ليرات", "שקל", "שקלים", "דולר", "דולרים", "יורו", "روپے", "روپیہ", "ڈالر", "یورو", "रुपये", "रुपया",
        "रुपए", "डॉलर", "यूरो", "रुपैयाँ", "डलर", "টাকা", "ডলার", "ইউরো", "রুপি",
    ]

    /// A currency's name that is also an everyday word: money only right after its figure ("Real 2024", "Won 3 deals").
    static let wordsAfter: [String] = [
        "real", "reais", "lei", "leu", "lek", "lev", "won", "rand", "dram",
    ]

    /// A currency written against its figure in scripts without spaces, right after it: "1,200円", "5만원", "500 บาท".
    static let joinedAfter: [String] = [
        "円", "万円", "ドル", "ユーロ", "元", "圓", "萬元", "美元", "歐元", "港元", "日圓", "人民幣", "新台幣", "원", "만원", "달러", "유로",
        "บาท", "ดอลลาร์", "ยูโร", "ກີບ", "ໂດລາ", "រៀល", "ដុល្លារ",
    ]

    /// A multiplier between a figure and its currency, any case: "10k€", "5K USD", "1,5 Mio. €", "1.2 million euros".
    static let multipliers: [String] = [
        "k", "m", "mn", "bn", "mil", "mio", "mio.", "mrd", "mrd.", "md", "mds", "mln", "mln.", "mld", "mld.",
        "tys.", "thousand", "million", "millions", "billion", "billions", "mille", "milliard", "milliards",
        "millón", "millones", "milhão", "milhões", "milione", "milioni", "miliardo", "miliardi", "millionen",
        "milliarde", "milliarden", "milion", "miliony", "milionów", "miliard", "miliardy", "miljoen", "miljard",
        "miljon", "miljoner", "milyon", "milyar", "juta", "miliar", "ribu", "lakh", "lakhs", "crore", "crores",
        "тыс.", "млн", "млн.", "млрд", "млрд.", "лакх", "लाख", "करोड़",
    ]

    /// The alternatives of a list, longest first so "лв." is tried before "лв", each matched as written.
    private static func any(_ list: [String]) -> String {
        list.sorted { $0.count != $1.count ? $0.count > $1.count : $0 < $1 }
            .map(NSRegularExpression.escapedPattern(for:)).joined(separator: "|")
    }

    /// The codes matched in any case.
    private static let anyCase = codes.filter { !codesCapitalsOnly.contains($0) }

    /// The lists above joined with the platform's (`PlatformCurrencies`), matched as written: they stay the floor an older
    /// platform lacks. A code only the platform has (historic ones among them) counts in capitals only, never one of
    /// `codesLeftOut`.
    private static let asWritten: [String] = unique(codesCapitalsOnly + marks + platformMarks
        + PlatformCurrencies.codes.filter { !anyCase.contains($0) && !codesLeftOut.contains($0) } + PlatformCurrencies.marks)
    /// The names and any-case codes, with the platform's names.
    private static let anyCaseNames: [String] = unique(anyCase + words + PlatformCurrencies.names)

    private static func unique(_ list: [String]) -> [String] {
        var seen = Set<String>()
        return list.filter { seen.insert($0).inserted }
    }

    /// The floor alone, as before the platform's data: what a currency falls back to if the joined one doesn't compile.
    private static let floorAsWritten: [String] = codesCapitalsOnly + marks + platformMarks
    private static let floorNames: [String] = anyCase + words

    private static func beforeOf(_ asWritten: [String], _ names: [String]) -> String {
        #"(?:\p{Sc}|(?<!\p{L})(?:"# + any(asWritten) + #")(?!\p{L})|(?<!\p{L})(?i:"# + any(names) + #")(?!\p{L}))"#
    }

    private static func afterOf(_ asWritten: [String], _ names: [String]) -> String {
        let named: String = #"(?<!\p{L})(?i:"# + any(names + wordsAfter) + #")(?!\p{L})"#
        return #"(?:\p{Sc}|(?<!\p{L})(?:"# + any(asWritten) + #")(?!\p{L})|"# + named + #"|(?:"# + any(joinedAfter) + "))"
    }

    /// The joined pattern when it compiles, else the floor's: one entry of a platform's data the regex engine can't take
    /// never leaves a figure shape's amounts on the watch, it only loses the platform's additions.
    private static func compiling(_ joined: String, else floor: String) -> String {
        (try? NSRegularExpression(pattern: joined)) != nil ? joined : floor
    }

    /// A currency before its figure: a sign, a code or a name (any case), a mark or a capitals-only code (as written),
    /// never inside a word.
    static let before = compiling(beforeOf(asWritten, anyCaseNames), else: beforeOf(floorAsWritten, floorNames))

    /// A currency after its figure: as `before`, and the names only after it, and the joined ones with no boundary.
    static let after = compiling(afterOf(asWritten, anyCaseNames), else: afterOf(floorAsWritten, floorNames))

    /// Whether the platform's data is in the patterns: false only where the joined ones didn't compile.
    static var usesPlatform: Bool { before == beforeOf(asWritten, anyCaseNames) && after == afterOf(asWritten, anyCaseNames) }

    /// What may stand between a figure and its currency: any run of spaces, and the joiners scripts need.
    static let gap = #"[\s\x{200C}\x{200D}]*"#
    /// A multiplier after its figure, alone or after spaces: "10k", "1.2 million".
    static let multiplier = #"(?:"# + gap + #"(?i:"# + any(multipliers) + #")(?!\p{L}))?"#
    /// A sign before a figure, or before a currency that's before it.
    static let sign = #"(?:[-−+]"# + gap + ")?"
    /// The whole-amount form after a figure: "84,-", "84.–".
    static let whole = #"(?:[.,][-–])?"#

    /// Any currency, on either side, as the phone's relay puts it beside a held call's own amount.
    static let currency = after

    /// A figure in lakhs: "1,00,000", "12,34,567.50".
    static let lakhFigure = #"(?<![\p{Nd}.,'’٬٫])[-−+]?\p{Nd}{1,2}(?:,\p{Nd}{2})+,\p{Nd}{3}(?:\.\p{Nd}+)?(?!\p{Nd})"#
    /// A figure grouped by spaces (plain, no-break or narrow) in threes: "1 250,50".
    static let spacedFigure = #"(?<![\p{Nd}.,'’٬٫])[-−+]?\p{Nd}{1,3}(?:[ \x{00A0}\x{202F}]\p{Nd}{3})+(?:[.,٫]\p{Nd}+)?(?!\p{Nd})"#
    /// A figure with commas, points, the Swiss apostrophe or the Arabic separator, in any script's digits: "150",
    /// "1,234.56", "1.234,56", "1'234.50", "٥٠٠".
    static let plainFigure = #"(?<![\p{Nd}.,'’٬٫])[-−+]?\p{Nd}+(?:[.,'’٬]\p{Nd}{3})*(?:[.,٫]\p{Nd}+)?(?!\p{Nd})"#

    private static let figures = [lakhFigure, spacedFigure, plainFigure]

    /// Each figure's shape, the currency before it then after it, in this order: one pattern with both would take "1042
    /// EUR" from "order 1042 EUR 150.00", leaving the amount and cutting the order's number.
    private static let everywhere: [String] = figures.flatMap { (figure: String) -> [String] in
        let ending: String = whole + multiplier
        let first: String = sign + before + gap + figure + ending
        let then: String = figure + ending + gap + after
        return [first, then]
    }

    /// A figure that reads as an amount, not a label: two digits or more, or digits with a separator ("50", "1,200", "5.50").
    static let amountLike = #"(?=\p{Nd}{2}|\p{Nd}+[.,'’ \x{00A0}\x{202F}٬٫]\p{Nd})"#

    /// `everywhere`, and for `region` the currencies its locales write with one or two Latin letters: one letter only right
    /// before a figure that reads as an amount, two digits or more or a separator in it ("R50", "P1,200"), so a label such
    /// as "P1" or "Q3" stays; two letters before or after the figure with at most one space ("Le 200", "50 KM"), as
    /// written. Anywhere else, and in any other country, such a letter is a word, a label or a unit ("Take 2 L", "Le 5
    /// décembre"), and it stays.
    static func money(in region: String) -> [String] {
        let short = PlatformCurrencies.short(region)
        let one = short.filter { $0.count == 1 }, two = short.filter { $0.count == 2 }
        return everywhere + figures.flatMap { figure -> [String] in
            let start: String = sign + #"(?<![\p{L}\p{Nd}])(?:"#
            let ending: String = whole + multiplier
            var more: [String] = []
            if !one.isEmpty {
                let letter: String = start + any(one) + ")" + amountLike
                more.append(letter + figure + ending)
            }
            if !two.isEmpty {
                let letters: String = any(two)
                more.append(start + letters + ") ?" + figure + ending)
                let after: String = " ?(?:" + letters + #")(?![\p{L}\p{Nd}])"#
                more.append(figure + ending + after)
            }
            return more
        }
    }

    /// The person's country when a caller names none (ISO 3166): the device's, as the watch and the phone have it.
    static func region() -> String { Locale.current.region?.identifier ?? "" }

    /// Reads the platform's currency data now, so the first `strip` doesn't wait for it: call it in the background at start.
    static func warmUp() { _ = strip("", region: region()) }

    /// The words with every figure beside a currency taken out, and tidied of the commas and dashes left around it.
    /// `region` is the person's country: a currency written with one or two Latin letters ("R", "Le", "KM") counts only
    /// for the country that uses it (`PlatformCurrencies.short`).
    static func strip(_ text: String, region: String = WatchAmount.region()) -> String {
        var words = withoutFormat(text)
        for regex in compiled.patterns(region.uppercased(), money(in:)) {
            words = regex.stringByReplacingMatches(in: words, range: NSRange(words.startIndex..., in: words), withTemplate: " ")
        }
        return tidy(words)
    }

    /// Each region's patterns, compiled once (as Wear OS's `byRegion`): with the platform's names they run to hundreds of
    /// alternatives, and the watch's Inbox strips every line it keeps.
    private static let compiled = Compiled()

    private final class Compiled: @unchecked Sendable {
        private let lock = NSLock()
        private var byRegion: [String: [NSRegularExpression]] = [:]

        func patterns(_ region: String, _ make: (String) -> [String]) -> [NSRegularExpression] {
            lock.lock()
            defer { lock.unlock() }
            if let known = byRegion[region] { return known }
            // `before` and `after` compile (the floor's where the platform's don't), so every figure shape is matched; a
            // region's short-symbol pattern only adds to them, so one that didn't compile loses only its own symbols.
            let made = make(region).compactMap { try? NSRegularExpression(pattern: $0) }
            byRegion[region] = made
            return made
        }
    }

    /// The words with their spacing tidied and stray marks off the edges, as `strip` leaves them, with nothing taken out.
    static func tidy(_ text: String) -> String {
        var words = withoutFormat(text).replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        words = words.replacingOccurrences(of: #"\s+([,.;:])"#, with: "$1", options: .regularExpression)
        let edges = CharacterSet.whitespaces.union(CharacterSet(charactersIn: ",;:-–—·"))
        return words.trimmingCharacters(in: edges)
    }

    /// The words without format characters (Unicode's Cf: zero-width spaces, word joiners, direction marks), which could
    /// stand unseen between a figure and its currency; ZWJ and ZWNJ stay, since emoji and scripts need them.
    static func withoutFormat(_ text: String) -> String {
        text.replacingOccurrences(of: #"[\p{Cf}&&[^\x{200C}\x{200D}]]"#, with: "", options: .regularExpression)
    }

    /// Whether `strip` takes any amount out of the words: spacing and edges aside, they differ (as watchlink's
    /// `Amounts.hasAmount`).
    static func hasAmount(_ text: String, region: String = WatchAmount.region()) -> Bool { strip(text, region: region) != tidy(text) }
}

/// What Foundation knows of each country's currency (its Locale data, from CLDR, so no list of ours): for every locale with a
/// country, that country's currency's code, symbol and name as the locale writes them, format characters (Cf) dropped. Read
/// once, lazily: the first read walks every locale, so `WatchAmount.warmUp` does it in the background at start.
enum PlatformCurrencies {
    private struct Local {
        let country: String
        let symbol: String
        let name: String
    }

    private static func clean(_ s: String) -> String {
        String(String.UnicodeScalarView(s.unicodeScalars.filter { $0.properties.generalCategory != .format }))
            .trimmingCharacters(in: .whitespaces)
    }

    /// A symbol written with one or two Latin letters: a word or a unit elsewhere, so it counts only where it's used.
    private static func isShort(_ s: String) -> Bool {
        (1...2).contains(s.unicodeScalars.count) && s.unicodeScalars.allSatisfy { ("A"..."Z").contains($0) || ("a"..."z").contains($0) }
    }

    private static let locals: [Local] = Locale.availableIdentifiers.compactMap { id in
        // The country the identifier names, never one inferred from its language.
        guard let country = Locale.components(fromIdentifier: id)[NSLocale.Key.countryCode.rawValue],
              country.count == 2, country.unicodeScalars.allSatisfy({ ("A"..."Z").contains($0) }) else { return nil }
        let locale = Locale(identifier: id)
        guard let code = locale.currency?.identifier, let symbol = locale.currencySymbol else { return nil }
        let name = locale.localizedString(forCurrencyCode: code) ?? ""
        return Local(country: country, symbol: clean(symbol), name: clean(name).lowercased(with: locale))
    }

    /// Every ISO 4217 code the platform knows.
    static let codes: [String] = Locale.Currency.isoCurrencies.map(\.identifier).sorted()

    /// Each country's symbol as its locales write it, other than its code, a currency sign alone (Unicode's Sc, matched
    /// apart) or a short one.
    static let marks: [String] = Array(Set(locals.map(\.symbol).filter { symbol in
        !symbol.isEmpty && !codes.contains(symbol) && !isShort(symbol)
            && !symbol.unicodeScalars.allSatisfy { $0.properties.generalCategory == .currencySymbol }
    })).sorted()

    /// Each country's currency's name as its locales write it, lower case.
    static let names: [String] = Array(Set(locals.map(\.name).filter { $0.count > 1 && !codes.contains($0.uppercased()) })).sorted()

    /// Every country the platform's locales name.
    static var countries: [String] { Array(Set(locals.map(\.country))).sorted() }

    /// The short symbols of `region`'s currency, as the platform's locales for that country write them.
    static func short(_ region: String) -> [String] {
        let country = region.uppercased()
        return Array(Set(locals.filter { $0.country == country && isShort($0.symbol) }.map(\.symbol))).sorted()
    }
}
