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

  @Test fun aDeviceThatJoinsOrLeavesMidCallIsFollowedAndTheMicsInputIsCounted() {
    val audio = File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText()
    // Devices coming or going during the call pick the call's device again, by the same order; the callback goes with the call.
    assertTrue(audio.contains("override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = followDevice()"))
    assertTrue(audio.contains("override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = followDevice()"))
    val follow = audio.substringAfter("private fun followDevice() {").substringBefore("\n  }\n")
    assertTrue(follow.contains("val pick = callDevice(devices.map { it.type }) ?: return"))
    assertTrue(follow.contains("if (am.communicationDevice?.type == pick) return"))
    assertTrue(audio.substringAfter("private fun leaveCall() {").contains("am.unregisterAudioDeviceCallback(it)"))
    // Android 11: SCO stops when the hands-free leaves mid-call, not only at the end.
    assertTrue(audio.contains("} else if (!hands && scoStarted) {"))
    // The mic's own input, read from the recorder, and its changes.
    assertTrue(audio.contains("noteInput(mic.routedDevice)"))
    assertTrue(audio.contains("inPort = portCode(inType), routeChanges = routeChanges.get()"))
  }

  @Test fun aRouteChangeIsCountedOnlyWhenTheInputMoves() {
    assertTrue("the first input noted isn't a change", !AndroidVoiceAudio.movedInput(null, 7))
    assertTrue("the same input again isn't a change", !AndroidVoiceAudio.movedInput(7, 7))
    assertTrue(AndroidVoiceAudio.movedInput(7, 9))
    assertTrue("an input that goes away is a change", AndroidVoiceAudio.movedInput(7, null))
    assertTrue(File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText().contains("if (movedInput(inId, id)) routeChanges.incrementAndGet()"))
  }

  @Test fun theCallLeavesNoBluetoothOrListenerBehind() {
    val audio = File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText()
    // Android 11: a call that ends with a hands-free still connected stops SCO too, not only one that leaves mid-call.
    val leave = audio.substringAfter("private fun leaveCall() {").substringBefore("am.mode = previousMode")
    assertTrue(leave.contains("if (scoStarted) {") && leave.contains("am.stopBluetoothSco()") && leave.contains("scoStarted = false"))
    // The mic's routing listener is taken off before the recorder goes.
    val stop = audio.substringAfter("override fun stop() {").substringBefore("record = null")
    assertTrue(stop.contains("removeOnRoutingChangedListener(l)"))
    assertTrue(stop.indexOf("removeOnRoutingChangedListener") < stop.indexOf("release(it)"))
  }

  @Test fun theMicsInputIsSaidInTheRelaysCodes() {
    assertEquals(0L, AndroidVoiceAudio.portCode(AudioDeviceInfo.TYPE_BUILTIN_MIC))
    assertEquals(1L, AndroidVoiceAudio.portCode(AudioDeviceInfo.TYPE_BLUETOOTH_SCO))
    assertEquals(1L, AndroidVoiceAudio.portCode(AudioDeviceInfo.TYPE_BLE_HEADSET))
    assertEquals(2L, AndroidVoiceAudio.portCode(AudioDeviceInfo.TYPE_BUS))
    assertEquals(3L, AndroidVoiceAudio.portCode(AudioDeviceInfo.TYPE_WIRED_HEADSET))
    assertEquals("no input", 4L, AndroidVoiceAudio.portCode(null))
  }
}
