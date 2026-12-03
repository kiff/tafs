package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.views.HeldCallCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * KIFF's ask for a held call can run to several lines (a per-send ask: what it sends, to whom, the subject, the message). The card
 * draws it as KIFF wrote it, each line on its own; every one-line place keeps the reason on one line, as before. No word is the app's.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class HeldAskLinesTest {
  @get:Rule val compose = createComposeRule()

  private val state = bot.tafs.app.app.AppState(
    mode = bot.tafs.app.app.Mode.kiff, sessionHasKey = true,
    kiffAccount = bot.tafs.app.kiff.Account("t_acme", "acme", capabilities = listOf("holds.answer", "cards.manage")),
  )

  private fun draw(call: bot.tafs.app.model.HeldCall) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { HeldCallCard(call, state.copy(held = listOf(call))) { _, _ -> } } }
  }

  private val ask = "Send invoice F-2026-118 to Acme SARL?\n€1,240.00, by email to billing@acme.example.\nSubject: Invoice F-2026-118"

  private fun held(reason: String) = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"ce_1","subject":"taf_1","action":"send_client_invoice","title":"Send an invoice","status":"held",
        "reason_text":${KiffClient.json.encodeToString(kotlinx.serialization.serializer<String>(), reason)},"created_at":"2026-11-28T19:00:00Z",
        "arguments":{"id":"inv_1"}}]}""",
    ).exceptions.single(),
  )

  @Test fun anAskOnThreeLinesKeepsThemForTheCardAndStaysOneLineElsewhere() {
    val call = held(ask)
    assertEquals(3, call.reasonLines!!.lines().size)
    assertEquals(ask, call.reasonLines)
    // Home's row, the watch and the Record read it on one line, as before.
    assertFalse('\n' in call.reason)
    assertEquals(ask.replace('\n', ' '), call.reason)
  }

  @Test fun onlyTheLineBreakIsKeptNeverADirectionMarkOrAnotherControl() {
    val call = held("Send invoice\u202E 12?\r\nby email\tto a@b.example\u0007")
    assertEquals("Send invoice 12?\nby email to a@b.example ", call.reasonLines)
  }

  @Test fun aOneLineReasonHasNoLinesAndIsStillTheBadge() {
    val call = held("Over €50 each")
    assertNull(call.reasonLines)
    draw(call)
    compose.onNodeWithTag("held-reason-lines").assertDoesNotExist()
    compose.onNodeWithText("Over €50 each").assertExists()
  }

  @Test fun theCardDrawsAThreeLineAskWholeInItsBox() {
    draw(held(ask))
    compose.onNodeWithTag("held-reason-lines").assertExists()
    compose.onNodeWithText(ask).assertExists()
  }
}
