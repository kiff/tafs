package bot.tafs.watchlink

/**
 * Amounts out of words a watch keeps (docs/watch-wear.md, "What the watch keeps"): the one rule the phone's relay and the watch
 * share, so "never an amount" on the watch is one promise kept in one place. Any figure with a currency beside it goes, a figure
 * with no currency never does. The currencies are the shared vector's (`vectors/watch-amounts.json`, which the iPhone's and Apple
 * Watch's `WatchAmount` reads too, and both run every case): every currency sign (Unicode's Sc), ISO 4217's codes in capitals,
 * marks written with letters (R$, Kč, Ft, лв.), the names of currencies in the apps' languages, and those that are also everyday
 * words ("real", "lei", "won") or written against the figure in scripts without spaces (円, 원, 元, บาท) only after their figure.
 * A currency before its figure goes first, then after it, so in "order 1042 EUR 150.00" the order's number stays. A figure never
 * starts inside a number, and a space groups thousands only after 1 to 3 digits, so "order 4502 150 €" keeps 4502. What's left
 * is tidied of the spaces, commas and dashes the amount leaves. The phone's relay takes a held call's own amount out first,
 * however it's written (`WatchRelay.withoutAmount`).
 */
object Amounts {
  fun strip(words: String): String {
    var text = words
    for (money in MONEY) text = text.replace(money, " ")
    return tidy(text)
  }

  /** Whether [strip] takes any amount out of [words]: spacing and edges aside, they differ. */
  fun hasAmount(words: String): Boolean = strip(words) != tidy(words)

  /** The words with their spacing tidied and stray marks off the edges, as [strip] leaves them, with nothing taken out. */
  fun tidy(words: String): String =
    words.replace(SPACES, " ")
      .replace(SPACE_BEFORE_MARK, "$1")
      .trim { it.isWhitespace() || it in ",;:-–—·" }

  /** How thousands are grouped: none, a comma, a point, a space (plain, no-break or narrow) or an apostrophe. */
  val GROUPS = listOf("", ",", ".", " ", " ", " ", "'", "’")

  /** ISO 4217's current codes, matched in capitals only; the vector's `codes_left_out` (ALL, CUP, PEN, TOP…) are words. */
  val CODES: List<String> = listOf(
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
  )

  /** A currency as written with letters or points, case as written ("5 ft" is feet, "5 Ft" forints). */
  val MARKS: List<String> = listOf(
    "R\$", "US\$", "C\$", "CA\$", "A\$", "AU\$", "NZ\$", "HK\$", "NT\$", "S\$", "MX\$", "RD\$",
    "S/", "Rp", "RM", "Rs", "Rs.", "Kč", "Ft", "TL", "VNĐ", "đ", "лв", "лв.",
    "ден", "дин.", "din.", "रु", "रु.", "د.إ", "ر.س", "ر.ق", "د.ك", "ج.م", "د.ب", "ر.ع",
    "ש\"ח", "ש״ח",
  )

  /** A currency's name in the apps' languages, any case, before or after its figure. */
  val WORDS: List<String> = listOf(
    "euro", "euros", "eur", "dollar", "dollars", "pound", "pounds", "franc", "francs", "franken",
    "yen", "yuan", "rupee", "rupees", "peso", "pesos", "zloty", "zlotys", "zł", "złoty",
    "złote", "złotych", "kr", "kr.", "Fr.", "krona", "kronor", "krone", "kroner", "forint",
    "forints", "koruna", "koruny", "korun", "ruble", "rubles", "rouble", "roubles", "shekel", "shekels",
    "dirham", "dirhams", "riyal", "riyals", "dinar", "dinars", "baht", "rupiah", "ringgit", "lira",
    "liras", "lire", "hryvnia", "tenge", "manat", "manats", "lari", "taka", "dólar", "dólares",
    "dòlar", "dòlars", "dollari", "dollaro", "dolar", "dolary", "dolarów", "dolarů", "dolár", "dolárov",
    "evro", "evra", "evrov", "evri", "dolarjev", "eura", "kuna", "kune", "dinara", "dinari",
    "lekë", "dollarë", "dolari", "евро", "лева", "долар", "долара", "долари", "денар", "денари",
    "евра", "eurot", "dollarit", "eurų", "eurai", "dolerių", "doleriai", "eiro", "dolāri", "euró",
    "dollár", "avro", "đồng", "դրամ", "եվրո", "դոլար", "ლარი", "ევრო", "დოლარი", "төгрөг",
    "دولار", "دولارات", "يورو", "ريال", "ريالات", "درهم", "دراهم", "دينار", "دنانير", "جنيه",
    "جنيهات", "ليرة", "ليرات", "שקל", "שקלים", "דולר", "דולרים", "יורו", "روپے", "روپیہ",
    "ڈالر", "یورو", "रुपये", "रुपया", "रुपए", "डॉलर", "यूरो", "रुपैयाँ", "डलर", "টাকা",
    "ডলার", "ইউরো", "রুপি",
  )

