package bot.tafs.app

import bot.tafs.app.views.leftClock
import org.junit.Assert.assertEquals
import org.junit.Test

/** A held call's time left reads as a clock a person can read, an hour or a day ahead too. */
class LeftClockTest {
  @Test fun underAnHourItIsMinutesAndSeconds() {
    assertEquals("9:59", leftClock(599))
    assertEquals("59:59", leftClock(3599))
  }

  @Test fun fromAnHourUpItIsHours() {
    assertEquals("1:00:00", leftClock(3600))
    // A new Card's question waits a day: never "1439:59".
    assertEquals("23:59:59", leftClock(86_399))
  }
}
