package bot.tafs.app

import bot.tafs.app.billing.PlayBillingStore
import bot.tafs.app.billing.PlayStore
import bot.tafs.app.billing.StorePurchase
import com.android.billingclient.api.Purchase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * What Play's OK to a purchase says (PlayBillingStore.answeredOk), read from Play's own purchase records: the Billing Library's
 * `Purchase`, made from the JSON Play sends. A purchase of another product, or none, is unconfirmed, never a cancel's empty answer.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class PlayAnswerTest {
  /** Play's record of a purchase: its state is 0 once purchased, 4 while pending. */
  private fun play(product: String, state: Int) =
    Purchase("""{"orderId":"GPA.0000-0000","packageName":"bot.tafs.app","productId":"$product","purchaseTime":1,"purchaseState":$state,"purchaseToken":"tok_$product","acknowledged":false}""", "sig")

  private fun answered(id: String, purchases: List<Purchase>?, deferred: Boolean = false): PlayStore.Bought =
    PlayBillingStore.answeredOk(id, purchases, deferred) { StorePurchase(it.products.first(), it.purchaseToken, finish = {}) }

  @Test fun thePurchaseOfThisProductIsBought() {
    val b = answered("solo_month", listOf(play("solo_month", 0)))
    assertEquals("tok_solo_month", b.purchase?.token)
    assertEquals(PlayStore.Bought(b.purchase), b)
  }

  @Test fun aPendingOneArrivesLater() {
    assertEquals(PlayStore.Bought(null, pending = true), answered("solo_month", listOf(play("solo_month", 4))))
  }

  @Test fun anotherProductsPurchaseIsUnconfirmedNotACancel() {
    val b = answered("solo_month", listOf(play("pack_rayo", 0)))
    assertNull(b.purchase)
    assertEquals(PlayStore.Bought(null, unconfirmed = true), b)
  }

  @Test fun noPurchaseAtAllIsUnconfirmed() {
    assertEquals(PlayStore.Bought(null, unconfirmed = true), answered("solo_month", null))
    assertEquals(PlayStore.Bought(null, unconfirmed = true), answered("solo_month", emptyList()))
  }

  /** The kind found with a purchase is the kind it keeps: a plan stays a plan, so a refused test purchase names the plan. */
  @Test fun aPurchaseKeepsItsKind() {
    val plan = PlayBillingStore.purchaseOf(play("solo_month", 0), subscription = true, finish = {}, keep = {})
    assertEquals(true, plan.subscription)
    assertEquals("solo_month", plan.productId)
    assertEquals("tok_solo_month", plan.token)
    assertEquals(false, PlayBillingStore.purchaseOf(play("pack_rayo", 0), subscription = false, finish = {}, keep = {}).subscription)
  }

  @Test fun aDeferredChangeWithNoPurchaseIsScheduled() {
    assertEquals(PlayStore.Bought(null, scheduled = true), answered("solo_plus", emptyList(), deferred = true))
  }
}
