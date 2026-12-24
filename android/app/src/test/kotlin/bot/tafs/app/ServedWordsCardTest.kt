package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.Res
import bot.tafs.app.views.CARD_SERVED_WORDS
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachCard
import bot.tafs.app.views.SERVED_WORDS_MAX
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * tafs cloud's own line on an approval card it marks as signing (`signs.words`, such as "Hands its result to Billing"): drawn as
 * served above the Card, plain and capped, apart from KIFF's lines, so the owner reads it before the fingerprint. None served,
 * or words that draw nothing: nothing is drawn. Drawing it changes nothing that's signed.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class ServedWordsCardTest {
  @get:Rule val compose = createComposeRule()

  private val handsOff = "Hands its result to Billing"

  private fun draft() = KiffClient.json.decodeFromString(
    bot.tafs.app.kiff.AgentDraft.serializer(),
    """{"id":"dr_1","agent_id":"reports","status":"draft","version":"v7","cards":[]}""",
  )

  private fun state() = AppState(
    mode = Mode.kiff, ready = true, planqueReady = true, setupDrafts = mapOf("dr_1" to draft()),
    grants = listOf(Grant(id = "g1", status = "connected", text = "Stripe may list charges.", vendorName = "Stripe", digestMatches = true)),
  )

  /** An approval card for an app and Coach's draft, which tafs cloud marks as signing, with [words] as its `signs.words`. */
  private fun appCard(words: String?) = KiffClient.json.decodeFromString(
    SetupComponent.serializer(),
    """{"type":"approval","id":"ap1","title":"Set up Reports","grant":"g1","draft":"dr_1","signs":{"card":true,"takes":"fingerprint"""" +
      (words?.let { ""","words":${kotlinx.serialization.json.JsonPrimitive(it)}""" } ?: "") + "}}",
  )

  /** A taf with no app: tafs cloud's checked words, and [words] as its `signs.words`. */
  private fun noAppCard(words: String?) = KiffClient.json.decodeFromString(
    SetupComponent.serializer(),
    """{"type":"approval","id":"ap1","draft":"dr_1","title":"Set up Reports","text":"No app is connected and it has no Card.","draft_version":"v7",""" +
      """"signs":{"card":true,"takes":"fingerprint"""" +
      (words?.let { ""","words":${kotlinx.serialization.json.JsonPrimitive(it)}""" } ?: "") + "}}",
  )

  private fun draw(c: SetupComponent, onApprove: (String?) -> Unit = {}) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        CoachCard(
          ShownComponent(java.time.Instant.EPOCH, "s", "r", c, null, "k"), state(),
          CoachActions(answer = { _, _, _ -> }, approve = { _, _, d -> onApprove(d) }, cancelSignIn = {}),
        )
      }
    }
    compose.waitForIdle()
  }

  private fun served() = compose.onAllNodesWithTag(CARD_SERVED_WORDS)

  @Test fun anAppCardDrawsTafsCloudsLineAsServed() {
    draw(appCard(handsOff))
    compose.onNodeWithTag(CARD_SERVED_WORDS).assertExists()
    compose.onAllNodes(hasText(handsOff) and hasTestTag(CARD_SERVED_WORDS)).assertCountEquals(1)
  }

  @Test fun anAppCardWithNoLineDrawsNone() {
    draw(appCard(null))
    served().assertCountEquals(0)
  }

  @Test fun aLineThatDrawsNothingIsNone() {
    draw(appCard("\u200B\u2060"))
    served().assertCountEquals(0)
  }

  // A line dressed as a Card's term is still tafs cloud's line, drawn apart from KIFF's, never as one of the Card's.
  @Test fun aLineDressedAsATermIsStillDrawnApart() {
    val dressed = "Refund up to €10,000"
    draw(appCard(dressed))
    compose.onAllNodes(hasText(dressed) and hasTestTag(CARD_SERVED_WORDS)).assertCountEquals(1)
    compose.onAllNodesWithText(dressed).assertCountEquals(1)
  }

  @Test fun aLongLineIsCutAtTheCap() {
    val long = "Hands its result to Billing. ".repeat(20)
    draw(appCard(long))
    compose.onAllNodes(hasText(long.take(SERVED_WORDS_MAX)) and hasTestTag(CARD_SERVED_WORDS)).assertCountEquals(1)
    compose.onAllNodesWithText(long).assertCountEquals(0)
  }

  @Test fun aNoAppCardDrawsTafsCloudsLineToo() {
    draw(noAppCard(handsOff))
    compose.onAllNodes(hasText(handsOff) and hasTestTag(CARD_SERVED_WORDS)).assertCountEquals(1)
  }

  // Drawing the line changes nothing signed: Approve still signs the draft at the version the card was read at, as without it.
  @Test fun theLineChangesNothingSigned() {
    var shownDraft: String? = "none"
    draw(noAppCard(handsOff), onApprove = { shownDraft = it })
    compose.onNodeWithTag("no-app-approve-ap1").performClick()
    compose.waitForIdle()
    assertEquals("v7", shownDraft)
  }
}
