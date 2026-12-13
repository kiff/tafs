package bot.tafs.app

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A call's audio on each app: both manifests ask for MODIFY_AUDIO_SETTINGS, or the system refuses the call's communication mode
 * ("Audio Settings Permission Denial: setMode()" on a Galaxy Watch); and only the watch raises the person's voice, whose
 * mic heard a voice at arm's length too quietly for the voice's turn detection.
 */
class CallAudioTest {
  private val permission = "<uses-permission android:name=\"android.permission.MODIFY_AUDIO_SETTINGS\" />"

  @Test fun the_phone_asks_for_the_call_mode() {
    assertTrue(File("src/main/AndroidManifest.xml").readText().contains(permission))
  }

  @Test fun the_watch_asks_for_the_call_mode() {
    assertTrue(File("../wear/src/main/AndroidManifest.xml").readText().contains(permission))
  }

  @Test fun the_watch_lifts_its_mic_and_the_phone_does_not() {
    val watch = File("../wear/src/main/kotlin/bot/tafs/wear/WatchActivity.kt").readText()
    // The watch lifts its mic and plays the voice as media speech, outside the call path (WatchPlaybackTest).
    assertTrue(watch.contains("AndroidVoiceAudio(this@WatchActivity, micLift = true, mediaPlayback = true)"))
    val phone = File("src/main/kotlin/bot/tafs/app/TafsApplication.kt").readText()
    assertTrue(phone.contains("bot.tafs.app.kiff.AndroidVoiceAudio(this)"))
    val audio = File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText()
    assertTrue(audio.contains("if (micLift) micLoudness.apply(buffer, n)"))
    assertTrue(audio.contains("micLift && AutomaticGainControl.isAvailable()"))
  }
}
