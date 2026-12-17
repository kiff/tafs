package bot.tafs.app

import bot.tafs.app.model.HeldMoves
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.assertTextEquals
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.views.HeldCallCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A held money call's amount is KIFF's own (`moves`, its held view): drawn in KIFF's words when KIFF read it in a currency, none
 * at all when KIFF couldn't, and as before when KIFF sends no `moves` (a call that isn't money, or an older KIFF). Never a figure
 * the phone works out from the call's parameters in its place, and never from the taf's words.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class HeldMovesTest {
  @get:Rule val compose = createComposeRule()

  private val state = bot.tafs.app.app.AppState(
    mode = bot.tafs.app.app.Mode.kiff, sessionHasKey = true,
    kiffAccount = bot.tafs.app.kiff.Account("t_acme", "acme", capabilities = listOf("holds.answer", "cards.manage")),
  )

  private fun draw(call: bot.tafs.app.model.HeldCall) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { HeldCallCard(call, state.copy(held = listOf(call))) { _, _ -> } } }
  }

  // Parameters say 9,999 (in an undeclared unit) and the taf's words name another amount: only KIFF's `moves` is drawn.
  private fun held(moves: String?) = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"ce_1","subject":"taf_1","action":"create_refund","title":"Refund a payment","status":"held",
        "reason_text":"Asks you each time","created_at":"2026-11-28T19:00:00Z","parameters":{"amount":999900},
        "breaches":[{"outcome":"limit_reached","quantity":"sum(amount)"}],"taf_reason":"Refund €999.00 to the customer",
        "arguments":{"charge":"ch_1"}${moves?.let { ",\"moves\":$it" } ?: ""}}]}""",
    ).exceptions.single(),
  )

  // No `reason_text`, and a breach the phone could word a figure from (a limit in EUR at scale 2): the case where the reason
  // badge would otherwise say "€9,999.00 is over the €40.00 limit", worked out from the parameters.
  private fun heldNoReason(moves: String?) = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"ce_2","subject":"taf_1","action":"create_refund","title":"Refund a payment","status":"held",
        "created_at":"2026-11-28T19:00:00Z","parameters":{"amount":999900},"parameter_units":{"amount":{"unit":"EUR","scale":2}},
        "breaches":[{"outcome":"per_action_exceeded","quantity":"sum(amount)","limit":4000,"unit":"EUR","scale":2}],
        "arguments":{"charge":"ch_1"}${moves?.let { ",\"moves\":$it" } ?: ""}}]}""",
    ).exceptions.single(),
  )

  @Test fun withKiffsMovesTheReasonCarriesNoFigureWorkedOutFromTheParameters() {
    val read = heldNoReason("""{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}""")
    val unread = heldNoReason("""{"read":false}""")
    val nullMoves = heldNoReason("null")
    val none = heldNoReason(null)
    // The fixture does build the parameters' figure, where KIFF sends no `moves` (absent or null).
    assertTrue(none.reason, none.reason.contains("9,999") || none.reason.contains("9999"))
    assertTrue(nullMoves.reason, nullMoves.reason.contains("9,999") || nullMoves.reason.contains("9999"))
    for (call in listOf(read, unread)) assertFalse(call.reason, call.reason.contains("999"))
  }

  @Test fun anAmountKiffReadIsDrawnInKiffsWordsAndSaidWithItsLabel() {
    val call = held("""{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}""")
    assertEquals("€20.00", call.moves?.text)
    draw(call)
    compose.onNodeWithTag("held-amount").assertContentDescriptionEquals("Amount: €20.00")
  }

  @Test fun anAmountKiffCouldntReadIsSaidNeverOneWorkedOutOnThePhone() {
    val call = held("""{"read":false}""")
    draw(call)
    compose.onAllNodesWithTag("held-amount").assertCountEquals(0)
    compose.onNodeWithTag("held-amount-unread").assertTextEquals(bot.tafs.app.model.Words.NeedsYou.movesUnread)
  }

  @Test fun noMovesDrawsTheAmountAsBefore() {
    val call = held(null)
    assertNull(call.moves)
    draw(call)
    compose.onAllNodesWithTag("held-amount").assertCountEquals(1)
  }

  // KIFF's shape only: a `moves` that's there in any other shape reads as KIFF couldn't read it, so the card says so and never
  // draws the figure worked out from the parameters, the one `moves` replaces.
  @Test fun movesNotInKiffsShapeReadsAsUnreadNeverTheFigure() {
    for (bad in listOf(
      """{"read":true,"minor":2000,"currency":"EUR","scale":2}""",
      """{"read":true,"minor":2000,"currency":"eur","scale":2,"text":"€20.00"}""",
      """{"read":true,"minor":"2000","currency":"EUR","scale":2,"text":"€20.00"}""",
      """{"read":true,"minor":2000,"currency":"EUR","scale":-1,"text":"€20.00"}""",
      """{"read":"yes"}""",
      """["€20.00"]""",
      """{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"\u202E\u200F"}""",
      """"€20.00"""",
      "2000",
      "{}",
    )) assertEquals(bad, HeldMoves(false), held(bad).moves)
    // Direction characters are taken out of KIFF's amount, as from every line the person signs from.
    assertEquals("€20.00", held("""{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"\u202E€20.00"}""").moves?.text)
    assertEquals(false, held("""{"read":false}""").moves?.read)
  }

  // Your brief's decision on a held money call carries the same `moves` (tafs cloud copies KIFF's): "Amount: …" above its answers
  // when KIFF read it, KIFF's unread line when it couldn't, nothing on any other decision. Never a figure from the question.
  private fun decision(moves: String?) = bot.tafs.app.kiff.Brief.parse(
    """{"at":"2026-11-28T19:00:00Z","decisions":[{"id":"d1","question":"Refund €999.00 to Ben?","answers":[{"words":"Approve once","answer":"approve"}]${moves?.let { ",\"moves\":$it" } ?: ""}}]}""",
  ).decisions.single()

  @Test fun aBriefDecisionSaysKiffsAmountAboveItsAnswers() {
    val d = decision("""{"read":true,"minor":2000,"currency":"EUR","scale":2,"text":"€20.00"}""")
    assertEquals("€20.00", d.moves?.text)
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { bot.tafs.app.views.DecisionMoves(d.moves!!) } }
    compose.onNodeWithTag("decision-amount").assertTextEquals(bot.tafs.app.model.Words.NeedsYou.moves("€20.00"))
  }

  @Test fun aBriefDecisionKiffCouldntReadSaysSo() {
    val d = decision("""{"read":false}""")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { bot.tafs.app.views.DecisionMoves(d.moves!!) } }
    compose.onAllNodesWithTag("decision-amount").assertCountEquals(0)
    compose.onNodeWithTag("decision-amount-unread").assertTextEquals(bot.tafs.app.model.Words.NeedsYou.movesUnread)
  }

  @Test fun aBriefDecisionWithNoMovesHasNoneAndABadOneSaysKiffCouldntRead() {
    assertNull(decision(null).moves)
    assertNull(decision("null").moves)
    assertEquals(HeldMoves(false), decision(""""€20.00"""").moves)
    assertEquals(HeldMoves(false), decision("""{"read":true,"text":"€20.00"}""").moves)
  }

  @Test fun aMovesInAnotherShapeDrawsTheUnreadLineAndNoFigure() {
    val call = held("""{"read":true,"minor":2000,"currency":"eur","scale":2,"text":"€20.00"}""")
    draw(call)
    compose.onAllNodesWithTag("held-amount").assertCountEquals(0)
    compose.onNodeWithTag("held-amount-unread").assertTextEquals(bot.tafs.app.model.Words.NeedsYou.movesUnread)
  }

  @Test fun aNullMovesIsAnOlderKiffAndTheCardIsAsBefore() {
    assertNull(held("null").moves)
  }
}
