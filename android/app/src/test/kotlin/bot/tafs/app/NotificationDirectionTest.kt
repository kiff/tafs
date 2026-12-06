package bot.tafs.app

import bot.tafs.app.push.directed
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** A notification's lines read in the app's language's direction (docs/android-app.md, "Right to left"), whoever's name starts them. */
class NotificationDirectionTest {
  private val rlm = '\u200F'

  @Test fun aRightToLeftLanguageStartsEachLineWithTheMark() {
    assertEquals("${rlm}taf بانتظارك", directed("taf بانتظارك", "ar"))
    assertEquals("${rlm}Refunds: הזמנה 4471", directed("Refunds: הזמנה 4471", "he"))
    assertTrue(directed("Coach نے", "ur").startsWith(rlm))
  }

  @Test fun aLeftToRightLanguageAndABlankLineAreLeftAsTheyAre() {
    assertEquals("A taf needs you", directed("A taf needs you", "en"))
    // No right-to-left letter: left as it is, as tafs cloud leaves the iPhone's (inDirectionFor).
    assertEquals("Refunds!", directed("Refunds!", "ar"))
    assertEquals("4471", directed("4471", "he"))
    assertEquals("", directed("", "ar"))
    assertEquals(" ", directed(" ", "ar"))
  }
}
