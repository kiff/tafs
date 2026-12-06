package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Voice calls with a taf (docs/voice.md, contracts/voice-call.json), as tafs cloud answers `GET /v1/me/voice`: whether calls are
 * [on] for this person, consent A as they gave it ([consent], none until they do), the version in force, and consent A's words in
 * the person's language with their SHA-256. The app draws the words as sent and sends the yes with the version and hash it showed;
 * tafs cloud decides whether a call may start.
 */
@Serializable
data class VoiceConsentRead(
  val on: Boolean = false,
  val consent: VoiceConsentGiven? = null,
  @SerialName("version_in_force") val versionInForce: String = "",
  val words: VoiceConsentWords = VoiceConsentWords(),
) {
  /** Consent A is given for the words in force: anything older asks again. */
  val given: Boolean get() = consent != null && consent.version.isNotBlank() && consent.version == versionInForce

  /**
   * tafs cloud sent consent A whole, for the version in force: a title, the body, Allow and Not now, and a SHA-256 that is the
   * hash of exactly those words ([VoiceConsentWords.drawnSha256]). Without them nothing is drawn and no yes can be sent, never a
   * blank sheet, so a yes always names the words on the screen.
   */
  val drawable: Boolean get() = words.version.isNotBlank() && words.version == versionInForce && words.title.isNotBlank() &&
    words.body.isNotBlank() && words.allow.isNotBlank() && words.notNow.isNotBlank() && words.sha256 == words.drawnSha256
}

/** Consent A as the person gave it: the version they said yes to and when. */
@Serializable
data class VoiceConsentGiven(
  val version: String = "",
  @SerialName("given_at") val givenAt: String = "",
)

/** Consent A's words, in [lang], for [version], with their [sha256] as tafs cloud signs them. */
@Serializable
data class VoiceConsentWords(
  val lang: String = "",
  val version: String = "",
  val title: String = "",
  val body: String = "",
  val allow: String = "",
  @SerialName("not_now") val notNow: String = "",
  val sha256: String = "",
) {
  /** The SHA-256 of the words as drawn, the way tafs cloud hashes them: `title\nbody\n[allow] [not_now]\n`, UTF-8. */
  val drawnSha256: String get() = PlanqueClient.sha256Hex("$title\n$body\n[$allow] [$notNow]\n".toByteArray(Charsets.UTF_8))
}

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

/** tafs cloud's codes for a call that doesn't start (contracts/voice-call.json, `refused`), and for a yes to words no longer in force. */
object VoiceRefusal {
  const val CONSENT_A = "consent_a"
  const val COACH = "coach"
  const val VOICE_OPEN = "voice_open"
  /** No voice seconds left this period and too few credits for a minute's call. */
  const val VOICE_CREDITS = "voice_credits"
  /** A Company account whose calls go past its credits reached its monthly spend limit. */
  const val COMPANY_LIMIT = "company_limit"
  /** The account has no plan, so no call. */
  const val NO_PLAN = "no_plan"
  const val CONSENT_CHANGED = "consent_changed"
}
