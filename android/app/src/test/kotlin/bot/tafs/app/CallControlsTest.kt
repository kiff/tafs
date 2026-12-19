package bot.tafs.app

import android.media.AudioDeviceInfo
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.VoiceUi
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.AndroidVoiceAudio
import bot.tafs.app.kiff.CallOutput
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.AudioTap
import bot.tafs.app.views.CALL_AUDIO
import bot.tafs.app.views.CALL_END
import bot.tafs.app.views.CALL_ONLY_OUTPUT
import bot.tafs.app.views.CALL_OUTPUTS
import bot.tafs.app.views.CALL_SCREEN_MUTE
import bot.tafs.app.views.CALL_UNMUTE
import bot.tafs.app.views.VoiceCallScreen
import bot.tafs.app.views.audioTap
import bot.tafs.app.views.outputName
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * The full call screen's Mute, End call and Audio (work#907's frame, as the iPhone draws it): Mute is Unmute once muted, one state
 * with the bar's; Audio shows the output in use by its name, lists the outputs when there are more than the phone's own two,
 * switches earpiece and loudspeaker when they're all there is, and says the one output is the only one for now.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class CallControlsTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private val phone = CallOutput(1, CallOutput.Kind.Phone)
  private val speaker = CallOutput(2, CallOutput.Kind.Speaker)
  private val buds = CallOutput(7, CallOutput.Kind.Headset, "Pixel Buds Pro")

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  @Test fun theTapListsSwitchesOrSaysItsTheOnlyOne() {
    assertNull("nothing read yet: the tap does nothing", audioTap(emptyList(), null))
    assertEquals(AudioTap.Alone, audioTap(listOf(speaker), speaker))
    assertEquals("the phone's own two: the other one", AudioTap.Switch(2), audioTap(listOf(phone, speaker), phone))
    assertEquals(AudioTap.Switch(1), audioTap(listOf(phone, speaker), speaker))
    assertEquals(AudioTap.List, audioTap(listOf(phone, speaker, buds), buds))
    assertEquals("two that aren't the phone's own pair: the list", AudioTap.List, audioTap(listOf(speaker, buds), speaker))
  }

  @Test fun theDevicesOwnNameStandsAndThePhonesTwoTakeTheAppsWords() {
    val outs = AndroidVoiceAudio.outputsOf(listOf(
      Triple(1, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, "Pixel 8"),
      Triple(2, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, "Pixel 8"),
      Triple(7, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, " Pixel Buds Pro "),
      Triple(7, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, "Pixel Buds Pro"),
      Triple(9, AudioDeviceInfo.TYPE_TELEPHONY, "line"),
      Triple(11, AudioDeviceInfo.TYPE_BUS, "Car"),
    ))
    assertEquals(listOf(phone, speaker, buds, CallOutput(11, CallOutput.Kind.Car, "Car")), outs)
    assertEquals("Phone", outputName(phone))
    assertEquals("Speaker", outputName(speaker))
    assertEquals("Pixel Buds Pro", outputName(buds))
    // A nearby device names itself: its direction characters never draw, and a name that shows nothing is the app's word.
    assertEquals("Pixel Buds Pro", outputName(CallOutput(8, CallOutput.Kind.Headset, "\u202EPixel Buds Pro\u202C")))
    assertEquals(Words.Voice.Call.audio, outputName(CallOutput(9, CallOutput.Kind.Headset, "\u200B\u2066")))
  }

  @Test fun aSafeSpeakerBesideTheSpeakerIsNoSecondRowAndThePairStillSwitches() {
    val outs = AndroidVoiceAudio.outputsOf(listOf(
      Triple(1, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, null),
      Triple(2, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, null),
      Triple(3, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER_SAFE, null),
    ))
    assertEquals(listOf(phone, speaker), outs)
    assertEquals(AudioTap.Switch(2), audioTap(outs, phone))
    // Alone, the safe speaker is the loudspeaker.
    assertEquals(listOf(CallOutput(3, CallOutput.Kind.Speaker)), AndroidVoiceAudio.outputsOf(listOf(Triple(3, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER_SAFE, null))))
  }

  private var muted: Boolean? = null
  private var picked: Int? = null

  private fun screen(ui: VoiceUi) = compose.setContent {
    TafsTheme {
      VoiceCallScreen(
        ui, "Inbox summaries", onStop = {}, onEnd = {}, onClose = {}, onSmall = {},
        onMute = { muted = it }, onOutput = { picked = it },
      )
    }
  }

  private val open = VoiceUi(tafId = "inbox-1", call = VoiceCallState(phase = VoiceCallState.Phase.Open))

  @Test fun muteEndCallAndAudioSitSideBySideAndMuteIsUnmuteOnceMuted() {
    screen(open.copy(outputs = listOf(phone, speaker), output = speaker))
    compose.onNodeWithTag(CALL_SCREEN_MUTE).assertIsDisplayed()
    compose.onNodeWithTag(CALL_END).assertIsDisplayed()
    compose.onNodeWithContentDescription("Speaker").assertIsDisplayed()
    compose.onNodeWithContentDescription(Words.Voice.Call.mute).performClick()
    assertEquals(true, muted)
    // Audio with only the phone's two: the tap switches to the earpiece, with no list.
    compose.onNodeWithTag(CALL_AUDIO).performClick()
    assertEquals(1, picked)
    compose.onNodeWithTag(CALL_OUTPUTS).assertDoesNotExist()
  }

  @Test fun mutedTheSameButtonIsUnmute() {
    screen(open.copy(muted = true))
    compose.onNodeWithTag(CALL_UNMUTE).performClick()
    assertEquals(false, muted)
    compose.onNodeWithTag(CALL_SCREEN_MUTE).assertDoesNotExist()
  }

  @Test fun moreOutputsOpenTheListAndAPickPlaysThere() {
    screen(open.copy(outputs = listOf(phone, speaker, buds), output = buds))
    compose.onNodeWithContentDescription("Pixel Buds Pro").performClick()
    compose.onNodeWithTag(CALL_OUTPUTS).assertIsDisplayed()
    compose.onNodeWithText("Phone").performClick()
    assertEquals(1, picked)
    compose.onNodeWithTag(CALL_OUTPUTS).assertDoesNotExist()
  }

  @Test fun oneOutputSaysItsTheOnlyOneForNow() {
    screen(open.copy(outputs = listOf(speaker), output = speaker))
    compose.onNodeWithTag(CALL_AUDIO).performClick()
    compose.onNodeWithTag(CALL_ONLY_OUTPUT).assertIsDisplayed()
    compose.onNodeWithText(Words.Voice.Call.onlyOutputHeadphones("Speaker")).assertIsDisplayed()
    // Android's line names headphones only: AirPods are the iPhone's.
    assertFalse(Words.Voice.Call.onlyOutputHeadphones("Speaker").contains("AirPods"))
    assertNull(picked)
  }

  @Test fun beforeTheAudioSaysTheButtonReadsAudioAndATapDoesNothing() {
    screen(open)
    compose.onNodeWithContentDescription(Words.Voice.Call.audio).performClick()
    compose.onNodeWithTag(CALL_OUTPUTS).assertDoesNotExist()
    compose.onNodeWithTag(CALL_ONLY_OUTPUT).assertDoesNotExist()
    assertNull(picked)
  }
}
