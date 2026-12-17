package bot.tafs.app.kiff

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * What the relay says on a call's socket (docs/voice.md, contracts/voice-call-socket.json), read by its `type`. The app shows these
 * as they come and decides nothing from them: the relay and tafs cloud decide what is sent, held and ended.
 */
sealed interface RelayEvent {
  /** listening, heard, holding, sending (with its window), working or speaking. */
  data class State(val state: String, val windowMs: Int = 0) : RelayEvent

  /** The person's words as heard, for one turn. */
  data class Words(val turn: String, val text: String) : RelayEvent

  /** The voice's own note: shown labelled, never sent. */
  data class Note(val text: String) : RelayEvent

  /** The message that went to the taf, as it went. */
  data class Sent(val message: String, val text: String) : RelayEvent

  /** A send cancelled in its window by a stop. */
  data object Cancelled : RelayEvent

  /** A card the taf's request is held on: approving stays on the phone. */
  data class Held(val card: String) : RelayEvent

  /** Stop playing the voice now. */
  data object Flush : RelayEvent

  /** The call is over, for tafs cloud's [reason]: hangup, quiet, time, day, credits, consent, signed_out or error. */
  data class Ended(val reason: String) : RelayEvent

  /** The voice is asking whether to go on ([on]), after a stretch with nothing heard; off once answered. */
  data class Nudge(val on: Boolean) : RelayEvent

  /** The credits pay for about [leftSeconds] more and no more can be held: the call goes on until they run out. */
  data class LowCredit(val leftSeconds: Int, val creditsPerMinute: Int?) : RelayEvent

  /** The plan's included seconds left, as the call uses them. */
  data class Minutes(val includedSecondsLeft: Int) : RelayEvent
}

/**
 * What a call's microphone, socket and player did so far, as whole numbers only: no audio and no words (the `mic` message).
 * [processed] is 1 while the platform's echo cancelling is on; [peak] the loudest sample sent, 0 to 32768 (none while muted, as only silence is sent); the last four the
 * voice's level while it spoke, 0 to 32768, as the relay sent it and as it played ([VoiceLoudness]).
 */
data class MicCounts(
  val buffers: Long = 0, val converted: Long = 0, val failed: Long = 0, val bytes: Long = 0, val channels: Long = 0,
  val rate: Long = 0, val sent: Long = 0, val sendFailed: Long = 0, val processed: Long = 1, val peak: Long = 0,
  val played: Long = 0, val playDropped: Long = 0, val voiceRms: Long = 0, val voicePeak: Long = 0, val loudRms: Long = 0,
  val loudPeak: Long = 0,
  /** The mic's input (`in_port`, 0 to 4) and how many times it changed during the call (`route_changes`); none where unknown. */
  val inPort: Long? = null, val routeChanges: Long? = null,
)

/** The socket's own rules, as the contract writes them: what the app sends, and how its audio goes. */
object VoiceRelay {
  private val json = Json { ignoreUnknownKeys = true }

  /** 16-bit PCM, mono, at 24 kHz, both ways. */
  const val SAMPLE_RATE = 24_000

  /** A binary frame from the app is at most 16 KB, and an even size: whole 16-bit samples. */
  const val MAX_FRAME_BYTES = 16 * 1024

  /** The hello goes first on the socket, within 5 s of it opening: the start's ticket and the call's session, nothing else. */
  const val HELLO_WITHIN_MS = 5_000L

  /**
   * How long the socket may take to open, retry included. The relay may be waking from zero (about 24 s), so the call screen
   * stays on connecting until then; the start's ticket lasts 60 s and is used only by the hello, after the open.
   */
  const val OPEN_WITHIN_MS = 30_000L

  /** How often an open call's own counts go to the relay (`mic`). */
  const val MIC_EVERY_MS = 5_000L

  /** The pause before the one redial, when the first socket fails before it opens. */
  const val REDIAL_AFTER_MS = 1_000L

  /** The relay's message types this app reads. */
  val KNOWN_TYPES = setOf("state", "words", "note", "sent", "cancelled", "held", "flush", "ended", "nudge", "minutes", "low_credit")

