package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.PurchaseConfirm
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.PURCHASE_CONFIRMED
import bot.tafs.app.views.PURCHASE_DONE
import bot.tafs.app.views.PURCHASE_TRY_AGAIN
import bot.tafs.app.views.PURCHASE_WAITING
import bot.tafs.app.views.PurchaseConfirmContent
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The confirmation after a plan bought in Choose a plan, for review beside design/purchase-confirm-mockup's frames 2 and 3: the
 * plan once KIFF reads it (its name and credits line, as KIFF words them, "They start today." and Done), and "Almost there" with
 * Google Play's line, or Play's own words for a purchase it still holds, until then. Never a price. Written to
 * android/app/build/outputs/roborazzi/ only when asked (`-PphoneScreenshots --tests '*PurchaseConfirmScreenshot*'`); otherwise
 * still drawn and checked. Plants: frame 2 drawn while KIFF hasn't the plan, or Done that doesn't close, each fail here.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class PurchaseConfirmScreenshot {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private val offering = KiffClient.json.decodeFromString(
    Offering.serializer(),
    """{"channel":"google","store":"google","items":[{"id":"solo","kind":"plan","name":"Solo","credits":500,
      "line":"500 credits a month for your tafs' runs","product":"bot.tafs.solo.monthly","current":true}],"words":{}}""",
  )

  private var done = 0
  private var tried = 0

  private fun shot(name: String, confirm: PurchaseConfirm) {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        Column(Modifier.fillMaxSize().background(Theme.background).padding(top = 24.dp)) {
          PurchaseConfirmContent(confirm, offering, onTryAgain = { tried++ }) { done++ }
        }
      }
    }
    compose.waitForIdle()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/purchase-confirm-$name.png").path)
  }

  private fun noPrice() = assertTrue("no price on the sheet", compose.onAllNodesWithText("€", substring = true).fetchSemanticsNodes().isEmpty())

  @Test fun frame2ThePlanOnceKiffReadsIt() {
    shot("2-confirmed", PurchaseConfirm("solo", waiting = false))
    compose.onNodeWithTag(PURCHASE_CONFIRMED).assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.confirmedTitle("Solo")).assertIsDisplayed()
    compose.onNodeWithText("500 credits a month for your tafs' runs").assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.confirmedStart).assertIsDisplayed()
    noPrice()
    compose.onNodeWithTag(PURCHASE_DONE).performClick()
    assertEquals(1, done)
  }

  @Test fun frame3UntilKiffReadsThePlan() {
    shot("3-waiting", PurchaseConfirm("solo", waiting = true))
    compose.onNodeWithTag(PURCHASE_WAITING).assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.almostTitle).assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.almostPlay).assertIsDisplayed()
    assertTrue(compose.onAllNodesWithText(Words.Billing.confirmedStart).fetchSemanticsNodes().isEmpty())
    assertTrue("no Try again while it reads", compose.onAllNodesWithTag(PURCHASE_TRY_AGAIN).fetchSemanticsNodes().isEmpty())
    noPrice()
    compose.onNodeWithTag(PURCHASE_DONE).performClick()
    assertEquals(1, done)
  }

  /** The reads ran out with no plan: "Almost there", the not-added-yet line in place of Play's, Try again and Done; no spinner. */
  @Test fun frame3WhenKiffHasntAddedThePlanYet() {
    shot("3-not-added", PurchaseConfirm("solo", waiting = true, notAdded = true))
    compose.onNodeWithTag(PURCHASE_WAITING).assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.almostTitle).assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.notAddedPlay).assertIsDisplayed()
    assertTrue(compose.onAllNodesWithText(Words.Billing.almostPlay).fetchSemanticsNodes().isEmpty())
    noPrice()
    compose.onNodeWithTag(PURCHASE_TRY_AGAIN).assertIsDisplayed().performClick()
    assertEquals(1, tried)
    compose.onNodeWithTag(PURCHASE_DONE).performClick()
    assertEquals(1, done)
  }

  @Test fun aPurchasePlayStillHoldsInItsOwnWords() {
    shot("3-pending", PurchaseConfirm("solo", waiting = true, words = Words.Billing.pendingCredits))
    compose.onNodeWithText(Words.Billing.almostTitle).assertIsDisplayed()
    compose.onNodeWithText(Words.Billing.pendingCredits).assertIsDisplayed()
    assertTrue(compose.onAllNodesWithText(Words.Billing.almostPlay).fetchSemanticsNodes().isEmpty())
  }
}
