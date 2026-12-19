package bot.tafs.app

import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.kiff.servesRows
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.CONFIRM_NO_RULES
import bot.tafs.app.views.CONFIRM_RULES_TRY_AGAIN
import androidx.compose.ui.test.performClick
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachCard
import bot.tafs.app.views.NOTICE_TEXT
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A rules notice and the confirm that agrees to it (docs/coach.md; tafs cloud's shape, 30 Nov): the notice's `text` is every
 * rule with where it's kept, and it's what's drawn (`lines` and `rules` are data for tafs cloud's checks). A confirm that agrees
 * to rules offers its options only under that notice, drawn with its text: the S23 and a OnePlus, 30 Nov, showed "Do you agree
 * to these rules?" with no rules above it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class RulesNoticeTest {
  @get:Rule val compose = createComposeRule()

  @Before fun phone() {
    RuntimeEnvironment.setQualifiers("en-w393dp-h852dp-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  /** A rules notice in tafs cloud's shape: every rule in `text`, one a line; `lines` and `rules` beside it as data. */
  private val rulesText = "Pay a checkout: every purchase asks you first. At most 5 EUR a purchase and 15 EUR a day in total. At most 3 purchases a day (in its instructions)."
  private val notice = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
    {"type":"notice","id":"rules-1","title":"Your rules","text":"$rulesText","lines":[
      {"text":"At most 5 EUR a purchase and 15 EUR a day in total","kept":"card"},
      {"text":"At most 3 purchases a day","kept":"instructions"}],
     "rules":[{"tool":"browse_pay","over":"refuse"}]}
  """.trimIndent())
  private val confirm = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
    {"type":"confirm","id":"agree-1","text":"Do you agree to these rules?","agrees":"rules-1",
     "options":[{"value":"agree","label":"Agree"},{"value":"change","label":"Change something"}]}
  """.trimIndent())

  private fun shown(c: SetupComponent, session: String = "s1", at: String = "03:22") = ShownComponent(Instant.parse("2026-11-30T$at:00Z"), session, "r1", c)
  private val actions = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {})

  /**
   * A rules notice served with KIFF's rows (docs/coach.md, "The notice's rows"; tafs cloud's shape at the seat): a one-line
   * lead-in over two rules, KIFF's title, a Card under each rule, and the money lookup's Card under none.
   */
  private fun rowsNotice(extra: String = ""","rows_digest":"d1"""") = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
    {"type":"notice","id":"rules-1","title":"Your rules","text":"Here's what Refunds may do.",
     "rules":[{"tool":"list_charges","title":"Reading charges"},{"tool":"create_refund","title":"Refunds"}],
     "card_title":"Refunds",
     "cards":[{"id":"c-read","rule":0,"lines":["May read your charges"],"kiff_only":true},
              {"id":"c-refund","rule":1,"lines":["May refund up to 5.00 EUR a call","Past that it's refused"]},
              {"id":"c-lookup","lines":["May look up a charge to refund it"]}]$extra}
  """.trimIndent())

  /** Every Card's lines are drawn, each under its rule's title, and the Card under no rule after the rules. */
  @Test fun aNoticeWithKiffsRowsDrawsEveryCardUnderItsRule() {
    compose.setContent { TafsTheme { CoachCard(shown(rowsNotice()), AppState(), actions) } }
    compose.onNodeWithText("Here's what Refunds may do.").assertIsDisplayed()
    compose.onNodeWithTag(bot.tafs.app.views.NOTICE_CARD_TITLE).assertIsDisplayed()
    val titles = compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_RULE_TITLE).fetchSemanticsNodes()
      .map { it.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString() }
    assertEquals(listOf("Reading charges", "Refunds"), titles)
    val rows = compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_ROW).fetchSemanticsNodes()
      .map { it.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString() }
    assertEquals(listOf("May read your charges", "May refund up to 5.00 EUR a call", "Past that it's refused", "May look up a charge to refund it"), rows)
  }

  /**
   * KIFF's and the rule's words are drawn as served words are (KiffMapping.visible, shownLines): a direction mark is never drawn,
   * and a line or title left empty by that is dropped, as on the iPhone.
   */
  @Test fun aNoticesRowsAreDrawnWithoutDirectionMarksAndNoLineLeftEmpty() {
    val notice = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rows_digest":"d1",
       "rules":[{"tool":"list_charges","title":"Reading\u202E charges"},{"tool":"create_refund","title":"\u200F"}],
       "card_title":"\u2066\u2069",
       "cards":[{"id":"c-read","rule":0,"lines":["May read\u202E your charges","\u200E"]},{"id":"c-refund","rule":1,"lines":["May re\u200Bfund"]}]}
    """.trimIndent())
    compose.setContent { TafsTheme { CoachCard(shown(notice), AppState(), actions) } }
    val text = { tag: String -> compose.onAllNodesWithTag(tag).fetchSemanticsNodes().map { it.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString() } }
    assertEquals(listOf("Reading charges"), text(bot.tafs.app.views.NOTICE_RULE_TITLE))
    assertEquals(listOf("May read your charges", "May refund"), text(bot.tafs.app.views.NOTICE_ROW))
    assertEquals(0, compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_CARD_TITLE).fetchSemanticsNodes().size)
  }

  /** Rows served on a notice with no rules list aren't a rules notice's: none is drawn, only its text. */
  @Test fun rowsOnANoticeWithNoRulesAreNotDrawn() {
    val notice = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"n-1","text":"A note.","card_title":"Refunds","rows_digest":"d1","cards":[{"id":"c1","lines":["Coach's own line"]}]}
    """.trimIndent())
    compose.setContent { TafsTheme { CoachCard(shown(notice), AppState(), actions) } }
    compose.onNodeWithText("A note.").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_ROW).fetchSemanticsNodes().size)
    assertEquals(0, compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_CARD_TITLE).fetchSemanticsNodes().size)
  }

  /**
   * KIFF couldn't word the Cards (`lines_error`), or the rows came with no digest, or a Card with no line once drawn: no row and
   * no title is drawn as KIFF's, only the lead-in, as on the iPhone and the Mac. A `lines_error` of any value holds them back.
   */
  @Test fun aNoticeWhoseLinesKiffCouldntWordDrawsNoCardTitle() {
    // A Card whose only line draws nothing: no rows either.
    val blank = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rows_digest":"d1","rules":[{"tool":"x","title":"X"}],
       "cards":[{"id":"c1","rule":0,"lines":["May read"]},{"id":"c2","rule":0,"lines":["\u200E"]}]}
    """.trimIndent())
    // A Card whose only line is characters that draw nothing (table B's hidden set), as the iPhone's and the Mac's: no rows.
    val zeroWidth = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rows_digest":"d1","rules":[{"tool":"x","title":"X"}],
       "cards":[{"id":"c1","rule":0,"lines":["May read"]},{"id":"c2","rule":0,"lines":["\u200B\u2060\uFEFF \u00AD"]}]}
    """.trimIndent())
    // B2i: a Card whose only line is the other characters tafs cloud counts as drawing nothing (a Hangul filler, the blank braille
    // cell, a variation selector): no rows, so no Agree can stand on it.
    val filler = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rows_digest":"d1","rules":[{"tool":"x","title":"X"}],
       "cards":[{"id":"c1","rule":0,"lines":["May read"]},{"id":"c2","rule":0,"lines":["\u3164\u2800 \uFE0F\uFFA0"]}]}
    """.trimIndent())
    org.junit.Assert.assertFalse(filler.servesRows())
    val notices = listOf(""","rows_digest":"d1","lines_error":"KIFF couldn't word one Card"""", ""","rows_digest":"d1","lines_error":""""",
      "", ""","rows_digest":"  """").map { it to rowsNotice(it) } + ("a blank Card" to blank) + ("a zero-width Card" to zeroWidth) +
      ("a Card of B2i's blank characters" to filler)
    val showing = androidx.compose.runtime.mutableStateOf(notices.first().second)
    compose.setContent { TafsTheme { CoachCard(shown(showing.value), AppState(), actions) } }
    for ((name, n) in notices) {
      showing.value = n
      compose.waitForIdle()
      compose.onNodeWithText("Here's what Refunds may do.").assertIsDisplayed()
      assertEquals(name, 0, compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_CARD_TITLE).fetchSemanticsNodes().size)
      assertEquals(name, 0, compose.onAllNodesWithTag(bot.tafs.app.views.NOTICE_ROW).fetchSemanticsNodes().size)
    }
  }


  /**
   * Over KIFF's rows, whether Agree is offered is tafs cloud's answer (`agreeable`): the app draws the rows either way and never
   * judges the notice or its rows itself (no copy of the rule here). tafs cloud checks the rows at the answer (`rows_digest`).
   */
  private fun overRows(agreeable: Boolean) {
    val thread = listOf(shown(rowsNotice()), shown(confirm.copy(agreeable = agreeable), at = "03:25"))
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { thread.forEach { CoachCard(it, AppState(coachComponents = thread), actions) } } } }
    compose.onNodeWithText("May refund up to 5.00 EUR a call").assertIsDisplayed()
    assertEquals("agreeable=$agreeable", if (agreeable) 1 else 0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  @Test fun overKiffsRowsTafsCloudTakingItOffersAgree() = overRows(true)

  /**
   * A notice served as before (no rows of KIFF's): its rows are still counted here, beside tafs cloud's `agreeable`, and a row of
   * only characters that draw nothing (U+200B) is no row, so Agree isn't offered over it, until tafs cloud counts the same way.
   */
  @Test fun aNoticeWhoseOnlyRowDrawsNothingOffersNoAgreeEvenWhereAgreeableSaysYes() {
    fun plain(text: String) = KiffClient.json.decodeFromString(SetupComponent.serializer(),
      """{"type":"notice","id":"rules-1","text":"$text","rules":[{"tool":"browse_pay","over":"refuse"}]}""")
    val thread = androidx.compose.runtime.mutableStateOf(listOf(shown(plain("\\u200B\\u2060")), shown(confirm.copy(agreeable = true), at = "03:25")))
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { thread.value.forEach { CoachCard(it, AppState(coachComponents = thread.value), actions) } } } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText("Change something").assertIsDisplayed()
    thread.value = listOf(shown(plain("Pay a checkout: up to 5 EUR")), shown(confirm.copy(agreeable = true), at = "03:25"))
    compose.waitForIdle()
    assertEquals(1, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
  }

  /**
   * Agree follows the rows: over a notice served with rows that aren't drawn (no digest, a Card that draws nothing, no rules list),
   * no Agree, even where tafs cloud's `agreeable` says yes, as the iPhone's `drawn && agreeable`. The way out stays.
   */
  @Test fun agreeStandsOnlyOnRowsDrawn() {
    val zeroWidth = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rows_digest":"d1","rules":[{"tool":"x","title":"X"}],
       "cards":[{"id":"c1","rule":0,"lines":["\u200B"]}]}
    """.trimIndent())
    val noRules = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rows_digest":"d1","cards":[{"id":"c1","lines":["May read"]}]}
    """.trimIndent())
    val held = listOf(rowsNotice(""), zeroWidth, noRules)
    val thread = androidx.compose.runtime.mutableStateOf(listOf(shown(held[0]), shown(confirm.copy(agreeable = true), at = "03:25")))
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { thread.value.forEach { CoachCard(it, AppState(coachComponents = thread.value), actions) } } } }
    for (n in held) {
      thread.value = listOf(shown(n), shown(confirm.copy(agreeable = true), at = "03:25"))
      compose.waitForIdle()
      assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
      compose.onNodeWithText("Change something").assertIsDisplayed()
    }
    // Drawn: Agree.
    thread.value = listOf(shown(rowsNotice()), shown(confirm.copy(agreeable = true), at = "03:25"))
    compose.waitForIdle()
    assertEquals(1, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
  }

  /**
   * The Agree goes with the digest of the rows drawn when it was tapped (CoachActions.agree), read with the drawing, never the
   * thread as AppModel reads it at the send. Over a notice served with no rows, it carries none, and other answers go as before.
   */
  @Test fun anAgreeCarriesTheDigestOfTheRowsDrawn() {
    val sent = mutableListOf<Pair<String, String?>>()
    val answered = mutableListOf<String>()
    val acts = CoachActions(answer = { _, _, v -> answered += v }, agree = { id, d -> sent += id to d }, approve = { _, _, _ -> }, cancelSignIn = {})
    val drawnThread = listOf(shown(rowsNotice(""","rows_digest":"d-drawn"""")), shown(confirm.copy(agreeable = true), at = "03:25"))
    val thread = androidx.compose.runtime.mutableStateOf(drawnThread)
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { thread.value.forEach { CoachCard(it, AppState(coachComponents = thread.value), acts) } } } }
    compose.onNodeWithText("Agree").performClick()
    compose.onNodeWithText("Change something").performClick()
    assertEquals(listOf("agree-1" to "d-drawn"), sent)
    assertEquals(listOf("change"), answered)
    // A notice served as before, with no rows (the switch off): the Agree names none.
    sent.clear()
    val plain = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","text":"Reads charges.","rules":[{"tool":"list_charges","title":"Reading charges"}]}
    """.trimIndent())
    thread.value = listOf(shown(plain), shown(confirm.copy(agreeable = true), at = "03:25"))
    compose.waitForIdle()
    compose.onNodeWithText("Agree").performClick()
    assertEquals(listOf<Pair<String, String?>>("agree-1" to null), sent)
  }

  @Test fun overKiffsRowsTafsCloudRefusingItOffersNoAgreeButDrawsTheRows() = overRows(false)

  /**
   * A notice tafs cloud served with `lines_error` has no rows (no `cards`, no `rows_digest`), and tafs cloud answers any Agree on it
   * with 409 `rows_none` ("with one, the apps show no Agree"). So its confirm offers no Agree, even where `agreeable` says true,
   * and keeps the way out. Fails when Agree is offered from `agreeable` alone again (plant: drop the `linesError` check).
   */
  @Test fun aNoticeServedWithNoRowsOffersNoAgreeEvenWhereAgreeableSaysYes() {
    val unbuilt = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"notice","id":"rules-1","title":"Your rules","text":"Here's what Refunds may do.",
       "rules":[{"tool":"create_refund","title":"Refunds"}],"lines_error":"money_unbuilt"}
    """.trimIndent())
    val thread = listOf(shown(unbuilt), shown(confirm.copy(agreeable = true), at = "03:25"))
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { thread.forEach { CoachCard(it, AppState(coachComponents = thread), actions) } } } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  /**
   * The notice an Agree answers (`agreedNotice`), whose `rows_digest` it sends: the one its confirm names, in the confirm's own
   * chat, the latest shown at or before the confirm. Never one from another chat, nor one shown after it. Fails when the pick
   * changes (plant: `lastOrNull` to `firstOrNull`, or the session check dropped).
   */
  @Test fun anAgreeAnswersTheLatestNoticeItNamesInItsOwnChatShownBeforeIt() {
    val earlier = shown(rowsNotice(""","rows_digest":"d-earlier""""), at = "03:20")
    val named = shown(rowsNotice(""","rows_digest":"d-named""""), at = "03:22")
    val otherChat = shown(rowsNotice(""","rows_digest":"d-other""""), session = "s2", at = "03:24")
    val c = shown(confirm.copy(agreeable = true), at = "03:25")
    val later = shown(rowsNotice(""","rows_digest":"d-later""""), at = "03:26")
    val thread = listOf(earlier, named, otherChat, c, later)
    assertEquals("d-named", bot.tafs.app.kiff.agreedNotice(c, thread)?.component?.rowsDigest)
    assertEquals(null, bot.tafs.app.kiff.agreedNotice(shown(confirm.copy(agrees = null), at = "03:25"), thread))
    assertEquals(null, bot.tafs.app.kiff.agreedNotice(shown(confirm, session = "s3", at = "03:25"), thread))
  }

  @Test fun theNoticeDrawsItsTextWithEveryRule() {
    compose.setContent { TafsTheme { CoachCard(shown(notice), AppState(), actions) } }
    compose.onNodeWithTag(NOTICE_TEXT).assertIsDisplayed()
    compose.onNodeWithText(rulesText).assertIsDisplayed()
    // Its lines are data, never drawn on their own (they lack the endings the text carries).
    assertEquals(0, compose.onAllNodesWithText("At most 3 purchases a day").fetchSemanticsNodes().size)
  }

  /**
   * Agree is the person's own (docs/drive.md, "Coach never confirms"): every answer on the card carries the confirm mark, so a
   * driven touch on it is refused before it's dispatched, and Coach never agrees to its own rules.
   */
  @Test fun everyAnswerOnTheRulesCardIsThePersonsOwn() {
    val cards = listOf(shown(notice), shown(confirm.copy(agreeable = true), at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(cards[1], AppState(coachComponents = cards), actions) } }
    val confirms = androidx.compose.ui.test.SemanticsMatcher.expectValue(bot.tafs.app.drive.DriveConfirms, true)
    for (value in listOf("agree", "change")) compose.onNodeWithTag(bot.tafs.app.views.confirmOptionTag(value)).assert(confirms)
  }

  /** Row 12: an option whose label shows nothing once drawn (only U+200B) is no button, so nothing is agreed to under a blank. */
  @Test fun anOptionWhoseLabelDrawsNothingIsNoButton() {
    val blank = KiffClient.json.decodeFromString(SetupComponent.serializer(), """
      {"type":"confirm","id":"agree-1","text":"Do you agree to these rules?","agrees":"rules-1",
       "options":[{"value":"agree","label":"\u200B"},{"value":"change","label":"Change something"}]}
    """.trimIndent())
    val thread = listOf(shown(notice), shown(blank, at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), actions) } }
    compose.onNodeWithText("Change something").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(bot.tafs.app.views.confirmOptionTag("agree")).fetchSemanticsNodes().size)
  }

  /** tafs cloud's answer on the confirm (`agreeable`), as it serves it: the app draws it, it never works it out. */
  private fun served(agreeable: Boolean?, c: SetupComponent = confirm) = c.copy(agreeable = agreeable)

  @Test fun aConfirmWhoseAgreeTafsCloudTakesOffersAgree() {
    val thread = listOf(shown(notice), shown(served(true), at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), actions) } }
    compose.onNodeWithText("Agree").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_NO_RULES).fetchSemanticsNodes().size)
  }

  @Test fun aConfirmWhoseAgreeTafsCloudWouldRefuseOffersNoAgreeButKeepsTheWayOut() {
    // Even under a notice drawn here: tafs cloud's answer decides, never the app's reading of the thread.
    val thread = listOf(shown(notice), shown(served(false), at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), actions) } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithTag(CONFIRM_NO_RULES).assertIsDisplayed()
    // The rules are drawn above it, so they can't be agreed to yet; never "they weren't shown". Fails when the line ignores
    // whether the notice is drawn (plant: always `rulesNotShown`).
    compose.onNodeWithText(Words.Coach.rulesNotAgreeable).assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithText(Words.Coach.rulesNotShown).fetchSemanticsNodes().size)
    // A taf's own chat has no read of the thread to offer: no Try again there.
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_RULES_TRY_AGAIN).fetchSemanticsNodes().size)
    // "Change something" agrees to nothing: it stays, the owner's way out of rules that didn't come through.
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  /**
   * Coach's chat reads its thread again: Try again, under the line, so Agree shows once tafs cloud takes it. It says the rules
   * didn't come through, never "nothing to agree to" beside a working Agree.
   */
  @Test fun inCoachsChatTheHeldBackConfirmOffersTryAgainWhichReadsTheThreadAgain() {
    var reads = 0
    val thread = listOf(shown(served(false)))
    compose.setContent { TafsTheme { CoachCard(thread[0], AppState(coachComponents = thread), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = { reads++ })) } }
    compose.onNodeWithText(Words.Coach.rulesNotShown).assertIsDisplayed()
    compose.onNodeWithTag(CONFIRM_RULES_TRY_AGAIN).assertIsDisplayed().performClick()
    assertEquals(1, reads)
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  /**
   * tafs cloud's `agreeable` reads the notice in its own record of the chat. A confirm that agrees to a notice this phone doesn't
   * hold (its read behind, paged, or the id not matching) offers no Agree even where `agreeable` says true, and says the rules
   * didn't come through, so an Agree is never offered over rules this phone never drew. Fails when Agree follows `agreeable` alone
   * (plant: drop `c.agrees == null || notice != null`).
   */
  @Test fun aConfirmWhoseNoticeThisPhoneDoesntHoldOffersNoAgreeWhatAgreeableSays() {
    val thread = listOf(shown(served(true)))
    compose.setContent { TafsTheme { CoachCard(thread[0], AppState(coachComponents = thread), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = {})) } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText(Words.Coach.rulesNotShown).assertIsDisplayed()
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  @Test fun aConfirmTafsCloudTakesSaysNothingOfMissingRules() {
    val thread = listOf(shown(notice), shown(served(true), at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = {})) } }
    compose.onNodeWithText("Agree").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithText(Words.Coach.rulesNotShown).fetchSemanticsNodes().size)
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_RULES_TRY_AGAIN).fetchSemanticsNodes().size)
  }

  /** A confirm that offers no Agree hides nothing, so it says nothing: its options as they come. */
  @Test fun aConfirmThatOffersNoAgreeSaysNothingOfMissingRules() {
    val noAgree = shown(confirm.copy(options = listOf(bot.tafs.app.kiff.SetupOption("change", "Change something"))))
    compose.setContent { TafsTheme { CoachCard(noAgree, AppState(coachComponents = listOf(noAgree)), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = {})) } }
    compose.onNodeWithText("Change something").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_NO_RULES).fetchSemanticsNodes().size)
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_RULES_TRY_AGAIN).fetchSemanticsNodes().size)
  }

  /**
   * With no answer from tafs cloud (one from before it serves `agreeable`), an Agree is never offered: not on a confirm that
   * agrees to rules, even under its notice, and not on one that offers `agree` and names no notice. A confirm that agrees to
   * nothing and offers no Agree is offered as it comes.
   */
  private fun noAnswerOffersNoAgree(c: SetupComponent) {
    val thread = listOf(shown(notice), shown(served(null, c), at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), actions) } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  @Test fun withNoAnswerFromTafsCloudARulesConfirmOffersNoAgreeEvenUnderItsNotice() = noAnswerOffersNoAgree(confirm)

  @Test fun withNoAnswerFromTafsCloudAnAgreeThatNamesNoNoticeIsNotOffered() = noAnswerOffersNoAgree(confirm.copy(agrees = null))

  @Test fun withNoAnswerFromTafsCloudAConfirmThatAgreesToNothingIsOfferedAsItComes() {
    val plain = shown(served(null, confirm.copy(agrees = null, options = listOf(bot.tafs.app.kiff.SetupOption("yes", "Yes")))), at = "03:25")
    compose.setContent { TafsTheme { CoachCard(plain, AppState(coachComponents = listOf(plain)), actions) } }
    compose.onNodeWithText("Yes").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_NO_RULES).fetchSemanticsNodes().size)
  }

  /** The served answer reads under its own name only. */
  @Test fun theAnswerIsReadFromTafsCloudsAgreeable() {
    fun read(json: String) = KiffClient.json.decodeFromString(SetupComponent.serializer(), json).agreeable
    assertEquals(true, read("""{"type":"confirm","id":"a","agreeable":true}"""))
    assertEquals(false, read("""{"type":"confirm","id":"a","agreeable":false}"""))
    assertEquals(null, read("""{"type":"confirm","id":"a"}"""))
  }

  /**
   * A notice Coach shows again under the same id with other words moves to its new time, right above the confirm that agrees
   * to it (30 Nov: the new rules were drawn at the first notice's time, far above, and the confirm stood alone).
   */
  @Test fun aNoticeShownAgainWithOtherWordsIsDrawnAtItsNewTime() {
    val first = shown(notice.copy(text = "At most 5 EUR a purchase."), at = "02:40")
    val again = shown(notice, at = "03:22")
    val folded = bot.tafs.app.model.CoachWords.fold(listOf(first, again))
    assertEquals(1, folded.size)
    assertEquals(again.firstAt, folded.single().firstAt)
    assertEquals(rulesText, folded.single().component.text)
    // The same notice again, unchanged, stays where it first appeared; and a card of another kind keeps its first time.
    assertEquals(first.firstAt, bot.tafs.app.model.CoachWords.fold(listOf(first, shown(first.component, at = "03:22"))).single().firstAt)
    val approval = shown(confirm.copy(type = "approval", id = "approval-card-1", agrees = null, options = null), at = "02:40")
    assertEquals(approval.firstAt, bot.tafs.app.model.CoachWords.fold(listOf(approval, shown(approval.component.copy(text = "Other"), at = "03:22"))).single().firstAt)
  }

  /**
   * The retry's path: the first agree-1 answered "Change something", then Coach shows the rules and agree-1 again. The second
   * agree-1 is a new showing, at its new time with no answer, so its Agree is there to tap under the new rules.
   */
  @Test fun aConfirmAnsweredThenShownAgainIsAskedAgainAtItsNewTime() {
    val answered = shown(confirm, at = "03:25").copy(answer = bot.tafs.app.kiff.CardAnswer(words = "Change something"))
    val again = shown(confirm, at = "03:54")
    val folded = bot.tafs.app.model.CoachWords.fold(listOf(answered, again)).single()
    assertEquals(again.firstAt, folded.firstAt)
    assertEquals(null, folded.answer)
    // The same card read again at its own time stays where it was, with its answer.
    val same = bot.tafs.app.model.CoachWords.fold(listOf(answered, answered)).single()
    assertEquals(answered.firstAt, same.firstAt)
    assertEquals("Change something", same.answer?.words)
    // Shown again unanswered before the owner tapped (Coach redrafted the rules): it moves too, under the rules shown again.
    val unanswered = shown(confirm, at = "03:25")
    val redrafted = bot.tafs.app.model.CoachWords.fold(listOf(shown(notice, at = "03:22"), unanswered, shown(notice.copy(text = rulesText + " "), at = "03:54"), shown(confirm, at = "03:55")))
    val c = redrafted.single { it.component.type == "confirm" }
    assertEquals(Instant.parse("2026-11-30T03:55:00Z"), c.firstAt)
  }
}
