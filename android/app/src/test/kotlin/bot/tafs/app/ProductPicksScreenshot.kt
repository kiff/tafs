package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafItem
import bot.tafs.app.kiff.TafItemCard
import bot.tafs.app.model.Res
import bot.tafs.app.views.TafItemCardView
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A product search's card as tafs cloud serves it (contracts/items-products.json), for review beside
 * design/product-cards-mockup frame 2: the picks by rank, each with its price, shop and earlier price, and how they were picked
 * under them. Written to android/app/build/outputs/roborazzi/ only when asked (`./gradlew :app:testDebugUnitTest
 * -PphoneScreenshots --tests '*ProductPicksScreenshot*'`); otherwise still drawn, so a card that no longer draws its picks fails.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ProductPicksScreenshot {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  @Test fun thePicksAsServed() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val served = KiffClient.json.parseToJsonElement(File(repo, "contracts/items-products.json").readText()).jsonObject.getValue("served")
    val card = TafItemCard.of(TafItem.read(served)!!)
    compose.setContent {
      TafsTheme {
        Column(Modifier.fillMaxSize().background(Theme.background).padding(16.dp)) { TafItemCardView(card) }
      }
    }
    compose.waitForIdle()
    compose.onNodeWithText("boutique-b.example", useUnmergedTree = true).assertExists()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/product-picks.png").path)
  }
}
