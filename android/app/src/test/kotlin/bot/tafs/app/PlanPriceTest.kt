package bot.tafs.app

import bot.tafs.app.billing.PlanPrice
import bot.tafs.app.billing.StoreProduct
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The per-1,000 line: Play's paid price over KIFF's credits, at the currency's ISO 4217 minor digits, in the person's locale. */
class PlanPriceTest {
  private fun plan(micros: Long?, currency: String?) = StoreProduct("p", "Plan", "x", micros = micros, currency = currency)

  @Test fun eurosAreRoundedToCentsHalfUp() {
    // €49 for 3,000 credits: 16.333… → €16.33. €12.49 for 500: 24.98. €149 for 12,000: 12.4166… → 12.42.
    assertEquals("€16.33", PlanPrice.perThousand(plan(49_000_000, "EUR"), 3_000, Locale.UK))
    assertEquals("€24.98", PlanPrice.perThousand(plan(12_490_000, "EUR"), 500, Locale.UK))
    assertEquals("€12.42", PlanPrice.perThousand(plan(149_000_000, "EUR"), 12_000, Locale.UK))
  }

  @Test fun aCurrencyWithNoMinorUnitShowsWholeUnits() {
    // ¥7,800 for 3,000 credits: 2,600 exactly; ₩19,900 for 3,000: 6,633.33 → 6,633, never with decimals.
    assertEquals("￥2,600", PlanPrice.perThousand(plan(7_800_000_000, "JPY"), 3_000, Locale.JAPAN))
    assertEquals("₩6,633", PlanPrice.perThousand(plan(19_900_000_000, "KRW"), 3_000, Locale.KOREA))
  }

  @Test fun theLocaleWritesTheNumber() {
    assertEquals("16,33 €", PlanPrice.perThousand(plan(49_000_000, "EUR"), 3_000, Locale.FRANCE)?.replace('\u00a0', ' ')?.replace('\u202f', ' '))
    assertEquals("1,000", PlanPrice.thousand(Locale.US))
    assertEquals("১,০০০", PlanPrice.thousand(Locale.forLanguageTag("bn-BD-u-nu-beng")))
  }

  @Test fun noAmountNoCreditsOrAnUnknownCurrencyShowsNothing() {
    assertNull(PlanPrice.perThousand(plan(null, "EUR"), 3_000, Locale.UK))
    assertNull(PlanPrice.perThousand(plan(0, "EUR"), 3_000, Locale.UK))
    assertNull(PlanPrice.perThousand(plan(49_000_000, null), 3_000, Locale.UK))
    assertNull(PlanPrice.perThousand(plan(49_000_000, "XYZ"), 3_000, Locale.UK))
    assertNull(PlanPrice.perThousand(plan(49_000_000, "EUR"), 0, Locale.UK))
  }
}
