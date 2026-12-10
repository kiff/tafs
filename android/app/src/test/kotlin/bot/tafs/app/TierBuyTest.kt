package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.PurchaseNote
import bot.tafs.app.billing.PlanChange
import bot.tafs.app.billing.PlayStore
import bot.tafs.app.billing.Purchases
import bot.tafs.app.billing.Replacement
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.AccountActions
import bot.tafs.app.views.PlansPanel
import bot.tafs.app.views.USAGE_PLANS_LEGAL
import com.android.billingclient.api.BillingFlowParams.SubscriptionUpdateParams.ReplacementMode
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Buying Solo Plus or Solo Max through Google Play (docs/accounts.md): a first purchase from no plan, and a change of plan that
 * replaces Play's own subscription in KIFF's replacement mode. The product is always KIFF's row's, the old token is the one Play
 * lists for this account, and KIFF decides: only where the balance offers the tiers, to whoever manages billing, on Play.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h2400dp-port")
class TierBuyTest {
  @get:Rule val compose = createComposeRule()

  private val play = FakePlayStore()
  private val purchases = Purchases(play)
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val signer = softwareSigner(FakeAuthenticator())

  private val solo = "bot.tafs.solo.monthly"
  private val plus = "bot.tafs.soloplus.monthly"
  private val max = "bot.tafs.solomax.monthly"

  /** KIFF's three rows; [current] marks one (none: no plan), each other row with its change and Play's replacement mode. */
  private fun plans(current: String?, mode: String? = "charge_full_price", downgrade: String? = "deferred"): String {
    val order = listOf("solo" to solo, "plus" to plus, "max" to max)
    val at = order.indexOfFirst { it.first == current }
    return order.mapIndexed { i, (id, product) ->
      val change = when {
        current == null || i == at -> ""
        i > at -> ""","change":"upgrade","change_note":"Your new monthly credits start now, in place of what's left of your current ones. Packs stay."${mode?.let { ""","google_replacement":"$it"""" } ?: ""}"""
        else -> ""","change":"downgrade","change_note":"Your plan changes at the next renewal."${downgrade?.let { ""","google_replacement":"$it"""" } ?: ""}"""
      }
      """{"id":"$id","name":"${if (id == "solo") "Solo" else "Solo ${id.replaceFirstChar { it.uppercase() }}"}","line":"$id line","google_product":"$product","current":${i == at}$change}"""
    }.joinToString(",", "[", "]")
  }

