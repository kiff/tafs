package bot.tafs.app

import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.views.endedWords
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

  @Test fun anEndedCallSaysWhyForTheRelaysReason() {
    assertEquals("The call ended: your voice minutes and credits ran out.", endedWords("credits"))
    assertEquals("The call reached its time limit.", endedWords("time"))
    assertEquals("No voice minutes left today.", endedWords("day"))
    assertEquals("The call ended.", endedWords("hangup"))
    assertEquals("The call ended.", endedWords("something_new"))
  }
}
