package bot.tafs.app

import android.text.TextUtils
import android.view.View
import androidx.test.platform.app.InstrumentationRegistry
import bot.tafs.app.model.Res
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.xmlpull.v1.XmlPullParser
import java.util.Locale

/**
 * A language's direction on the phone itself: [Res.rightToLeft] (watchlink's `Bidi`, from CLDR's data as the JDK's unit tests
 * read it) agrees with Android's own layout direction for it, from the phone's ICU, for each language the app offers
 * (`locales_config.xml`, as Settings › Apps › tafs › Language lists them) and for tags that name their script.
 */
class DirectionOnDeviceTest {
  private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

  private fun offered(): List<String> {
    val tags = mutableListOf<String>()
    context.resources.getXml(R.xml.locales_config).use { xml ->
      while (xml.next() != XmlPullParser.END_DOCUMENT) {
        if (xml.eventType == XmlPullParser.START_TAG && xml.name == "locale") {
          xml.getAttributeValue("http://schemas.android.com/apk/res/android", "name")?.let(tags::add)
        }
      }
    }
    return tags
  }

  private fun androids(tag: String) = TextUtils.getLayoutDirectionFromLocale(Locale.forLanguageTag(tag)) == View.LAYOUT_DIRECTION_RTL

  @Test fun eachOfferedLanguageReadsAsAndroidLaysItOut() {
    val tags = offered()
    assertTrue("only ${tags.size} languages offered", tags.size >= 40)
    for (tag in tags + listOf("iw", "ms-Arab", "ku-Arab", "sd-Deva", "dv-Thaa")) {
      assertEquals(tag, androids(tag), Res.rightToLeft(tag))
    }
  }
}
