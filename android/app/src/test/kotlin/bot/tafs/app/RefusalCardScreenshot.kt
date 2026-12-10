package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RefusalItem
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.NeedsYouView
import bot.tafs.app.views.REFUSAL_CARD
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Needs you with the contract's refusal card (contracts/home-refusals.json), for review beside design/refusal-actions-mockup frame 4:
 * Needs you, its title and line, and Add it to its Card, every word tafs cloud's. Alone, it still waits on the owner, so the screen
 * never says nothing does; its button hands the card to the caller, which opens Coach with the ask. Written to
 * android/app/build/outputs/roborazzi/ only when asked (`./gradlew :app:testDebugUnitTest -PphoneScreenshots --tests
 * '*RefusalCardScreenshot*'`); otherwise still drawn and checked.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class RefusalCardScreenshot {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private val served: List<RefusalItem> = KiffClient.json.decodeFromJsonElement(
    ListSerializer(RefusalItem.serializer()),
    KiffClient.json.parseToJsonElement(File(repo, "contracts/home-refusals.json").readText()).jsonObject
      .getValue("answer").jsonObject.getValue("refusals"),
  )

  @Test fun aRefusalAloneIsDrawnAndItsButtonHandsItOn() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val tapped = mutableListOf<RefusalItem>()
    compose.setContent {
      TafsTheme { NeedsYouView(AppState(), onAnswer = { _, _ -> }, refusals = served, onRefusal = { tapped += it }) }
    }
    compose.waitForIdle()
    val item = served.single()
    compose.onNodeWithTag(REFUSAL_CARD + item.id).assertExists()
    compose.onNodeWithText(item.words.title).assertExists()
    compose.onNodeWithText(item.words.body).assertExists()
    compose.onNodeWithText(Words.NeedsYou.nothingWaiting).assertDoesNotExist()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/refusal-card.png").path)
    compose.onNodeWithText(item.words.add).performClick()
    compose.waitForIdle()
    assertEquals(listOf(item.id), tapped.map { it.id })
  }

  /** Where there's no Coach to write in (the sample), no refusal card is drawn: its one action would do nothing. */
  @Test fun withNoActionNoCardIsDrawn() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { NeedsYouView(AppState(), onAnswer = { _, _ -> }, refusals = served, onRefusal = null) } }
    compose.waitForIdle()
    compose.onNodeWithTag(REFUSAL_CARD + served.single().id).assertDoesNotExist()
    compose.onNodeWithText(Words.NeedsYou.nothingWaiting).assertExists()
  }
}
