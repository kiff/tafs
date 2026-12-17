package bot.tafs.app

import bot.tafs.app.kiff.VoiceLoudness
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The taf's voice on a phone's speaker (docs/voice.md): quiet speech is raised toward −16 dBFS by at most +12 dB, a voice already
 * loud enough is never lowered, nothing ever passes −1 dBFS, a pause doesn't move the gain, and the counts say the voice's level
 * as it came and as it played. The same cases as iPhone and iPad's.
 */
class VoiceLoudnessTest {
  /** A 220 Hz tone at [amplitude] (0 to 1), as 16-bit little-endian PCM at 24 kHz. */
  private fun frame(amplitude: Float, n: Int = 2400): ByteArray {
    val out = ByteArray(n * 2)
    for (i in 0 until n) {
      val s = (amplitude * sin(i * 2 * PI * 220 / 24_000) * 32768).roundToInt().coerceIn(-32768, 32767)
      out[2 * i] = (s and 0xFF).toByte()
      out[2 * i + 1] = ((s shr 8) and 0xFF).toByte()
    }
    return out
  }

  private fun samples(pcm: ByteArray): List<Float> =
    (0 until pcm.size / 2).map { ((pcm[2 * it].toInt() and 0xFF) or (pcm[2 * it + 1].toInt() shl 8)).toShort() / 32768f }

  private fun rms(pcm: ByteArray): Float = samples(pcm).let { s -> sqrt(s.sumOf { (it * it).toDouble() } / s.size).toFloat() }

  private fun db(v: Float): Float = 20 * log10(v)

  private fun play(l: VoiceLoudness, pcm: ByteArray): ByteArray = pcm.copyOf().also { l.apply(it) }

  @Test fun quietSpeechIsRaisedByTheMostTwelveDecibels() {
    // −30 dBFS RMS: raised by +12 dB, to −18.
    val quiet = VoiceLoudness()
    var out = ByteArray(0)
    repeat(20) { out = play(quiet, frame(0.0447f)) }
    assertEquals(-18f, db(rms(out)), 0.3f)
  }

  @Test fun speechBelowTheTargetIsRaisedToIt() {
    // −22 dBFS: raised to the target, −16.
    val low = VoiceLoudness()
    var out = ByteArray(0)
    repeat(40) { out = play(low, frame(0.1125f)) }
    assertEquals(-16f, db(rms(out)), 0.3f)
  }

  @Test fun aVoiceAlreadyLoudIsNeverLoweredAndNeverClips() {
    // −9 dBFS RMS: never lowered, and below the knee nothing changes.
    val loud = VoiceLoudness()
    var out = ByteArray(0)
    repeat(10) { out = play(loud, frame(0.5f)) }
    assertEquals(1f, loud.gain)
    assertEquals(db(rms(frame(0.5f))), db(rms(out)), 0.01f)
    // Louder speech after quiet, with the gain still well above 1: its peaks go into the limiter, never past −1 dBFS.
    val hot = VoiceLoudness()
    repeat(20) { play(hot, frame(0.0447f)) }
    out = play(hot, frame(0.4f))
    assertTrue("raised: ${hot.gain}", hot.gain > 1.5f)
    val peak = samples(out).maxOf { abs(it) }
    assertTrue("the limiter is what holds it: $peak", peak > VoiceLoudness.KNEE)
    assertTrue("never past the ceiling: $peak", peak <= VoiceLoudness.CEILING + 1f / 32768)
    assertTrue(VoiceLoudness.limit(100f) <= VoiceLoudness.CEILING)
    assertEquals(-0.5f, VoiceLoudness.limit(-0.5f))
  }

  @Test fun theGainRampsAcrossAFrameSoItNeverSteps() {
    // The first frame of quiet speech starts near 0 dB and ends at +12.
    val ramp = VoiceLoudness()
    val input = frame(0.0447f)
    val ramped = play(ramp, input)
    val inS = samples(input)
    val outS = samples(ramped)
    assertEquals(1f, outS[10] / inS[10], 0.02f)
    assertEquals(VoiceLoudness.MAX_GAIN, outS[2390] / inS[2390], 0.02f)
  }

  @Test fun aPauseNeitherMovesTheGainNorCounts() {
    val quiet = VoiceLoudness()
    repeat(20) { play(quiet, frame(0.0447f)) }
    val before = quiet.gain
    val counted = quiet.voiceRms
    play(quiet, frame(0.001f))
    assertEquals(before, quiet.gain)
    assertEquals(counted, quiet.voiceRms)
  }

  @Test fun theCountsSayTheLevelAsItCameAndAsItPlayed() {
    val quiet = VoiceLoudness()
    repeat(20) { play(quiet, frame(0.0447f)) }
    // −30 dBFS came, about −18 played, 0 to 32768.
    assertEquals(0.0447f / sqrt(2f) * 32768, quiet.voiceRms.toFloat(), 20f)
    assertTrue(quiet.loudRms > quiet.voiceRms * 3)
    assertTrue(quiet.loudPeak <= (VoiceLoudness.CEILING * 32768).roundToInt())
    assertEquals("nothing spoken, nothing counted", 0, VoiceLoudness().voiceRms)
  }

  @Test fun anOddLengthFrameLeavesItsLastByteAndAnEmptyOneNothing() {
    val l = VoiceLoudness()
    val odd = frame(0.0447f, 10).copyOf(21).also { it[20] = 7 }
    l.apply(odd)
    assertEquals(7.toByte(), odd[20])
    l.apply(ByteArray(0))
    assertEquals(1f, VoiceLoudness().gain)
  }

  @Test fun everyFramePlayedGoesThroughItOnTheSpeakersThread() {
    val source = File("../voice/src/main/kotlin/bot/tafs/app/kiff/AndroidVoiceAudio.kt").readText()
    assertTrue(source.contains("loudness.apply(out)"))
    assertTrue(source.contains("speaker()?.write(out, 0, out.size, AudioTrack.WRITE_BLOCKING)"))
    // The voice's frames are written raised, and only to the voice's player. The one raw write is the cues' own static player
    // (cueTrack): the call's tone and taps play as made, never through the voice's loudness (docs/voice.md).
    assertTrue("no frame written unraised", !source.contains("speaker()?.write(pcm"))
    assertEquals(1, Regex("""write\(pcm, 0, pcm\.size""").findAll(source).count())
    val cue = source.substringAfter("private fun cueTrack(pcm: ByteArray)").substringBefore("override fun flush()")
    assertTrue("the raw write is the cues' player's", cue.contains("t.write(pcm, 0, pcm.size)"))
  }
}
