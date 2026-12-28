package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.HeldCallCard
import bot.tafs.app.views.HeldCardDraws
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/**
 * A held call's card counts its time down every second. Only the countdown's text is drawn again each second; the card itself is
 * drawn again when the call runs out, and then shows that it did.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class HeldCountdownTest {
  @get:Rule val compose = createComposeRule()

  private val state = bot.tafs.app.app.AppState(
    mode = bot.tafs.app.app.Mode.kiff, sessionHasKey = true,
    kiffAccount = bot.tafs.app.kiff.Account("t_acme", "acme", capabilities = listOf("holds.answer", "cards.manage")),
  )

  private fun held(expires: Instant) = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"ce_1","subject":"taf_1","action":"send_email","title":"Send an email","status":"held",
        "reason_text":"Send the weekly list?","created_at":"2026-12-28T09:00:00Z","expires_at":"$expires",
        "arguments":{"to":"me"}}]}""",
    ).exceptions.single(),
  )

  @After fun clear() { HeldCardDraws.onDraw = null }

  @Test fun theSecondsRedrawTheCountdownAndNotTheCard() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val call = held(Instant.now().plusSeconds(3600))
    var draws = 0
    HeldCardDraws.onDraw = { draws++ }
    compose.mainClock.autoAdvance = false
    compose.setContent { TafsTheme { HeldCallCard(call, state.copy(held = listOf(call))) { _, _ -> } } }
    compose.mainClock.advanceTimeByFrame()
    val first = draws
    repeat(6) { Thread.sleep(20); compose.mainClock.advanceTimeBy(1000) }
    assertTrue("drawn $first times at first, then ${draws - first} more in six seconds", draws - first <= 1)
  }

  @Test fun aCallThatRunsOutSaysSo() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val call = held(Instant.now().plusSeconds(2))
    compose.setContent { TafsTheme { HeldCallCard(call, state.copy(held = listOf(call))) { _, _ -> } } }
    Thread.sleep(2500)
    compose.mainClock.advanceTimeBy(3000)
    compose.onNodeWithText(Words.NeedsYou.expiredLine).assertExists()
  }
}