  private suspend fun model(
    current: String? = "solo", source: String = "google", tiers: Boolean = true, capabilities: String? = null,
    mode: String? = "charge_full_price", downgrade: String? = "deferred",
  ): AppModel {
    val caps = capabilities?.let { ""","capabilities":[$it]""" } ?: ""
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"$caps}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/usage", 200, """{"plan":"${if (current == null) "trial" else "solo"}","billing":{"source":"${if (current == null) "" else source}"},
      "store":{"app_account_token":"acct_1","google_solo_product":"$solo","plans":${plans(current, mode, downgrade)}}}""")
    val buy = if (tiers) """{"packs":true,"tiers":true}""" else """{"packs":true}"""
    transport.answer("GET /v1/usage/balance", 200, """{"balance":{"state":"ok","words":"Solo","buy":$buy},"plan_line":"Solo"}""")
    transport.answer("POST /v1/me/billing/google/purchases", 200, "{}")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val m = AppModel(
      null, signer, KiffClient(transport), bot.tafs.app.kiff.TafsCloud(transport), secrets,
      clock = { Instant.parse("2026-12-02T09:00:00Z") }, sampleReplyDelayMs = 0, purchases = purchases, playBilling = true,
    )
    m.restore()
    m.refreshUsage()
    // This Google account's subscriptions: Solo for this KIFF account, and another KIFF account's on the same phone.
    play.subscriptions += Triple(solo, "acct_2", "tok_someone_else")
    return m
  }

  @Test fun kiffsReplacementWordsAreReadOneToOneAndAnyOtherIsNoMode() {
    assertEquals(ReplacementMode.CHARGE_FULL_PRICE, Replacement.mode("charge_full_price"))
    assertEquals(ReplacementMode.DEFERRED, Replacement.mode("deferred"))
    for (other in listOf(null, "", "charge_prorated_price", "with_time_proration", "without_proration", "CHARGE_FULL_PRICE", "deferred ")) {
      assertNull(other, Replacement.mode(other))
    }
  }

  @Test fun fromNoPlanTheRowsProductIsBoughtForThisAccountWithNoChange() = runTest {
    val m = model(current = null)
    m.buyPlan("plus")
    assertEquals(listOf(plus to "acct_1"), play.asked)
    assertEquals(listOf<PlanChange?>(null), play.changes)
    assertTrue("nothing replaced, so no subscription was looked up", play.subscriptionAsks.isEmpty())
    val body = String(transport.requestsTo("POST /v1/me/billing/google/purchases").single().body!!)
    assertEquals("""{"product":"$plus","purchase_token":"tok_$plus"}""", body)
  }

  /** From no plan, Solo is bought by Solo's own button, with its terms; never from the plan rows. An unknown id buys nothing. */
  @Test fun fromNoPlanSoloAndUnknownIdsAreNotBoughtHere() = runTest {
    val m = model(current = null)
    m.buyPlan("solo")
    m.buyPlan("gold")
    m.buyPlan(plus)
    assertTrue(play.asked.isEmpty())
  }

  @Test fun anUpgradeReplacesThisAccountsSubscriptionInKiffsMode() = runTest {
    val m = model(current = "solo")
    play.subscriptions += Triple(solo, "acct_1", "tok_solo")
    m.buyPlan("max")
    assertEquals(listOf(max to "acct_1"), play.asked)
    assertEquals(listOf<PlanChange?>(PlanChange("tok_solo", ReplacementMode.CHARGE_FULL_PRICE)), play.changes)
    assertEquals(listOf(solo to "acct_1"), play.subscriptionAsks)
    assertEquals(1, transport.requestsTo("POST /v1/me/billing/google/purchases").size)
  }

  /** Play lists Solo only for another KIFF account on this Google account: nothing is replaced, and the row says Play couldn't tell. */
  @Test fun anotherAccountsSubscriptionIsNeverReplaced() = runTest {
    val m = model(current = "solo")
    m.buyPlan("plus")
    assertTrue(play.asked.isEmpty())
    assertEquals(PurchaseNote(plus, Words.Billing.playCouldntRead), m.state.value.purchaseNote)
  }

  /** A downgrade Play makes at the renewal: nothing is bought now, nothing goes to KIFF, and KIFF's own note says when. */
  @Test fun aDeferredDowngradeSaysKiffsNoteAndRecordsNothing() = runTest {
    val m = model(current = "max")
    play.subscriptions += Triple(max, "acct_1", "tok_max")
    play.bought = { PlayStore.Bought(null, scheduled = true) }
    m.buyPlan("plus")
    assertEquals(listOf<PlanChange?>(PlanChange("tok_max", ReplacementMode.DEFERRED)), play.changes)
    assertTrue(transport.requestsTo("POST /v1/me/billing/google/purchases").isEmpty())
    assertEquals(PurchaseNote(plus, "Your plan changes at the next renewal."), m.state.value.purchaseNote)
    assertNull(m.state.value.buying)
  }

  /** Play answers OK without confirming the plan, and holds none of it: the panel says so, with Restore purchases beside it. */
  @Test fun aPlanPlayDoesntConfirmIsSaidWithRestore() = runTest {
    val m = model(current = null)
    play.bought = { PlayStore.Bought(null, unconfirmed = true) }
    m.buyPlan("plus")
    assertEquals(listOf(plus to "acct_1"), play.asked)
    assertTrue("nothing sent to KIFF", transport.requestsTo("POST /v1/me/billing/google/purchases").isEmpty())
    // Its own line, never a cancel's silence, and Restore purchases offered beside it.
    assertEquals(PurchaseNote(plus, Words.Billing.playDidntConfirm, offersRestore = true), m.state.value.purchaseNote)
    assertNull(m.state.value.buying)
  }

  @Test fun theCurrentPlanIsNeverBought() = runTest {
    val m = model(current = "plus")
    play.subscriptions += Triple(plus, "acct_1", "tok_plus")
    m.buyPlan("plus")
    assertTrue(play.asked.isEmpty())
  }

  /** KIFF sends a mode this app doesn't know, or none: no change is made, never a default mode. */
  @Test fun anUnknownModeChangesNothing() = runTest {
    for ((mode, downgrade) in listOf("charge_prorated_price" to "deferred", null to "deferred")) {
      val m = model(current = "solo", mode = mode, downgrade = downgrade)
      play.subscriptions += Triple(solo, "acct_1", "tok_solo")
      m.buyPlan("plus")
      assertTrue("$mode", play.asked.isEmpty())
    }
  }

  @Test fun kiffDecidesWhoCanBuy() = runTest {
    // The balance doesn't offer the tiers.
    model(current = null, tiers = false).buyPlan("plus")
    // Someone who doesn't manage billing.
    model(current = null, capabilities = "\"cards.manage\"").buyPlan("plus")
    // A plan the App Store or KIFF's web checkout bills is changed there.
    for (source in listOf("apple", "stripe", "contract", "")) {
      val m = model(current = "solo", source = source)
      play.subscriptions += Triple(solo, "acct_1", "tok_solo")
      m.buyPlan("plus")
    }
    assertTrue(play.asked.isEmpty())
  }

  @Test fun aProductPlayDoesntListIsntBought() = runTest {
    play.listed = { ids -> ids.filter { it != plus }.map { bot.tafs.app.billing.StoreProduct(it, it, "€49.00", period = "month") } }
    model(current = null).buyPlan("plus")
    assertTrue(play.asked.isEmpty())
  }

  @Test fun oneFlowAtATime() = runTest {
    val m = model(current = null)
    var inner = 0
    play.bought = { id ->
      // A second tap while Play's sheet is up.
      if (inner++ == 0) kotlinx.coroutines.runBlocking { m.buyPlan("max") }
      PlayStore.Bought(play.made(id))
    }
    m.buyPlan("plus")
    assertEquals(listOf(plus to "acct_1"), play.asked)
  }

  // MARK: The rows

  private val tapped = mutableListOf<String>()

  private suspend fun draw(m: AppModel) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val s = m.state.value
    val actions = AccountActions(halt = {}, refreshHalt = {}, resumeHalt = { false }, refreshUsage = {}, buyPlan = { tapped += it })
    compose.setContent { TafsTheme { PlansPanel(s.usage!!, s.managesBilling, s, actions) } }
    compose.waitForIdle()
  }

  /** The whole row is the button, and it names the plan by KIFF's id, never a product. */
  @Test fun tappingARowBuysItsPlan() = runTest {
    draw(model(current = null))
    compose.onNodeWithTag("usage.plan.max").performClick()
    compose.waitForIdle()
    assertEquals(listOf("max"), tapped)
    compose.onNodeWithTag("usage.plan.solo").performClick()
    compose.waitForIdle()
    assertEquals("Solo's row from no plan only reads", listOf("max"), tapped)
  }

  @Test fun fromNoPlanPlusAndMaxAreButtonsWithPlaysPriceTermsAndLinks() = runTest {
    draw(model(current = null))
    compose.onNodeWithTag("usage.plan-buy.plus", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("usage.plan-buy.max", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("usage.plan-terms.plus", useUnmergedTree = true).assertExists()
    compose.onAllNodesWithTag("usage.plan-buy.solo", useUnmergedTree = true).assertCountEquals(0)
    compose.onNodeWithTag(USAGE_PLANS_LEGAL, useUnmergedTree = true).assertExists()
  }

  @Test fun onAPlanTheAppStoreBillsNoRowBuys() = runTest {
    draw(model(current = "solo", source = "apple"))
    compose.onAllNodesWithTag("usage.plan-buy.plus", useUnmergedTree = true).assertCountEquals(0)
    compose.onAllNodesWithTag("usage.plan-buy.max", useUnmergedTree = true).assertCountEquals(0)
    compose.onAllNodesWithTag(USAGE_PLANS_LEGAL, useUnmergedTree = true).assertCountEquals(0)
  }

  @Test fun onPlayTheOtherPlansBuyAndTheCurrentOneReads() = runTest {
    draw(model(current = "plus"))
    compose.onAllNodesWithTag("usage.plan-buy.plus", useUnmergedTree = true).assertCountEquals(0)
    compose.onNodeWithTag("usage.plan-buy.solo", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("usage.plan-buy.max", useUnmergedTree = true).assertExists()
  }

  @Test fun withoutTheTiersOfferedNoRowBuys() = runTest {
    draw(model(current = "solo", tiers = false))
    compose.onAllNodesWithTag("usage.plan-buy.plus", useUnmergedTree = true).assertCountEquals(0)
    compose.onAllNodesWithTag(USAGE_PLANS_LEGAL, useUnmergedTree = true).assertCountEquals(0)
  }
}
