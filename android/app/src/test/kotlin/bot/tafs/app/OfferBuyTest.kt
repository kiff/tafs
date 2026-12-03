package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.PurchaseNote
import bot.tafs.app.billing.PlanChange
import bot.tafs.app.billing.Purchases
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import com.android.billingclient.api.BillingFlowParams.SubscriptionUpdateParams.ReplacementMode
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Choose on a plan card (app 1.2): what [AppModel.buyOffered] buys from KIFF's offering. A plan that replaces one the account has
 * replaces Play's own subscription in KIFF's mode, and never starts a second one beside it, even when KIFF leaves the current
 * plan out of what's on sale (its sold switch off). Solo bought from its card says "Solo is on", as Solo's own button does.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class OfferBuyTest {
  private val play = FakePlayStore()
  private val purchases = Purchases(play)
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val signer = softwareSigner(FakeAuthenticator())

  private val solo = "bot.tafs.solo.monthly"
  private val plus = "bot.tafs.soloplus.monthly"
  private val max = "bot.tafs.solomax.monthly"

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun plan(id: String, product: String, current: Boolean = false, change: String? = null, mode: String? = null) =
    """{"id":"$id","kind":"plan","name":"$id","line":"$id line","credits":500,"product":"$product","current":$current,"buy":${!current}""" +
      (change?.let { ""","change":"$it"""" } ?: "") + (mode?.let { ""","google_replacement":"$it"""" } ?: "") + "}"

  private suspend fun model(offering: String, plan: String = "solo"): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/usage", 200, """{"plan":"$plan","billing":{"source":"${if (plan == "trial") "" else "google"}"},
      "store":{"app_account_token":"acct_1","google_solo_product":"$solo","plans":[]}}""")
    transport.answer("GET /v1/usage/balance", 200, """{"balance":{"state":"ok","words":"Solo","buy":{"packs":true,"tiers":true}},"plan_line":"Solo"}""")
    transport.answer("GET /v1/offering", 200, offering)
    transport.answer("POST /v1/me/billing/google/purchases", 200, "{}")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val m = AppModel(
      null, signer, KiffClient(transport), bot.tafs.app.kiff.TafsCloud(transport), secrets,
      clock = { Instant.parse("2026-12-03T09:00:00Z") }, sampleReplyDelayMs = 0, purchases = purchases, playBilling = true,
    )
    m.restore()
    m.refreshUsage()
    return m
  }

  private fun offering(billedBy: String?, vararg items: String) =
    """{"channel":"google","store":"google"${billedBy?.let { ""","billed_by":"$it"""" } ?: ""},"items":[${items.joinToString(",")}],"words":{}}"""

  @Test fun anUpgradeReplacesThisAccountsSubscriptionInKiffsMode() = runTest {
    val m = model(offering("google", plan("solo", solo, current = true), plan("solo_plus", plus, change = "upgrade", mode = "charge_full_price")))
    play.subscriptions += Triple(solo, "acct_1", "tok_solo")
    m.buyOffered("solo_plus")
    assertEquals(listOf(plus to "acct_1"), play.asked)
    assertEquals(listOf<PlanChange?>(PlanChange("tok_solo", ReplacementMode.CHARGE_FULL_PRICE)), play.changes)
  }

  /** KIFF left the current plan out (its sold switch off), yet the account's plan is billed by Play: nothing is bought. */
  @Test fun withNoCurrentPlanListedAPlayBilledAccountBuysNothing() = runTest {
    val m = model(offering("google", plan("solo_max", max, change = "upgrade", mode = "charge_full_price")), plan = "solo")
    play.subscriptions += Triple(plus, "acct_1", "tok_plus")
    m.buyOffered("solo_max")
    assertTrue("no second subscription beside Play's", play.asked.isEmpty())
    // And the card draws no Choose for it, so nothing is offered that couldn't be bought.
    val o = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Offering>(offering("google", plan("solo_max", max, change = "upgrade", mode = "charge_full_price")))
    assertEquals(false, o.buyable(o.plans.single()))
  }

  /** An item that names a change replaces a plan even where KIFF says nothing of who bills it: without the current one, nothing. */
  @Test fun aChangeWithNoCurrentPlanBuysNothing() = runTest {
    val m = model(offering(null, plan("solo_plus", plus, change = "upgrade", mode = "charge_full_price")))
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
  }

  /** Play doesn't list the current plan's subscription for this account: nothing is replaced, nothing bought. */
  @Test fun noPlayTokenForTheCurrentPlanBuysNothing() = runTest {
    val m = model(offering("google", plan("solo", solo, current = true), plan("solo_plus", plus, change = "upgrade", mode = "charge_full_price")))
    play.subscriptions += Triple(solo, "acct_2", "tok_someone_else")
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
    assertEquals(Words.Billing.playCouldntRead, m.state.value.purchaseNote?.words)
  }

  /** A replacement mode this app doesn't know: no purchase, and the card draws no Choose for it. */
  @Test fun anUnknownReplacementModeBuysNothingAndDrawsNoChoose() = runTest {
    val m = model(offering("google", plan("solo", solo, current = true), plan("solo_plus", plus, change = "upgrade", mode = "with_time_proration")))
    play.subscriptions += Triple(solo, "acct_1", "tok_solo")
    val o = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Offering>(offering("google", plan("solo", solo, current = true),
      plan("solo_plus", plus, change = "upgrade", mode = "with_time_proration")))
    assertEquals(false, o.buyable(o.plans.last()))
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
  }

  /** Another store bills the plan (KIFF's billed_by), with or without its line and even with buy left on: no plan is bought, packs are. */
  @Test fun aPlanAnotherStoreBillsIsNeverBoughtHereButPacksAre() = runTest {
    val pack = """{"id":"credits-500","kind":"pack","name":"500 credits","line":"500","credits":500,"product":"bot.tafs.credits.500","buy":true}"""
    for (words in listOf("""{"billed_elsewhere":"Your plan is billed by Stripe."}""", "{}")) {
      val o = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Offering>(
        """{"channel":"google","store":"google","billed_by":"stripe","items":[${plan("solo_plus", plus)},$pack],"words":$words}""")
      assertEquals(words, false, o.buyable(o.plans.single()))
      assertEquals(words, true, o.buyable(o.packs.single()))
    }
    val m = model(offering("stripe", plan("solo_plus", plus)))
    m.buyOffered("solo_plus")
    assertTrue(play.asked.isEmpty())
  }

  /** From no plan: a first purchase, with no change; Solo bought from its card says "Solo is on" once KIFF reads it so. */
  @Test fun fromNoPlanSoloIsBoughtFreshAndSaysSoloIsOn() = runTest {
    val m = model(offering(null, plan("solo", solo), plan("solo_plus", plus)), plan = "trial")
    m.buyOffered("solo")
    assertEquals(listOf(solo to "acct_1"), play.asked)
    assertEquals(listOf<PlanChange?>(null), play.changes)
    assertEquals(PurchaseNote.SOLO_ON, m.state.value.purchaseNote?.at)
  }
}
