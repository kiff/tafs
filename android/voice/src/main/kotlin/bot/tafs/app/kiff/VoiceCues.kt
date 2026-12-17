package bot.tafs.app.kiff

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/** The call's own sounds, beside the taf's voice and never sent up the microphone: the tone as it listens, the taps while it works. */
sealed interface VoiceCue {
  data object Listening : VoiceCue
  data class Working(val on: Boolean) : VoiceCue
}

/**
 * The cues' sound, made in code from the voice test page's numbers, so no sound file ships: samples from -1 to 1 at [rate]. The
 * same numbers and the same seeded taps as the iPhone's `VoiceCues`.
 */
object VoiceCues {
  /** 440 Hz rising to 880 Hz over 160 ms, up to 0.12 in 8 ms and back down by its end, then 20 ms of quiet. */
  const val LISTENING_SECONDS = 0.18

  fun listening(rate: Double): FloatArray {
    val length = 0.16
    val rise = 0.008
    val top = 0.12
    val floor = 0.0001
    val count = (LISTENING_SECONDS * rate).roundToInt()
    return FloatArray(count) { i ->
      val t = i / rate
      if (t >= length) 0f else {
        // An exponential sweep, as Web Audio's exponentialRampToValueAtTime: its phase is the frequency's integral.
        val phase = 2 * PI * 440 * length / ln(2.0) * (2.0.pow(t / length) - 1)
        val gain = if (t < rise) floor * (top / floor).pow(t / rise) else top * (floor / top).pow((t - rise) / (length - rise))
        (sin(phase) * gain).toFloat()
      }
    }
  }

  /** About 1.6 s of eight soft taps (18 ms of noise each, dying in 4 ms) through a 2.4 kHz band-pass, at 0.05, looped. */
  const val WORKING_SECONDS = 1.6
  val TAPS_AT = doubleArrayOf(0.0, 0.17, 0.29, 0.52, 0.66, 0.9, 1.02, 1.31)

  fun working(rate: Double): FloatArray {
    val count = (WORKING_SECONDS * rate).roundToInt()
    val raw = DoubleArray(count)
    // The same taps every time: splitmix64 from a fixed seed, as the iPhone's.
    var seed = 0x7AF5C0DEL
    fun noise(): Double {
      seed += -0x61c8864680b583ebL // 0x9E3779B97F4A7C15
      var z = seed
      z = (z xor (z ushr 30)) * -0x40a7b892e31b1a47L // 0xBF58476D1CE4E5B9
      z = (z xor (z ushr 27)) * -0x6b2fb644ecceee15L // 0x94D049BB133111EB
      return (z xor (z ushr 31)).toULong().toDouble() / ULong.MAX_VALUE.toDouble() * 2 - 1
    }
    for (at in TAPS_AT) {
      val start = (at * rate).roundToInt()
      for (i in 0 until (rate * 0.018).toInt()) {
        if (start + i >= count) break
        raw[start + i] += noise() * exp(-i / (rate * 0.004))
      }
    }
    // Web Audio's band-pass (Q 1, the peak at 0 dB): the biquad of the Audio EQ Cookbook.
    val w = 2 * PI * 2400 / rate
    val alpha = sin(w) / 2
    val a0 = 1 + alpha
    val b0 = alpha / a0
    val b2 = -alpha / a0
    val a1 = -2 * cos(w) / a0
    val a2 = (1 - alpha) / a0
    var x1 = 0.0
    var x2 = 0.0
    var y1 = 0.0
    var y2 = 0.0
    return FloatArray(count) { n ->
      val x = raw[n]
      val y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1; x1 = x; y2 = y1; y1 = y
      (y * 0.05).toFloat()
    }
  }

  /** [samples] as 16-bit little-endian PCM, as the voice plays. */
  fun pcm16(samples: FloatArray): ByteArray {
    val out = ByteArray(samples.size * 2)
    samples.forEachIndexed { i, s ->
      val v = (s.coerceIn(-1f, 1f) * Short.MAX_VALUE).roundToInt()
      out[2 * i] = (v and 0xFF).toByte()
      out[2 * i + 1] = ((v shr 8) and 0xFF).toByte()
    }
    return out
  }
}
