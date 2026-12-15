package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.kiff.ChromePins
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Each paired Chrome's pinned signing key, kept in its own preferences file, which never leaves the phone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class ChromePinsKeptTest {
  @Test fun aPinIsKeptReadBackAndForgotten() {
    val context = ApplicationProvider.getApplicationContext<android.content.Context>()
    val pins = ChromePins.of(context)
    val key = byteArrayOf(1, 2, 3, 4)
    pins.pin("chr_1", key)
    // Read back from the file, by a new reader: kept, not held in memory.
    val again = ChromePins.of(context)
    assertArrayEquals(key, again.pinned("chr_1")!!.signingKey)
    assertNull(again.pinned("chr_1")!!.newestCreated)
    again.took("chr_1", 20)
    again.took("chr_1", 10)
    assertEquals(20L, ChromePins.of(context).pinned("chr_1")!!.newestCreated)
    // Nothing pinned under an empty id or key.
    pins.pin("", key)
    pins.pin("chr_2", ByteArray(0))
    assertNull(pins.pinned(""))
    assertNull(pins.pinned("chr_2"))
    pins.forget("chr_1")
    assertNull(ChromePins.of(context).pinned("chr_1"))
    assertTrue(File(context.applicationInfo.dataDir, "shared_prefs/${ChromePins.FILE}.xml").exists())
  }

  /** The pins' file is out of cloud backup and device transfer (Android 12 and newer) and of the older full backup. */
  @Test fun thePinsFileNeverLeavesThePhone() {
    val file = "${ChromePins.FILE}.xml"
    fun excluded(xml: String, section: String?): Boolean {
      val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("src/main/res/xml/$xml"))
      val root = section?.let { doc.getElementsByTagName(it).item(0) as org.w3c.dom.Element } ?: doc.documentElement
      val ex = root.getElementsByTagName("exclude")
      return (0 until ex.length).map { ex.item(it) as org.w3c.dom.Element }.any { it.getAttribute("domain") == "sharedpref" && it.getAttribute("path") == file }
    }
    assertTrue(excluded("data_extraction_rules.xml", "cloud-backup"))
    assertTrue(excluded("data_extraction_rules.xml", "device-transfer"))
    assertTrue(excluded("backup_rules.xml", null))
    val manifest = File("src/main/AndroidManifest.xml").readText()
    assertTrue(manifest.contains("android:dataExtractionRules=\"@xml/data_extraction_rules\""))
    assertTrue(manifest.contains("android:fullBackupContent=\"@xml/backup_rules\""))
  }
}
