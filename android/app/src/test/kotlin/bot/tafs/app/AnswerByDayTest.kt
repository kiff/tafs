package bot.tafs.app

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.model.AccountTime
import bot.tafs.app.model.Res
import bot.tafs.app.model.answerByWords
import bot.tafs.app.model.shortTime
import java.time.Instant
import java.time.LocalDate
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * "Answer by …" names its day when it isn't today in the account's zone (b-li-answer-by-day): a hold or a card can wait for days,
 * and "Answer by 14:05" alone reads as today's. Today keeps the time alone. The day comes in the language's own order, from the
 * platform's pattern, with no words of the app's.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class AnswerByDayTest {
  private val today = LocalDate.parse("2026-12-17")

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    AccountTime.use("Europe/Paris")
    AccountTime.is24Hour = true
  }

  @After fun reset() {
    AccountTime.is24Hour = null
    AccountTime.accountZone = null
  }

  @Test fun todayIsTheTimeAlone() {
    val at = Instant.parse("2026-12-17T13:05:00Z")
    assertEquals("14:05", answerByWords(at, today))
    assertEquals(shortTime(at), answerByWords(at, today))
  }

  @Test fun aDeadlineTwoDaysAheadNamesItsDay() {
    val at = Instant.parse("2026-12-19T13:05:00Z")
    val said = answerByWords(at, today).replace(' ', ' ').replace(' ', ' ')
    assertTrue(said, said.contains("Sat"))
    assertTrue(said, said.contains("19"))
    assertTrue(said, said.contains("Dec"))
    assertTrue(said, said.contains("14:05"))
    assertNotEquals(shortTime(at), answerByWords(at, today))
  }

  @Test fun theDayIsTheAccountsNotTheDevices() {
    // 23:30 UTC on the 17th is already the 18th in Paris: tomorrow, so its day is named.
    val at = Instant.parse("2026-12-17T23:30:00Z")
    val said = answerByWords(at, today)
    assertTrue(said, said.contains("18"))
    assertTrue(said, said.contains("00:30"))
    assertTrue(said, !said.contains("2026"))
  }

  @Test fun aDeadlineInAnotherYearSaysItsYear() {
    // A hold made on 30 Dec that waits into January: its day alone would read as this year's.
    val said = answerByWords(Instant.parse("2027-01-02T13:05:00Z"), LocalDate.parse("2026-12-30"))
    assertTrue(said, said.contains("2027") && said.contains("Jan") && said.contains("2") && said.contains("14:05"))
  }

  @Test fun onATwelveHourDeviceTheDayKeepsThatClock() {
    AccountTime.is24Hour = false
    val said = answerByWords(Instant.parse("2026-12-19T13:05:00Z"), today).replace(' ', ' ').replace(' ', ' ')
    assertTrue(said, said.contains("2:05") && said.contains("PM"))
  }

  @Test fun inFrenchTheDayIsInFrenchOrder() {
    RuntimeEnvironment.setQualifiers("fr")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val said = answerByWords(Instant.parse("2026-12-19T13:05:00Z"), today)
    assertTrue(said, said.contains("sam.") && said.contains("19") && said.contains("déc."))
    assertTrue(said, said.indexOf("19") < said.indexOf("déc."))
  }
}