  /** The relay's messages this app reads only because its hello says so (`reads`): an app without them is never sent them. */
  val READS = listOf("nudge", "minutes", "low_credit")

  /**
   * Whether [text] is a well-formed relay message of a type this app doesn't read yet: a JSON object whose `type` is a string
   * outside [KNOWN_TYPES]. The session ignores one, so a type the relay adds later never ends a call on an older app; a text
   * that isn't such a message, or a known type in the wrong shape, still ends it.
   */
  fun isNewType(text: String): Boolean {
    val o = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return false
    val type = runCatching { o["type"]?.jsonPrimitive?.takeIf { it.isString }?.content }.getOrNull() ?: return false
    return type.isNotBlank() && type !in KNOWN_TYPES
  }

  /** The relay's message, read by its `type`; null for one the app doesn't know or can't read, never guessed at. */
  fun read(text: String): RelayEvent? {
    val o = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return null
    fun s(key: String) = runCatching { o[key]?.jsonPrimitive?.content }.getOrNull().orEmpty()
    return when (s("type")) {
      "state" -> s("state").takeIf { it.isNotBlank() }?.let {
        RelayEvent.State(it, runCatching { o["window_ms"]?.jsonPrimitive?.intOrNull }.getOrNull() ?: 0)
      }
      "words" -> RelayEvent.Words(s("turn"), s("text"))
      "note" -> RelayEvent.Note(s("text"))
      "sent" -> RelayEvent.Sent(s("message"), s("text"))
      "cancelled" -> RelayEvent.Cancelled
      "held" -> s("card").takeIf { it.isNotBlank() }?.let { RelayEvent.Held(it) }
      "flush" -> RelayEvent.Flush
      "ended" -> RelayEvent.Ended(s("reason"))
      "nudge" -> runCatching { o["on"]?.jsonPrimitive?.booleanOrNull }.getOrNull()?.let { RelayEvent.Nudge(it) }
      "low_credit" -> whole(o["left_seconds"])?.let { RelayEvent.LowCredit(it, whole(o["credits_per_minute"])) }
      "minutes" -> whole(o["included_seconds_left"])?.let { RelayEvent.Minutes(it) }
      else -> null
    }
  }

  /** A whole number from 0, or null: never a guess. */
  private fun whole(e: kotlinx.serialization.json.JsonElement?): Int? =
    runCatching { e?.jsonPrimitive?.takeIf { !it.isString }?.intOrNull }.getOrNull()?.takeIf { it >= 0 }

  /** The person answered the voice's nudge with Keep going. */
  val keepGoing: String get() = message(buildJsonObject { put("type", "keep_going") })

  /** The person asked for no more nudges in this call. */
  val remindersOff: String get() = message(buildJsonObject { put("type", "reminders_off") })

  /** The first message: the start's one-time ticket, the call's session, and the opt-in messages this app reads ([READS]). */
  fun hello(start: VoiceStart): String = message(buildJsonObject {
    put("type", "hello")
    put("ticket", start.ticket)
    put("voice_session", start.voiceSession)
    put("reads", kotlinx.serialization.json.JsonArray(READS.map { kotlinx.serialization.json.JsonPrimitive(it) }))
  })

  /** The person's tap: cancels a send in its window, or stops the run. */
  val stop: String get() = message(buildJsonObject { put("type", "stop") })

  /** The person's hang-up. */
  val hangup: String get() = message(buildJsonObject { put("type", "hangup") })

  /** The person turned their microphone off ([on] true) or on again: the relay then keeps a muted call past its 30 s of quiet. */
  fun mute(on: Boolean): String = message(buildJsonObject { put("type", "mute"); put("on", on) })

