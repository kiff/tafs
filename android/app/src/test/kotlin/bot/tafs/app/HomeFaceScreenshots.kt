package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.MascotState
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.design.mascotFace
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafState
import bot.tafs.app.views.TafRow
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Home's taf rows as the voice design's "Home, ten tafs" draws them: each row shows the mascot's still for the taf's state, on a phone,
 * in light and dark. Drawn into docs/screenshots/android/home/ only when asked (`./gradlew :app:testDebugUnitTest -PhomeScreenshots`);
 * otherwise each list is still drawn, so one that no longer draws fails here.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class HomeFaceScreenshots(private val theme: String) {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private fun taf(id: String, name: String, state: TafState, now: String, color: Int) = Taf(
    id = id, name = name, job = name, tools = emptyList(), colorIndex = color, card = Card(emptyList(), "You"), state = state, now = now,
  )

  /** One taf in each state Home sends that has a face of its own, and two that rest. */
  private val tafs = listOf(
    taf("t1", "Inbox summaries", TafState.idle, "3 new emails this afternoon", 1),
    taf("t2", "Invoices", TafState.working, "Reading 2 invoices…", 2),
    taf("t3", "Refunds", TafState.waiting, "Acme's refund needs your yes", 3),
    taf("t4", "Weekly report", TafState.paused, "Paused", 4),
    taf("t5", "Calendar", TafState.idle, "Tomorrow: 2 meetings", 5),
  )

  @Test fun homesRowsShowEachTafsFace() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    ApplicationProvider.getApplicationContext<android.content.Context>()
      .getSharedPreferences("tafs.display", android.content.Context.MODE_PRIVATE).edit().putString("theme", theme).commit()
    // The face each row draws is the taf's state as tafs cloud names it.
    assertEquals(listOf(MascotState.Idle, MascotState.Working, MascotState.NeedsYou, MascotState.Idle, MascotState.Idle), tafs.map { mascotFace(it.state) })
    compose.setContent {
      TafsTheme {
        Column(Modifier.fillMaxSize().background(Theme.background).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          tafs.forEach { TafRow(it) {} }
        }
      }
    }
    compose.waitForIdle()
    // Each row draws the mascot (TafFace), not the initial: one face per taf, by its state.
    mapOf(MascotState.Idle to 3, MascotState.Working to 1, MascotState.NeedsYou to 1).forEach { (face, rows) ->
      compose.onAllNodesWithTag(bot.tafs.app.design.TAF_FACE + face.key, useUnmergedTree = true).assertCountEquals(rows)
    }
    captureScreenRoboImage(File(repo, "docs/screenshots/android/home/rows-$theme.png").path)
  }

  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun themes(): List<Array<String>> = listOf(arrayOf("light"), arrayOf("dark"))
  }
}
