package bot.tafs.app.kiff

/**
 * Keeps the voice's own sound out of the call when nothing cancels its echo: a phone with no echo canceller
 * (`processed` 0), with the voice on the loudspeaker. While the voice plays there, and for a short tail after, the mic's
 * frames go out as silence, never as no frames, so the relay hears no turn from the voice itself and the person speaks
 * once it ends. With an echo canceller, or on a headset, the mic goes out as heard, and talking over the voice works.
 */
class EchoGate(private val tailMs: Long = TAIL_MS) {
  /** When the voice queued so far ends, in the clock's milliseconds. */
  @Volatile private var voiceEnds = 0L

  /** The time, in the clock's milliseconds, until which the voice may still be heard: its end plus the room's tail. */
  // The player thread (played) and the relay's flush (cut) both change voiceEnds: one lock, so a cut is never lost between a read
  // and a write.
  val playingUntil: Long @Synchronized get() = if (voiceEnds == 0L) 0L else voiceEnds + tailMs

  /** The speaker took [bytes] of 16-bit mono at [rate] at [now]: they play after what's queued, or from now. */
  @Synchronized
  fun played(now: Long, bytes: Int, rate: Int) {
    if (bytes <= 0 || rate <= 0) return
    voiceEnds = maxOf(voiceEnds, now) + bytes.toLong() * 1000 / (rate.toLong() * 2)
  }

  /** The voice was cut off (the relay's flush): nothing more of it plays, past the room's tail. */
  @Synchronized
  fun cut(now: Long) {
    if (voiceEnds > now) voiceEnds = now
  }

  /** Whether the mic's frame at [now] goes out as silence. */
  fun silences(now: Long, echoCancelled: Boolean, loudspeaker: Boolean): Boolean = !echoCancelled && loudspeaker && now < playingUntil

  private companion object {
    /** The room's echo and the speaker's own delay after the last frame: 0.3 s, as on iPhone and iPad. */
    const val TAIL_MS = 300L
  }
}
