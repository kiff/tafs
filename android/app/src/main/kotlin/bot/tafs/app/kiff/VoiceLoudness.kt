package bot.tafs.app.kiff

import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * The taf's voice made loud enough on a phone's speaker (docs/voice.md). Voice Live's level comes as it is (the relay never scales
 * it), so this is the chain's only gain: raised toward a speech level of −16 dBFS RMS (about −16 LUFS for speech) by at most
 * +12 dB, never lowered, and held under −1 dBFS by a soft limiter above −3 dBFS, so it never clips. The gain follows the voice
 * slowly, from frames that carry speech only, so a pause never pumps it up, and ramps across each frame from the last one's,
 * so it never steps (a relay frame is up to about 340 ms). It counts the voice as it came and as it was played,
 * while it spoke. The same rule, and the same numbers, as iPhone and iPad's.
 */
class VoiceLoudness {
  /** The voice's running RMS (0 to 1), from speech frames; none before the first. */
  var level: Float? = null
    private set
  private var voiceSquares = 0.0
  private var loudSquares = 0.0
  private var speechSamples = 0L
  private var voiceTop = 0f
  private var loudTop = 0f
  /** The gain the last frame ended on: each frame ramps from it to its own, so the gain never steps mid-voice. */
  private var lastGain = 1f

  /** What the next frame is multiplied by, from 1 (0 dB) to [MAX_GAIN]. */
  val gain: Float
    get() {
      val l = level ?: return 1f
      if (l <= 0f) return 1f
      return (TARGET / l).coerceIn(1f, MAX_GAIN)
    }

  /** Raises [pcm] (16-bit little-endian mono, [length] bytes) in place, and counts it. A trailing odd byte is left as it is. */
  fun apply(pcm: ByteArray, length: Int = pcm.size) {
    val count = minOf(length, pcm.size) / 2
    if (count == 0) return
    var squares = 0.0
    var top = 0f
    for (i in 0 until count) {
      val v = sample(pcm, i)
      squares += (v * v).toDouble()
      top = maxOf(top, abs(v))
    }
    val rms = sqrt(squares / count).toFloat()
    val spoken = rms >= SPEECH
    if (spoken) level = level?.let { it + (rms - it) * FOLLOW } ?: rms
    val from = lastGain
    val to = gain
    lastGain = to
    var loud = 0.0
    for (i in 0 until count) {
      val v = limit(sample(pcm, i) * (from + (to - from) * (i + 1) / count))
      put(pcm, i, v)
      val played = sample(pcm, i)
      loud += (played * played).toDouble()
      if (spoken) loudTop = maxOf(loudTop, abs(played))
    }
    if (!spoken) return
    voiceTop = maxOf(voiceTop, top)
    voiceSquares += squares
    loudSquares += loud
    speechSamples += count
  }

  // The voice's level as it came and as it played, 0 to 32768, while it spoke: the `mic` message's voice_rms, voice_peak,
  // loud_rms and loud_peak. Android sends no `mic` message yet, so they're kept for it, unread, until it does.
  val voiceRms: Int get() = whole(rms(voiceSquares))
  val voicePeak: Int get() = whole(voiceTop)
  val loudRms: Int get() = whole(rms(loudSquares))
  val loudPeak: Int get() = whole(loudTop)

  private fun rms(squares: Double): Float = if (speechSamples > 0) sqrt(squares / speechSamples).toFloat() else 0f

  companion object {
    /** −16 dBFS: the speech level the voice is raised toward. */
    const val TARGET = 0.1585f
    /** +12 dB: the most it's raised. */
    const val MAX_GAIN = 3.981f
    /** −3 dBFS: below it the limiter changes nothing. */
    const val KNEE = 0.7079f
    /** −1 dBFS: the limiter's ceiling, never passed. */
    const val CEILING = 0.8913f
    /** −50 dBFS RMS: a quieter frame is a pause, which neither moves the gain nor counts toward the levels. */
    const val SPEECH = 0.003162f
    /** Each speech frame moves the voice's level this part of the way toward its own. */
    const val FOLLOW = 0.2f

    /** A sample through the soft limiter: unchanged up to [KNEE], then bent toward [CEILING], which it never passes. */
    fun limit(v: Float): Float {
      val a = abs(v)
      if (a <= KNEE) return v
      val room = CEILING - KNEE
      val bent = KNEE + room * tanh((a - KNEE) / room)
      return if (v < 0) -bent else bent
    }

    private fun whole(v: Float): Int = (v.coerceIn(0f, 1f) * 32768).roundToInt()

    private fun sample(pcm: ByteArray, i: Int): Float =
      ((pcm[2 * i].toInt() and 0xFF) or (pcm[2 * i + 1].toInt() shl 8)).toShort() / 32768f

    private fun put(pcm: ByteArray, i: Int, v: Float) {
      val s = (v * 32768f).roundToInt().coerceIn(-32768, 32767)
      pcm[2 * i] = (s and 0xFF).toByte()
      pcm[2 * i + 1] = ((s shr 8) and 0xFF).toByte()
    }
  }
}
