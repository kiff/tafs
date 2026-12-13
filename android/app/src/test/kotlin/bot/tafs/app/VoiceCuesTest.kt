package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.MicCounts
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceCue
import bot.tafs.app.kiff.VoiceCues
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceLineListener
import bot.tafs.app.kiff.VoiceSession
import bot.tafs.app.kiff.VoiceStart
import java.io.File
import kotlin.math.abs
import kotlinx.coroutines.test.TestScope
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The call's own sounds (docs/voice.md › The call's own sounds), as the iPhone's: a rising tone each time it turns to listening, soft
 * taps while the taf works, stopped at the voice's first frame; none where nothing cancels the echo. Made in code from the voice test
 * page's numbers, so no sound file ships.
 */
class VoiceCuesTest {
  private val start = KiffClient.json.decodeFromString<VoiceStart>(
    KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject["start"]!!.jsonObject["answer"]!!.toString(),
  )

  private class Line : VoiceLine {
    override fun text(message: String) = true
    override fun audio(pcm: ByteArray) = true
    override fun close() {}
  }

  private class Audio(override val echoUnguarded: Boolean = false) : VoiceAudio {
    val cues = mutableListOf<VoiceCue>()
    val played = mutableListOf<ByteArray>()
    override fun startMic(onPcm: (ByteArray, Int) -> Unit) = true
    override fun play(pcm: ByteArray) { played += pcm }
    override fun flush() {}
    override fun stop() {}
    override fun counts() = MicCounts()
    override fun cue(cue: VoiceCue) { cues += cue }
  }

  private fun call(audio: Audio): VoiceLineListener {
    var listener: VoiceLineListener? = null
    VoiceSession(start, VoiceDialer { _, l -> listener = l; Line() }, audio, TestScope()).open()
    return listener!!.also { it.onOpen() }
  }

  private fun state(s: String) = """{"type":"state","state":"$s"}"""

  @Test fun theCallsSoundsFollowItsState() {
    val audio = Audio()
    val l = call(audio)
    l.onText(state("listening"))
    l.onText(state("listening"))
    assertEquals("the tone once per turn to listening", listOf<VoiceCue>(VoiceCue.Listening), audio.cues)
    l.onText(state("working"))
    l.onText(state("working"))
    assertEquals(listOf(VoiceCue.Listening, VoiceCue.Working(true)), audio.cues)
    // The taps stop at the voice's first frame, and nothing more at its next.
    l.onAudio(ByteArray(960))
    l.onAudio(ByteArray(960))
    assertEquals(listOf(VoiceCue.Listening, VoiceCue.Working(true), VoiceCue.Working(false)), audio.cues)
    assertEquals(2, audio.played.size)
    // The next turn: the tone again.
    l.onText(state("speaking"))
    l.onText(state("listening"))
    assertEquals(VoiceCue.Listening, audio.cues.last())
    // The state moving on stops the taps too.
    l.onText(state("working"))
    l.onText(state("heard"))
    assertEquals(listOf(VoiceCue.Working(true), VoiceCue.Working(false)), audio.cues.takeLast(2))
  }

  @Test fun whereNothingCancelsTheEchoThereAreNoTaps() {
    val audio = Audio(echoUnguarded = true)
    val l = call(audio)
    l.onText(state("listening"))
    l.onText(state("working"))
    assertEquals("the tone, and no taps", listOf<VoiceCue>(VoiceCue.Listening), audio.cues)
  }

  @Test fun theCuesAreTheTestPagesSounds() {
    val tone = VoiceCues.listening(24_000.0)
    assertEquals(4_320, tone.size)
    assertTrue("starts from nothing", abs(tone[0]) < 0.001f)
    val peak = tone.maxOf { abs(it) }
    assertTrue("peak $peak", peak > 0.1f && peak <= 0.12f)
    assertTrue("quiet after 160 ms", tone.drop(3_840).all { it == 0f })
    val taps = VoiceCues.working(24_000.0)
    assertEquals(38_400, taps.size)
    assertTrue("the same every time", taps.contentEquals(VoiceCues.working(24_000.0)))
    assertTrue("soft", taps.maxOf { abs(it) } < 0.05f)
    // Quiet between the first two taps (0 and 0.17 s): from 40 ms to 160 ms.
    assertTrue("quiet between taps", (960 until 3_840).all { abs(taps[it]) < 0.0005f })
    assertTrue("a tap at 0.29 s", (6_960 until 7_400).any { abs(taps[it]) > 0.001f })
  }

  @Test fun theCuesPlayAsSixteenBitPcm() {
    val pcm = VoiceCues.pcm16(floatArrayOf(0f, 1f, -1f, 0.5f))
    assertEquals(8, pcm.size)
    assertEquals(32_767, (pcm[2].toInt() and 0xFF) or (pcm[3].toInt() shl 8))
    assertEquals(-32_767, ((pcm[4].toInt() and 0xFF) or (pcm[5].toInt() shl 8)).toShort().toInt())
  }

  @Test fun androidPlaysThemBesideTheVoiceAndTheWatchToo() {
    val audio = File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText()
    // Never through the voice's loudness: the cue's own player, its samples as made.
    assertTrue(audio.contains("cueTrack(TONE)") && audio.contains("cueTrack(TAPS)"))
    assertFalse(Regex("""loudness\.apply\((TONE|TAPS)""").containsMatchIn(audio))
    assertTrue(audio.contains("override val echoUnguarded: Boolean get() = processed != 1L && loudspeaker"))
    assertTrue("the tone counts as voice for the echo's silence", audio.contains("echo.played(SystemClock.elapsedRealtime(), TONE.size, RATE)"))
  }
}
