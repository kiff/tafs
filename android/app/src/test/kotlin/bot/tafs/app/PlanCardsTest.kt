package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.OfferItem
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import bot.tafs.app.views.PLAN_CARDS_NONE
import bot.tafs.app.views.PlanCards
import bot.tafs.app.views.planBuyTag
import bot.tafs.app.views.planTermsTag
import bot.tafs.app.views.planCardTag
import bot.tafs.app.views.planSwitchTag
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Choose a plan on a phone (app 1.2): one card at a time, opening on the plan KIFF features, switched by the switch or a swipe,
 * every word KIFF's or the catalog's and every price Play's. A Buy only where KIFF says buy and Play lists the price.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class PlanCardsTest {
  @get:Rule val compose = createComposeRule()

  private fun offering(name: String): Offering = KiffClient.json.decodeFromJsonElement(
    Offering.serializer(), KiffClient.json.parseToJsonElement(File("../../contracts/$name.json").readText()).jsonObject["answer"]!!,
  )

  // Play's prices for a US buyer, as Play gives them: the string, its micros and its currency.
  private val products = mapOf(
    "bot.tafs.solo.monthly" to StoreProduct("bot.tafs.solo.monthly", "Solo", "$12.99", micros = 12_990_000, currency = "USD"),
    "bot.tafs.soloplus.monthly" to StoreProduct("bot.tafs.soloplus.monthly", "Solo Plus", "$49.99", micros = 49_990_000, currency = "USD"),
    "bot.tafs.solomax.monthly" to StoreProduct("bot.tafs.solomax.monthly", "Solo Max", "$149.99", micros = 149_990_000, currency = "USD"),
  )

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  @Test fun itOpensOnThePlanKiffFeaturesWithPlaysPriceAndKiffsWords() {
    val o = offering("kiff-offering-google")
    compose.setContent { TafsTheme { PlanCards(o, products, buying = null, onBuy = {}) } }
    compose.onNodeWithTag(planCardTag("solo_plus")).assertIsDisplayed()
    compose.onNodeWithText("$49.99").assertIsDisplayed()
    // KIFF's words for a US buyer: no VAT claimed.
    compose.onNodeWithText("a month").assertIsDisplayed()
    compose.onNodeWithText("Choose Solo Plus · $49.99 a month").assertIsDisplayed()
    // $49.99 over 3,000 credits: $16.66 per 1,000.
    compose.onNodeWithText("$16.66 per 1,000 credits").assertIsDisplayed()
    compose.onNodeWithText("For one person whose tafs run every day.").assertIsDisplayed()
    compose.onNodeWithText("New").assertIsDisplayed()
  }

  @Test fun theSwitchOpensAnotherPlanAndTheCurrentOneHasNoBuy() {
    val o = offering("kiff-offering-google")
    compose.setContent { TafsTheme { PlanCards(o, products, buying = null, onBuy = {}) } }
    compose.onNodeWithTag(planSwitchTag("solo")).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(planCardTag("solo")).assertIsDisplayed()
    // Solo is this account's plan: "Current plan", never a Choose.
    compose.onNodeWithTag(planBuyTag("solo")).assertIsDisplayed()
    compose.onNodeWithText("Current plan").assertIsDisplayed()
    compose.onAllNodesWithText("Choose Solo · $12.99 a month").assertCountEquals(0)
  }

  @Test fun chooseBuysThePlanKiffNamed() {
    val o = offering("kiff-offering-google")
    var bought: OfferItem? = null
    compose.setContent { TafsTheme { PlanCards(o, products, buying = null, onBuy = { bought = it }) } }
    compose.onNodeWithTag(planBuyTag("solo_plus")).performClick()
    assertEquals("bot.tafs.soloplus.monthly", bought?.product)
    assertEquals("charge_full_price", bought?.googleReplacement)
  }

  @Test fun aPlanPlayDoesntListHasNoBuy() {
    val o = offering("kiff-offering-google")
    compose.setContent { TafsTheme { PlanCards(o, products - "bot.tafs.soloplus.monthly", buying = null, onBuy = {}) } }
    compose.onNodeWithTag(planCardTag("solo_plus")).assertIsDisplayed()
    compose.onAllNodesWithTag(planBuyTag("solo_plus")).assertCountEquals(0)
  }

  @Test fun aPlanAnotherStoreBillsSaysWhereAndHasNoBuy() {
    val o = offering("kiff-offering-apple-billed-elsewhere").copy(store = "google", billedBy = "apple")
    compose.setContent { TafsTheme { PlanCards(o, products, buying = null, onBuy = {}) } }
    compose.onNodeWithText(o.words.billedElsewhere!!).assertIsDisplayed()
    o.plans.filterNot { it.current }.forEach { compose.onAllNodesWithTag(planBuyTag(it.id)).assertCountEquals(0) }
  }

  /** The subscription's terms are said beside every Choose, as the plan page always said them, with Play's trial where it lists one. */
  @Test fun theTermsAreSaidBesideEveryChooseWithPlaysTrial() {
    val o = offering("kiff-offering-google")
    val trial = products.mapValues { (id, p) -> p.copy(period = "month", freeTrial = if (id == "bot.tafs.soloplus.monthly") "1 week" else null) }
    compose.setContent { TafsTheme { PlanCards(o, trial, buying = null, onBuy = {}) } }
    compose.onNodeWithTag(planTermsTag("solo_plus")).assertTextContains("Free for 1 week", substring = true)
    compose.onNodeWithTag(planTermsTag("solo_plus")).assertTextContains("Cancel any time", substring = true)
    compose.onNodeWithTag(planSwitchTag("solo_max")).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(planTermsTag("solo_max")).assertTextContains("Renews every month", substring = true)
    // The current plan has no Choose, so no terms either.
    compose.onNodeWithTag(planSwitchTag("solo")).performClick()
    compose.waitForIdle()
    compose.onAllNodesWithTag(planTermsTag("solo")).assertCountEquals(0)
  }

  /** KIFF left the current plan out but names a change: no Choose, since nothing could be replaced (it would buy a second plan). */
  @Test fun aChangeWithNoCurrentPlanListedHasNoChoose() {
    val full = offering("kiff-offering-google")
    val o = full.copy(items = full.items.filterNot { it.current })
    compose.setContent { TafsTheme { PlanCards(o, products, buying = null, onBuy = {}) } }
    compose.onNodeWithTag(planCardTag("solo_plus")).assertIsDisplayed()
    compose.onAllNodesWithTag(planBuyTag("solo_plus")).assertCountEquals(0)
  }

  @Test fun nothingOnSaleIsKiffsLine() {
    val o = offering("kiff-offering-none")
    compose.setContent { TafsTheme { PlanCards(o, products, buying = null, onBuy = {}) } }
    compose.onNodeWithTag(PLAN_CARDS_NONE).assertIsDisplayed()
  }
}
