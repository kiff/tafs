package bot.tafs.app.kiff

/**
 * A currency's minor-unit digits as ISO 4217 lists them: what an amount sent in its smallest unit is worth. The table is
 * vectors/currency-digits.json's (ISO 4217 list one), which every app and tafs cloud read; `Iso4217VectorTest` keeps the two
 * the same. Never the platform's `java.util.Currency`: on Android that's ICU's CLDR data, which writes some currencies with fewer
 * digits than ISO (0 for IQD, where ISO says 3), keeps codes ISO withdrew (HRK, SLL) and leaves out some it lists.
 */
object Iso4217 {
  private val ZERO = setOf("BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF")
  private val TWO = setOf(
    "AED", "AFN", "ALL", "AMD", "AOA", "ARS", "AUD", "AWG", "AZN", "BAM", "BBD", "BDT", "BMD", "BND", "BOB", "BOV", "BRL",
    "BSD", "BTN", "BWP", "BYN", "BZD", "CAD", "CDF", "CHE", "CHF", "CHW", "CNY", "COP", "COU", "CRC", "CUP", "CVE", "CZK",
    "DKK", "DOP", "DZD", "EGP", "ERN", "ETB", "EUR", "FJD", "FKP", "GBP", "GEL", "GHS", "GIP", "GMD", "GTQ", "GYD", "HKD",
    "HNL", "HTG", "HUF", "IDR", "ILS", "INR", "IRR", "JMD", "KES", "KGS", "KHR", "KPW", "KYD", "KZT", "LAK", "LBP", "LKR",
    "LRD", "LSL", "MAD", "MDL", "MGA", "MKD", "MMK", "MNT", "MOP", "MRU", "MUR", "MVR", "MWK", "MXN", "MXV", "MYR", "MZN",
    "NAD", "NGN", "NIO", "NOK", "NPR", "NZD", "PAB", "PEN", "PGK", "PHP", "PKR", "PLN", "QAR", "RON", "RSD", "RUB", "SAR",
    "SBD", "SCR", "SDG", "SEK", "SGD", "SHP", "SLE", "SOS", "SRD", "SSP", "STN", "SVC", "SYP", "SZL", "THB", "TJS", "TMT",
    "TOP", "TRY", "TTD", "TWD", "TZS", "UAH", "USD", "USN", "UYU", "UZS", "VED", "VES", "WST", "XAD", "XCD", "XCG", "YER",
    "ZAR", "ZMW", "ZWG"
  )
  private val THREE = setOf("BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND")
  private val FOUR = setOf("CLF", "UYW")

  /**
   * [code]'s minor digits; [code] is an ISO 4217 code in capitals. None for a code ISO gives no minor unit (gold, the SDR, the
   * test code: XAU, XDR, XTS and the like) or one it doesn't list, so no amount is drawn in it, never one at a guessed 2.
   */
  fun minorDigits(code: String): Int? = when (code) {
    in ZERO -> 0
    in TWO -> 2
    in THREE -> 3
    in FOUR -> 4
    else -> null
  }
}
