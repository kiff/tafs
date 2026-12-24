package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.DataExportStatus
import bot.tafs.app.model.Words
import bot.tafs.app.views.DATA_EXPORT_SHARE
import bot.tafs.app.views.DataExportRow
import bot.tafs.app.views.Fetched
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/**
 * Download my data's row (docs/data.md) says what tafs cloud says: offered (a tap starts it), preparing (with "you can leave"),
 * ready (its size, kept 24 hours, Save and Share), failed (said, and Try again). Share reads a fresh link first and hands over
 * the file the link gave. A download that stops says so; only a file this device couldn't write asks for space.
 */
class DataExportRowTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  @Test fun offeredATapStartsIt() {
    var started = 0
    rule.setContent { TafsTheme { DataExportRow(DataExportStatus(DataExportStatus.NONE), onRead = { null }, onStart = { started++; null }) } }
    rule.onNodeWithText(Words.Export.downloadRow).assertIsDisplayed().performClick()
    rule.waitForIdle()
    assertEquals(1, started)
    rule.onNodeWithText(Words.Export.downloadAbout).assertIsDisplayed()
  }

  @Test fun preparingSaysTheyCanLeave() {
    rule.setContent { TafsTheme { DataExportRow(DataExportStatus(DataExportStatus.PREPARING, at = "2026-12-08T17:00:00.000Z"), onRead = { null }, onStart = { null }) } }
    rule.onNodeWithText(Words.Export.downloadRow).assertIsDisplayed()
    rule.onNodeWithText(Words.Export.downloadPreparing).assertIsDisplayed()
    rule.onNodeWithText(Words.Export.downloadLeave).assertIsDisplayed()
  }

  @Test fun failedIsSaidWithTryAgain() {
    var started = 0
    rule.setContent { TafsTheme { DataExportRow(DataExportStatus(DataExportStatus.FAILED), onRead = { null }, onStart = { started++; null }) } }
    rule.onNodeWithText(Words.Export.downloadFailed).assertIsDisplayed()
    rule.onNodeWithText(Words.Common.tryAgain).assertIsDisplayed().performClick()
    rule.waitForIdle()
    assertEquals(1, started)
  }

  @Test fun readyShareReadsAFreshLinkAndHandsOverItsFile() {
    val ready = DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 2048, url = "https://files.example/old.zip")
    val fresh = ready.copy(url = "https://files.example/fresh.zip")
    val fetched = mutableListOf<String>()
    val shared = mutableListOf<File>()
    rule.setContent {
      TafsTheme {
        DataExportRow(
          ready, onRead = { fresh }, onStart = { null },
          fetch = { url, to -> fetched += url; to.writeText("zip"); Fetched.Saved },
          share = { shared += it },
        )
      }
    }
    rule.onNodeWithText(Words.Export.downloadKept).assertIsDisplayed()
    rule.onNodeWithText(Words.Common.save).assertIsDisplayed()
    rule.onNodeWithTag(DATA_EXPORT_SHARE).assertIsDisplayed().performClick()
    rule.waitUntil(5_000) { shared.isNotEmpty() }
    assertEquals(listOf("https://files.example/fresh.zip"), fetched)
    assertEquals("tafs-data-2026-12-08.zip", shared.single().name)
  }

  /** Before a download, an earlier one and a stream that stopped halfway leave the cache; the chats' export stays. */
  @Test fun anEarlierDownloadLeavesTheCacheBeforeTheNext() {
    val context = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
    val exports = File(context.cacheDir, "exports").apply { mkdirs() }
    val earlier = File(exports, "tafs-data-2026-12-01.zip").apply { writeText("old") }
    val part = File(exports, "tafs-data-2026-12-01.zip.part").apply { writeText("half") }
    val chats = File(exports, bot.tafs.app.model.ExportWords.JSON_FILE).apply { writeText("{}") }
    val ready = DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 2048, url = "https://files.example/z.zip")
    val shared = mutableListOf<File>()
    rule.setContent {
      TafsTheme { DataExportRow(ready, onRead = { ready }, onStart = { null }, fetch = { _, to -> to.writeText("zip"); Fetched.Saved }, share = { shared += it }) }
    }
    rule.onNodeWithTag(DATA_EXPORT_SHARE).performClick()
    rule.waitUntil(5_000) { shared.isNotEmpty() }
    assertEquals(false, earlier.exists())
    assertEquals(false, part.exists())
    assertEquals(true, chats.exists())
    chats.delete()
  }

  /** No network, a timeout or a link that ran out: "didn't download", never "free up some space"; nothing is handed on. */
  @Test fun aStoppedDownloadSaysSoNotSpace() {
    val ready = DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 2048, url = "https://files.example/z.zip")
    val shared = mutableListOf<File>()
    rule.setContent {
      TafsTheme { DataExportRow(ready, onRead = { ready }, onStart = { null }, fetch = { _, _ -> Fetched.Stopped }, share = { shared += it }) }
    }
    rule.onNodeWithTag(DATA_EXPORT_SHARE).performClick()
    rule.onNodeWithText(Words.Export.downloadStopped).assertIsDisplayed()
    rule.onNodeWithText(bot.tafs.app.model.ExportWords.dataNotSaved()).assertDoesNotExist()
    assertEquals(emptyList<File>(), shared)
  }

  /** Signed out, or another account, while the zip came: it's deleted, never handed on, and the row says it failed. */
  @Test fun aDownloadThatEndsUnderAnotherAccountIsNeverHandedOn() {
    val context = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
    val exports = File(context.cacheDir, "exports")
    val ready = DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 2048, url = "https://files.example/z.zip")
    val shared = mutableListOf<File>()
    var turn = 1
    rule.setContent {
      TafsTheme {
        DataExportRow(ready, onRead = { ready }, onStart = { null }, fetch = { _, to -> to.writeText("zip"); turn++; Fetched.Saved },
          share = { shared += it }, account = { turn })
      }
    }
    rule.onNodeWithTag(DATA_EXPORT_SHARE).performClick()
    rule.onNodeWithText(Words.Export.downloadFailed).assertIsDisplayed()
    assertEquals(emptyList<File>(), shared)
    assertEquals(emptyList<String>(), exports.list().orEmpty().filter { it.startsWith(bot.tafs.app.model.ExportWords.ZIP_PREFIX) })
  }

  /** A whole download this device couldn't write: the not-saved line, naming this device, and nothing handed on. */
  @Test fun aFileThisDeviceCouldntWriteSaysNotSaved() {
    val ready = DataExportStatus(DataExportStatus.READY, at = "2026-12-08T17:00:00.000Z", size = 2048, url = "https://files.example/z.zip")
    val shared = mutableListOf<File>()
    rule.setContent {
      TafsTheme { DataExportRow(ready, onRead = { ready }, onStart = { null }, fetch = { _, _ -> Fetched.NotSaved }, share = { shared += it }) }
    }
    rule.onNodeWithTag(DATA_EXPORT_SHARE).performClick()
    rule.onNodeWithText(Words.Export.downloadNotSaved(Words.Device.phone)).assertIsDisplayed()
    rule.onNodeWithText(Words.Export.downloadStopped).assertDoesNotExist()
    assertEquals(emptyList<File>(), shared)
  }
}
