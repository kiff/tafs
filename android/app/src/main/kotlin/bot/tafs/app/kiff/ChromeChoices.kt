package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** A paired Chrome's two choices (work#604 frame 6): refuse cookies when a site asks, and go on after you use its tab. */
@Serializable
data class ChromeChoices(
  @SerialName("refuse_cookies") val refuseCookies: Boolean = false,
  @SerialName("go_on_after_you") val goOnAfterYou: Boolean = false,
) {
  val on: List<Boolean> get() = listOf(refuseCookies, goOnAfterYou)
}

/** One paired Chrome as tafs cloud's `GET /v1/me/chromes/choices` answers it (vectors/chrome-choices.json). */
@Serializable
data class ChromeChoiceEntry(
  @SerialName("chrome_id") val chromeId: String,
  val name: String = "",
  /** A yes, signed by the phone's approval key, to the current words. False: every choice counts as off. */
  val answered: Boolean = false,
  @SerialName("answered_at") val answeredAt: String? = null,
  val version: String = "",
  /** When the record last changed, sent back as `after`: null for a Chrome with no record. */
  @SerialName("changed_at") val changedAt: String? = null,
  val choices: ChromeChoices = ChromeChoices(),
) {
  /**
   * Whether changing to [next] turns anything on, so it takes the approval key behind the fingerprint: any choice on in [next]
   * that isn't already on under a signed yes. With no signed yes, every choice counts as off. Turning choices off takes the session
   * alone. tafs cloud decides (403 `fingerprint_needed`); this only asks for the fingerprint where tafs cloud will want it.
   */
  fun needsSignature(next: ChromeChoices): Boolean =
    next.on.zip(choices.on).any { (wanted, now) -> wanted && !(answered && now) }
}

@Serializable
data class ChromeChoiceList(val chromes: List<ChromeChoiceEntry> = emptyList())
