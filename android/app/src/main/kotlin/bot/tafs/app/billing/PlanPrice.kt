package bot.tafs.app.billing

import java.math.BigDecimal
import java.math.RoundingMode
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

/**
 * A plan card's price per 1,000 credits, from Play's own paid price for this person (its micros and ISO 4217 currency) and KIFF's
 * credits a month. Rounded half up at the currency's ISO 4217 minor digits (0 for JPY and KRW, 2 for EUR), never at a formatter's
 * default, and written in the person's locale. Null where Play gave no amount or currency, KIFF gave no credits, or the currency
 * isn't one Java knows: then the card shows no per-1,000 line rather than a guess. The app can't take this from a server: Play's
 * local price is known only on the phone.
 */
object PlanPrice {
  fun perThousand(product: StoreProduct, credits: Long, locale: Locale = Locale.getDefault()): String? {
    val micros = product.micros?.takeIf { it > 0 } ?: return null
    if (credits <= 0) return null
    val currency = product.currency?.let { runCatching { Currency.getInstance(it) }.getOrNull() } ?: return null
    val digits = currency.defaultFractionDigits.takeIf { it >= 0 } ?: return null
    val amount = BigDecimal.valueOf(micros).multiply(BigDecimal.valueOf(1000))
      .divide(BigDecimal.valueOf(credits).multiply(BigDecimal.valueOf(1_000_000)), digits, RoundingMode.HALF_UP)
    return NumberFormat.getCurrencyInstance(locale).apply {
      this.currency = currency
      minimumFractionDigits = digits
      maximumFractionDigits = digits
    }.format(amount)
  }

  /** 1,000 in the locale's own digits and grouping, for "{price} per {thousand} credits". */
  fun thousand(locale: Locale = Locale.getDefault()): String = NumberFormat.getIntegerInstance(locale).format(1000)
}