  /** A currency's name that is also an everyday word: money only right after its figure ("Real 2024", "Won 3 deals"). */
  val WORDS_AFTER: List<String> = listOf(
    "real", "reais", "lei", "leu", "lek", "lev", "won", "rand", "dram",
  )

  /** A currency written against its figure in scripts without spaces, right after it: "1,200円", "5만원", "500 บาท". */
  val JOINED_AFTER: List<String> = listOf(
    "円", "万円", "ドル", "ユーロ", "元", "圓", "萬元", "美元", "歐元", "港元", "日圓", "人民幣",
    "新台幣", "원", "만원", "달러", "유로", "บาท", "ดอลลาร์", "ยูโร", "ກີບ", "ໂດລາ", "រៀល", "ដុល្លារ",
  )

  /** The alternatives of a list, longest first so "лв." is tried before "лв", each matched as written. */
  private fun any(list: List<String>): String =
    list.sortedWith(compareByDescending<String> { it.length }.thenBy { it }).joinToString("|") { Regex.escape(it) }

  /** A currency before its figure: a sign, a code or a mark (case as written), or a name (any case), never inside a word. */
  private val BEFORE: String =
    """(?:\p{Sc}|(?<!\p{L})(?:${any(CODES + MARKS)})(?!\p{L})|(?<!\p{L})(?i:${any(WORDS)})(?!\p{L}))"""

  /** A currency after its figure: as [BEFORE], and the names only after it, and the joined ones with no boundary. */
  private val AFTER: String =
    """(?:\p{Sc}|(?<!\p{L})(?:${any(CODES + MARKS)})(?!\p{L})|(?<!\p{L})(?i:${any(WORDS + WORDS_AFTER)})(?!\p{L})|(?:${any(JOINED_AFTER)}))"""

  /** Any currency, on either side, as the phone's relay puts it beside a held call's own amount. */
  val CURRENCY: String = AFTER

  /** A figure in lakhs: "1,00,000", "12,34,567.50". */
  private const val LAKH_FIGURE = """(?<![\p{Nd}.,'’٬٫])\p{Nd}{1,2}(?:,\p{Nd}{2})+,\p{Nd}{3}(?:\.\p{Nd}+)?(?!\p{Nd})"""

  /** A figure grouped by spaces (plain, no-break or narrow) in threes: "1 250,50". */
  private const val SPACED_FIGURE = """(?<![\p{Nd}.,'’٬٫])\p{Nd}{1,3}(?:[ \x{00A0}\x{202F}]\p{Nd}{3})+(?:[.,٫]\p{Nd}+)?(?!\p{Nd})"""

  /** A figure with commas, points, the Swiss apostrophe or the Arabic separator, in any script's digits: "1,234.56", "٥٠٠". */
  private const val PLAIN_FIGURE = """(?<![\p{Nd}.,'’٬٫])\p{Nd}+(?:[.,'’٬]\p{Nd}{3})*(?:[.,٫]\p{Nd}+)?(?!\p{Nd})"""

  /**
   * Each figure's shape, the currency before it then after it, in this order (as the iPhone's `WatchAmount.strip`): one pattern
   * with both would take "1042 EUR" from "order 1042 EUR 150.00", leaving the amount and cutting the order's number. Unicode
   * classes and case (`(?U)`), so a name's case and `\s` follow Unicode as on the iPhone.
   */
  private val MONEY: List<Regex> = listOf(LAKH_FIGURE, SPACED_FIGURE, PLAIN_FIGURE).flatMap { figure ->
    listOf(Regex("""(?U)$BEFORE\s?$figure"""), Regex("""(?U)$figure\s?$AFTER"""))
  }
  private val SPACES = Regex("""(?U)\s+""")
  private val SPACE_BEFORE_MARK = Regex("""(?U)\s+([,.;:])""")
}
