package bot.tafs.app

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Play's Data safety form, kept as text in android/play/data-safety.md: every permission the phone or the watch asks for
 * that lets the app collect a kind of data has that kind declared there (in the console, or listed to enter), so the
 * store listing never says less than the apps can do.
 */
class DataSafetyTest {
  private val record = File("../play/data-safety.md").readText()
  private val manifests = listOf(File("src/main/AndroidManifest.xml"), File("../wear/src/main/AndroidManifest.xml"))

  /** A permission that lets an app collect data, and the Data safety category Play files that data under. */
  private val categories = mapOf(
    "android.permission.RECORD_AUDIO" to "Audio",
    "android.permission.CAMERA" to "Photos and videos",
    "android.permission.ACCESS_FINE_LOCATION" to "Location",
    "android.permission.ACCESS_COARSE_LOCATION" to "Location",
    "android.permission.ACCESS_BACKGROUND_LOCATION" to "Location",
    "android.permission.READ_CONTACTS" to "Contacts",
    "android.permission.READ_CALENDAR" to "Calendar",
    "android.permission.READ_SMS" to "Messages",
    "android.permission.BODY_SENSORS" to "Health and fitness",
    "android.permission.ACTIVITY_RECOGNITION" to "Health and fitness",
  )

  private fun asked(): List<String> = manifests.flatMap { m ->
    Regex("""uses-permission[^>]*android:name="([^"]+)"""").findAll(m.readText()).map { it.groupValues[1] }.toList()
  }

  @Test fun everyPermissionThatCollectsHasItsCategoryInTheRecord() {
    val asked = asked()
    assertTrue("the scan reads the manifests", "android.permission.INTERNET" in asked)
    for (permission in asked) {
      val category = categories[permission] ?: continue
      assertTrue(
        "$permission lets the app collect $category data, which android/play/data-safety.md doesn't declare",
        Regex("""^\| $category \|""", RegexOption.MULTILINE).containsMatchIn(record),
      )
    }
  }
}
