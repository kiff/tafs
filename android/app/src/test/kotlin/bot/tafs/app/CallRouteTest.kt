package bot.tafs.app

import android.media.AudioDeviceInfo
import bot.tafs.app.kiff.AndroidVoiceAudio
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Where a phone's call is heard and spoken (docs/voice.md): a car's hands-free or a Bluetooth headset when connected, named, never
 * left to the platform's default; and the call holds audio focus, so music lowers while it runs and comes back after.
 */
class CallRouteTest {
  private val speaker = AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
  private val earpiece = AudioDeviceInfo.TYPE_BUILTIN_EARPIECE

  @Test fun aCarOrBluetoothHeadsetTakesTheCallBeforeAnythingElse() {
    assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AndroidVoiceAudio.callDevice(listOf(earpiece, speaker, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_BLUETOOTH_SCO)))
    assertEquals(AudioDeviceInfo.TYPE_BLE_HEADSET, AndroidVoiceAudio.callDevice(listOf(earpiece, speaker, AudioDeviceInfo.TYPE_BLE_HEADSET)))
    assertEquals(AudioDeviceInfo.TYPE_WIRED_HEADSET, AndroidVoiceAudio.callDevice(listOf(earpiece, speaker, AudioDeviceInfo.TYPE_WIRED_HEADSET)))
    assertEquals("nothing connected: the loudspeaker", speaker, AndroidVoiceAudio.callDevice(listOf(earpiece, speaker)))
    assertNull(AndroidVoiceAudio.callDevice(listOf(earpiece)))
  }

  @Test fun theCallSetsTheDeviceItPicksAndHoldsAudioFocusUntilItEnds() {
    val audio = File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText()
    assertTrue(audio.contains("val pick = callDevice(devices.map { it.type })"))
    assertTrue(audio.contains("pick?.let { t -> devices.firstOrNull { it.type == t }?.let { am.setCommunicationDevice(it) } }"))
    assertTrue(audio.contains("loudspeaker = pick == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER"))
    assertTrue(audio.contains("AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)"))
    assertTrue(audio.contains("focus?.let { runCatching { am.abandonAudioFocusRequest(it) } }"))
    // The focus goes back before the watch's early return, so the watch's music comes back too.
    val leave = audio.substringAfter("private fun leaveCall() {")
    assertTrue(leave.indexOf("abandonAudioFocusRequest") < leave.indexOf("if (mediaPlayback) return"))
  }
}
