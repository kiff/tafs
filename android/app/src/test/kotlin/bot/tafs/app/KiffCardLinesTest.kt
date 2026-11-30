package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.views.KiffCardLines
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A Card in force in KIFF's own words (tafs cloud's `CardView.lines`, from KIFF's mandates read): what it opens and its purchase
 * rule, as its owner signed it, drawn as sent in place of the app's words for its limits. Several Cards shown as one keep each
 * Card's lines apart, never merged; without lines, the app's own words as before.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class KiffCardLinesTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val rlo = Char(0x202E).toString()

  private fun home(card: String) = """{"tafs":[{"id":"taf_1","name":"Test shop buyer","kiff_agent":"buyer-1","color":1,"state":"idle",
    "card":{"ids":["c1"],"active":true,"cards":[$card]}}],"others":[],"removing":[]}"""

  private fun cardOf(card: String) =
    KiffMapping.taf(KiffClient.json.decodeFromString<Home>(home(card)).tafs.single(), "You").kiffCards!!.single()

  private val buying = """{"id":"c1","title":"Pay","environment":"","live":true,"active":true,"rules":[],
    "lines":["May move money","Buys: asks you each time · up to €5.00 a purchase · €15.00 a day · 3 purchases a day","",7,null,"$rlo Pay a checkout"]}"""

  @Test fun aBuyingCardInForceReadsInKiffsWordsWithItsPurchaseRule() {
    val card = cardOf(buying)
    assertEquals(
      listOf(listOf("May move money", "Buys: asks you each time · up to €5.00 a purchase · €15.00 a day · 3 purchases a day", " Pay a checkout")),
      card.kiffBlocks,
    )
    assertTrue("no direction character reaches the screen", card.kiffBlocks.flatten().none { it.contains(rlo) })
  }

  @Test fun severalCardsShownAsOneKeepEachCardsLinesApart() {
    val grouped = """{"id":"c1","title":"Pay","environment":"","live":true,"active":true,"rules":[],"ids":["c1","c2"],
      "cards":[{"id":"c1","lines":["1 purchase a day"]},{"id":"c2","lines":["1 purchase a day"]},{"id":"","lines":["x"]},{"id":"c3","lines":[]},7]}"""
    assertEquals(listOf(listOf("1 purchase a day"), listOf("1 purchase a day")), cardOf(grouped).kiffBlocks)
  }

  /** Several Cards shown as one, where KIFF words only some: the app's own words for all, never a Card drawn as if it had no limits. */
  @Test fun severalCardsShownAsOneUseKiffsLinesOnlyWhenTheyCoverEveryCard() {
    val partial = """{"id":"c1","title":"Pay","environment":"","live":true,"active":true,"rules":[],"ids":["c1","c2"],
      "cards":[{"id":"c1","lines":["1 purchase a day"]}]}"""
    assertTrue(cardOf(partial).kiffBlocks.isEmpty())
    // Each Card's lines with no `ids` to hold them to: none, as the iPhone reads it.
    val noIds = """{"id":"c1","title":"Pay","environment":"","live":true,"active":true,"rules":[],"cards":[{"id":"c1","lines":["1 purchase a day"]}]}"""
    assertTrue(cardOf(noIds).kiffBlocks.isEmpty())
  }

  @Test fun aCardKiffSendsNoWordsForKeepsTheAppsOwnLines() {
    assertTrue(cardOf("""{"id":"c1","title":"Pay","environment":"","live":true,"active":true,"rules":[]}""").kiffBlocks.isEmpty())
    assertTrue(cardOf("""{"id":"c1","title":"Pay","environment":"","live":true,"active":true,"rules":[],"lines":"x","cards":{}}""").kiffBlocks.isEmpty())
  }

  @Test fun theLinesAreDrawnAsSentABlockPerCard() {
    compose.setContent { TafsTheme { KiffCardLines(listOf(listOf("May move money", "3 purchases a day"), listOf("1 purchase a day"))) } }
    compose.onNodeWithText("Buys: never").assertDoesNotExist()
    compose.onNodeWithText("May move money").assertIsDisplayed()
    compose.onNodeWithTag("card-kiff-lines-0").assertExists()
    compose.onNodeWithTag("card-kiff-lines-1").assertExists()
  }
}
