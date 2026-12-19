package bot.tafs.app

import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.HeldMoves
import bot.tafs.app.model.Money
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.HELD_ASK
import bot.tafs.app.views.HELD_SUMMARY
import bot.tafs.app.views.HeldCallCard
import bot.tafs.app.views.heldAsk
import bot.tafs.app.views.leadsWithMoney
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A held call's card lets the action lead (the design book's page 3, as the iPhone's and the computers' cards): with no money the
 * summary is drawn at an action's size, and KIFF's ask sits in its own amber band after the details, right above the answers,
 * not up with the amount. A purchase keeps its ask there too, since its face doesn't draw it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class HeldActionLeadsTest {
  @get:Rule val compose = createComposeRule()

  private val state = AppState(
    mode = Mode.kiff, sessionHasKey = true,
    kiffAccount = Account("t_acme", "acme", capabilities = listOf("holds.answer", "cards.manage")),
  )

  private fun held(extra: String = ""): HeldCall = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"ce_1","subject":"taf_1","action":"place_order","title":"Place an order","status":"held",
        "reason_text":"Over the Card's limit for one action","created_at":"2026-11-28T19:00:00Z","expires_at":"2099-01-01T00:00:00Z",
        "details":[{"label":"Order","value":"PO-2291"}],"arguments":{"item":"Paper"}$extra}]}""",
    ).exceptions.single(),
  )

  private fun draw(call: HeldCall) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { HeldCallCard(call, state.copy(held = listOf(call))) { _, _ -> } } }
  }

  @Test fun withNoMoneyTheSummaryLeadsAndWithMoneyTheAmountDoes() {
    val call = held()
    assertNull(call.proposed.amount)
    assertNull(call.moves)
    assertFalse("no amount: the summary leads", leadsWithMoney(call))
    assertTrue("KIFF's amount", leadsWithMoney(call.copy(moves = HeldMoves(read = true, text = "€60.00"))))
    assertTrue("KIFF couldn't read the amount", leadsWithMoney(call.copy(moves = HeldMoves(read = false))))
    assertTrue("the proposed amount", leadsWithMoney(call.copy(proposed = call.proposed.copy(amount = Money(6000, "EUR", 2)))))
    // A `moves` KIFF read but sent no words for draws no figure, so it doesn't lead.
    assertFalse(leadsWithMoney(call.copy(moves = HeldMoves(read = true, text = null))))
  }

  @Test fun theAskIsItsOwnBandUnderTheSummaryAndRightAboveTheAnswers() {
    val call = held()
    draw(call)
    compose.onNodeWithTag(HELD_ASK).assertTextEquals("Over the Card's limit for one action")
    val summary = compose.onNodeWithTag(HELD_SUMMARY).getBoundsInRoot()
    val band = compose.onNodeWithTag(HELD_ASK).getBoundsInRoot()
    val nothingSent = compose.onNodeWithText(Words.NeedsYou.nothingSent, substring = true).getBoundsInRoot()
    assertTrue("the band is under the summary, not beside the amount", band.top >= summary.bottom)
    assertTrue("the band is right above what's sent and the answers", band.bottom <= nothingSent.top)
  }

  @Test fun theAskIsSaidOnceWhateverItsShape() {
    val call = held()
    assertEquals("Over the Card's limit for one action", heldAsk(call))
    // Coach's install, with no reason: no band.
    assertNull(heldAsk(call.copy(reason = "", reasonLines = null)))
    assertNull(heldAsk(call.copy(reason = "  ", reasonLines = null)))
    // Every line KIFF wrote, when it wrote several.
    assertEquals("Send it?\nTo a@b.example", heldAsk(call.copy(reasonLines = "Send it?\nTo a@b.example")))
  }

  @Test fun thePageThreeLayoutIsTheCardsOwn() {
    val src = File("src/main/kotlin/bot/tafs/app/views/NeedsYouView.kt").readText()
    val card = src.substring(src.indexOf("fun HeldCallCard(")).let { it.substring(0, it.indexOf("\n}\n")) }
    // No reason badge up in the face any more, and the band once, after Details and before the answers.
    assertFalse("no badge in the face", "CircleShape" in card)
    val details = card.indexOf("call.details?.takeIf")
    val band = card.indexOf("heldAsk(call)?.let")
    val answers = card.indexOf("val lasting = state.unanswerable[call.id]")
    assertTrue(details in 0 until band && band < answers)
    assertEquals(1, Regex("testTag\\(HELD_ASK\\)").findAll(card).count())
  }
}
