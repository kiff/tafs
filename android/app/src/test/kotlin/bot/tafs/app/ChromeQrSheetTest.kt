package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ChromeOffer
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.CHROME_CONFIRM
import bot.tafs.app.views.CHROME_QR_MATCH
import bot.tafs.app.views.CHROME_QR_NO
import bot.tafs.app.views.CHROME_QR_SCAN
import bot.tafs.app.views.CHROME_QR_TYPE
import bot.tafs.app.views.CHROME_QR_TYPED
import bot.tafs.app.views.CHROME_QR_TYPED_GO
import bot.tafs.app.views.CHROME_QR_YES
import bot.tafs.app.views.ChromesSheet
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Account › Chrome, pairing by QR (docs/chrome.md, "Pairing by QR"; docs/android-app.md, "Pairing a Chrome"). The sheet only
 * draws what the model answers: a claimed code asks the match question before anything is signed, Yes goes on to the name and
 * the confirm, No ends the pairing on planque, and each refusal is said in its own words. The model's own checks are
 * ChromesTest's.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ChromeQrSheetTest {
  @get:Rule val compose = createComposeRule()

  @Before fun phone() {
    RuntimeEnvironment.setQualifiers("en-w393dp-h852dp-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private val offer = ChromeOffer(key = "a2V5", browser = "Chrome 150", os = "macOS 15", proof = "cHJvb2Y")
  private val pairing = AppModel.ChromePairingInProgress("pr_1", "K7QF29XMDPQRT", "23456789ABCDEFGHJKMNPQRSTVW", qr = true)
  private val claimed = AppModel.ChromeQrClaimed(pairing, offer, "K7Q2")

  private val asked = mutableListOf<Pair<String, Boolean>>()
  private val cancelled = mutableListOf<String>()
  private val abandoned = mutableListOf<String>()
  /** A confirm that waits until the test completes it, so a close can land while it's in flight. */
  private var confirming: kotlinx.coroutines.CompletableDeferred<Boolean>? = null

  /** A claim that waits until the test completes it, so what shows while the code is checked can be read. */
  private var checking: kotlinx.coroutines.CompletableDeferred<Unit>? = null

  /** What the model answers the next claim; a test may change it between scans. */
  private var answer: AppModel.ChromeQrOutcome = AppModel.ChromeQrOutcome.Gone

  private fun sheet(first: AppModel.ChromeQrOutcome, scanned: String? = "TAFS-PAIR:1:K7QF29XMDPQRT.23456789ABCDEFGHJKMNPQRSTVW", scanFails: Boolean = false) {
    answer = first
    compose.setContent {
      TafsTheme {
        ChromesSheet(
          AppState(mode = Mode.kiff, ready = true, chromes = emptyList()),
          refresh = {},
          open = { null },
          step = { AppModel.ChromePairingStep.Waiting },
          confirm = { _, _, _, _, _ -> confirming?.await() ?: false },
          moves = { emptyList() },
          remove = {},
          onClose = {},
          claimQr = { text, typed -> asked += text to typed; checking?.await(); answer },
          cancelQr = { cancelled += it.pairing },
          scan = { if (scanFails) error("no scanner") else scanned },
          abandonQr = { abandoned += it.pairing },
        )
      }
    }
  }

  @Test fun aScannedCodeAsksTheMatchQuestionAndYesGoesOnToTheConfirm() {
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed))
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    assertEquals(listOf("TAFS-PAIR:1:K7QF29XMDPQRT.23456789ABCDEFGHJKMNPQRSTVW" to false), asked)
    compose.onNodeWithTag(CHROME_QR_MATCH).assertIsDisplayed()
    compose.onNodeWithText(Words.Chrome.pairMatchQuestion(code = "K7Q2")).assertIsDisplayed()
    // Nothing is offered for a fingerprint until the owner says the codes match.
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasTestTag(CHROME_CONFIRM)).fetchSemanticsNodes().size)
    compose.onNodeWithTag(CHROME_QR_YES).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_CONFIRM).assertIsDisplayed()
    assertEquals(emptyList<String>(), cancelled)
  }

  @Test fun noEndsThePairingOnPlanqueAndSaysNothingWasPaired() {
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed))
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_QR_NO).performClick()
    compose.waitForIdle()
    assertEquals(listOf("pr_1"), cancelled)
    compose.onNodeWithText(Words.Chrome.pairEnded).assertIsDisplayed()
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasTestTag(CHROME_CONFIRM)).fetchSemanticsNodes().size)
  }

  /**
   * A scan that read a code says so at once, while the Chrome behind it is checked; a scan that came back with no text says
   * that, and claims nothing (7 Dec: the scan returned and nothing showed). Fails when either says nothing (plant: the
   * `text.isEmpty()` branch removed, or `line = Words.Chrome.pairCodeRead` dropped).
   */
  @Test fun aScanSaysAtOnceThatItReadACodeOrThatItReadNone() {
    checking = kotlinx.coroutines.CompletableDeferred()
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed))
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Chrome.pairCodeRead).assertIsDisplayed()
    checking?.complete(Unit)
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_QR_MATCH).assertIsDisplayed()
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText(Words.Chrome.pairCodeRead)).fetchSemanticsNodes().size)
  }

  @Test fun aScanWithNoTextSaysTheCameraReadNoCode() {
    sheet(AppModel.ChromeQrOutcome.Gone, scanned = "")
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Chrome.pairNoCodeRead).assertIsDisplayed()
    assertEquals(emptyList<Pair<String, Boolean>>(), asked)
  }

  @Test fun eachRefusalIsSaidInItsOwnWords() {
    sheet(AppModel.ChromeQrOutcome.Gone)
    for ((next, words) in listOf(
      AppModel.ChromeQrOutcome.Gone to Words.Chrome.pairCodeGone,
      AppModel.ChromeQrOutcome.ProofFailed to Words.Chrome.pairProofFailed,
      AppModel.ChromeQrOutcome.NotACode to Words.Chrome.pairProofFailed,
    )) {
      answer = next
      compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
      compose.waitForIdle()
      compose.onNodeWithText(words).assertIsDisplayed()
      assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasTestTag(CHROME_QR_MATCH)).fetchSemanticsNodes().size)
    }
  }

  @Test fun aTypedCodeIsClaimedAsTypedAndNoScannerOffersTheTypedCode() {
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed), scanFails = true)
    // The scanner can't open: the scanner line, and the typed code in its place.
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Chrome.pairScannerOff).assertIsDisplayed()
    compose.onNodeWithTag(CHROME_QR_TYPED).performTextInput("K7QF-29XM-DPQR-STVW-XYZ2-3456-7")
    compose.onNodeWithTag(CHROME_QR_TYPED_GO).performClick()
    compose.waitForIdle()
    assertEquals("K7QF-29XM-DPQR-STVW-XYZ2-3456-7" to true, asked.single())
    compose.onNodeWithTag(CHROME_QR_MATCH).assertIsDisplayed()
  }

  @Test fun typeTheCodeInsteadOpensTheField() {
    sheet(AppModel.ChromeQrOutcome.Gone)
    compose.onNodeWithTag(CHROME_QR_TYPE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_QR_TYPED).assertIsDisplayed()
  }

  /** Closing the sheet with a claimed code not yet confirmed ends it on planque, at the match question or after Yes. */
  @Test fun closingTheSheetOnAClaimedCodeEndsIt() {
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed))
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Common.done).performClick()
    compose.waitForIdle()
    assertEquals(listOf("pr_1"), abandoned)
  }

  @Test fun closingAfterYesBeforeTheConfirmEndsItToo() {
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed))
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_QR_YES).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Common.done).performClick()
    compose.waitForIdle()
    assertEquals(listOf("pr_1"), abandoned)
  }

  @Test fun closingWithNothingClaimedEndsNothing() {
    sheet(AppModel.ChromeQrOutcome.Gone)
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Common.done).performClick()
    compose.waitForIdle()
    assertEquals(emptyList<String>(), abandoned)
  }

  /** A close while the confirm is in flight abandons nothing: the confirm may already have reached planque. */
  @Test fun closingWhileTheConfirmIsInFlightAbandonsNothing() {
    confirming = kotlinx.coroutines.CompletableDeferred()
    sheet(AppModel.ChromeQrOutcome.Claimed(claimed))
    compose.onNodeWithTag(CHROME_QR_SCAN).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_QR_YES).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CHROME_CONFIRM).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Common.done).performClick()
    compose.waitForIdle()
    assertEquals(emptyList<String>(), abandoned)
    confirming?.complete(true)
  }
}
