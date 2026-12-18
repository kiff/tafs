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
import bot.tafs.app.kiff.agreedNoticeShown
import bot.tafs.app.kiff.rulesShownWhole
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
import org.junit.Assert.assertFalse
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
   * Over KIFF's rows, Agree stands on the rows, not on the text's row count (one lead-in line over two rules). Fails when the rows
   * are judged as text rows (plant: the `servesRows()` branch of `rulesShownWhole` removed).
   */
  @Test fun overKiffsRowsAgreeStandsOnTheRowsNotTheText() {
    assertTrue(rowsNotice().rulesShownWhole())
    val thread = listOf(shown(rowsNotice()), shown(confirm, at = "03:25"))
    assertTrue(agreedNoticeShown(thread[1], thread))
  }

  /** No Agree over a notice with no rows to agree to: a `lines_error`, no digest, no Cards, or a Card with no line. */
  @Test fun noAgreeOverANoticeWithNoRowsToAgreeTo() {
    val held = listOf(
      ""","lines_error":"no_grants"""",
      "",
      ""","rows_digest":"d1","lines_error":"preview"""",
    ).map { rowsNotice(it) } +
      KiffClient.json.decodeFromString(SetupComponent.serializer(), """{"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rules":[],"cards":[],"rows_digest":"d1"}""") +
      KiffClient.json.decodeFromString(SetupComponent.serializer(), """{"type":"notice","id":"rules-1","text":"Here's what Refunds may do.","rules":[],"cards":[{"id":"c","lines":[" "]}],"rows_digest":"d1"}""") +
      KiffClient.json.decodeFromString(SetupComponent.serializer(), """{"type":"notice","id":"rules-1","text":"One.\nTwo.\nThree.","rules":[{"tool":"a"}],"lines_error":"money_unbuilt"}""")
    for (n in held) {
      val thread = listOf(shown(n), shown(confirm, at = "03:25"))
      assertFalse(n.toString(), agreedNoticeShown(thread[1], thread))
    }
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
    val cards = listOf(shown(notice), shown(confirm, at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(cards[1], AppState(coachComponents = cards), actions) } }
    val confirms = androidx.compose.ui.test.SemanticsMatcher.expectValue(bot.tafs.app.drive.DriveConfirms, true)
    for (value in listOf("agree", "change")) compose.onNodeWithTag(bot.tafs.app.views.confirmOptionTag(value)).assert(confirms)
  }

  @Test fun theConfirmOffersAgreeOnlyOnceItsNoticeShowsTheRules() {
    val thread = listOf(shown(notice), shown(confirm, at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), actions) } }
    compose.onNodeWithText("Agree").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_NO_RULES).fetchSemanticsNodes().size)
  }

  @Test fun withoutItsNoticeTheConfirmOffersNoAgreeButKeepsTheWayOut() {
    val thread = listOf(shown(confirm))
    compose.setContent { TafsTheme { CoachCard(thread[0], AppState(coachComponents = thread), actions) } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithTag(CONFIRM_NO_RULES).assertIsDisplayed()
    compose.onNodeWithText(Words.Coach.rulesNotShown).assertIsDisplayed()
    // A taf's own chat has no read of the thread to offer: no Try again there.
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_RULES_TRY_AGAIN).fetchSemanticsNodes().size)
    // "Change something" agrees to nothing: it stays, the owner's way out of rules that didn't come through.
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  /**
   * Coach's chat reads its thread again: Try again, under the line, so Agree shows under the notice if it arrives. It says the
   * rules didn't come through, never "nothing to agree to" beside a working Agree.
   */
  @Test fun inCoachsChatTheHeldBackConfirmOffersTryAgainWhichReadsTheThreadAgain() {
    var reads = 0
    val thread = listOf(shown(confirm))
    compose.setContent { TafsTheme { CoachCard(thread[0], AppState(coachComponents = thread), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = { reads++ })) } }
    compose.onNodeWithText(Words.Coach.rulesNotShown).assertIsDisplayed()
    compose.onNodeWithTag(CONFIRM_RULES_TRY_AGAIN).assertIsDisplayed().performClick()
    assertEquals(1, reads)
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  @Test fun underItsNoticeTheConfirmSaysNothingOfMissingRules() {
    val thread = listOf(shown(notice), shown(confirm, at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = {})) } }
    compose.onNodeWithText("Agree").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithText(Words.Coach.rulesNotShown).fetchSemanticsNodes().size)
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_RULES_TRY_AGAIN).fetchSemanticsNodes().size)
  }

  /** A confirm that names a notice it doesn't have but offers no Agree hides nothing, so it says nothing: its options as they come. */
  @Test fun aConfirmThatOffersNoAgreeSaysNothingOfMissingRules() {
    val noAgree = shown(confirm.copy(options = listOf(bot.tafs.app.kiff.SetupOption("change", "Change something"))))
    compose.setContent { TafsTheme { CoachCard(noAgree, AppState(coachComponents = listOf(noAgree)), CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, rereadThread = {})) } }
    compose.onNodeWithText("Change something").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_NO_RULES).fetchSemanticsNodes().size)
    assertEquals(0, compose.onAllNodesWithTag(CONFIRM_RULES_TRY_AGAIN).fetchSemanticsNodes().size)
  }

  @Test fun onlyTheNewestCardWithThatIdAboveTheConfirmCountsAndOnlyWithItsRules() {
    val c = shown(confirm, at = "03:25")
    val bare = notice.copy(text = null)
    assertTrue("its notice above it", agreedNoticeShown(c, listOf(shown(notice), c)))
    assertFalse("a title alone isn't rules", agreedNoticeShown(c, listOf(shown(bare), c)))
    assertFalse("another conversation's notice", agreedNoticeShown(c, listOf(shown(notice, session = "s0"), c)))
    assertFalse("another notice", agreedNoticeShown(c, listOf(shown(notice.copy(id = "rules-0")), c)))
    assertFalse("a notice after the confirm", agreedNoticeShown(c, listOf(c, shown(notice, at = "03:26"))))
    assertFalse("an older notice with words under a newer empty one", agreedNoticeShown(c, listOf(shown(notice, at = "02:40"), shown(bare, at = "03:22"), c)))
    assertTrue("an older empty notice under a newer one with words", agreedNoticeShown(c, listOf(shown(bare, at = "02:40"), shown(notice, at = "03:22"), c)))
  }

  /**
   * Agree stands only when the notice draws a row for each of its rules, as tafs cloud checks at Agree (5 Dec: one lead-in row
   * over two rules drew Agree, and tafs cloud refused it).
   */
  @Test fun agreeStandsOnlyWhenTheNoticeHasARowForEachOfItsRules() {
    val c = shown(confirm, at = "03:25")
    val two = """[{"tool":"browse_pay","over":"ask"},{"tool":"door_send","over":"ask"}]"""
    fun with(text: String, rules: String?) = KiffClient.json.decodeFromString(SetupComponent.serializer(),
      """{"type":"notice","id":"rules-1","text":${KiffClient.json.encodeToString(kotlinx.serialization.json.JsonPrimitive(text))}${rules?.let { ",\"rules\":$it" } ?: ""}}""")
    assertFalse("one lead-in row over two rules", agreedNoticeShown(c, listOf(shown(with("Its rules are below.", two)), c)))
    assertTrue("a row for each rule", agreedNoticeShown(c, listOf(shown(with("Buys: asks you each time\nSends mail: asks you each time", two)), c)))
    assertFalse("blank rows don't count", agreedNoticeShown(c, listOf(shown(with("Buys: asks you each time\n  \n", two)), c)))
    assertTrue("a line break with a carriage return still splits", agreedNoticeShown(c, listOf(shown(with("Buys: asks\r\nSends: asks", two)), c)))
    assertFalse("no rules list at all", agreedNoticeShown(c, listOf(shown(with("Buys: asks you each time", null)), c)))
    assertFalse("rules that aren't a list", agreedNoticeShown(c, listOf(shown(with("Buys: asks you each time", "{}")), c)))
    assertTrue("no rules (a taf with no tools) and one row", agreedNoticeShown(c, listOf(shown(with("This taf has no tools.", "[]")), c)))
  }

  @Test fun underANoticeMissingARuleTheConfirmHoldsAgreeBackAndSaysSo() {
    val short = notice.copy(rules = KiffClient.json.parseToJsonElement("""[{"tool":"a"},{"tool":"b"}]"""))
    val thread = listOf(shown(short), shown(confirm, at = "03:25"))
    compose.setContent { TafsTheme { CoachCard(thread[1], AppState(coachComponents = thread), actions) } }
    assertEquals(0, compose.onAllNodesWithText("Agree").fetchSemanticsNodes().size)
    compose.onNodeWithText(Words.Coach.rulesNotShown).assertIsDisplayed()
    compose.onNodeWithText("Change something").assertIsDisplayed()
  }

  /** An Agree is never offered unseen: a confirm that offers `agree` and names no notice isn't offered at all. */
  @Test fun aConfirmThatOffersAgreeButNamesNoNoticeOffersNothing() {
    val unnamed = shown(confirm.copy(agrees = null), at = "03:25")
    assertFalse(agreedNoticeShown(unnamed, listOf(shown(notice), unnamed)))
    // A confirm with no agree among its options, naming nothing, is offered as it comes.
    val plain = shown(confirm.copy(agrees = null, options = listOf(bot.tafs.app.kiff.SetupOption("yes", "Yes"))), at = "03:25")
    assertTrue(agreedNoticeShown(plain, emptyList()))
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
    assertTrue(agreedNoticeShown(c, redrafted))
  }

  @Test fun onATieInTimeTheLaterCardInTheThreadDecides() {
    val c = shown(confirm, at = "03:25")
    val bare = notice.copy(text = null)
    assertFalse(agreedNoticeShown(c, listOf(shown(notice, at = "03:22"), shown(bare, at = "03:22"), c)))
    assertTrue(agreedNoticeShown(c, listOf(shown(bare, at = "03:22"), shown(notice, at = "03:22"), c)))
  }
}
