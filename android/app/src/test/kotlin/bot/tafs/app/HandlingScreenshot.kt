package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.LayoutDirection
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.HandlingPage
import bot.tafs.app.model.Res
import bot.tafs.app.views.HANDLING_LINE
import bot.tafs.app.views.HANDLING_PAGE
import bot.tafs.app.views.HandlingBlock
import bot.tafs.app.views.HandlingDraw
import bot.tafs.app.views.LocalHandling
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
 * The running list's line and full page, in English and in Arabic (right to left): every caret points where the line
 * ends, and Back points left, as everywhere in the app. Written to android/app/build/outputs/roborazzi/ for reading beside the
 * frames; otherwise each is still drawn and checked.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class HandlingScreenshot {
  @get:Rule val compose = createComposeRule()
  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private fun page(rtl: Boolean): HandlingPage {
    val (needYou, today, working, from) =
      if (rtl) listOf("يحتاجك", "اليوم", "يعمل عليه", "البريد الإلكتروني") else listOf("Needs you", "Today", "Working on it", "Email")
    val (case12, case11) = if (rtl) listOf("الحالة 12", "الحالة 11") else listOf("Case 12", "Case 11")
    return HandlingPage.read(KiffClient.json.parseToJsonElement("""{"groups":[
      {"group":"need_you","title":"$needYou","items":[
        {"item":"c1","kind":"case","state":"waiting_on_you","line":"$needYou","door":"$from","handle":"$case12","open":{"screen":"case","taf":"cloud_1","case":"c1"}}]},
      {"group":"today","title":"$today","items":[
        {"item":"r1","kind":"run","state":"working","line":"$working","open":{"screen":"activity","taf":"cloud_1","run":"r1"}},
        {"item":"c2","kind":"case","state":"working","line":"$working","door":"$from","handle":"$case11","open":{"screen":"case","taf":"cloud_1","case":"c2"}}]}]}"""))!!
  }

  private fun shoot(rtl: Boolean) {
    RuntimeEnvironment.setQualifiers(if (rtl) "ar-w384dp-h900dp-port-night-xxhdpi" else "en-w384dp-h900dp-port-night-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val line = if (rtl) "يعالج 3 · 1 يحتاجك" else "Handling 3 · 1 needs you"
    val name = if (rtl) "ar" else "en"
    compose.setContent {
      CompositionLocalProvider(LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
        TafsTheme {
          CompositionLocalProvider(LocalHandling provides HandlingDraw(
            counts = mapOf("t1" to HandlingPage.Count(3, 1, line)),
            pages = mapOf("t1" to AppModel.HandlingPages(listOf(page(rtl)))),
            cloudId = { "cloud_1" },
          )) { Column(Modifier.fillMaxSize().background(Theme.background)) { HandlingBlock("t1") } }
        }
      }
    }
    compose.waitForIdle()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/running-list-line-$name.png").path)
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_PAGE).assertExists()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/running-list-page-$name.png").path)
  }

  @Test fun english() = shoot(rtl = false)
  @Test fun arabic() = shoot(rtl = true)
}
