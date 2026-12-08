package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafDetailView
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A taf that never had a Card (tafs cloud's `card.issued: false`) draws no Card beside its chat on a tablet: no "0 Cards"
 * heading, no empty stack and no "All of 0 Cards". A taf with its Card keeps all three.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CardIssuedPageTest {
  @get:Rule val compose = createComposeRule()

  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
  )

  private fun show(card: Card) {
    RuntimeEnvironment.setQualifiers("en-w1366dp-h1024dp-land-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = card, cloudId = "taf_1")
    val state = AppState(
      mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
      access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = true)),
      knobs = mapOf("refunds-1" to bot.tafs.app.kiff.KnobWire()),
    )
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalBiometry provides "your fingerprint") {
          TafDetailView("refunds-1", state, actions, onBack = {}, onHalt = {}, onUsage = {}, onVersions = {}, showBack = false)
        }
      }
    }
    compose.waitForIdle()
  }

  @Test fun aTafThatNeverHadACardDrawsNoCardBesideItsChat() {
    show(Card(emptyList(), "You", revoked = false, issued = false))
    compose.onNodeWithText(Words.Card.allOf(count = 0)).assertDoesNotExist()
    compose.onNodeWithText(Words.Card.heading(count = 0), ignoreCase = true).assertDoesNotExist()
  }

  @Test fun aTafWithItsCardKeepsItBesideItsChat() {
    show(Card(emptyList(), "You"))
    compose.onNodeWithText(Words.Card.allOf(count = 1)).assertIsDisplayed()
  }
}
