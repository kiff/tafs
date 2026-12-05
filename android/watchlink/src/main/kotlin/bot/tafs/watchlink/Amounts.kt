package bot.tafs.watchlink

import java.util.Currency
import java.util.Locale
import java.util.regex.Pattern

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
  /**
   * [words] with every amount taken out. [region] is the person's country (ISO 3166, as the app's locale has it): a currency
   * written with one or two Latin letters ("R", "Le", "KM") counts only for the country that uses it ([PlatformCurrencies]).
   */
  fun strip(words: String, region: String = this.region()): String {
    var text = withoutFormat(words)
    for (money in money(region)) text = text.replace(money, " ")
    return tidy(text)
  }

  /** Whether [strip] takes any amount out of [words]: spacing and edges aside, they differ. */
  fun hasAmount(words: String, region: String = this.region()): Boolean = strip(words, region) != tidy(words)

  /** Reads the platform's currency data now, so the first [strip] doesn't wait for it: call it in the background at start. */
  fun warmUp() {
    money(region())
  }

  /**
   * The person's country when a caller names none: the app locale's, as the apps set it at start ([region] is replaced there),
   * since a language picked in tafs often carries no region and the device's then stands in.
   */
  @Volatile var region: () -> String = { Locale.getDefault().country }

  /** The words with their spacing tidied and stray marks off the edges, as [strip] leaves them, with nothing taken out. */
  fun tidy(words: String): String =
    withoutFormat(words).replace(SPACES, " ")
      .replace(SPACE_BEFORE_MARK, "$1")
      .trim { it.isWhitespace() || it in ",;:-–—·" }

  /**
   * The words without format characters (Unicode's Cf: zero-width spaces, word joiners, direction marks), which could stand
   * unseen between a figure and its currency; ZWJ and ZWNJ stay, since emoji and scripts need them.
   */
  fun withoutFormat(words: String): String = words.replace(FORMAT, "")

  /** How thousands are grouped: none, a comma, a point, a space (plain, no-break or narrow) or an apostrophe. */
  val GROUPS = listOf("", ",", ".", " ", " ", " ", "'", "’")

  /** ISO 4217's current codes, in any case ("99 usd" is an amount); the vector's `codes_left_out` (ALL, CUP, PEN, TOP…) are words. */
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

  /** Codes that are also everyday words in lower case, money only in capitals: "Try 3 times", "500 TRY". */
  val CODES_CAPITALS_ONLY: List<String> = listOf("TRY")

  /**
   * Marks some platforms' data lacks or writes another way (the vector's `platform.marks`): the Maldives' "ރ.", and Tajikistan's
   * "смн" beside the "сом." older data writes. Part of the floor, as [MARKS].
   */
  val PLATFORM_MARKS: List<String> = listOf("ރ.", "смн")

  /** ISO 4217 codes that are everyday words in capitals ("SEND ALL 3", "TOP 5"): never a currency, from any source. */
  val CODES_LEFT_OUT: List<String> = listOf("ALL", "BOB", "CUP", "MAD", "MOP", "PEN", "SOS", "TOP")

  /** The codes matched in any case. */
  private val ANY_CASE: List<String> = CODES.filter { it !in CODES_CAPITALS_ONLY }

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

  /** A multiplier between a figure and its currency, any case: "10k€", "5K USD", "1,5 Mio. €", "1.2 million euros". */
  val MULTIPLIERS: List<String> = listOf(
    "k", "m", "mn", "bn", "mil", "mio", "mio.", "mrd", "mrd.", "md", "mds", "mln", "mln.", "mld", "mld.", "tys.",
    "thousand", "million", "millions", "billion", "billions", "mille", "milliard", "milliards", "millón", "millones",
    "milhão", "milhões", "milione", "milioni", "miliardo", "miliardi", "millionen", "milliarde", "milliarden", "milion",
    "miliony", "milionów", "miliard", "miliardy", "miljoen", "miljard", "miljon", "miljoner", "milyon", "milyar", "juta",
    "miliar", "ribu", "lakh", "lakhs", "crore", "crores", "тыс.", "млн", "млн.", "млрд", "млрд.", "лакх", "लाख", "करोड़",
  )

  /** The alternatives of a list, longest first so "лв." is tried before "лв", each matched as written. */
  private fun any(list: List<String>): String =
    list.sortedWith(compareByDescending<String> { it.length }.thenBy { it }).joinToString("|") { Regex.escape(it) }

  /**
   * The lists above joined with the platform's ([PlatformCurrencies]): they stay the floor an older platform lacks. A code only
   * the platform has (historic ones among them) counts in capitals only, never one of [CODES_LEFT_OUT].
   */
  private val AS_WRITTEN: List<String> by lazy {
    (CODES_CAPITALS_ONLY + MARKS + PLATFORM_MARKS + (PlatformCurrencies.codes - ANY_CASE.toSet() - CODES_LEFT_OUT.toSet()) + PlatformCurrencies.marks).distinct()
  }
  private val ANY_CASE_NAMES: List<String> by lazy { (ANY_CASE + WORDS + PlatformCurrencies.names).distinct() }

  /** A currency before its figure: a sign, a code or a name (any case), a mark or a capitals-only code (as written), never inside a word. */
  private val BEFORE: String by lazy {
    """(?:\p{Sc}|(?<!\p{L})(?:${any(AS_WRITTEN)})(?!\p{L})|(?<!\p{L})(?i:${any(ANY_CASE_NAMES)})(?!\p{L}))"""
  }

  /** A currency after its figure: as [BEFORE], and the names only after it, and the joined ones with no boundary. */
  private val AFTER: String by lazy {
    """(?:\p{Sc}|(?<!\p{L})(?:${any(AS_WRITTEN)})(?!\p{L})|(?<!\p{L})(?i:${any(ANY_CASE_NAMES + WORDS_AFTER)})(?!\p{L})|(?:${any(JOINED_AFTER)}))"""
  }

  /**
   * A space as Android's regex (ICU) reads `\s`: tab, line feed, form feed, carriage return and Unicode's separators (Z: the plain,
   * no-break and narrow spaces among them). Written out because the JVM's `\s` is ASCII without the `(?U)` flag, which Android's
   * engine refuses, so the tests on the JVM and the phone and watch read a space the same way.
   */
  const val SPACE = """[\t\n\f\r\p{Z}]"""

  /** What may stand between a figure and its currency: any run of spaces, and the joiners scripts need. */
  private const val GAP = """[\t\n\f\r\p{Z}\x{200C}\x{200D}]*"""

  /** A multiplier after its figure, alone or after spaces: "10k", "1.2 million". */
  private val MULTIPLIER: String = """(?:$GAP(?i:${any(MULTIPLIERS)})(?!\p{L}))?"""

  /** A sign before a figure, or before a currency that's before it. */
  private const val SIGN = """(?:[-−+]$GAP)?"""

  /** The whole-amount form after a figure: "84,-", "84.–". */
  private const val WHOLE = """(?:[.,][-–])?"""

  /** Any currency, on either side, as the phone's relay puts it beside a held call's own amount. */
  val CURRENCY: String get() = AFTER

  /** A figure in lakhs: "1,00,000", "12,34,567.50". */
  private const val LAKH_FIGURE = """(?<![\p{Nd}.,'’٬٫])[-−+]?\p{Nd}{1,2}(?:,\p{Nd}{2})+,\p{Nd}{3}(?:\.\p{Nd}+)?(?!\p{Nd})"""

  /** A figure grouped by spaces (plain, no-break or narrow) in threes: "1 250,50". */
  private const val SPACED_FIGURE = """(?<![\p{Nd}.,'’٬٫])[-−+]?\p{Nd}{1,3}(?:[ \x{00A0}\x{202F}]\p{Nd}{3})+(?:[.,٫]\p{Nd}+)?(?!\p{Nd})"""

  /** A figure with commas, points, the Swiss apostrophe or the Arabic separator, in any script's digits: "1,234.56", "٥٠٠". */
  private const val PLAIN_FIGURE = """(?<![\p{Nd}.,'’٬٫])[-−+]?\p{Nd}+(?:[.,'’٬]\p{Nd}{3})*(?:[.,٫]\p{Nd}+)?(?!\p{Nd})"""

  /**
   * Each figure's shape, the currency before it then after it, in this order (as the iPhone's `WatchAmount.strip`): one pattern
   * with both would take "1042 EUR" from "order 1042 EUR 150.00", leaving the amount and cutting the order's number. A name's
   * case follows Unicode, as on the iPhone ([unicode]).
   */
  private val MONEY: List<Regex> by lazy {
    FIGURES.flatMap { figure ->
      listOf(unicode("""$SIGN$BEFORE$GAP$figure$WHOLE$MULTIPLIER"""), unicode("""$figure$WHOLE$MULTIPLIER$GAP$AFTER"""))
    }
  }
  private val FIGURES = listOf(LAKH_FIGURE, SPACED_FIGURE, PLAIN_FIGURE)

  /**
   * [MONEY], and for [region] the currencies its locales write with one or two Latin letters: one letter only right before a
   * figure that reads as an amount, two digits or more or a separator in it ("R50", "P1,200"), so a label such as "P1" or "Q3"
   * stays; two letters before or after the figure with at most one space ("Le 200", "50 KM"), as written. Anywhere else, and
   * in any other country, such a letter is a word, a label or a unit ("Take 2 L", "Le 5 décembre"), and it stays.
   */
  private fun money(region: String): List<Regex> = byRegion.getOrPut(region.uppercase(Locale.ROOT)) {
    val short = PlatformCurrencies.short(region)
    val one = short.filter { it.length == 1 }
    val two = short.filter { it.length == 2 }
    MONEY + FIGURES.flatMap { figure ->
      listOfNotNull(
        one.takeIf { it.isNotEmpty() }?.let { unicode("""$SIGN(?<![\p{L}\p{Nd}])(?:${any(it)})$AMOUNT_LIKE$figure$WHOLE$MULTIPLIER""") },
        two.takeIf { it.isNotEmpty() }?.let { unicode("""$SIGN(?<![\p{L}\p{Nd}])(?:${any(it)}) ?$figure$WHOLE$MULTIPLIER""") },
        two.takeIf { it.isNotEmpty() }?.let { unicode("""$figure$WHOLE$MULTIPLIER ?(?:${any(it)})(?![\p{L}\p{Nd}])""") },
      )
    }
  }
  private val byRegion = java.util.concurrent.ConcurrentHashMap<String, List<Regex>>()

  /** A figure that reads as an amount, not a label: two digits or more, or digits with a separator ("50", "1,200", "5.50"). */
  private const val AMOUNT_LIKE = """(?=\p{Nd}{2}|\p{Nd}+[.,'’ \x{00A0}\x{202F}٬٫]\p{Nd})"""

  /**
   * [pattern] with its case-blind parts (`(?i:…)`) blind to case in every script, not only ASCII: "ЕВРО" is "евро". Through the
   * compile flag, which Android's engine takes (its case is already Unicode's), never the `(?U)` or `(?u)` written in a pattern,
   * which it refuses: a pattern it can't compile stops the app where `Amounts` is first touched.
   */
  fun unicode(pattern: String): Regex = Pattern.compile(pattern, Pattern.UNICODE_CASE).toRegex()
  private val FORMAT = Regex("""[\p{Cf}&&[^\x{200C}\x{200D}]]""")
  private val SPACES = Regex("""$SPACE+""")
  private val SPACE_BEFORE_MARK = Regex("""$SPACE+([,.;:])""")
}

