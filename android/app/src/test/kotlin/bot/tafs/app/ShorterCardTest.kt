package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.DraftLine
import bot.tafs.app.kiff.DraftRow
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.DraftCardsView
import java.io.File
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
 * The owner's shorter card, as the iPhone draws it (`MayDoLines.layout()`): what decides stands on top, and every other signed
 * line, word for word, under Details on the same card before the yes. KIFF says what may fold; the app folds nothing else.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class ShorterCardTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val unclear = "If it can't tell what a step would do, it doesn't do it."
  private val buys = "Buys: up to €30 by itself · fills in the shop's pages · only in these shops: stationery shops"

  private fun draft(lines: String) = KiffClient.json.decodeFromString<AgentDraft>(
    """{"id":"d","status":"draft","version":"v1","cards":[{"lines":["x"]}],"category_lines":[$lines]}""",
  )

  private val card = draft(
    """{"group":"goes_ahead","category":"read","words":"Read a page"},
      {"group":"goes_ahead","category":"money","words":"$buys","terms":[
        {"kind":"buys","words":"Buys: up to €30 by itself"},
        {"kind":"fills_in","words":"fills in the shop's pages","folded":true},
        {"kind":"shops","words":"only in these shops: stationery shops","folded":true}]},
      {"group":"asks_first","category":"send","words":"Sends an email"},
      {"group":"cant","category":"unclear","words":"$unclear","folded":true},
      {"group":"cant","category":"closed","words":"It can't delete anything."}""",
  )

  // MARK: Read as sent

  @Test fun aLinesMarkAndTermsAreReadAndNeitherMakesTheListUnread() {
    val lines = card.lines!!
    assertTrue(lines.single { it.words == unclear }.folded)
    assertEquals(listOf("buys", "fills_in", "shops"), lines.single { it.category == "money" }.terms.map { it.kind })
    // Of another shape, each is none: the line stays on top, drawn whole, and the list reads.
    val odd = draft(
      """{"group":"cant","category":"unclear","words":"$unclear","folded":"true"},
        {"group":"goes_ahead","category":"money","words":"$buys","terms":"buys"},
        {"group":"goes_ahead","category":"read","words":"Read a page","terms":[{"kind":"read","words":7}]}""",
    ).lines!!
    assertEquals(3, odd.size)
    assertTrue(odd.none { it.folded })
    assertTrue(odd.all { it.terms.isEmpty() })
  }

  /** A term is never drawn that the signed line doesn't say: their words joined must be the line's, or none is kept. */
  @Test fun termsThatDontMakeTheLineAreNone() {
    val other = draft(
      """{"group":"goes_ahead","category":"money","words":"$buys","terms":[{"kind":"buys","words":"Buys: up to €300 by itself"},
        {"kind":"fills_in","words":"fills in the shop's pages"},{"kind":"shops","words":"only in these shops: stationery shops"}]}""",
    ).lines!!.single()
    assertTrue(other.terms.isEmpty())
  }

  // MARK: Laid out

  @Test fun whatDecidesStandsOnTopAndTheRestUnderDetails() {
    val layout = DraftLine.layout(card.lines!!)
    assertEquals(
      listOf(
        "goes_ahead" to listOf(DraftRow("Read a page", "read"), DraftRow("Buys: up to €30 by itself", "money"), DraftRow("only in these shops: stationery shops", "money")),
        "asks_first" to listOf(DraftRow("Sends an email", "send")),
        "cant" to listOf(DraftRow("It can't delete anything.", "closed")),
      ),
      layout.top,
    )
    // A shop isn't a kind that folds, whatever KIFF marks: it stays on top. How it fills in, and the unclear step, go under Details.
    assertEquals(listOf("fills in the shop's pages", unclear), layout.folded)
    // Each category drawn on top, once, none of what it can't do.
    assertEquals(listOf("read", "money", "send"), layout.categories)
  }

  @Test fun wereEveryLineFoldedNoneIs() {
    val layout = DraftLine.layout(draft("""{"group":"cant","category":"unclear","words":"$unclear","folded":true}""").lines!!)
    assertEquals(listOf("cant" to listOf(DraftRow(unclear, "unclear"))), layout.top)
    assertTrue(layout.folded.isEmpty())
  }

  @Test fun aLineWhoseEveryTermFoldsIsDrawnWhole() {
    val whole = "fills in the shop's pages · picks the delivery slot"
    val layout = DraftLine.layout(
      draft(
        """{"group":"goes_ahead","category":"change","words":"$whole","terms":[{"kind":"fills_in","words":"fills in the shop's pages","folded":true},
          {"kind":"fills_in","words":"picks the delivery slot","folded":true}]}""",
      ).lines!!,
    )
    assertEquals(listOf("goes_ahead" to listOf(DraftRow(whole, "change"))), layout.top)
    assertTrue(layout.folded.isEmpty())
  }

  // MARK: Drawn

  @Test fun theCardDrawsItsTopAndOpensDetailsOnTheSameCard() {
    compose.setContent { TafsTheme { DraftCardsView(card) } }
    compose.onNodeWithText("Buys: up to €30 by itself").assertIsDisplayed()
    compose.onNodeWithText("only in these shops: stationery shops").assertIsDisplayed()
    compose.onNodeWithText(unclear).assertDoesNotExist()
    compose.onNodeWithText("fills in the shop's pages").assertDoesNotExist()
    compose.onNodeWithTag(bot.tafs.app.views.DRAFT_DETAILS).assertIsDisplayed().performClick()
    compose.onNodeWithText(unclear).assertIsDisplayed()
    compose.onNodeWithText("fills in the shop's pages").assertIsDisplayed()
    compose.onNodeWithText(Words.Card.Category.money).assertIsDisplayed()
  }

  @Test fun aCardWithNothingFoldedAndNoNamedCategoryHasNoDetails() {
    compose.setContent { TafsTheme { DraftCardsView(draft("""{"group":"cant","category":"closed","words":"It can't delete anything."}""")) } }
    compose.onNodeWithText("It can't delete anything.").assertIsDisplayed()
    compose.onNodeWithTag(bot.tafs.app.views.DRAFT_DETAILS).assertDoesNotExist()
  }

  // MARK: The Card tab

  /** A first read that failed is said above the Cards this phone keeps, with Try again that reads it again. */
  @Test fun theCardTabSaysItCouldntReadKiffsAnswer() {
    var asked = 0
    compose.setContent { TafsTheme { bot.tafs.app.views.CardInForceUnread { asked++ } } }
    compose.onNodeWithText(Words.Home.couldntLoadFromKiff).assertIsDisplayed()
    compose.onNodeWithText(Words.Common.tryAgain).performClick()
    assertEquals(1, asked)
    val detail = File("src/main/kotlin/bot/tafs/app/views/TafDetailView.kt").readText()
    assertTrue(detail.contains("if (inForce != null && !inForce.failed) CardInForceTab("))
    assertTrue(detail.contains("CardInForceUnread { retry.launch { actions.loadCardInForce(taf.id) } }"))
  }

}
