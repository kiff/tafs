package bot.tafs.app

import bot.tafs.app.views.hourLabel
import bot.tafs.app.views.stripScrollIndex
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Test

/** Calendar's hour labels and day strip (docs/calendar.md), right to left as left to right. */
class CalendarLabelsTest {
  @Test fun anHourReadsInOneSetOfFiguresWhateverTheLanguage() {
    val was = Locale.getDefault()
    try {
      Locale.setDefault(Locale.forLanguageTag("ar"))
      assertEquals("18:00", hourLabel(18))
      assertEquals("00:00", hourLabel(0))
      Locale.setDefault(Locale.forLanguageTag("fa"))
      assertEquals("09:00", hourLabel(9))
    } finally {
      Locale.setDefault(was)
    }
  }

  @Test fun theStripShowsTheSelectedDayNearTheMiddle() {
    assertEquals(0, stripScrollIndex(0))
    assertEquals(0, stripScrollIndex(2))
    assertEquals(3, stripScrollIndex(6))
    assertEquals(32, stripScrollIndex(35))
  }
}
