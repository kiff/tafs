package bot.tafs.app

import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.OfferItem
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import bot.tafs.app.views.PLAN_CARDS_NONE
import bot.tafs.app.views.PLAN_TERMS
import bot.tafs.app.views.PlanCards
import bot.tafs.app.views.builds
import bot.tafs.app.views.cardLines
import bot.tafs.app.views.planBuyTag
import bot.tafs.app.views.planCardTag
import bot.tafs.app.views.planCurrentTag
import bot.tafs.app.views.planUnavailableTag
import bot.tafs.app.views.planScheduledTag
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The plans as one column of full-width cards (a single list, as on the iPhone and iPad): every card drawn at once, each
 * that KIFF sells here with its own filled Choose, the current one marked, every word KIFF's or the catalog's and every price
 * Play's. A Choose only where KIFF says buy and Play lists the price; a card never blank.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h2400dp-port")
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

  /** The cards as a screen holds them: in a column that scrolls, so a card below the first screenful can be scrolled to. */
  @androidx.compose.runtime.Composable
  private fun Scrolled(content: @androidx.compose.runtime.Composable () -> Unit) =
    androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState())) { content() }

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  @Test fun everyPlanIsACardWithItsOwnFilledChoose() {
    val o = offering("kiff-offering-google")
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    // All three at once, no switch: Solo is the account's, Plus and Max each with an enabled Choose and Play's price.
    for (id in listOf("solo", "solo_plus", "solo_max")) compose.onNodeWithTag(planCardTag(id)).assertIsDisplayed()
    compose.onNodeWithTag(planCurrentTag("solo")).assertIsDisplayed()
    compose.onAllNodesWithTag(planBuyTag("solo")).assertCountEquals(0)
    compose.onNodeWithTag(planBuyTag("solo_plus")).assertIsEnabled().assertTextContains("Choose Solo Plus")
    compose.onNodeWithTag(planBuyTag("solo_max")).performScrollTo().assertIsEnabled().assertTextContains("Choose Solo Max")
    compose.onNodeWithText("$49.99").assertIsDisplayed()
    // How to cancel is said once, under the cards, with Play's condition: never a short line on each card.
    compose.onAllNodesWithText("Cancel anytime").assertCountEquals(0)
    // No per-1,000 figure, no badge.
    compose.onAllNodesWithText("per 1,000", substring = true).assertCountEquals(0)
    compose.onAllNodesWithText("New").assertCountEquals(0)
  }

  @Test fun eachCardSaysWhatItAddsToThePlanAbove() {
    val o = offering("kiff-offering-google")
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    compose.onNodeWithText("Everything in Solo, plus:").assertIsDisplayed()
    compose.onNodeWithText("Everything in Solo Plus, plus:").performScrollTo().assertIsDisplayed()
    // Solo's own lines once (its card), Plus's added line once: never every line on every card.
    compose.onAllNodesWithText("Coach, to set up about 4 new jobs a month").assertCountEquals(1)
    compose.onAllNodesWithText("3,000 credits a month for your tafs' runs").assertCountEquals(1)
  }

  @Test fun chooseBuysThePlanKiffNamed() {
    val o = offering("kiff-offering-google")
    var bought: OfferItem? = null
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = { bought = it }) } } }
    compose.onNodeWithTag(planBuyTag("solo_plus")).performClick()
    assertEquals("bot.tafs.soloplus.monthly", bought?.product)
    assertEquals("charge_full_price", bought?.googleReplacement)
  }

  /** KIFF sells it but Play gave no price for this person: said in the button's place, never a blank card or a Choose. */
  @Test fun aPlanPlayDoesntPriceSaysSo() {
    val o = offering("kiff-offering-google")
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products - "bot.tafs.soloplus.monthly", buying = null, onBuy = {}) } } }
    compose.onNodeWithTag(planCardTag("solo_plus")).assertIsDisplayed()
    compose.onAllNodesWithTag(planBuyTag("solo_plus")).assertCountEquals(0)
    compose.onNodeWithTag(planUnavailableTag("solo_plus")).assertTextContains("Google Play doesn't sell this here", substring = true)
    // The other plans keep their Choose.
    compose.onNodeWithTag(planBuyTag("solo_max")).performScrollTo().assertIsEnabled()
  }

  /** KIFF left the current plan out but names a change: no Choose, since nothing could be replaced (it would buy a second plan). */
  @Test fun aChangeWithNoCurrentPlanListedHasNoChoose() {
    val full = offering("kiff-offering-google")
    val o = full.copy(items = full.items.filterNot { it.current })
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    compose.onNodeWithTag(planCardTag("solo_plus")).assertIsDisplayed()
    compose.onAllNodesWithTag(planBuyTag("solo_plus")).assertCountEquals(0)
  }

  /**
   * A downgrade the store already holds for the renewal: KIFF marks the plan `scheduled` with its line and sends no buy. The card
   * draws KIFF's line in the button's place, never "Not available here right now" and never a Choose (it would ask twice).
   */
  @Test fun aPlanTheStoreScheduledShowsKiffsLineAndNoChoose() {
    val full = offering("kiff-offering-google")
    val line = "You'll move to Solo at your next renewal, on 9 January 2027."
    // On Solo Plus, with the move down to Solo already held by the store for the renewal.
    val o = full.copy(items = full.items.map {
      when (it.id) {
        "solo" -> it.copy(current = false, scheduled = true, scheduledLine = line, buy = false, change = null, googleReplacement = null)
        "solo_plus" -> it.copy(current = true, buy = false, change = null, googleReplacement = null)
        else -> it
      }
    })
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    compose.onNodeWithTag(planScheduledTag("solo")).assertTextContains(line)
    compose.onAllNodesWithTag(planBuyTag("solo")).assertCountEquals(0)
    compose.onAllNodesWithTag(planUnavailableTag("solo")).assertCountEquals(0)
  }

  /** A `scheduled` mark with no line is drawn as any card KIFF doesn't sell: never an empty button place. */
  @Test fun aScheduledMarkWithNoLineIsDrawnAsNotAvailable() {
    val full = offering("kiff-offering-google")
    // On Solo Plus, with the move down to Solo already held by the store for the renewal.
    val o = full.copy(items = full.items.map {
      when (it.id) {
        "solo" -> it.copy(current = false, scheduled = true, scheduledLine = " ", buy = false, change = null, googleReplacement = null)
        "solo_plus" -> it.copy(current = true, buy = false, change = null, googleReplacement = null)
        else -> it
      }
    })
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    compose.onAllNodesWithTag(planScheduledTag("solo")).assertCountEquals(0)
    compose.onAllNodesWithTag(planUnavailableTag("solo")).assertCountEquals(1)
  }

  @Test fun aPlanAnotherStoreBillsSaysWhereAndHasNoBuy() {
    val o = offering("kiff-offering-apple-billed-elsewhere").copy(store = "google", billedBy = "apple")
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    compose.onAllNodesWithText(o.words.billedElsewhere!!).assertCountEquals(o.plans.count { !it.current })
    o.plans.forEach { compose.onAllNodesWithTag(planBuyTag(it.id)).assertCountEquals(0) }
  }

  /** The subscription terms once under the cards, each plan a Choose buys named, with Play's trial where it lists one. */
  @Test fun theTermsAreSaidOnceUnderTheCardsWithPlaysTrial() {
    val o = offering("kiff-offering-google")
    val trial = products.mapValues { (id, p) -> p.copy(period = "month", freeTrial = if (id == "bot.tafs.soloplus.monthly") "1 week" else null) }
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, trial, buying = null, onBuy = {}) } } }
    compose.onNodeWithTag(PLAN_TERMS).performScrollTo()
    compose.onNodeWithText("Solo Plus · Free for 1 week", substring = true).assertIsDisplayed()
    compose.onNodeWithText("Solo Max · $149.99 a month", substring = true).assertIsDisplayed()
    // The current plan isn't bought here, so it has no terms.
    compose.onAllNodesWithText("Solo · ", substring = true).assertCountEquals(0)
  }

  @Test fun nothingOnSaleIsKiffsLine() {
    val o = offering("kiff-offering-none")
    compose.setContent { TafsTheme { Scrolled { PlanCards(o, products, buying = null, onBuy = {}) } } }
    compose.onNodeWithTag(PLAN_CARDS_NONE).assertIsDisplayed()
  }

  @Test fun aPlanBuildsOnTheOneBeforeOnlyPastItsCreditsLine() {
    fun plan(line: String, vararg lines: String) = OfferItem(id = "p", kind = OfferItem.PLAN, name = "P", line = line, included = lines.toList())
    val solo = plan("500 credits", "500 credits a month", "Coach", "No credits for a failed run")
    val plus = plan("3,000 credits", "3,000 credits a month", "Coach", "No credits for a failed run")
    assertTrue(builds(plus, solo))
    assertEquals(listOf("3,000 credits a month"), cardLines(plus, solo))
    // Two of the lines before are gone: not "Everything in", so the card lists all it includes.
    val other = plan("3,000 credits", "3,000 credits a month", "Support")
    assertFalse(builds(other, solo))
    assertEquals(other.included, cardLines(other, solo))
    // One line gone, but not the credits line: no heading either.
    assertFalse(builds(plan("3,000 credits", "500 credits a month", "Coach"), solo))
    // The plan before with no line, or no lines: no heading. The first card lists everything.
    assertFalse(builds(plus, solo.copy(line = "")))
    assertFalse(builds(plus, plan("500 credits")))
    assertEquals(solo.included, cardLines(solo, null))
  }
}
