package bot.tafs.app

import bot.tafs.app.kiff.CommerceProduct
import bot.tafs.app.kiff.ShopOf
import bot.tafs.app.model.Res
import bot.tafs.app.views.commerceAmount
import bot.tafs.app.views.commercePriceWas
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The earlier price on a product card is the shop's own lowest price of the last 30 days, said as the shop's
 * ("€X before, says the shop"), and only when the shop states one higher than today's price.
 */
class CommercePriceWasTest {
  private fun product(price: Long, prior: Long?) = CommerceProduct(
    id = "p-1",
    title = "Sample kettle",
    thumbRef = "thumb-1",
    priceMinor = price,
    currency = "EUR",
    prior30dMinor = prior,
    shop = ShopOf(name = "Sample shop", domain = "shop.example", country = "DE"),
    url = "https://shop.example/kettle",
    readAt = "2026-12-09T08:00:00Z",
    source = "sample",
  )

  @Test fun aHigherStatedPriceIsShownAsTheShops() {
    val shown = commercePriceWas(product(price = 2499, prior = 2999))
    assertNotNull(shown)
    val line = Res.withoutDirection(shown!!)
    val amount = Res.withoutDirection(commerceAmount(2999, "EUR")!!)
    assertTrue("names the shop's earlier figure: $line", line.contains(amount))
    assertTrue("says it's the shop's own figure: $line", line.contains("says the shop"))
    assertTrue("never the old \"was\" form: $line", !line.startsWith("was"))
  }

  @Test fun anEqualPriceShowsNothing() = assertNull(commercePriceWas(product(price = 2499, prior = 2499)))

  @Test fun aLowerPriceShowsNothing() = assertNull(commercePriceWas(product(price = 2499, prior = 1999)))

  @Test fun noStatedPriceShowsNothing() = assertNull(commercePriceWas(product(price = 2499, prior = null)))
}
