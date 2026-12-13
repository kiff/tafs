package bot.tafs.app

import bot.tafs.app.kiff.RelayEvent
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.views.endedWords
import bot.tafs.app.views.lowCreditLine
import bot.tafs.app.views.minutesLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The call screen's minutes line and why a call ended (docs/voice.md), in the app's words for what tafs cloud and the relay send. */
class VoiceCallWordsTest {
  @Test fun theMinutesLineIsThePlansMinutesLeftThenTheCreditsAMinute() {
    assertEquals("Included minutes left this month: 10", minutesLine(VoiceCallState(includedSecondsLeft = 600, creditsPerMinute = 20)))
    // Rounded down: 119 seconds is one whole minute.
    assertEquals("Included minutes left this month: 1", minutesLine(VoiceCallState(includedSecondsLeft = 119, creditsPerMinute = 20)))
    assertEquals("This call uses credits: 20 a minute.", minutesLine(VoiceCallState(includedSecondsLeft = 0, creditsPerMinute = 20)))
    assertEquals("This call uses credits: 20 a minute.", minutesLine(VoiceCallState(includedSecondsLeft = 45, creditsPerMinute = 20)))
    // Never the day's safety cap, and nothing from a tafs cloud from before the plan's minutes.
    assertNull(minutesLine(VoiceCallState(dayLeftSeconds = 1800, maxSeconds = 600)))
  }

  /** The relay's minutes move the line as the call uses them: the start's figure is replaced, never added to. */
  @Test fun theRelaysMinutesMoveTheMinutesLine() {
    val start = VoiceCallState(includedSecondsLeft = 600, creditsPerMinute = 20)
    assertEquals("Included minutes left this month: 4", minutesLine(start.on(RelayEvent.Minutes(299))))
    assertEquals("This call uses credits: 20 a minute.", minutesLine(start.on(RelayEvent.Minutes(0))))
  }

  /** Credits low: whole minutes rounded up, the credits a minute on the full screen, the short form on the bar, and the last line under a minute. */
  @Test fun theLowCreditLineRoundsDownAndHasALastForm() {
    // As the iPhone at the same second: 110 s is 1, 120 s is 2, never more time than is left.
    assertEquals("Credits are running low: about 2 min left, at 20 a minute. The call goes on.", lowCreditLine(130, 20, bar = false))
    assertEquals("Credits low · about 1 min left", lowCreditLine(110, 20, bar = true))
    assertEquals("Credits low · about 2 min left", lowCreditLine(120, null, bar = true))
    assertEquals("Credits low · about 1 min left", lowCreditLine(60, null, bar = false))
    assertEquals("Credits low · under a minute left", lowCreditLine(59, 20, bar = false))
    assertEquals("Credits low · under a minute left", lowCreditLine(0, null, bar = true))
  }

  @Test fun anEndedCallSaysWhyForTheRelaysReason() {
    assertEquals("The call ended: your voice minutes and credits ran out.", endedWords("credits"))
    assertEquals("The call reached its time limit.", endedWords("time"))
    assertEquals("No voice minutes left today.", endedWords("day"))
    assertEquals("The call ended.", endedWords("hangup"))
    assertEquals("The call ended.", endedWords("something_new"))
  }
}