/**
 * What the platform knows of each country's currency (java.util.Currency: CLDR on the JVM, ICU on Android, so no list of ours):
 * for every locale with a country, that country's currency's code, symbol and name as the locale writes them, format characters
 * dropped. Read once, lazily: the first read walks every locale, so [Amounts.warmUp] does it in the background at start.
 */
internal object PlatformCurrencies {
  private class Local(val country: String, val symbol: String, val name: String)

  private val FORMAT = Regex("""\p{Cf}""")
  private fun clean(s: String): String = s.replace(FORMAT, "").trim()

  /** A symbol written with one or two Latin letters: a word or a unit elsewhere, so it counts only where it's used. */
  private val SHORT = Regex("""[A-Za-z]{1,2}""")

  private val locals: List<Local> by lazy {
    Locale.getAvailableLocales().filter { it.country.isNotEmpty() }.mapNotNull { locale ->
      runCatching {
        val currency = Currency.getInstance(locale) ?: return@runCatching null
        Local(locale.country, clean(currency.getSymbol(locale)), clean(currency.getDisplayName(locale)).lowercase(locale))
      }.getOrNull()
    }
  }

  /** Every ISO 4217 code the platform knows. */
  val codes: Set<String> by lazy { Currency.getAvailableCurrencies().mapTo(sortedSetOf()) { it.currencyCode } }

  /** Each country's symbol as its locales write it, other than its code, a currency sign alone (Unicode's Sc, matched apart) or [SHORT]. */
  val marks: List<String> by lazy {
    locals.map { it.symbol }
      .filter { it.isNotEmpty() && it !in codes && !it.all { c -> Character.getType(c) == Character.CURRENCY_SYMBOL.toInt() } && !SHORT.matches(it) }
      .distinct().sorted()
  }

  /** Each country's currency's name as its locales write it, lower case. */
  val names: List<String> by lazy { locals.map { it.name }.filter { it.length > 1 && it.uppercase(Locale.ROOT) !in codes }.distinct().sorted() }

  /** The [SHORT] symbols of [region]'s currency, as the platform's locales for that country write them. */
  fun short(region: String): List<String> =
    locals.filter { it.country == region.uppercase(Locale.ROOT) && SHORT.matches(it.symbol) }.map { it.symbol }.distinct().sorted()
}
