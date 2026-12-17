package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * A call's start, as `POST /v1/tafs/{id}/voice/session` answers it: the relay's socket ([url]), the one-time [ticket] and the
 * call's [voiceSession], sent first on the socket (contracts/voice-call-socket.json); the call's own limit and the day's seconds
 * left, as tafs cloud counts them.
 */
@Serializable
data class VoiceStart(
  val call: String = "",
  val url: String = "",
  val ticket: String = "",
  @SerialName("voice_session") val voiceSession: String = "",
  @SerialName("max_seconds") val maxSeconds: Int = 0,
  @SerialName("day_left_seconds") val dayLeftSeconds: Int = 0,
  /** The plan's included voice seconds left this period, before this call; null from a tafs cloud from before it. */
  @SerialName("included_seconds_left") val includedSecondsLeft: Int? = null,
  /** The credits a minute past the included seconds; null from a tafs cloud from before it. */
  @SerialName("credits_per_minute") val creditsPerMinute: Int? = null,
  /** tafs cloud's sentence, in the app's language, where a call in that language may go badly; none elsewhere. Shown as it is. */
  @SerialName("language_line") val languageLine: String? = null,
  @SerialName("expires_at") val expiresAt: String = "",
) {
  /** Whole enough to open: a `wss://` address, a ticket and a session. Anything else isn't opened. */
  val openable: Boolean get() = url.startsWith("wss://") && ticket.isNotBlank() && voiceSession.isNotBlank() && call.isNotBlank()

  /** The ticket and the session are the call's credentials: never in a log line, an error or a crash report. */
  override fun toString(): String =
    "VoiceStart(call=$call, host=${url.substringAfter("://").substringBefore('/').substringBefore('?')}, maxSeconds=$maxSeconds, " +
      "dayLeftSeconds=$dayLeftSeconds, includedSecondsLeft=$includedSecondsLeft, creditsPerMinute=$creditsPerMinute, expiresAt=$expiresAt)"
}