  /**
   * The `mic` message: the call's own counts, each a whole number from 0 to 2^31 − 1, in the contract's keys, so the relay's
   * end-of-call line says whether the microphone heard and sent, whether the speaker played the taf, and how loud.
   */
  fun mic(c: MicCounts): String = message(buildJsonObject {
    put("type", "mic")
    listOf(
      "buffers" to c.buffers, "converted" to c.converted, "failed" to c.failed, "bytes" to c.bytes, "channels" to c.channels,
      "rate" to c.rate, "sent" to c.sent, "send_failed" to c.sendFailed, "processed" to c.processed, "peak" to c.peak,
      "played" to c.played, "play_dropped" to c.playDropped, "voice_rms" to c.voiceRms, "voice_peak" to c.voicePeak,
      "loud_rms" to c.loudRms, "loud_peak" to c.loudPeak,
    ).forEach { (k, v) -> put(k, v.coerceIn(0L, Int.MAX_VALUE.toLong())) }
    c.inPort?.let { put("in_port", it.coerceIn(0L, 4L)) }
    c.routeChanges?.let { put("route_changes", it.coerceIn(0L, Int.MAX_VALUE.toLong())) }
  })

  /** The loudest of the first [length] bytes' 16-bit samples, 0 to 32768. */
  fun loudest(pcm: ByteArray, length: Int = pcm.size): Long {
    var top = 0
    for (i in 0 until length / 2) {
      val v = ((pcm[2 * i].toInt() and 0xFF) or (pcm[2 * i + 1].toInt() shl 8)).toShort().toInt()
      top = maxOf(top, kotlin.math.abs(v))
    }
    return top.toLong()
  }

  /** Recorded PCM as the socket takes it: frames of at most [MAX_FRAME_BYTES], each an even size (a trailing odd byte is dropped). */
  fun frames(pcm: ByteArray, length: Int = pcm.size): List<ByteArray> {
    val whole = length - length % 2
    return (0 until whole step MAX_FRAME_BYTES).map { from -> pcm.copyOfRange(from, minOf(from + MAX_FRAME_BYTES, whole)) }
  }

  private fun message(o: JsonObject) = o.toString()
}

/**
 * A call as its screen draws it: where it is ([phase]), the relay's latest state, what was heard, the voice's note, what went to the
 * taf, a held card and why it ended. [on] keeps what the relay said and decides nothing; the seconds left are tafs cloud's, from the
 * start.
 */
data class VoiceCallState(
  val phase: Phase = Phase.Connecting,
  val state: String = "",
  val windowMs: Int = 0,
  val heard: String = "",
  val note: String = "",
  val sent: List<String> = emptyList(),
  val held: List<String> = emptyList(),
  val ended: String = "",
  val dayLeftSeconds: Int = 0,
  val maxSeconds: Int = 0,
  val includedSecondsLeft: Int? = null,
  val creditsPerMinute: Int? = null,
  val languageLine: String? = null,
  /** The voice is asking whether to go on (the relay's nudge). */
  val nudging: Boolean = false,
  /** The credits run low: about this many seconds left, at this many credits a minute; null until the relay says so. */
  val lowCredit: RelayEvent.LowCredit? = null,
) {
  enum class Phase { Connecting, Open, Ended, MicRefused }

  fun on(event: RelayEvent): VoiceCallState = when (event) {
    is RelayEvent.State -> copy(phase = if (phase == Phase.Connecting) Phase.Open else phase, state = event.state, windowMs = event.windowMs)
    is RelayEvent.Words -> copy(heard = event.text)
    is RelayEvent.Note -> copy(note = event.text)
    is RelayEvent.Sent -> copy(sent = sent + event.text, heard = "", note = "")
    RelayEvent.Cancelled -> copy(heard = "", note = "", windowMs = 0)
    is RelayEvent.Held -> copy(held = held + event.card)
    RelayEvent.Flush -> this
    is RelayEvent.Ended -> copy(phase = Phase.Ended, ended = event.reason, windowMs = 0, nudging = false)
    is RelayEvent.Nudge -> copy(nudging = event.on)
    is RelayEvent.LowCredit -> copy(lowCredit = event)
    is RelayEvent.Minutes -> copy(includedSecondsLeft = event.includedSecondsLeft)
  }

  companion object {
    fun of(start: VoiceStart) = VoiceCallState(
      dayLeftSeconds = start.dayLeftSeconds,
      maxSeconds = start.maxSeconds,
      includedSecondsLeft = start.includedSecondsLeft,
      creditsPerMinute = start.creditsPerMinute,
      languageLine = start.languageLine?.takeIf { it.isNotBlank() },
    )
  }
}
