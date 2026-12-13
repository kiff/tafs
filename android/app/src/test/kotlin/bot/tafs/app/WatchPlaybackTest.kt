package bot.tafs.app

import android.media.AudioAttributes
import bot.tafs.app.kiff.AndroidVoiceAudio
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The watch plays the taf's voice as media speech, outside call mode (a watch's call output sounds boxed, and it has no echo
 * canceller for the call path to feed); the phone keeps the call path.
 */
class WatchPlaybackTest {
  @Test fun mediaPlaybackIsMediaUsageAndTheCallPathIsVoiceCommunication() {
    assertEquals(AudioAttributes.USAGE_MEDIA, AndroidVoiceAudio.playbackUsage(true))
    assertEquals(AudioAttributes.USAGE_VOICE_COMMUNICATION, AndroidVoiceAudio.playbackUsage(false))
  }

  @Test fun theWatchAsksForMediaPlaybackAndThePhoneDoesNot() {
    val watch = File("../wear/src/main/kotlin/bot/tafs/wear/WatchActivity.kt").readText()
    assertTrue(Regex("""AndroidVoiceAudio\([^)]*mediaPlayback = true""").containsMatchIn(watch))
    val phone = File("src/main/kotlin").walkTopDown().filter { it.extension == "kt" }.map { it.readText() }.joinToString("\n")
    assertFalse("the phone keeps the call path", phone.contains("mediaPlayback = true"))
  }
}
