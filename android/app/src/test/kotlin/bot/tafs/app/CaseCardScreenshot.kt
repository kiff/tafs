package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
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
import bot.tafs.app.kiff.CaseList
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.views.CaseRowCard
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A case's card in Activity, for review beside frame 2 of design/typed-items-mockup (docs/doors.md#cases): waiting on the owner with
 * tafs cloud's pill and the writer's words, a reply given up on with its line, and a case tafs cloud serves no shapes for yet.
 * Written to android/app/build/outputs/roborazzi/ only when asked (`./gradlew :app:testDebugUnitTest -PphoneScreenshots --tests
 * '*CaseCardScreenshot*'`); otherwise still drawn, so a card that no longer shows what's served fails here.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CaseCardScreenshot {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private fun rows(json: String) = KiffClient.json.decodeFromString(CaseList.serializer(), """{"cases":[$json]}""").cases

  private val waiting = """
    {"id":"c-1","door":"d-1","app":"email","label":"Email","from":"lea@example.com","name":"Léa Martin","subject":"Refund for a torn jacket",
     "status":"waiting_on_you","at":"2020-01-06T09:12:00Z","messages":1,
     "state":{"code":"waiting_on_you","label":"Needs you","tone":"waiting_on_you"},
     "preview":{"type":"text","text":"The jacket arrived torn. Can I get a refund?","by":"them"},
     "actions":[{"id":"do_it","label":"Do it"},{"id":"close","label":"Close"}]}
  """.trimIndent()

  private val unsent = """
    {"id":"c-2","door":"d-1","app":"email","label":"Email","from":"ben@example.com","name":"Ben","subject":"Where is my order?",
     "status":"waiting_on_you","at":"2020-01-06T08:40:00Z","messages":2,"unsent":true,
     "unsent_line":"Your reply to Ben wasn't sent. You can send it again from Refunds.",
     "state":{"code":"waiting_on_you","label":"Needs you","tone":"waiting_on_you"},
     "actions":[{"id":"archive","label":"Archive"}]}
  """.trimIndent()

  private val bare = """
    {"id":"c-3","door":"d-1","app":"email","label":"Email","from":"ana@example.com","name":"Ana","subject":"Thanks for the quick answer",
     "status":"handled","at":"2020-01-05T17:05:00Z","messages":2,"actions":[{"id":"archive","label":"Archive"}]}
  """.trimIndent()

  private fun shot(name: String, json: String, says: String) {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        Column(Modifier.fillMaxSize().background(Theme.background).padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
          rows(json).forEach { CaseRowCard(it, open = {}) }
        }
      }
    }
    compose.waitForIdle()
    compose.onNodeWithText(says, substring = true, useUnmergedTree = true).assertExists()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/case-card-$name.png").path)
  }

  @Test fun waitingOnTheOwner() = shot("1-waiting", waiting, "The jacket arrived torn.")

  @Test fun aReplyGivenUpOn() = shot("2-unsent", unsent, "wasn't sent")

  @Test fun theThreeAsActivityListsThem() = shot("3-activity", "$waiting,$unsent,$bare", "Thanks for the quick answer")
}
