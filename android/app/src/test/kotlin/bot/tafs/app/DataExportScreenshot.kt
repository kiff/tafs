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
import bot.tafs.app.kiff.DataExportStatus
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.DataExportRow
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
 * Download my data's row in its four states, as tafs cloud says them (docs/data.md), for review beside
 * design/download-my-data-mockup: offered, preparing, ready (with its size, kept 24 hours, Save and Share), and failed. Written to
 * android/app/build/outputs/roborazzi/ only when asked (`./gradlew :app:testDebugUnitTest -PphoneScreenshots --tests
 * '*DataExportScreenshot*'`); otherwise still drawn, so a row that no longer says a state fails here.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class DataExportScreenshot {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private fun shot(name: String, status: DataExportStatus, says: String, about: String = Words.Export.downloadAbout) {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        Column(Modifier.fillMaxSize().background(Theme.background).padding(top = 24.dp)) {
          DataExportRow(status, onRead = { null }, onStart = { null }, about = about)
        }
      }
    }
    compose.waitForIdle()
    compose.onNodeWithText(says).assertExists()
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/data-export-$name.png").path)
  }

  @Test fun offered() = shot("1-offered", DataExportStatus(DataExportStatus.NONE), Words.Export.downloadRow)

  @Test fun preparing() = shot("2-preparing", DataExportStatus(DataExportStatus.PREPARING, at = "2026-12-08T17:00:00.000Z"), Words.Export.downloadPreparing)

  @Test fun ready() = shot(
    "3-ready",
    DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 48_300_000, url = "https://files.example/z.zip"),
    Words.Export.downloadKept,
  )

  /** Ready with no usable size: the line reads "Ready", as on Linux and Windows, never the row's own name. */
  @Test fun readyWithNoSizeSaysReady() {
    shot("3b-ready-no-size", DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", url = "https://files.example/z.zip"), "Ready")
    org.junit.Assert.assertEquals("Ready", bot.tafs.app.views.readyWithNoSize())
  }

  @Test fun failed() = shot("4-failed", DataExportStatus(DataExportStatus.FAILED, at = "2026-12-08T17:00:00.000Z"), Words.Export.downloadFailed)

  /** Delete account's first panel, ready (frame 1's second phone): the line under the title is that it can't be had once the account goes. */
  @Test fun deleteAccountReady() = shot(
    "5-delete-account-ready",
    DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 48_300_000, url = "https://files.example/z.zip"),
    Words.Settings.DeleteAccount.downloadFirst,
    about = Words.Settings.DeleteAccount.downloadFirst,
  )
}
