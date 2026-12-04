import Foundation

/// Amounts out of words a watch keeps (its Inbox, watch v2): any figure with a currency beside it goes, a figure with no
/// currency never does. The currencies are the shared vector's (`vectors/watch-amounts.json`, which Wear OS's `Amounts`
/// reads too): every currency sign (Unicode's Sc), ISO 4217's codes in capitals, marks written with letters (R$, Kč, Ft,
/// лв.), and the names of currencies in the apps' languages, with those that are also everyday words ("real", "lei",
/// "won") and those written against the figure in scripts without spaces (円, 원, 元, บาท) only after their figure. Both
/// apps compile this file: the phone strips a held call's summary with it (`WatchRelay.withoutAmount`, after the call's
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

    /// A currency before its figure: a sign, a code or a name (any case), a mark or a capitals-only code (as written),
    /// never inside a word.
    static let before = #"(?:\p{Sc}|(?<!\p{L})(?:"# + any(codesCapitalsOnly + marks) + #")(?!\p{L})|(?<!\p{L})(?i:"#
        + any(anyCase + words) + #")(?!\p{L}))"#

    /// A currency after its figure: as `before`, and the names only after it, and the joined ones with no boundary.
    static let after = #"(?:\p{Sc}|(?<!\p{L})(?:"# + any(codesCapitalsOnly + marks) + #")(?!\p{L})|(?<!\p{L})(?i:"#
        + any(anyCase + words + wordsAfter) + #")(?!\p{L})|(?:"# + any(joinedAfter) + "))"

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

    /// The words with every figure beside a currency taken out, and tidied of the commas and dashes left around it. A
    /// currency before its figure goes first, then after it: one pattern with both would take "1042 EUR" from "order 1042
    /// EUR 150.00", leaving the amount and cutting the order's number.
    static func strip(_ text: String) -> String {
        var words = withoutFormat(text)
        for figure in [lakhFigure, spacedFigure, plainFigure] {
            for money in [sign + before + gap + figure + whole + multiplier, figure + whole + multiplier + gap + after] {
                words = words.replacingOccurrences(of: money, with: " ", options: .regularExpression)
            }
        }
        return tidy(words)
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
    static func hasAmount(_ text: String) -> Bool { strip(text) != tidy(text) }
}
