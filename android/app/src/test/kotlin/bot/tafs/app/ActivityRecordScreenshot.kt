package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.ActivitySection
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SectionRead
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.views.RECORD_SECTION
import bot.tafs.app.views.RecordSections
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
 * Activity as the record (the support taf's frames, frame 5), in English and in Arabic (right to left): its sections under
 * their served titles, by served day, with no buttons, and a case's one link to its chat. Written to
 * android/app/build/outputs/roborazzi/ for reading beside the frames; otherwise each is still drawn and checked.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ActivityRecordScreenshot {
  @get:Rule val compose = createComposeRule()
  private val repo = File(System.getProperty("tafs.repo") ?: "../..")
  private val taf = Taf(id = "support-1", name = "Support", job = "Support", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")

  private data class W(val cases: String, val unknown: String, val today: String, val yesterday: String, val needs: String, val handled: String,
    val email: String, val link: String, val c12: String, val c11: String, val s12: String, val s11: String, val knock: String, val yTime: String)

  private val en = W("Cases", "Unknown senders", "Today", "Yesterday", "Needs you", "Handled", "From Email", "Answer in Support's chat",
    "Case 12", "Case 11", "My order never came", "Refund please", "A knock by email, not paired", "Yesterday 18:00")
  private val ar = W("الحالات", "مرسلون غير معروفين", "اليوم", "أمس", "يحتاجك", "تمت معالجتها", "من البريد الإلكتروني", "أجب في محادثة الدعم",
    "الحالة 12", "الحالة 11", "لم يصل طلبي", "أرجو استرداد المبلغ", "طرق عبر البريد الإلكتروني، غير مقترن", "أمس 18:00")

  private fun section(json: String) = KiffClient.json.decodeFromString(ActivitySection.serializer(), json)

  private fun load(w: W): suspend (String, String, String?) -> SectionRead = { _, kind, _ ->
    if (kind == "cases") SectionRead(section("""{"kind":"cases","title":"${w.cases}","entries":[
      {"id":"c12","kind":"case","title":"${w.c12}","subject":"${w.s12}","line":"${w.needs}","source_line":"${w.email}","time":"09:10","day_title":"${w.today}","at":"2026-12-15T09:10:00Z","open":{"screen":"case","taf":"taf_1","case":"c12"},"link":"${w.link}"},
      {"id":"c11","kind":"case","title":"${w.c11}","subject":"${w.s11}","line":"${w.handled}","source_line":"${w.email}","time":"${w.yTime}","day_title":"${w.yesterday}","at":"2026-12-14T18:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c11"}}]}"""))
    else SectionRead(section("""{"kind":"unknown","title":"${w.unknown}","entries":[
      {"id":"k1","kind":"knock","title":"${w.knock}","time":"08:00","day_title":"${w.today}","at":"2026-12-15T08:00:00Z","open":{"screen":"door","taf":"taf_1","door":"d1"}}]}"""))
  }

  private fun shoot(rtl: Boolean) {
    RuntimeEnvironment.setQualifiers(if (rtl) "ar-w384dp-h900dp-port-night-xxhdpi" else "en-w384dp-h900dp-port-night-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val name = if (rtl) "ar" else "en"
    compose.setContent {
      CompositionLocalProvider(LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
        TafsTheme {
          Column(Modifier.fillMaxSize().background(Theme.background).padding(12.dp)) {
            RecordSections(taf, load(if (rtl) ar else en), open = {}, openChat = {}) {}
          }
        }
      }
    }
    compose.waitForIdle()
    compose.onNodeWithTag(RECORD_SECTION + "cases", useUnmergedTree = true).assertExists()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/activity-record-$name.png").path)
  }

  @Test fun english() = shoot(rtl = false)
  @Test fun arabic() = shoot(rtl = true)
}
