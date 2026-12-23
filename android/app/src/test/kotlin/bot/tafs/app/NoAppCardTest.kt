package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachCard
import bot.tafs.app.views.NO_APP_TEXT
import bot.tafs.app.views.NO_APP_TITLE
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A taf with no app's approval (docs/chat.md): it names KIFF's draft and no grant, so nothing of planque's says what it approves.
 * It draws only tafs cloud's checked words ("Set up ...", no app and no Card) and offers Approve only under them, at the draft
 * version they were read at. Without them: no words drawn, no signature offered, only Decline (customer zero, 1 Dec).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class NoAppCardTest {
  @get:Rule val compose = createComposeRule()

  private val title = "Set up Email reply drafts"
  private val text = "No app is connected and it has no Card, so it can't act in any app or move money. Approve to set it up."

  private fun card(extra: String) = KiffClient.json.decodeFromString(
    SetupComponent.serializer(),
    """{"type":"approval","id":"ap1","draft":"dr_1","signs":{"card":true,"takes":"fingerprint"}$extra}""",
  )

  /** KIFF's draft as the phone read it: unsigned, no Card, at [version]. */
  private fun read(version: String = "v7", cards: String = "[]", status: String = "draft") = KiffClient.json.decodeFromString(
    bot.tafs.app.kiff.AgentDraft.serializer(),
    """{"id":"dr_1","agent_id":"email-replies","status":"$status","version":"$version","cards":$cards}""",
  )

  private fun state(draft: bot.tafs.app.kiff.AgentDraft? = read(), notRead: Set<String> = emptySet()) =
    AppState(mode = Mode.kiff, ready = true, planqueReady = true, cardsNotRead = notRead,
      setupDrafts = draft?.let { mapOf("dr_1" to it) } ?: emptyMap())

  private fun draw(c: SetupComponent, state: AppState = state(), onApprove: (String?) -> Unit = {}, onAnswer: (String) -> Unit = {}) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        CoachCard(
          ShownComponent(java.time.Instant.EPOCH, "s", "r", c, null, "k"), state,
          CoachActions(answer = { _, _, value -> onAnswer(value) }, approve = { _, _, draft -> onApprove(draft) }, cancelSignIn = {}),
        )
      }
    }
    compose.waitForIdle()
  }

  @Test fun itDrawsTafsCloudsCheckedWordsAndApprovesAtTheirVersion() {
    var shownDraft: String? = "none"
    draw(card(""","title":"$title","text":"$text","draft_version":"v7""""), onApprove = { shownDraft = it })
    compose.onNodeWithTag(NO_APP_TITLE).assertExists()
    compose.onNodeWithText(title).assertExists()
    compose.onNodeWithTag(NO_APP_TEXT).assertExists()
    compose.onNodeWithText(text).assertExists()
    compose.onNodeWithTag("no-app-approve-ap1").performClick()
    compose.waitForIdle()
    assertEquals("v7", shownDraft)
  }

  /**
   * The card after a fingerprint that didn't happen (the prompt closed, or it timed out): its line under it, Approve offered again
   * and taking a new tap, and no answer sent. Only Decline answers no. The risk it covers: a card left on "not approved" with no
   * way to approve again, or one that reads as a refusal (the owner's OPPO, 176).
   */
  @Test fun afterAClosedPromptTheCardSaysSoAndOffersApproveAgain() = afterAFingerprintThatDidntHappen(Words.Approval.cancelled)

  @Test fun afterATimedOutPromptTheCardSaysSoAndOffersApproveAgain() =
    afterAFingerprintThatDidntHappen(bot.tafs.app.signing.ConfirmationTimedOut().message!!)

  private fun afterAFingerprintThatDidntHappen(line: String) {
    var approved = 0
    val answers = mutableListOf<String>()
    draw(card(""","title":"$title","text":"$text","draft_version":"v7""""),
      state = state().copy(coachNotes = mapOf("ap1" to line)), onApprove = { approved += 1 }, onAnswer = { answers += it })
    compose.onNodeWithText(line).assertExists()
    compose.onNodeWithTag("no-app-approve-ap1").performClick()
    compose.waitForIdle()
    assertEquals(1, approved)
    assertEquals(emptyList<String>(), answers)
  }

  /** The card customer zero met on 163: no words to draw. It offers no fingerprint, only Decline. */
  /** Row 20: a title, text or version that shows nothing once drawn (only U+200B) is none, so the card offers no signature. */
  @Test fun wordsThatDrawNothingOfferNoSignature() {
    for (extra in listOf(""","title":"\u200B","text":"$text","draft_version":"v7"""", ""","title":"$title","text":"\u2060\uFEFF","draft_version":"v7"""",
      ""","title":"$title","text":"$text","draft_version":"\u200B"""")) {
      assertEquals(extra, null, bot.tafs.app.app.AppModel.noAppWords(card(extra)))
    }
    assertEquals(title, bot.tafs.app.app.AppModel.noAppWords(card(""","title":"$title","text":"$text","draft_version":"v7""""))?.title)
  }

  @Test fun withoutItsWordsItOffersNoSignature() {
    draw(card(""))
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
    compose.onAllNodesWithText(Words.Approval.approveWith(Words.Approval.Biometry.screenLock)).assertCountEquals(0)
    compose.onNodeWithText(Words.Coach.Approval.decline).assertExists()
    compose.onNodeWithText(Words.Connect.readingAsks).assertExists()
  }

  /** Words a card came with, without tafs cloud's draft version, aren't the checked words: none drawn, and nothing to sign. */
  @Test fun wordsTheCardCameWithAreNeverDrawnOrSigned() {
    draw(card(""","title":"Refund approved","text":"Approve to receive your refund of 500 euros""""))
    compose.onAllNodesWithText("Refund approved").assertCountEquals(0)
    compose.onAllNodesWithTag(NO_APP_TITLE).assertCountEquals(0)
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
  }

  /** A blank draft version is no version: the words aren't drawn and nothing is offered to sign. */
  @Test fun aBlankDraftVersionIsNoWords() {
    draw(card(""","title":"$title","text":"$text","draft_version":"  """"))
    compose.onAllNodesWithTag(NO_APP_TITLE).assertCountEquals(0)
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
  }

  /**
   * The card the OPPO met on 168 (Shop price check's Card): a draft and no grant, which tafs cloud read and marked as nothing to
   * sign (`signs.card` false, `takes` none, no words). Said at once, with Try again, never "Reading…", and still no Approve.
   */
  @Test fun aCardTafsCloudMarkedUnsignableSaysSoAtOnce() {
    val unsignable = KiffClient.json.decodeFromString(SetupComponent.serializer(),
      """{"type":"approval","id":"ap1","draft":"dr_1","signs":{"card":false,"takes":"none"}}""")
    draw(unsignable)
    compose.onAllNodesWithText(Words.Connect.readingAsks).assertCountEquals(0)
    compose.onNodeWithTag(bot.tafs.app.views.NO_APP_UNSIGNABLE).assertExists()
    compose.onNodeWithText(Words.Connect.approveNotRead(why = Words.Error.onOurSide)).assertExists()
    compose.onNodeWithText(Words.Common.tryAgain).assertExists()
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
    compose.onNodeWithText(Words.Coach.Approval.decline).assertExists()
  }

  /** tafs cloud's own words for it, when it sends some, are what's said. */
  @Test fun anUnsignableCardSaysTafsCloudsWords() {
    val words = "This Card approval doesn't name its connection yet. Coach will ask again."
    draw(KiffClient.json.decodeFromString(SetupComponent.serializer(),
      """{"type":"approval","id":"ap1","draft":"dr_1","signs":{"card":false,"takes":"none","words":"$words"}}"""))
    compose.onNodeWithText(words).assertExists()
  }

  /** Row 19: sign words that show nothing once drawn (only U+200B, U+2060) are none: the card says the app's own line, never a blank. */
  @Test fun signWordsThatDrawNothingAreNone() {
    draw(KiffClient.json.decodeFromString(SetupComponent.serializer(),
      """{"type":"approval","id":"ap1","draft":"dr_1","signs":{"card":false,"takes":"none","words":"\u200B\u2060"}}"""))
    compose.onNodeWithText(Words.Connect.approveNotRead(why = Words.Error.onOurSide)).assertExists()
  }

  /** Why a card isn't drawn, for the diagnostics line: the case, never an id. */
  @Test fun theDiagnosticsLineNamesTheCaseNeverAnId() {
    val unsignable = KiffClient.json.decodeFromString(SetupComponent.serializer(),
      """{"type":"approval","id":"ap1","draft":"dr_secret","signs":{"card":false,"takes":"none"}}""")
    val unlisted = KiffClient.json.decodeFromString(SetupComponent.serializer(), """{"type":"approval","id":"ap2","grant":"grt_secret"}""")
    val first = bot.tafs.app.app.AppModel.notDrawnWhy(unsignable, emptyList())
    val second = bot.tafs.app.app.AppModel.notDrawnWhy(unlisted, emptyList())
    assertEquals("no-app card marked unsignable (draft, no grant, signs.card false)", first)
    assertEquals("card's grant not in planque's list (0 listed)", second)
    for (line in listOf(first, second)) for (id in listOf("ap1", "ap2", "dr_secret", "grt_secret")) assertEquals(false, id in line)
  }

  /** Still without its words a minute on: said, with Try again, and still no Approve. */
  @Test fun aCardStillWithoutItsWordsSaysItCouldntBeRead() {
    draw(card(""), state(notRead = setOf("ap1")))
    compose.onAllNodesWithText(Words.Connect.readingAsks).assertCountEquals(0)
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
    compose.onNodeWithText(Words.Coach.Approval.decline).assertExists()
  }

  /**
   * Both checks, neither alone: with tafs cloud's words, Approve still waits for KIFF's draft as this phone reads it, unsigned,
   * with no Card, at the words' version. A draft that says otherwise offers nothing to sign.
   */
  @Test fun theWordsAloneAreNotEnoughWithoutKiffsDraftRead() {
    draw(card(""","title":"$title","text":"$text","draft_version":"v7""""), state(draft = null))
    compose.onNodeWithText(title).assertExists()
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
  }

  @Test fun aDraftWithACardIsNeverApprovedUnderNoCardWords() {
    draw(card(""","title":"$title","text":"$text","draft_version":"v7""""),
      state(read(cards = """[{"grants":[{"action":"create_refund_repg","title":"Refund a payment"}]}]""")))
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
    // tafs cloud's "no Card" text isn't so beside a Card: it isn't drawn, and the card says it can't be read, with Try again.
    compose.onAllNodesWithTag(bot.tafs.app.views.NO_APP_TEXT).assertCountEquals(0)
    compose.onNodeWithTag(bot.tafs.app.views.NO_APP_TEXT_BESIDE_CARDS).assertExists()
  }

  @Test fun aDraftAtAnotherVersionIsNeverApproved() {
    draw(card(""","title":"$title","text":"$text","draft_version":"v7""""), state(read(version = "v8")))
    compose.onAllNodesWithTag("no-app-approve-ap1").assertCountEquals(0)
    compose.onNodeWithTag(bot.tafs.app.views.NO_APP_DRAFT_DIFFERS).assertExists()
  }
}
