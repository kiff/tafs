package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.HELD_APPROVE
import bot.tafs.app.views.HeldCallCard
import bot.tafs.app.views.LocalApprovalReadiness
import bot.tafs.app.views.approveOnceWords
import bot.tafs.app.views.extraRoomWords
import bot.tafs.app.views.installWords
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.model.ApprovalReadiness
import bot.tafs.app.views.choicesStack
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A held money call's answers as the design book's page 4 proposes them on Android: while an answer is on its way the primary
 * button says so and nothing can be sent twice; the outcome stays the service's. At large text the other choices stack, each
 * the card's width, so none is cut short and Refuse stays in the card (page 9).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1200dp-port")
class HeldPaymentReviewTest {
  @get:Rule val compose = createComposeRule()

  private val state = AppState(
    mode = Mode.kiff, sessionHasKey = true,
    kiffAccount = Account("t_acme", "acme", capabilities = listOf("holds.answer", "cards.manage")),
    // The call's taf, as this phone lists it: one it can't name is Refuse alone.
    tafs = listOf(bot.tafs.app.model.Taf(id = "taf_1", name = "Payments", job = "Payments", tools = emptyList(), colorIndex = 1, card = bot.tafs.app.model.Card(emptyList(), "You"))),
  )

  private fun held(): HeldCall = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"ce_1","subject":"taf_1","action":"pay_bill","title":"Pay Atlas Freight","status":"held",
        "entity_id":"call_1","accounting_version":1,"reason_text":"Over €5,000 each","created_at":"2026-11-28T19:00:00Z","expires_at":"2099-01-01T00:00:00Z",
        "can_approve_once":true,"next_steps":["Pay half now"],"arguments":{"payee":"Atlas Freight"}}]}""",
    ).exceptions.single(),
  )

  private fun draw(call: HeldCall, fontScale: Float = 1f, onAnswer: suspend (HeldCall, bot.tafs.app.model.Answer) -> Unit = { _, _ -> }) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      val d = LocalDensity.current
      CompositionLocalProvider(LocalDensity provides Density(d.density, fontScale)) {
        TafsTheme { HeldCallCard(call, state.copy(held = listOf(call)), onAnswer) }
      }
    }
  }

  @Test fun theButtonNamesOnlyTheMethodThePhoneWillAskAndNeverTheScreenLock() {
    assertEquals(Words.NeedsYou.approveOnce, approveOnceWords(Words.Approval.Biometry.screenLock))
    assertEquals(Words.NeedsYou.approveOnceWith(Words.Approval.Biometry.face), approveOnceWords(Words.Approval.Biometry.face))
    assertEquals(Words.NeedsYou.approveOnceWith(Words.Approval.Biometry.fingerprint), approveOnceWords(Words.Approval.Biometry.fingerprint))
  }

  @Test fun aFingerprintReaderWithNoFingerprintSetUpNamesNoFingerprintOnAnyButton() {
    // A strong method set up, a reader, no fingerprint: the face where there's a face sensor, else no method, on all three.
    val faceOnly = bot.tafs.app.signing.Biometry.name(strongEnrolled = true, face = true, fingerprintEnrolled = false)
    assertEquals(Words.NeedsYou.approveOnceWith(Words.Approval.Biometry.face), approveOnceWords(faceOnly))
    assertEquals(Words.Version.installWith(Words.Approval.Biometry.face), installWords(faceOnly))
    assertEquals(Words.NeedsYou.extraRoomWith(Words.Approval.Biometry.face), extraRoomWords(faceOnly))
    val unnamed = bot.tafs.app.signing.Biometry.name(strongEnrolled = true, face = false, fingerprintEnrolled = false)
    assertEquals(Words.NeedsYou.approveOnce, approveOnceWords(unnamed))
    assertEquals(Words.Version.install, installWords(unnamed))
    assertEquals(Words.NeedsYou.extraRoom, extraRoomWords(unnamed))
    for (words in listOf(approveOnceWords(faceOnly), installWords(faceOnly), extraRoomWords(faceOnly), approveOnceWords(unnamed), installWords(unnamed), extraRoomWords(unnamed))) {
      assertFalse(words, Words.Approval.Biometry.fingerprint in words)
    }
  }

  @Test fun noAnswerFromTheFingerprintServiceGivesPlainWordsOnAllThreeButtons() {
    // The service gave no answer: the method isn't known, so neither face unlock nor a fingerprint is named, even with a face sensor.
    val unknown = bot.tafs.app.signing.Biometry.name(strongEnrolled = true, face = true, fingerprintEnrolled = null)
    assertEquals(Words.NeedsYou.approveOnce, approveOnceWords(unknown))
    assertEquals(Words.Version.install, installWords(unknown))
    assertEquals(Words.NeedsYou.extraRoom, extraRoomWords(unknown))
  }

  @Test fun withTheScreenLockOnlyTheGateStillOffersNoApproval() {
    // No strong biometric enrolled: whatever the button would say, ApprovalGate draws no approve button, only what to do.
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val call = held()
    compose.setContent {
      CompositionLocalProvider(
        LocalApprovalReadiness provides ApprovalReadiness.NoneEnrolled,
        LocalBiometry provides Words.Approval.Biometry.screenLock,
      ) { TafsTheme { HeldCallCard(call, state.copy(held = listOf(call))) { _, _ -> } } }
    }
    compose.onNodeWithTag(HELD_APPROVE).assertDoesNotExist()
    compose.onNodeWithText(Words.Approval.CantApprove.noneEnrolled).assertExists()
    compose.onNodeWithText(Words.NeedsYou.refuse).assertExists()
  }

  @Test fun theChoicesStackFromTheLargeTextSizes() {
    assertFalse(choicesStack(1f))
    assertFalse(choicesStack(1.15f))
    assertTrue(choicesStack(1.3f))
    assertTrue(choicesStack(2f))
  }

  @Test fun sideBySideAtNormalTextAndStackedAtLargeText() {
    draw(held())
    val step = compose.onNodeWithText("Pay half now").getBoundsInRoot()
    val refuse = compose.onNodeWithText(Words.NeedsYou.refuse).getBoundsInRoot()
    assertEquals("one row", step.top, refuse.top)
  }

  @Test fun atLargeTextEachChoiceIsOnItsOwnLine() {
    draw(held(), fontScale = 1.5f)
    val step = compose.onNodeWithText("Pay half now").getBoundsInRoot()
    val refuse = compose.onNodeWithText(Words.NeedsYou.refuse).getBoundsInRoot()
    assertTrue("Refuse under the next step", refuse.top >= step.bottom)
    assertEquals("the card's width each", step.right - step.left, refuse.right - refuse.left)
  }

  @Test fun whileTheAnswerIsOnItsWayTheButtonSaysSoAndNothingIsSentTwice() {
    val gate = CompletableDeferred<Unit>()
    val sent = mutableListOf<bot.tafs.app.model.Answer>()
    draw(held()) { _, a -> sent += a; gate.await() }
    compose.onNodeWithTag(HELD_APPROVE).assertTextEquals(Words.NeedsYou.approveOnce)
    compose.onNodeWithTag(HELD_APPROVE).performClick()
    compose.waitForIdle()
    // On its way: the button says so and takes no second tap, and no other choice can be sent meanwhile.
    compose.onNodeWithTag(HELD_APPROVE).assertTextEquals(Words.Common.sending).assertIsNotEnabled()
    compose.onNodeWithText(Words.NeedsYou.refuse).assertIsNotEnabled()
    compose.onNodeWithTag(HELD_APPROVE).performClick()
    compose.onNodeWithText(Words.NeedsYou.refuse).performClick()
    compose.waitForIdle()
    assertEquals(listOf<bot.tafs.app.model.Answer>(bot.tafs.app.model.Answer.ApproveOnce), sent)
    // What came of it is the service's: once it answered, the button is back as it was, never an assumed success here.
    gate.complete(Unit)
    compose.waitForIdle()
    compose.onNodeWithTag(HELD_APPROVE).assertTextEquals(Words.NeedsYou.approveOnce)
  }
}
