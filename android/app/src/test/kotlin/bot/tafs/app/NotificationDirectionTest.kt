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

  @Test fun aLeadingLeftToRightMarkStaysWhereTheRuleMarksNothing() {
    val lrm = '\u200E'
    val alm = '\u061C'
    // Figures alone: the U+200E is what keeps "10:30 – 11:00" in that order on a right-to-left phone.
    assertEquals("${lrm}10:30 – 11:00", directed("${lrm}10:30 – 11:00", "ar"))
    // U+200F and U+061C would turn the paragraph right to left, so they go; the U+200E stays, in its own paragraph too.
    assertEquals("${lrm}Refunds!\nRefunds!", directed("$rlm${lrm}Refunds!\n${alm}Refunds!", "ar"))
    // A paragraph the rule marks opens with its own U+200F alone.
    assertEquals("${rlm}موافقة", directed("$lrm${rlm}موافقة", "ar"))
  }
}
