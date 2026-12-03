package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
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
import bot.tafs.app.views.USAGE_PLAN_ROW
import bot.tafs.app.views.UsageSheet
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

  private val state = AppState(
    mode = Mode.kiff, playBilling = true, storeLoaded = true,
    storeProducts = mapOf("bot.tafs.soloplus.monthly" to StoreProduct("bot.tafs.soloplus.monthly", "Solo Plus", "$49.99")),
  )
  private val actions = AccountActions(halt = {}, refreshHalt = {}, resumeHalt = { false }, refreshUsage = {})

  private fun show(o: Offering, startOnPlans: Boolean = false) {
    compose.setContent { TafsTheme { UsageSheet(state, actions, PlanAndReady(offering = o), startOnPlans = startOnPlans) {} } }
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
  }
  /** The plan list is for whoever manages billing (every app): anyone else gets Plan & usage's own lines and never a card. */
  @Test fun someoneWhoDoesntManageBillingGetsNoPlanList() {
    val member = state.copy(kiffAccount = bot.tafs.app.kiff.Account("t", "s", capabilities = listOf("holds.answer")))
    compose.setContent { TafsTheme { UsageSheet(member, actions, PlanAndReady(offering = offering("kiff-offering-google")), startOnPlans = true) {} } }
    compose.waitForIdle()
    compose.onAllNodesWithTag(USAGE_PLAN_ROW).assertCountEquals(0)
    compose.onAllNodesWithTag(PLAN_CARDS).assertCountEquals(0)
  }
}
