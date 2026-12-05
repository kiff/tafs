package bot.tafs.app.kiff

/**
 * A currency's minor-unit digits as ISO 4217 lists them: what an amount sent in its smallest unit is worth. Two unless ISO says
 * otherwise. Never the platform's `java.util.Currency.defaultFractionDigits`: on Android that's ICU's CLDR data, which writes some
 * currencies with fewer digits than ISO (0 for IQD, where ISO says 3), so an amount in minor units read by it would be off by a
 * power of ten. The same table as the Mac's and Linux's (`money::minor_digits`).
 */
object Iso4217 {
  private val ZERO = setOf("BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF")
  private val THREE = setOf("BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND")
  private val FOUR = setOf("CLF", "UYW")

  /** [code]'s minor digits; [code] is an ISO 4217 code in capitals. */
  fun minorDigits(code: String): Int = when (code) {
    in ZERO -> 0
    in THREE -> 3
    in FOUR -> 4
    else -> 2
  }
}
