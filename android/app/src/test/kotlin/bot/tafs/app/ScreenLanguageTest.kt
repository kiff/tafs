package bot.tafs.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** tafs cloud's lines are read again after the screen's language changes (docs/android-app.md, "Words and languages"). */
class ScreenLanguageTest {
  @Test fun aChangeOfLanguageIsNoticedOnceAndTheFirstScreenIsNotAChange() {
    val m = testModel()
    assertFalse(m.screenLanguage("en"))
    assertFalse(m.screenLanguage("en"))
    assertTrue(m.screenLanguage("ar"))
    assertFalse(m.screenLanguage("ar"))
    assertTrue(m.screenLanguage("en"))
  }
}
