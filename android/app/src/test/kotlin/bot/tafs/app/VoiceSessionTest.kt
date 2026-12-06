package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceLineListener
import bot.tafs.app.kiff.VoiceRelay
import bot.tafs.app.kiff.VoiceSession
import bot.tafs.app.kiff.VoiceStart
import java.io.File
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * One call's session (docs/voice.md) against a fake socket and fake audio: the hello goes first, the microphone streams only after
 * it, what the contract doesn't name ends the call, bad audio is dropped, and every end closes the socket and stops the audio.
 */
class VoiceSessionTest {
  private val start = KiffClient.json.decodeFromString<VoiceStart>(
    KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject["start"]!!.jsonObject["answer"]!!.toString(),
  )

  private class FakeLine : VoiceLine {
    val texts = mutableListOf<String>()
    val audio = mutableListOf<ByteArray>()
    var closed = false
    override fun text(message: String) = (!closed).also { if (it) texts += message }
    override fun audio(pcm: ByteArray) = (!closed).also { if (it) audio += pcm }
    override fun close() { closed = true }
  }

  private class FakeAudio(val micWorks: Boolean = true) : VoiceAudio {
    var mic: ((ByteArray, Int) -> Unit)? = null
    val played = mutableListOf<ByteArray>()
    var flushed = 0
    var stopped = false
    override fun startMic(onPcm: (ByteArray, Int) -> Unit) = micWorks.also { if (it) mic = onPcm }
    override fun play(pcm: ByteArray) { played += pcm }
    override fun flush() { flushed++ }
    override fun stop() { stopped = true }
  }

  private val line = FakeLine()
  private var dialed: String? = null
  private var listener: VoiceLineListener? = null
  private val dialer = VoiceDialer { url, l -> dialed = url; listener = l; line }

  private fun type(message: String) = KiffClient.json.parseToJsonElement(message).jsonObject["type"]!!.jsonPrimitive.content

  @Test fun theHelloGoesFirstAndTheMicrophoneStreamsOnlyAfterIt() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    assertEquals(start.url, dialed)
    assertEquals(null, audio.mic)
    listener!!.onOpen()
    assertEquals("hello", type(line.texts.single()))
    audio.mic!!(ByteArray(20_000), 20_000)
    assertEquals(listOf(16_384, 3_616), line.audio.map { it.size })
    listener!!.onText("""{"type":"state","state":"listening"}""")
    assertEquals(VoiceCallState.Phase.Open, session.state.value.phase)
  }

  @Test fun aStartThatIsntWholeIsNeverDialled() {
    val session = VoiceSession(start.copy(url = "ws://voice.example.test"), dialer, FakeAudio(), TestScope())
    session.open()
    assertEquals(null, dialed)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun noOpenWithinFiveSecondsEndsTheCall() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    scope.advanceTimeBy(VoiceRelay.HELLO_WITHIN_MS + 1)
    scope.runCurrent()
    assertTrue(line.closed)
    assertTrue(audio.stopped)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
    // A late open sends nothing.
    listener!!.onOpen()
    assertTrue(line.texts.isEmpty())
  }

  @Test fun aTextTheContractDoesntNameEndsTheCall() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    listener!!.onText("""{"type":"surprise"}""")
    assertTrue(line.closed)
    assertTrue(audio.stopped)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun onlyWholeAudioFramesOfAtMost16KbArePlayedAndFlushStopsPlaying() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    listener!!.onAudio(ByteArray(4_800))
    listener!!.onAudio(ByteArray(4_801))
    listener!!.onAudio(ByteArray(VoiceRelay.MAX_FRAME_BYTES + 2))
    listener!!.onAudio(ByteArray(0))
    assertEquals(listOf(4_800), audio.played.map { it.size })
    listener!!.onText("""{"type":"flush"}""")
    assertEquals(1, audio.flushed)
  }

  @Test fun theRelaysEndClosesEverythingAndKeepsItsReason() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    listener!!.onText("""{"type":"ended","reason":"day"}""")
    assertTrue(line.closed)
    assertTrue(audio.stopped)
    assertEquals("day", session.state.value.ended)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun aHangUpSendsHangupThenCloses() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    session.stop()
    session.hangUp()
    assertEquals(listOf("hello", "stop", "hangup"), line.texts.map(::type))
    assertTrue(line.closed)
    session.stop()
    assertEquals(3, line.texts.size)
  }

  @Test fun aHangUpWhileTheMicrophoneStartsNeverLeavesItOn() {
    val events = mutableListOf<String>()
    var session: VoiceSession? = null
    val audio = object : VoiceAudio {
      override fun startMic(onPcm: (ByteArray, Int) -> Unit): Boolean {
        // The person hangs up from another thread just as the microphone starts.
        session!!.hangUp()
        events += "mic on"
        return true
      }
      override fun play(pcm: ByteArray) {}
      override fun flush() {}
      override fun stop() { events += "stop" }
    }
    session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    assertEquals("stop", events.last())
    assertTrue(line.closed)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun aRefusedMicrophoneSaysSoAndHangsUp() {
    val audio = FakeAudio(micWorks = false)
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    assertEquals(VoiceCallState.Phase.MicRefused, session.state.value.phase)
    assertEquals(listOf("hello", "hangup"), line.texts.map(::type))
    assertTrue(line.closed)
    // A socket that then goes keeps the refusal on the screen.
    listener!!.onGone()
    assertEquals(VoiceCallState.Phase.MicRefused, session.state.value.phase)
    assertTrue(audio.stopped)
  }
}
