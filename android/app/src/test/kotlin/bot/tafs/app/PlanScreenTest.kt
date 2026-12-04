package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.app.PlanAndReady
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import bot.tafs.app.views.AccountActions
import bot.tafs.app.views.PLAN_CARDS
import bot.tafs.app.views.PLANS_READ_AGAIN
import bot.tafs.app.views.PLANS_UNREAD
import bot.tafs.app.views.SOLO_GIVES
import bot.tafs.app.views.USAGE_PLAN_ROW
import bot.tafs.app.views.UsageSheet
import bot.tafs.app.views.packRowTag
import bot.tafs.app.views.planBuyTag
import bot.tafs.app.views.planCardTag
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * One job per view: Plan & usage is your plan and what it used, with one row, Change plan on a plan or Choose a
 * plan with none, that opens the plans on their own screen, the only place the cards are drawn. A "Choose a plan" from Coach or
 * a chat opens that screen straight away.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w411dp-h2000dp")
class PlanScreenTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun offering(name: String): Offering = KiffClient.json.decodeFromJsonElement(
    Offering.serializer(), KiffClient.json.parseToJsonElement(File("../../contracts/$name.json").readText()).jsonObject["answer"]!!,
  )

  /** On Solo, where KIFF's balance offers a change of plan (`tiers`) and the store is read: the plans row shows, as on iOS. */
  private val onSolo = KiffClient.json.decodeFromString(
    bot.tafs.app.kiff.Balance.serializer(),
    """{"balance":{"state":"ok","words":"Solo","buy":{"solo":false,"tiers":true,"packs":true}},"plan_line":"Solo"}""",
  )
  private val storeUsage = KiffClient.json.decodeFromString(
    bot.tafs.app.kiff.Usage.serializer(),
    """{"plan":"solo","can_add_tasks":true,"store":{"app_account_token":"acct_1","google_solo_product":"solo_monthly","packs":[]}}""",
  )
  private val state = AppState(
    mode = Mode.kiff, playBilling = true, storeLoaded = true, usage = storeUsage, balance = onSolo,
    storeProducts = mapOf("bot.tafs.soloplus.monthly" to StoreProduct("bot.tafs.soloplus.monthly", "Solo Plus", "$49.99")),
  )
  private var reads = 0
  private val actions = AccountActions(halt = {}, refreshHalt = {}, resumeHalt = { false }, refreshUsage = { reads++ })

  private fun show(o: Offering?, startOnPlans: Boolean = false, error: String? = null, s: AppState = state) {
    compose.setContent { TafsTheme { UsageSheet(s, actions, PlanAndReady(offering = o, offeringError = error), startOnPlans = startOnPlans) {} } }
    compose.waitForIdle()
  }

  @Test fun onAPlanTheRowSaysChangePlanAndOpensTheCards() {
    show(offering("kiff-offering-google"))
    compose.onAllNodesWithTag(PLAN_CARDS).assertCountEquals(0)
    compose.onNodeWithTag(USAGE_PLAN_ROW).assertTextContains("Change plan", substring = true).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(PLAN_CARDS).assertIsDisplayed()
    compose.onNodeWithTag(planCardTag("solo_plus")).assertIsDisplayed()
    compose.onAllNodesWithTag(USAGE_PLAN_ROW).assertCountEquals(0)
  }

  @Test fun withNoPlanTheRowSaysChooseAPlan() {
    val full = offering("kiff-offering-google")
    show(full.copy(items = full.items.map { it.copy(current = false) }))
    compose.onNodeWithTag(USAGE_PLAN_ROW).assertTextContains("Choose a plan", substring = true)
  }

  @Test fun aChooseAPlanElsewhereOpensTheCardsStraightAway() {
    show(offering("kiff-offering-google"), startOnPlans = true)
    compose.onNodeWithTag(PLAN_CARDS).assertIsDisplayed()
    compose.onAllNodesWithTag(USAGE_PLAN_ROW).assertCountEquals(0)
    // The screen's title is Choose a plan, as on iOS, whatever the row said.
    compose.onAllNodesWithText("Choose a plan").assertCountEquals(1)
  }

  /** The row comes from the usage answer: where KIFF's balance offers neither a plan nor a change of plan, there's no row. */
  @Test fun noPlanOfferedNoRow() {
    val nothing = KiffClient.json.decodeFromString(
      bot.tafs.app.kiff.Balance.serializer(),
      """{"balance":{"state":"ok","words":"Max","buy":{"solo":false,"tiers":false,"packs":true}},"plan_line":"Max"}""",
    )
    show(offering("kiff-offering-google"), s = state.copy(balance = nothing))
    compose.onAllNodesWithTag(USAGE_PLAN_ROW).assertCountEquals(0)
  }

  /** The offering not read yet: the row still shows, and the plans screen draws a spinner in the cards' place, never an older page. */
  @Test fun beforeTheOfferingIsReadThePlansScreenWaits() {
    show(null)
    compose.onNodeWithTag(USAGE_PLAN_ROW).assertTextContains("Choose a plan", substring = true).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(PLANS_UNREAD).assertIsDisplayed()
    compose.onAllNodesWithTag(PLAN_CARDS).assertCountEquals(0)
    compose.onAllNodesWithTag(PLANS_READ_AGAIN).assertCountEquals(0)
  }

  /** A read that failed says why, with Read again; over plans already read, it says so above them and keeps them. */
  @Test fun aFailedReadSaysWhyWithReadAgain() {
    show(null, startOnPlans = true, error = "Plans couldn't be read.")
    compose.onNodeWithText("Plans couldn't be read.").assertIsDisplayed()
    val before = reads
    compose.onNodeWithTag(PLANS_READ_AGAIN).performClick()
    compose.waitForIdle()
    assert(reads == before + 1) { "Read again read nothing" }
  }

  @Test fun aFailedRefreshKeepsThePlansAlreadyReadAndChooseWaits() {
    show(offering("kiff-offering-google"), startOnPlans = true, error = "Plans couldn't be read.")
    compose.onNodeWithTag(PLANS_READ_AGAIN).assertIsDisplayed()
    compose.onNodeWithTag(PLAN_CARDS).assertIsDisplayed()
    // The kept plans may be stale: Choose waits for Read again, as on iOS.
    compose.onNodeWithTag(planBuyTag("solo_plus")).assertIsNotEnabled()
  }

  @Test fun afterAGoodReadChooseBuys() {
    show(offering("kiff-offering-google"), startOnPlans = true)
    compose.onNodeWithTag(planBuyTag("solo_plus")).assertIsEnabled()
  }
  /** The plan list is for whoever manages billing (every app): anyone else gets Plan & usage's own lines and never a card. */
  @Test fun someoneWhoDoesntManageBillingGetsNoPlanList() {
    val member = state.copy(kiffAccount = bot.tafs.app.kiff.Account("t", "s", capabilities = listOf("holds.answer")))
    compose.setContent { TafsTheme { UsageSheet(member, actions, PlanAndReady(offering = offering("kiff-offering-google")), startOnPlans = true) {} } }
    compose.waitForIdle()
    compose.onAllNodesWithTag(USAGE_PLAN_ROW).assertCountEquals(0)
    compose.onAllNodesWithTag(PLAN_CARDS).assertCountEquals(0)
  }

  /**
   * Someone who doesn't manage billing, where KIFF's balance still offers Solo: no plan list, and the old Start Solo button
   * doesn't come back in its place. Whoever manages billing gets Solo from the cards, never from that button either.
   */
  private fun noStartSolo(manages: Boolean) {
    val usage = KiffClient.json.decodeFromString(
      bot.tafs.app.kiff.Usage.serializer(),
      """{"plan":"free","can_add_tasks":true,"store":{"app_account_token":"acct_1","google_solo_product":"solo_monthly",
        "packs":[{"id":"credits-500","name":"500 credits","line":"500 credits","google_product":"pack_500"}]}}""",
    )
    val offersSolo = KiffClient.json.decodeFromString(
      bot.tafs.app.kiff.Balance.serializer(),
      """{"balance":{"state":"ok","words":"No plan","buy":{"solo":true,"packs":true}},"plan_line":"No plan"}""",
    )
    val base = state.copy(usage = usage, balance = offersSolo, storeProducts = state.storeProducts + mapOf("solo_monthly" to StoreProduct("solo_monthly", "Solo", "€12.49", period = "month"), "pack_500" to StoreProduct("pack_500", "500 credits", "€11.70")))
    val who = if (manages) base else base.copy(kiffAccount = bot.tafs.app.kiff.Account("t", "s", capabilities = listOf("holds.answer")))
    compose.setContent { TafsTheme { UsageSheet(who, actions, PlanAndReady(offering = offering("kiff-offering-google"))) {} } }
    compose.waitForIdle()
    compose.onAllNodesWithTag(SOLO_GIVES).assertCountEquals(0)
    compose.onAllNodesWithText("Start Solo", substring = true).assertCountEquals(0)
    // Packs: only whoever manages billing gets a row. KIFF credits no one else's Google purchase.
    compose.onAllNodesWithTag(packRowTag("pack_500")).assertCountEquals(if (manages) 1 else 0)
  }

  @Test fun someoneWhoDoesntManageBillingGetsNoStartSoloAndNoPack() = noStartSolo(manages = false)

  @Test fun whoeverManagesBillingStartsSoloFromTheCardsOnly() = noStartSolo(manages = true)
}
